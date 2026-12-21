package extract

import (
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/go-shiori/dom"
	distiller "github.com/markusmobius/go-domdistiller"
	"golang.org/x/net/html"
)

// MinTextRunes is the conservative quality bar from ADR 0005 (~300 runes).
const MinTextRunes = 300

// Result is the outcome of extracting article content from already-fetched HTML.
type Result struct {
	OK    bool
	Title string
	HTML  string
	Text  string
}

// FromHTML extracts title and cleaned HTML from a page.
// Success requires a non-empty title and text at least MinTextRunes long.
// Missing images are not an error. Relative image and link URLs are rewritten
// against pageURL so later reading does not depend on the original path layout.
func FromHTML(pageURL, rawHTML string) Result {
	parsed, err := url.Parse(pageURL)
	if err != nil {
		parsed = nil
	}

	opts := &distiller.Options{SkipPagination: true}
	if parsed != nil {
		opts.OriginalURL = parsed
	}

	distilled, err := distiller.ApplyForReader(strings.NewReader(rawHTML), opts)
	if err != nil || distilled == nil || distilled.Node == nil {
		return Result{}
	}

	if parsed != nil {
		absolutizeArticleURLs(distilled.Node, parsed)
	}

	title := strings.TrimSpace(distilled.Title)
	if title == "" {
		title = strings.TrimSpace(distilled.MarkupInfo.Title)
	}
	text := strings.TrimSpace(distilled.Text)
	cleaned := strings.TrimSpace(dom.OuterHTML(distilled.Node))

	ok := title != "" && utf8.RuneCountInString(text) >= MinTextRunes && cleaned != ""
	return Result{
		OK:    ok,
		Title: title,
		HTML:  cleaned,
		Text:  text,
	}
}

func absolutizeArticleURLs(n *html.Node, base *url.URL) {
	if n.Type == html.ElementNode {
		switch n.Data {
		case "img":
			rewriteAttrURL(n, "src", base)
		case "a":
			rewriteAttrURL(n, "href", base)
		}
	}
	for child := n.FirstChild; child != nil; child = child.NextSibling {
		absolutizeArticleURLs(child, base)
	}
}

func rewriteAttrURL(n *html.Node, key string, base *url.URL) {
	for i, attr := range n.Attr {
		if attr.Key != key || attr.Val == "" {
			continue
		}
		ref, err := url.Parse(attr.Val)
		if err != nil {
			continue
		}
		// javascript:, mailto: and similar schemes stay as-is so the reading
		// sanitizer can drop them instead of turning them into page URLs.
		if ref.Scheme != "" && ref.Scheme != "http" && ref.Scheme != "https" {
			continue
		}
		n.Attr[i].Val = base.ResolveReference(ref).String()
	}
}
