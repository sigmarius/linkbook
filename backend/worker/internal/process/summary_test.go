package process_test

import (
	"context"
	"testing"
	"time"

	"linkbook/worker/internal/process"
)

func TestRunOnceAfterRetryMarksSummaryPending(t *testing.T) {
	deadline := time.Now().UTC().Add(2 * time.Minute)
	oldSummaryDeadline := time.Now().UTC().Add(90 * time.Second)
	store := process.NewMemoryStore(process.Card{
		ID:                   "card-retry-summary",
		URL:                  "https://example.com/articles/read-later",
		Status:               process.StatusProcessing,
		RetryCount:           1,
		ProcessingDeadlineAt: &deadline,
		SummaryStatus:        process.SummaryNone,
		SummaryDeadlineAt:    nil,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{html: readFixture(t, "article.html")},
	}

	if err := store.FinalizeSummary(context.Background(), process.Card{
		ID:                "card-retry-summary",
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Old paragraph from the previous cycle.",
		SummaryDeadlineAt: &oldSummaryDeadline,
	}); err != nil {
		t.Fatalf("stale FinalizeSummary during retry: %v", err)
	}
	duringRetry, _ := store.Get("card-retry-summary")
	if duringRetry.Status != process.StatusProcessing {
		t.Fatalf("status = %q, want processing after stale summary write", duringRetry.Status)
	}
	if duringRetry.SummaryStatus == process.SummaryReady || duringRetry.SummaryText != "" {
		t.Fatalf("stale summary write closed retried processing: %+v", duringRetry)
	}

	if _, err := worker.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}

	got, ok := store.Get("card-retry-summary")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready", got.Status)
	}
	if got.SummaryStatus != process.SummaryPending {
		t.Fatalf("summary status = %q, want pending after successful retry extract", got.SummaryStatus)
	}
	if got.SummaryText != "" {
		t.Fatalf("summary text = %q, want empty while pending", got.SummaryText)
	}
	if got.SummaryDeadlineAt == nil {
		t.Fatal("expected new summary deadline after retry extract")
	}

	if err := store.FinalizeSummary(context.Background(), process.Card{
		ID:                "card-retry-summary",
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Old paragraph must not return to the new text.",
		SummaryDeadlineAt: &oldSummaryDeadline,
	}); err != nil {
		t.Fatalf("stale FinalizeSummary after new pending: %v", err)
	}
	afterStale, _ := store.Get("card-retry-summary")
	if afterStale.SummaryStatus != process.SummaryPending {
		t.Fatalf("summary status = %q, want pending after stale write", afterStale.SummaryStatus)
	}
	if afterStale.SummaryText != "" {
		t.Fatalf("stale write stored summary text %q", afterStale.SummaryText)
	}
}

func TestRunOnceReadyMarksSummaryPending(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:            "card-summary-pending",
		URL:           "https://example.com/articles/read-later",
		Status:        process.StatusProcessing,
		SummaryStatus: process.SummaryNone,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{html: readFixture(t, "article.html")},
	}

	if _, err := worker.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}

	got, ok := store.Get("card-summary-pending")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready", got.Status)
	}
	if got.SummaryStatus != process.SummaryPending {
		t.Fatalf("summary status = %q, want pending after successful extract", got.SummaryStatus)
	}
}

func TestRunCyclePrefersExtractOverPendingSummary(t *testing.T) {
	store := process.NewMemoryStore(
		process.Card{
			ID:            "extract-first",
			URL:           "https://example.com/articles/read-later",
			Status:        process.StatusProcessing,
			SummaryStatus: process.SummaryNone,
		},
		process.Card{
			ID:            "summary-wait",
			URL:           "https://example.com/ready-pending",
			Status:        process.StatusReady,
			Title:         "Ready article",
			HTML:          "<p>Saved html</p>",
			SummaryStatus: process.SummaryPending,
		},
	)
	generated := 0
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{html: readFixture(t, "article.html")},
		GenerateSummary: func(ctx context.Context, card process.Card) process.SummaryResult {
			generated++
			return process.SummaryResult{Text: "should not run yet"}
		},
	}

	claimed, err := worker.RunCycle(context.Background())
	if err != nil {
		t.Fatalf("RunCycle: %v", err)
	}
	if !claimed {
		t.Fatal("expected extract claim")
	}
	if generated != 0 {
		t.Fatalf("generated = %d, want 0 while extract queue is not empty", generated)
	}

	extract, _ := store.Get("extract-first")
	if extract.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready", extract.Status)
	}
	waiting, _ := store.Get("summary-wait")
	if waiting.SummaryStatus != process.SummaryPending {
		t.Fatalf("waiting summary status = %q, want pending", waiting.SummaryStatus)
	}
}

