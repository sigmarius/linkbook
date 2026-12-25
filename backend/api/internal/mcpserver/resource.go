package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"unicode/utf8"

	"linkbook/api/internal/link"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	articleMaxBytes     = 32 * 1024
	articleTruncateNote = "\n\n[Article truncated: the saved text is longer than 32768 bytes.]"
)

func articleResource(links *link.Service, userID string) mcp.ResourceHandler {
	return func(_ context.Context, req *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		id, err := articleIDFromURI(req.Params.URI)
		if err != nil {
			return nil, err
		}

		item, err := links.Get(userID, id)
		if err != nil {
			if errors.Is(err, link.ErrNotFound) {
				return nil, fmt.Errorf("link not found: check the id with list_links")
			}
			return nil, fmt.Errorf("could not read the article")
		}
		if item.Status != link.StatusReady {
			return nil, fmt.Errorf("article is not processed yet: status is %s", item.Status)
		}

		text := truncateArticle(articleMarkdown(item.Title, item.ContentHTML))
		return &mcp.ReadResourceResult{
			Contents: []*mcp.ResourceContents{{
				URI:      req.Params.URI,
				MIMEType: "text/markdown",
				Text:     text,
			}},
		}, nil
	}
}

func articleIDFromURI(rawURI string) (string, error) {
	parsed, err := url.Parse(rawURI)
	if err != nil {
		return "", fmt.Errorf("article uri is invalid: use linkbook://links/{id}")
	}
	if parsed.Scheme != "linkbook" || parsed.Host != "links" {
		return "", fmt.Errorf("article uri is invalid: use linkbook://links/{id}")
	}
	id := strings.TrimPrefix(parsed.Path, "/")
	if id == "" || strings.Contains(id, "/") {
		return "", fmt.Errorf("article uri is invalid: use linkbook://links/{id}")
	}
	return id, nil
}

func articleMarkdown(title, rawHTML string) string {
	body := htmlToMarkdown(rawHTML)
	title = strings.TrimSpace(title)
	if title == "" {
		return body
	}
	if body == "" {
		return "# " + title
	}
	return "# " + title + "\n\n" + body
}

func truncateArticle(text string) string {
	if len(text) <= articleMaxBytes {
		return text
	}
	cut := articleMaxBytes
	for cut > 0 && !utf8.RuneStart(text[cut]) {
		cut--
	}
	return text[:cut] + articleTruncateNote
}
