package process_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"linkbook/worker/internal/extract"
	"linkbook/worker/internal/process"
	"linkbook/worker/internal/readingtime"
)

type stubFetcher struct {
	html string
	err  error
}

func (f stubFetcher) Fetch(ctx context.Context, pageURL string) (string, error) {
	return f.html, f.err
}

func TestRunOnceReadyWritesTitleAndHTML(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:     "card-1",
		URL:    "https://example.com/articles/read-later",
		Status: process.StatusProcessing,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{html: readFixture(t, "article.html")},
	}

	claimed, err := worker.RunOnce(context.Background())
	if err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if !claimed {
		t.Fatal("expected worker to claim the processing card")
	}

	got, ok := store.Get("card-1")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready", got.Status)
	}
	if strings.TrimSpace(got.Title) == "" {
		t.Fatal("expected non-empty title")
	}
	if strings.TrimSpace(got.HTML) == "" {
		t.Fatal("expected cleaned HTML to be stored")
	}
	if got.URL != "https://example.com/articles/read-later" {
		t.Fatalf("url = %q, want original URL kept", got.URL)
	}
	if got.Domain != "example.com" {
		t.Fatalf("domain = %q, want example.com", got.Domain)
	}

	extracted := extract.FromHTML(got.URL, readFixture(t, "article.html"))
	wantMinutes := readingtime.MinutesFromText(extracted.Text)
	if got.ReadingMinutes != wantMinutes {
		t.Fatalf("reading minutes = %d, want %d from cleaned text", got.ReadingMinutes, wantMinutes)
	}
	if got.ReadingMinutes < 1 {
		t.Fatal("ready card must store at least 1 reading minute")
	}
}

func TestRunOnceErrorOnFetchFailureKeepsURL(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:     "card-2",
		URL:    "https://example.com/missing",
		Status: process.StatusProcessing,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{err: errors.New("network down")},
	}

	claimed, err := worker.RunOnce(context.Background())
	if err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if !claimed {
		t.Fatal("expected worker to claim the processing card")
	}

	got, ok := store.Get("card-2")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusError {
		t.Fatalf("status = %q, want error", got.Status)
	}
	if got.URL != "https://example.com/missing" {
		t.Fatalf("url = %q, want original URL kept", got.URL)
	}
	if got.ReadingMinutes != 0 {
		t.Fatalf("error reading minutes = %d, want 0", got.ReadingMinutes)
	}
}

func TestRunOnceErrorOnWeakExtract(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:     "card-3",
		URL:    "https://example.com/paywall",
		Status: process.StatusProcessing,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{html: readFixture(t, "teaser.html")},
	}

	if _, err := worker.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}

	got, _ := store.Get("card-3")
	if got.Status != process.StatusError {
		t.Fatalf("status = %q, want error", got.Status)
	}
	if got.URL != "https://example.com/paywall" {
		t.Fatalf("url = %q, want original URL kept", got.URL)
	}
	if got.ReadingMinutes != 0 {
		t.Fatalf("error reading minutes = %d, want 0", got.ReadingMinutes)
	}
}

func TestFinalizeTwiceDoesNotBreakReadyCard(t *testing.T) {
	store := process.NewMemoryStore(process.Card{
		ID:     "card-4",
		URL:    "https://example.com/articles/read-later",
		Status: process.StatusProcessing,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{html: readFixture(t, "article.html")},
	}

	if _, err := worker.RunOnce(context.Background()); err != nil {
		t.Fatalf("first RunOnce: %v", err)
	}
	first, _ := store.Get("card-4")
	if first.Status != process.StatusReady {
		t.Fatalf("first status = %q, want ready", first.Status)
	}

	if err := store.Finalize(context.Background(), process.Card{
		ID:     "card-4",
		URL:    first.URL,
		Status: process.StatusError,
		Title:  "",
		HTML:   "",
	}); err != nil {
		t.Fatalf("second Finalize: %v", err)
	}

	got, _ := store.Get("card-4")
	if got.Status != process.StatusReady {
		t.Fatalf("status after second write = %q, want ready", got.Status)
	}
	if got.Title != first.Title {
		t.Fatalf("title changed from %q to %q", first.Title, got.Title)
	}
	if got.HTML != first.HTML {
		t.Fatal("cleaned HTML was overwritten by the second write")
	}
}

type hangFetcher struct{}

func (hangFetcher) Fetch(ctx context.Context, pageURL string) (string, error) {
	<-ctx.Done()
	return "", ctx.Err()
}

// ctxStore fails Finalize on a canceled context, the same way Postgres does.
type ctxStore struct {
	*process.MemoryStore
}

func (s ctxStore) Finalize(ctx context.Context, card process.Card) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	return s.MemoryStore.Finalize(ctx, card)
}

