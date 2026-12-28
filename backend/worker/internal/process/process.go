package process

import (
	"context"
	"net/url"
	"strings"
	"time"

	"linkbook/worker/internal/extract"
	"linkbook/worker/internal/readingtime"
)

const (
	StatusProcessing = "processing"
	StatusReady      = "ready"
	StatusError      = "error"

	SummaryNone    = "none"
	SummaryPending = "pending"
	SummaryReady   = "ready"
	SummaryError   = "error"

	SummaryErrorNotConfigured = "summary_not_configured"
	SummaryErrorInvalidKey    = "summary_invalid_key"
	SummaryErrorQuota         = "summary_quota"
	SummaryErrorFailed        = "summary_failed"
)

// ProcessingTimeout is how long fetch and extract may run before the card is failed.
const ProcessingTimeout = 2 * time.Minute

// SummaryTimeout is how long summary generation may stay pending before it becomes an error.
// It is independent of ProcessingTimeout and processing_deadline_at.
const SummaryTimeout = 2 * time.Minute

// finalizeTimeout is a short write window after the processing context has already expired.
const finalizeTimeout = 5 * time.Second

// Card is a saved link claimed by the worker.
// RetryCount and ProcessingDeadlineAt identify the processing attempt so a late
// write from a previous cycle cannot close a newer retry.
type Card struct {
	ID                   string
	URL                  string
	Status               string
	Title                string
	HTML                 string
	Domain               string
	RetryCount           int
	ProcessingDeadlineAt *time.Time
	ReadingMinutes       int
	SummaryStatus        string
	SummaryText          string
	SummaryErrorCode     string
	SummaryClaimedAt     *time.Time
	SummaryDeadlineAt    *time.Time
}

// SummaryResult is the worker outcome of one summary generation.
type SummaryResult struct {
	Text      string
	ErrorCode string
}

// Store claims processing cards and writes the terminal status.
type Store interface {
	Claim(ctx context.Context) (*Card, error)
	Finalize(ctx context.Context, card Card) error
	ClaimSummary(ctx context.Context) (*Card, error)
	FinalizeSummary(ctx context.Context, card Card) error
}

// Fetcher downloads page HTML. Tests substitute fixtures; production uses HTTP.
type Fetcher interface {
	Fetch(ctx context.Context, pageURL string) (string, error)
}

// Worker processes one claimed card at a time.
type Worker struct {
	Store           Store
	Fetcher         Fetcher
	GenerateSummary func(ctx context.Context, card Card) SummaryResult
}

// RunOnce claims one processing card and writes ready or error.
// Returns false when the queue is empty. Fetch or extract failure keeps the URL
// and sets status error. Finalize is expected to be idempotent for terminal cards.
func (w *Worker) RunOnce(ctx context.Context) (bool, error) {
	card, err := w.Store.Claim(ctx)
	if err != nil {
		return false, err
	}
	if card == nil {
		return false, nil
	}

	updated := *card
	updated.Domain = domainOf(card.URL)

	html, fetchErr := w.Fetcher.Fetch(ctx, card.URL)
	if fetchErr != nil {
		updated.Status = StatusError
		updated.Title = ""
		updated.HTML = ""
		updated.ReadingMinutes = 0
		if err := finalizeCard(w.Store, ctx, updated); err != nil {
			return true, err
		}
		return true, nil
	}

	extracted := extract.FromHTML(card.URL, html)
	if !extracted.OK {
		updated.Status = StatusError
		updated.Title = ""
		updated.HTML = ""
		updated.ReadingMinutes = 0
		if err := finalizeCard(w.Store, ctx, updated); err != nil {
			return true, err
		}
		return true, nil
	}

	updated.Status = StatusReady
	updated.Title = extracted.Title
	updated.HTML = extracted.HTML
	updated.ReadingMinutes = readingtime.MinutesFromText(extracted.Text)
	updated.SummaryStatus = SummaryPending
	updated.SummaryText = ""
	updated.SummaryErrorCode = ""
	if err := finalizeCard(w.Store, ctx, updated); err != nil {
		return true, err
	}
	return true, nil
}

// RunCycle claims extraction first and takes a pending summary only when
// the extract queue is empty.
func (w *Worker) RunCycle(ctx context.Context) (bool, error) {
	claimed, err := w.RunOnce(ctx)
	if err != nil || claimed {
		return claimed, err
	}
	return w.RunSummaryOnce(ctx)
}

// RunSummaryOnce claims one pending summary and writes ready or error.
// Old ready cards with summary status none are not claimed.
func (w *Worker) RunSummaryOnce(ctx context.Context) (bool, error) {
	card, err := w.Store.ClaimSummary(ctx)
	if err != nil {
		return false, err
	}
	if card == nil {
		return false, nil
	}

	updated := *card
	result := SummaryResult{ErrorCode: SummaryErrorFailed}
	if w.GenerateSummary != nil {
		result = w.GenerateSummary(ctx, *card)
	}
	// A result that arrives after the generation context expired must not become ready.
	if ctx.Err() != nil || strings.TrimSpace(result.Text) == "" || result.ErrorCode != "" {
		updated.SummaryStatus = SummaryError
		updated.SummaryText = ""
		updated.SummaryErrorCode = result.ErrorCode
		if ctx.Err() != nil || updated.SummaryErrorCode == "" {
			updated.SummaryErrorCode = SummaryErrorFailed
		}
	} else {
		updated.SummaryStatus = SummaryReady
		updated.SummaryText = strings.TrimSpace(result.Text)
		updated.SummaryErrorCode = ""
	}
	if err := finalizeSummary(w.Store, ctx, updated); err != nil {
		return true, err
	}
	return true, nil
}

func finalizeSummary(store Store, parent context.Context, card Card) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), finalizeTimeout)
	defer cancel()
	return store.FinalizeSummary(ctx, card)
}

// finalizeCard writes the terminal status on a fresh context so an expired
// processing timeout cannot leave the card stuck in processing.
func finalizeCard(store Store, parent context.Context, card Card) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(parent), finalizeTimeout)
	defer cancel()
	return store.Finalize(ctx, card)
}

func domainOf(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	return strings.TrimPrefix(parsed.Hostname(), "www.")
}
