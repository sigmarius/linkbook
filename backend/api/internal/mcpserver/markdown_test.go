package mcpserver

import (
	"strings"
	"testing"
)

func TestHTMLToMarkdown(t *testing.T) {
	got := htmlToMarkdown(`<h1>Hello</h1><p>Read <a href="https://example.com">this</a> and <strong>that</strong>.</p>`)
	if !strings.Contains(got, "# Hello") {
		t.Fatalf("markdown = %q, want heading", got)
	}
	if !strings.Contains(got, "[this](https://example.com)") {
		t.Fatalf("markdown = %q, want link", got)
	}
	if !strings.Contains(got, "**that**") {
		t.Fatalf("markdown = %q, want emphasis", got)
	}
}

func TestHTMLToMarkdownFallsBackOnBrokenMarkup(t *testing.T) {
	got := htmlToMarkdown(`<p>Saved text`)
	if !strings.Contains(got, "Saved text") {
		t.Fatalf("fallback text = %q, want Saved text", got)
	}
}

func TestTruncateArticle(t *testing.T) {
	short := "short article"
	if got := truncateArticle(short); got != short {
		t.Fatalf("short text changed: %q", got)
	}

	long := strings.Repeat("a", articleMaxBytes+50)
	got := truncateArticle(long)
	if !strings.HasSuffix(got, articleTruncateNote) {
		t.Fatalf("truncated text missing note: %q", got[len(got)-80:])
	}
	if !strings.HasPrefix(got, strings.Repeat("a", articleMaxBytes)) {
		t.Fatal("truncated text lost the leading article bytes")
	}
}