func TestRunCycleClaimsPendingSummaryWhenExtractQueueEmpty(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:            "summary-only",
		URL:           "https://example.com/ready-pending",
		Status:        process.StatusReady,
		Title:         "Ready article",
		HTML:          "<p>Saved html</p>",
		SummaryStatus: process.SummaryPending,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{},
		GenerateSummary: func(ctx context.Context, card process.Card) process.SummaryResult {
			if card.HTML != "<p>Saved html</p>" {
				t.Fatalf("html = %q, want stored html", card.HTML)
			}
			return process.SummaryResult{Text: "Short paragraph about the article."}
		},
	}

	claimed, err := worker.RunCycle(context.Background())
	if err != nil {
		t.Fatalf("RunCycle: %v", err)
	}
	if !claimed {
		t.Fatal("expected pending summary claim")
	}

	got, _ := store.Get("summary-only")
	if got.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready", got.Status)
	}
	if got.SummaryStatus != process.SummaryReady {
		t.Fatalf("summary status = %q, want ready", got.SummaryStatus)
	}
	if got.SummaryText != "Short paragraph about the article." {
		t.Fatalf("summary text = %q", got.SummaryText)
	}
}

func TestRunCycleDoesNotClaimOldReadyWithSummaryNone(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:            "old-ready",
		URL:           "https://example.com/old-ready",
		Status:        process.StatusReady,
		Title:         "Old article",
		HTML:          "<p>Old html</p>",
		SummaryStatus: process.SummaryNone,
	})
	generated := 0
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{},
		GenerateSummary: func(ctx context.Context, card process.Card) process.SummaryResult {
			generated++
			return process.SummaryResult{Text: "must not generate"}
		},
	}

	claimed, err := worker.RunCycle(context.Background())
	if err != nil {
		t.Fatalf("RunCycle: %v", err)
	}
	if claimed {
		t.Fatal("old ready card with summary none must not be claimed")
	}
	if generated != 0 {
		t.Fatalf("generated = %d, want 0", generated)
	}

	got, _ := store.Get("old-ready")
	if got.SummaryStatus != process.SummaryNone {
		t.Fatalf("summary status = %q, want none", got.SummaryStatus)
	}
}

func TestRunSummaryWritesMachineErrorCode(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:            "summary-error",
		URL:           "https://example.com/ready-pending",
		Status:        process.StatusReady,
		Title:         "Ready article",
		HTML:          "<p>Saved html</p>",
		SummaryStatus: process.SummaryPending,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{},
		GenerateSummary: func(ctx context.Context, card process.Card) process.SummaryResult {
			return process.SummaryResult{ErrorCode: process.SummaryErrorFailed}
		},
	}

	if _, err := worker.RunSummaryOnce(context.Background()); err != nil {
		t.Fatalf("RunSummaryOnce: %v", err)
	}

	got, _ := store.Get("summary-error")
	if got.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready after summary error", got.Status)
	}
	if got.SummaryStatus != process.SummaryError {
		t.Fatalf("summary status = %q, want error", got.SummaryStatus)
	}
	if got.SummaryErrorCode != process.SummaryErrorFailed {
		t.Fatalf("summary error code = %q, want %q", got.SummaryErrorCode, process.SummaryErrorFailed)
	}
	if got.SummaryText != "" {
		t.Fatalf("summary text = %q, want empty on error", got.SummaryText)
	}
	if got.HTML != "<p>Saved html</p>" {
		t.Fatal("summary error must keep article html")
	}
}

type hangSummary struct{}

func (hangSummary) Generate(ctx context.Context, card process.Card) process.SummaryResult {
	<-ctx.Done()
	return process.SummaryResult{Text: "late success must not be stored"}
}

func TestRunSummaryFinalizesErrorAfterSummaryTimeout(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:            "summary-timeout",
		URL:           "https://example.com/slow-summary",
		Status:        process.StatusReady,
		Title:         "Ready article",
		HTML:          "<p>Saved html</p>",
		SummaryStatus: process.SummaryPending,
	})
	hang := hangSummary{}
	worker := &process.Worker{
		Store:           store,
		Fetcher:         stubFetcher{},
		GenerateSummary: hang.Generate,
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()

	claimed, err := worker.RunSummaryOnce(ctx)
	if err != nil {
		t.Fatalf("RunSummaryOnce: %v", err)
	}
	if !claimed {
		t.Fatal("expected worker to claim the pending summary")
	}

	got, ok := store.Get("summary-timeout")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready after summary timeout", got.Status)
	}
	if got.HTML != "<p>Saved html</p>" {
		t.Fatal("summary timeout must keep article html")
	}
	if got.SummaryStatus != process.SummaryError {
		t.Fatalf("summary status = %q, want error after summary timeout", got.SummaryStatus)
	}
	if got.SummaryErrorCode != process.SummaryErrorFailed {
		t.Fatalf("summary error code = %q, want %q", got.SummaryErrorCode, process.SummaryErrorFailed)
	}
	if got.SummaryText != "" {
		t.Fatalf("summary text = %q, want empty after timeout", got.SummaryText)
	}
}