func TestRunOnceFinalizesErrorAfterProcessingTimeout(t *testing.T) {
	store := ctxStore{process.NewMemoryStore(process.Card{
		ID:     "card-timeout",
		URL:    "https://example.com/slow",
		Status: process.StatusProcessing,
	})}
	worker := &process.Worker{
		Store:   store,
		Fetcher: hangFetcher{},
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()

	claimed, err := worker.RunOnce(ctx)
	if err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if !claimed {
		t.Fatal("expected worker to claim the processing card")
	}

	got, ok := store.Get("card-timeout")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusError {
		t.Fatalf("status = %q, want error after processing timeout", got.Status)
	}
	if got.URL != "https://example.com/slow" {
		t.Fatalf("url = %q, want original URL kept", got.URL)
	}
}

func TestReapExpiredMovesProcessingToError(t *testing.T) {
	past := time.Now().UTC().Add(-time.Second)
	future := time.Now().UTC().Add(2 * time.Minute)
	store := process.NewMemoryStore(
		process.Card{
			ID:                   "expired",
			URL:                  "https://example.com/expired",
			Status:               process.StatusProcessing,
			ProcessingDeadlineAt: &past,
		},
		process.Card{
			ID:                   "fresh",
			URL:                  "https://example.com/fresh",
			Status:               process.StatusProcessing,
			ProcessingDeadlineAt: &future,
		},
		process.Card{
			ID:                   "ready",
			URL:                  "https://example.com/ready",
			Status:               process.StatusReady,
			Title:                "Already done",
			ProcessingDeadlineAt: &past,
		},
	)

	n, err := store.ReapExpired(context.Background(), time.Now().UTC())
	if err != nil {
		t.Fatalf("ReapExpired: %v", err)
	}
	if n != 1 {
		t.Fatalf("reaped = %d, want 1", n)
	}

	expired, _ := store.Get("expired")
	if expired.Status != process.StatusError {
		t.Fatalf("expired status = %q, want error", expired.Status)
	}
	if expired.URL != "https://example.com/expired" {
		t.Fatalf("expired url = %q, want original URL kept", expired.URL)
	}

	fresh, _ := store.Get("fresh")
	if fresh.Status != process.StatusProcessing {
		t.Fatalf("fresh status = %q, want processing", fresh.Status)
	}

	ready, _ := store.Get("ready")
	if ready.Status != process.StatusReady {
		t.Fatalf("ready status = %q, want ready", ready.Status)
	}
	if ready.Title != "Already done" {
		t.Fatalf("ready title = %q, want Already done", ready.Title)
	}
}

func TestFinalizeStaleAttemptDoesNotCloseRetriedProcessing(t *testing.T) {
	oldDeadline := time.Now().UTC().Add(-time.Minute)
	newDeadline := time.Now().UTC().Add(2 * time.Minute)
	store := process.NewMemoryStore(process.Card{
		ID:                   "card-retry-stale",
		URL:                  "https://example.com/retry-stale",
		Status:               process.StatusProcessing,
		RetryCount:           1,
		ProcessingDeadlineAt: &newDeadline,
	})

	if err := store.Finalize(context.Background(), process.Card{
		ID:                   "card-retry-stale",
		URL:                  "https://example.com/retry-stale",
		Status:               process.StatusReady,
		Title:                "Stale title",
		HTML:                 "<article>stale</article>",
		Domain:               "example.com",
		RetryCount:           0,
		ProcessingDeadlineAt: &oldDeadline,
	}); err != nil {
		t.Fatalf("stale ready Finalize: %v", err)
	}
	if err := store.Finalize(context.Background(), process.Card{
		ID:                   "card-retry-stale",
		URL:                  "https://example.com/retry-stale",
		Status:               process.StatusError,
		RetryCount:           0,
		ProcessingDeadlineAt: &oldDeadline,
	}); err != nil {
		t.Fatalf("stale error Finalize: %v", err)
	}

	got, ok := store.Get("card-retry-stale")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusProcessing {
		t.Fatalf("status = %q, want processing after stale Finalize", got.Status)
	}
	if got.Title != "" || got.HTML != "" {
		t.Fatalf("stale Finalize wrote extracted fields: title=%q html=%q", got.Title, got.HTML)
	}
}

func TestFinalizeCurrentAttemptAfterRetryWritesReadyAndError(t *testing.T) {
	deadline := time.Now().UTC().Add(2 * time.Minute)
	readyStore := process.NewMemoryStore(process.Card{
		ID:                   "card-retry-ready",
		URL:                  "https://example.com/retry-ready",
		Status:               process.StatusProcessing,
		RetryCount:           1,
		ProcessingDeadlineAt: &deadline,
	})
	if err := readyStore.Finalize(context.Background(), process.Card{
		ID:                   "card-retry-ready",
		URL:                  "https://example.com/retry-ready",
		Status:               process.StatusReady,
		Title:                "Current title",
		HTML:                 "<article>current</article>",
		Domain:               "example.com",
		RetryCount:           1,
		ProcessingDeadlineAt: &deadline,
	}); err != nil {
		t.Fatalf("current ready Finalize: %v", err)
	}
	ready, _ := readyStore.Get("card-retry-ready")
	if ready.Status != process.StatusReady {
		t.Fatalf("ready status = %q, want ready", ready.Status)
	}
	if ready.Title != "Current title" {
		t.Fatalf("ready title = %q, want Current title", ready.Title)
	}

	errorStore := process.NewMemoryStore(process.Card{
		ID:                   "card-retry-error",
		URL:                  "https://example.com/retry-error",
		Status:               process.StatusProcessing,
		RetryCount:           1,
		ProcessingDeadlineAt: &deadline,
	})
	if err := errorStore.Finalize(context.Background(), process.Card{
		ID:                   "card-retry-error",
		URL:                  "https://example.com/retry-error",
		Status:               process.StatusError,
		RetryCount:           1,
		ProcessingDeadlineAt: &deadline,
	}); err != nil {
		t.Fatalf("current error Finalize: %v", err)
	}
	failed, _ := errorStore.Get("card-retry-error")
	if failed.Status != process.StatusError {
		t.Fatalf("error status = %q, want error", failed.Status)
	}
}

func TestReapExpiredDoesNotFailRetriedProcessingOnOldDeadline(t *testing.T) {
	now := time.Now().UTC()
	oldDeadline := now.Add(-time.Minute)
	newDeadline := now.Add(2 * time.Minute)
	store := process.NewMemoryStore(process.Card{
		ID:                   "card-retry-reap",
		URL:                  "https://example.com/retry-reap",
		Status:               process.StatusProcessing,
		RetryCount:           1,
		ProcessingDeadlineAt: &newDeadline,
	})

	n, err := store.ReapExpired(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpired: %v", err)
	}
	if n != 0 {
		t.Fatalf("reaped = %d, want 0 while new deadline is alive; old deadline was %s", n, oldDeadline)
	}

	got, _ := store.Get("card-retry-reap")
	if got.Status != process.StatusProcessing {
		t.Fatalf("status = %q, want processing after old-cycle reap window", got.Status)
	}

	expiredNow := newDeadline.Add(time.Second)
	n, err = store.ReapExpired(context.Background(), expiredNow)
	if err != nil {
		t.Fatalf("ReapExpired after new deadline: %v", err)
	}
	if n != 1 {
		t.Fatalf("reaped = %d, want 1 after new deadline", n)
	}
	got, _ = store.Get("card-retry-reap")
	if got.Status != process.StatusError {
		t.Fatalf("status = %q, want error after new deadline", got.Status)
	}
}

func TestRunOnceRetryReadyRecalculatesReadingMinutes(t *testing.T) {
	deadline := time.Now().UTC().Add(2 * time.Minute)
	store := process.NewMemoryStore(process.Card{
		ID:                   "card-retry-minutes",
		URL:                  "https://example.com/articles/retry-minutes",
		Status:               process.StatusProcessing,
		RetryCount:           1,
		ProcessingDeadlineAt: &deadline,
		ReadingMinutes:       9,
	})
	worker := &process.Worker{
		Store:   store,
		Fetcher: stubFetcher{html: readFixture(t, "article-no-images.html")},
	}

	if _, err := worker.RunOnce(context.Background()); err != nil {
		t.Fatalf("RunOnce: %v", err)
	}

	got, ok := store.Get("card-retry-minutes")
	if !ok {
		t.Fatal("card disappeared")
	}
	if got.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready", got.Status)
	}

	extracted := extract.FromHTML(got.URL, readFixture(t, "article-no-images.html"))
	wantMinutes := readingtime.MinutesFromText(extracted.Text)
	if got.ReadingMinutes != wantMinutes {
		t.Fatalf("reading minutes = %d, want recalculated %d", got.ReadingMinutes, wantMinutes)
	}
	if got.ReadingMinutes == 9 {
		t.Fatal("retry ready kept the previous reading minutes")
	}
}

func TestRunOnceEmptyQueue(t *testing.T) {
	store := process.NewMemoryStore()
	worker := &process.Worker{Store: store, Fetcher: stubFetcher{}}

	claimed, err := worker.RunOnce(context.Background())
	if err != nil {
		t.Fatalf("RunOnce: %v", err)
	}
	if claimed {
		t.Fatal("empty queue must not claim a card")
	}
}

func readFixture(t *testing.T, name string) string {
	t.Helper()

	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller failed")
	}
	path := filepath.Join(filepath.Dir(file), "..", "..", "testdata", name)
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read fixture %s: %v", name, err)
	}
	return string(raw)
}
