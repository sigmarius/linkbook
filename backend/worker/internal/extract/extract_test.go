package extract_test

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unicode/utf8"

	"linkbook/worker/internal/extract"
)

func TestFromHTMLReadyOnArticleFixture(t *testing.T) {
	html := readFixture(t, "article.html")
	got := extract.FromHTML("https://example.com/articles/read-later", html)

	if !got.OK {
		t.Fatalf("expected ready extract, got error result: title=%q text_runes=%d", got.Title, utf8.RuneCountInString(got.Text))
	}
	if strings.TrimSpace(got.Title) == "" {
		t.Fatal("expected non-empty title")
	}
	if utf8.RuneCountInString(got.Text) < extract.MinTextRunes {
		t.Fatalf("text runes = %d, want >= %d", utf8.RuneCountInString(got.Text), extract.MinTextRunes)
	}
	if strings.TrimSpace(got.HTML) == "" {
		t.Fatal("expected cleaned HTML to be saved")
	}
}

func TestFromHTMLReadyWithoutImages(t *testing.T) {
	html := readFixture(t, "article-no-images.html")
	got := extract.FromHTML("https://example.com/articles/no-images", html)

	if !got.OK {
		t.Fatalf("missing images must not fail extract: title=%q text_runes=%d", got.Title, utf8.RuneCountInString(got.Text))
	}
	if strings.TrimSpace(got.Title) == "" {
		t.Fatal("expected non-empty title")
	}
}

func TestFromHTMLErrorOnWeakExtract(t *testing.T) {
	html := readFixture(t, "teaser.html")
	got := extract.FromHTML("https://example.com/paywall", html)

	if got.OK {
		t.Fatalf("weak extract must be error, got title=%q text_runes=%d", got.Title, utf8.RuneCountInString(got.Text))
	}
}

func TestFromHTMLResolvesRelativeImageURLs(t *testing.T) {
	html := readFixture(t, "article-relative-image.html")
	got := extract.FromHTML("https://cdn.example.com/posts/story", html)

	if !got.OK {
		t.Fatalf("expected ready extract, got error result: title=%q text_runes=%d", got.Title, utf8.RuneCountInString(got.Text))
	}
	if !strings.Contains(got.HTML, "https://cdn.example.com/img/cover.jpg") {
		t.Fatalf("cleaned HTML must rewrite relative image URL, got: %s", got.HTML)
	}
}

func TestFromHTMLResolvesRelativeLinkURLs(t *testing.T) {
	html := readFixture(t, "article-relative-links.html")
	got := extract.FromHTML("https://news.example.com/articles/story", html)

	if !got.OK {
		t.Fatalf("expected ready extract, got error result: title=%q text_runes=%d", got.Title, utf8.RuneCountInString(got.Text))
	}
	if !strings.Contains(got.HTML, `href="https://news.example.com/articles/next.html"`) {
		t.Fatalf("cleaned HTML must rewrite same-folder article link, got: %s", got.HTML)
	}
	if !strings.Contains(got.HTML, `href="https://news.example.com/posts/abs"`) {
		t.Fatalf("cleaned HTML must rewrite root-relative article link, got: %s", got.HTML)
	}
	if !strings.Contains(got.HTML, `href="https://example.com/full"`) {
		t.Fatalf("cleaned HTML must keep absolute article link, got: %s", got.HTML)
	}
	if strings.Contains(got.HTML, `href="next.html"`) || strings.Contains(got.HTML, `href="/posts/abs"`) {
		t.Fatalf("cleaned HTML must not keep relative article links, got: %s", got.HTML)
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
