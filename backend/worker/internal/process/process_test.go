package process_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"linkbook/worker/internal/process"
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
