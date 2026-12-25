// Package mcpserver exposes Linkbook tools over MCP Streamable HTTP.
package mcpserver

import (
	"net/http"
	"strings"

	"linkbook/api/internal/link"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	serverName    = "linkbook"
	serverVersion = "v1.0.0"
)

// NewHandler serves MCP on the caller mux path for one library owner.
// userID is the temporary development owner from MCP_DEV_USER_EMAIL; replace with token auth later.
func NewHandler(links *link.Service, userID string) http.Handler {
	server := mcp.NewServer(&mcp.Implementation{Name: serverName, Version: serverVersion}, nil)
	registerTools(server, links, userID)
	registerResources(server, links, userID)

	inner := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server {
		return server
	}, &mcp.StreamableHTTPOptions{
		Stateless:    true,
		JSONResponse: true,
	})
	return rejectBrowserOrigin(inner)
}

func registerTools(server *mcp.Server, links *link.Service, userID string) {
	closedWorld := false
	notDestructive := false
	destructive := true

	mcp.AddTool(server, &mcp.Tool{
		Name:        "save_link",
		Description: "Save a URL to the user's Linkbook library. Call this when the user wants to keep an article for later reading.",
		Annotations: &mcp.ToolAnnotations{
			DestructiveHint: &notDestructive,
			OpenWorldHint:   &closedWorld,
		},
	}, saveLinkTool(links, userID))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_links",
		Description: "List the user's saved links with processing status. Call this to browse the library or find cards that are ready, failed, or still processing.",
		Annotations: &mcp.ToolAnnotations{
			ReadOnlyHint: true,
		},
	}, listLinksTool(links, userID))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_link",
		Description: "Get one saved link card by id, including processing status and generation. Call this before retry_link or when the user asks about a specific card.",
		Annotations: &mcp.ToolAnnotations{
			ReadOnlyHint: true,
		},
	}, getLinkTool(links, userID))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "retry_link",
		Description: "Restart processing for a failed saved link. Call this after get_link shows status error, and pass the generation from that card.",
		Annotations: &mcp.ToolAnnotations{
			DestructiveHint: &notDestructive,
			OpenWorldHint:   &closedWorld,
		},
	}, retryLinkTool(links, userID))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_link",
		Description: "Delete a saved link from the user's library. Call this only when the user wants the card removed.",
		Annotations: &mcp.ToolAnnotations{
			DestructiveHint: &destructive,
			OpenWorldHint:   &closedWorld,
		},
	}, deleteLinkTool(links, userID))
}

func registerResources(server *mcp.Server, links *link.Service, userID string) {
	server.AddResourceTemplate(&mcp.ResourceTemplate{
		Name:        "article",
		Title:       "Saved article",
		Description: "Markdown text of a saved Linkbook article. Read this after list_links or get_link when the card status is ready.",
		URITemplate: articleURITemplate,
		MIMEType:    "text/markdown",
	}, articleResource(links, userID))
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
