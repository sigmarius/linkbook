package mcpserver_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/link"
	"linkbook/api/internal/mcpserver"
	"linkbook/api/internal/testutil"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

func TestMCPSaveLink(t *testing.T) {
	gdb := testutil.OpenDB(t)
	users := user.NewService(user.NewRepository(gdb))
	links := link.NewService(link.NewRepository(gdb))
	api := httpapi.NewRouter(gdb, "", "")

	t.Run("tools_list", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-list@example.com")
		handler := mcpserver.NewHandler(links, owner.ID)

		rec := postMCP(t, handler, `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}`, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got mcpResponse
		decodeJSON(t, rec.Body, &got)
		if got.Error != nil {
			t.Fatalf("unexpected error: %+v", got.Error)
		}
		if len(got.Result.Tools) != 1 {
			t.Fatalf("tools len = %d, want 1", len(got.Result.Tools))
		}
		if got.Result.Tools[0].Name != "save_link" {
			t.Fatalf("tool name = %q, want save_link", got.Result.Tools[0].Name)
		}
	})

	t.Run("save_link", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-save@example.com")
		handler := mcpserver.NewHandler(links, owner.ID)

		rec := postMCP(t, handler, `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"save_link","arguments":{"url":"https://example.com/mcp-article"}}}`, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got mcpResponse
		decodeJSON(t, rec.Body, &got)
		if got.Error != nil {
			t.Fatalf("unexpected error: %+v", got.Error)
		}
		if got.Result.IsError {
			t.Fatalf("unexpected tool error: %s", rec.Body.String())
		}
		if got.Result.StructuredContent.ID == "" {
			t.Fatal("expected card id")
		}
		if got.Result.StructuredContent.URL != "https://example.com/mcp-article" {
			t.Fatalf("url = %q, want https://example.com/mcp-article", got.Result.StructuredContent.URL)
		}
		if got.Result.StructuredContent.Status != "processing" {
			t.Fatalf("status = %q, want processing", got.Result.StructuredContent.Status)
		}

		stored, err := links.Get(owner.ID, got.Result.StructuredContent.ID)
		if err != nil {
			t.Fatalf("load saved card: %v", err)
		}
		if stored.UserID != owner.ID {
			t.Fatalf("owner = %q, want %q", stored.UserID, owner.ID)
		}
	})

	t.Run("invalid_url_is_tool_error", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-invalid@example.com")
		handler := mcpserver.NewHandler(links, owner.ID)

		rec := postMCP(t, handler, `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"save_link","arguments":{"url":"not a url"}}}`, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got mcpResponse
		decodeJSON(t, rec.Body, &got)
		if got.Error != nil {
			t.Fatalf("invalid url must be a tool error, got protocol error: %+v", got.Error)
		}
		if !got.Result.IsError {
			t.Fatalf("expected isError, body = %s", rec.Body.String())
		}
		if !strings.Contains(toolText(got.Result.Content), "url is invalid") {
			t.Fatalf("tool error text = %q, want url is invalid", toolText(got.Result.Content))
		}
	})

	t.Run("origin_forbidden", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-origin@example.com")
		handler := mcpserver.NewHandler(links, owner.ID)

		rec := postMCP(t, handler, `{"jsonrpc":"2.0","id":4,"method":"tools/list","params":{}}`, "http://localhost:3000")
		if rec.Code != http.StatusForbidden {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})
}

type mcpResponse struct {
	Error  *mcpError `json:"error"`
	Result struct {
		Tools []struct {
			Name string `json:"name"`
		} `json:"tools"`
		IsError           bool `json:"isError"`
		StructuredContent struct {
			ID     string `json:"id"`
			URL    string `json:"url"`
			Status string `json:"status"`
		} `json:"structuredContent"`
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	} `json:"result"`
}

type mcpError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func resetMCPFixtures(t *testing.T, gdb *gorm.DB) {
	t.Helper()
	testutil.TruncateLinks(t, gdb)
	testutil.TruncateUsers(t, gdb)
}

func registerMCPUser(t *testing.T, api http.Handler, users *user.Service, email string) *user.User {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, "/api/users/register", bytes.NewBufferString(`{"email":"`+email+`","password":"password1"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	api.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("register status = %d, body = %s", rec.Code, rec.Body.String())
	}

	owner, err := users.ByEmail(email)
	if err != nil {
		t.Fatalf("load registered user: %v", err)
	}
	return owner
}

func postMCP(t *testing.T, handler http.Handler, body, origin string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func decodeJSON(t *testing.T, body io.Reader, dest any) {
	t.Helper()
	if err := json.NewDecoder(body).Decode(dest); err != nil {
		t.Fatalf("decode json: %v", err)
	}
}

func toolText(content []struct {
	Type string `json:"type"`
	Text string `json:"text"`
}) string {
	parts := make([]string, 0, len(content))
	for _, item := range content {
		if item.Text != "" {
			parts = append(parts, item.Text)
		}
	}
	return strings.Join(parts, "\n")
}