func TestFinalizeSummaryStaleWriteDoesNotMakeReady(t *testing.T) {
	past := time.Now().UTC().Add(-time.Second)
	store := process.NewMemoryStore(process.Card{
		ID:                "summary-stale",
		URL:               "https://example.com/stale-summary",
		Status:            process.StatusReady,
		Title:             "Ready article",
		HTML:              "<p>Saved html</p>",
		SummaryStatus:     process.SummaryPending,
		SummaryDeadlineAt: &past,
	})

	if err := store.FinalizeSummary(context.Background(), process.Card{
		ID:                "summary-stale",
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Late paragraph.",
		SummaryDeadlineAt: &past,
	}); err != nil {
		t.Fatalf("stale FinalizeSummary: %v", err)
	}

	got, _ := store.Get("summary-stale")
	if got.SummaryStatus == process.SummaryReady {
		t.Fatal("late write of an expired summary attempt must not make summary ready")
	}
	if got.SummaryText != "" {
		t.Fatalf("late write stored summary text %q", got.SummaryText)
	}
	if got.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready", got.Status)
	}

	n, err := store.ReapExpiredSummaries(context.Background(), time.Now().UTC())
	if err != nil {
		t.Fatalf("ReapExpiredSummaries: %v", err)
	}
	if n != 1 {
		t.Fatalf("reaped summaries = %d, want 1", n)
	}

	if err := store.FinalizeSummary(context.Background(), process.Card{
		ID:                "summary-stale",
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Late paragraph after reaper.",
		SummaryDeadlineAt: &past,
	}); err != nil {
		t.Fatalf("late FinalizeSummary after reaper: %v", err)
	}

	got, _ = store.Get("summary-stale")
	if got.SummaryStatus != process.SummaryError {
		t.Fatalf("summary status = %q, want error after reaper and late write", got.SummaryStatus)
	}
	if got.SummaryText != "" {
		t.Fatalf("late write overwrote error with text %q", got.SummaryText)
	}
	if got.HTML != "<p>Saved html</p>" {
		t.Fatal("late summary write must keep article html")
	}
}

func TestReapExpiredSummariesFailsPendingWithoutTouchingExtraction(t *testing.T) {
	now := time.Now().UTC()
	past := now.Add(-time.Second)
	future := now.Add(2 * time.Minute)
	store := process.NewMemoryStore(
		process.Card{
			ID:                   "summary-expired",
			URL:                  "https://example.com/summary-expired",
			Status:               process.StatusReady,
			Title:                "Ready article",
			HTML:                 "<p>Saved html</p>",
			SummaryStatus:        process.SummaryPending,
			SummaryDeadlineAt:    &past,
			ProcessingDeadlineAt: &past,
		},
		process.Card{
			ID:                "summary-fresh",
			URL:               "https://example.com/summary-fresh",
			Status:            process.StatusReady,
			Title:             "Fresh article",
			HTML:              "<p>Fresh html</p>",
			SummaryStatus:     process.SummaryPending,
			SummaryDeadlineAt: &future,
		},
		process.Card{
			ID:                "summary-ready",
			URL:               "https://example.com/summary-ready",
			Status:            process.StatusReady,
			Title:             "Done article",
			HTML:              "<p>Done html</p>",
			SummaryStatus:     process.SummaryReady,
			SummaryText:       "Already generated.",
			SummaryDeadlineAt: &past,
		},
	)

	n, err := store.ReapExpiredSummaries(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpiredSummaries: %v", err)
	}
	if n != 1 {
		t.Fatalf("reaped summaries = %d, want 1", n)
	}

	expired, _ := store.Get("summary-expired")
	if expired.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready after summary reaper", expired.Status)
	}
	if expired.HTML != "<p>Saved html</p>" {
		t.Fatal("summary reaper must keep article html")
	}
	if expired.SummaryStatus != process.SummaryError {
		t.Fatalf("summary status = %q, want error", expired.SummaryStatus)
	}
	if expired.SummaryErrorCode != process.SummaryErrorFailed {
		t.Fatalf("summary error code = %q, want %q", expired.SummaryErrorCode, process.SummaryErrorFailed)
	}

	fresh, _ := store.Get("summary-fresh")
	if fresh.SummaryStatus != process.SummaryPending {
		t.Fatalf("fresh summary status = %q, want pending", fresh.SummaryStatus)
	}

	ready, _ := store.Get("summary-ready")
	if ready.SummaryStatus != process.SummaryReady {
		t.Fatalf("ready summary status = %q, want ready", ready.SummaryStatus)
	}
	if ready.SummaryText != "Already generated." {
		t.Fatalf("ready summary text = %q", ready.SummaryText)
	}

	extractReaped, err := store.ReapExpired(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpired: %v", err)
	}
	if extractReaped != 0 {
		t.Fatalf("extract reaper touched %d ready cards, want 0", extractReaped)
	}
	expired, _ = store.Get("summary-expired")
	if expired.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready after extract reaper", expired.Status)
	}
}
