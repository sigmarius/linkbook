// Package mcpserver exposes Linkbook tools over MCP Streamable HTTP.
package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"linkbook/api/internal/link"
	"linkbook/api/internal/urlnormalize"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	serverName    = "linkbook"
	serverVersion = "v1.0.0"
)

type saveLinkInput struct {
	URL string `json:"url" jsonschema:"HTTP or HTTPS URL to save in the library"`
}

type saveLinkOutput struct {
	ID     string `json:"id" jsonschema:"saved card id"`
	URL    string `json:"url" jsonschema:"normalized URL without tracking query params"`
	Status string `json:"status" jsonschema:"card status: processing, ready, or error"`
}

// NewHandler serves MCP on the caller mux path for one library owner.
// userID is the temporary development owner from MCP_DEV_USER_EMAIL; replace with token auth later.
func NewHandler(links *link.Service, userID string) http.Handler {
	server := mcp.NewServer(&mcp.Implementation{Name: serverName, Version: serverVersion}, nil)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "save_link",
		Description: "Save a URL to the user's Linkbook library. Use this to keep an article for later reading. Returns the card id, normalized url, and status. If the URL is invalid, the result is a tool error so the URL can be corrected. A duplicate normalized URL is also a tool error and includes the existing card id.",
	}, saveLinkTool(links, userID))

	inner := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server {
		return server
	}, &mcp.StreamableHTTPOptions{
		Stateless:    true,
		JSONResponse: true,
	})
	return rejectBrowserOrigin(inner)
}

func saveLinkTool(links *link.Service, userID string) mcp.ToolHandlerFor[saveLinkInput, saveLinkOutput] {
	return func(_ context.Context, _ *mcp.CallToolRequest, in saveLinkInput) (*mcp.CallToolResult, saveLinkOutput, error) {
		created, err := links.Create(userID, in.URL)
		if err != nil {
			return nil, saveLinkOutput{}, toolSaveError(err)
		}
		normalized := created.NormalizedURL
		if next, normErr := urlnormalize.NormalizeURL(created.URL); normErr == nil {
			normalized = next
		}
		return nil, saveLinkOutput{
			ID:     created.ID,
			URL:    normalized,
			Status: created.Status,
		}, nil
	}
}

func toolSaveError(err error) error {
	switch {
	case errors.Is(err, link.ErrInvalidURL):
		return errors.New("url is invalid: send an http or https URL")
	case errors.Is(err, link.ErrAlreadySaved):
		existingID := ""
		var already *link.AlreadySavedError
		if errors.As(err, &already) {
			existingID = already.ExistingID
		}
		if existingID == "" {
			return errors.New("link is already saved")
		}
		return fmt.Errorf("link is already saved: existing card id %s", existingID)
	default:
		return errors.New("could not save the link")
	}
}

// rejectBrowserOrigin blocks requests that carry Origin.
// Browser pages send Origin; curl and MCP clients used for this temporary endpoint do not.
func rejectBrowserOrigin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.TrimSpace(r.Header.Get("Origin")) != "" {
			http.Error(w, "origin is not allowed", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}
