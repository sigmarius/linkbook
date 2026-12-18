package process

import (
	"context"
	"net/url"
	"strings"

	"linkbook/worker/internal/extract"
)

const (
	StatusProcessing = "processing"
	StatusReady      = "ready"
	StatusError      = "error"
)

// Card is a saved link claimed by the worker.
type Card struct {
	ID     string
	URL    string
	Status string
	Title  string
	HTML   string
	Domain string
}

// Store claims processing cards and writes the terminal status.
type Store interface {
	Claim(ctx context.Context) (*Card, error)
	Finalize(ctx context.Context, card Card) error
}

// Fetcher downloads page HTML. Tests substitute fixtures; production uses HTTP.
type Fetcher interface {
	Fetch(ctx context.Context, pageURL string) (string, error)
}

// Worker processes one claimed card at a time.
type Worker struct {
	Store   Store
	Fetcher Fetcher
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
		if err := w.Store.Finalize(ctx, updated); err != nil {
			return true, err
		}
		return true, nil
	}

	extracted := extract.FromHTML(card.URL, html)
	if !extracted.OK {
		updated.Status = StatusError
		updated.Title = ""
		updated.HTML = ""
		if err := w.Store.Finalize(ctx, updated); err != nil {
			return true, err
		}
		return true, nil
	}

	updated.Status = StatusReady
	updated.Title = extracted.Title
	updated.HTML = extracted.HTML
	if err := w.Store.Finalize(ctx, updated); err != nil {
		return true, err
	}
	return true, nil
}

func domainOf(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	return strings.TrimPrefix(parsed.Hostname(), "www.")
}
