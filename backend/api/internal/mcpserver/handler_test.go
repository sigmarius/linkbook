package mcpserver_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/link"
	"linkbook/api/internal/mcpserver"
	"linkbook/api/internal/mcptoken"
	"linkbook/api/internal/testutil"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

func TestMCPToolsAndResource(t *testing.T) {
	gdb := testutil.OpenDB(t)
	users := user.NewService(user.NewRepository(gdb))
	links := link.NewService(link.NewRepository(gdb))
	api := httpapi.NewRouter(gdb, "", "test-jwt-secret-for-mcp")

	t.Run("tools_list", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-list@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		rec := postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}`, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got toolsListResponse
		decodeJSON(t, rec.Body, &got)
		if got.Error != nil {
			t.Fatalf("unexpected error: %+v", got.Error)
		}
		want := map[string]toolAnnotations{
			"save_link":   {DestructiveHint: boolPtr(false), OpenWorldHint: boolPtr(false)},
			"list_links":  {ReadOnlyHint: true},
			"get_link":    {ReadOnlyHint: true},
			"retry_link":  {DestructiveHint: boolPtr(false), OpenWorldHint: boolPtr(false)},
			"delete_link": {DestructiveHint: boolPtr(true), OpenWorldHint: boolPtr(false)},
		}
		if len(got.Result.Tools) != len(want) {
			t.Fatalf("tools len = %d, want %d, body = %s", len(got.Result.Tools), len(want), rec.Body.String())
		}
		for _, tool := range got.Result.Tools {
			ann, ok := want[tool.Name]
			if !ok {
				t.Fatalf("unexpected tool %q", tool.Name)
			}
			if strings.TrimSpace(tool.Description) == "" {
				t.Fatalf("%s missing description", tool.Name)
			}
			if tool.OutputSchema == nil {
				t.Fatalf("%s missing outputSchema", tool.Name)
			}
			if tool.Annotations.ReadOnlyHint != ann.ReadOnlyHint {
				t.Fatalf("%s readOnlyHint = %v, want %v", tool.Name, tool.Annotations.ReadOnlyHint, ann.ReadOnlyHint)
			}
			if ann.DestructiveHint != nil && (tool.Annotations.DestructiveHint == nil || *tool.Annotations.DestructiveHint != *ann.DestructiveHint) {
				t.Fatalf("%s destructiveHint = %v, want %v", tool.Name, tool.Annotations.DestructiveHint, *ann.DestructiveHint)
			}
			if ann.OpenWorldHint != nil && (tool.Annotations.OpenWorldHint == nil || *tool.Annotations.OpenWorldHint != *ann.OpenWorldHint) {
				t.Fatalf("%s openWorldHint = %v, want %v", tool.Name, tool.Annotations.OpenWorldHint, *ann.OpenWorldHint)
			}
		}
	})

	t.Run("save_link", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-save@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		rec := postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"save_link","arguments":{"url":"https://example.com/mcp-article"}}}`, "")
		got := decodeCall(t, rec)
		if got.Result.IsError {
			t.Fatalf("unexpected tool error: %s", rec.Body.String())
		}
		var out saveLinkResult
		decodeRaw(t, got.Result.StructuredContent, &out)
		if out.ID == "" {
			t.Fatal("expected card id")
		}
		if out.URL != "https://example.com/mcp-article" {
			t.Fatalf("url = %q, want https://example.com/mcp-article", out.URL)
		}
		if out.Status != "processing" {
			t.Fatalf("status = %q, want processing", out.Status)
		}

		stored, err := links.Get(owner.ID, out.ID)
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
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		rec := postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"save_link","arguments":{"url":"not a url"}}}`, "")
		got := decodeCall(t, rec)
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

	t.Run("list_get_pagination_and_resource_uri", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-page@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)
		base := time.Now().UTC().Add(-time.Hour)
		var newestID string
		for i := 0; i < 11; i++ {
			id := fmt.Sprintf("550e8400-e29b-41d4-a716-44665544%04d", i)
			plantCard(t, gdb, owner.ID, id, fmt.Sprintf("https://example.com/page-%d", i), link.StatusProcessing, "", "", 0, base.Add(time.Duration(i)*time.Minute))
			newestID = id
		}

		first := decodeCall(t, postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"list_links","arguments":{}}}`, ""))
		if first.Result.IsError {
			t.Fatalf("list error: %s", toolText(first.Result.Content))
		}
		var page1 listLinksResult
		decodeRaw(t, first.Result.StructuredContent, &page1)
		if len(page1.Links) != 10 {
			t.Fatalf("first page len = %d, want 10", len(page1.Links))
		}
		if page1.NextCursor != "2" {
			t.Fatalf("next_cursor = %q, want 2", page1.NextCursor)
		}
		if page1.Links[0].ID != newestID {
			t.Fatalf("newest id = %q, want %q", page1.Links[0].ID, newestID)
		}
		if page1.Links[0].ResourceURI != "linkbook://links/"+newestID {
			t.Fatalf("resource_uri = %q", page1.Links[0].ResourceURI)
		}

		second := decodeCall(t, postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"list_links","arguments":{"cursor":"2","limit":10}}}`, ""))
		var page2 listLinksResult
		decodeRaw(t, second.Result.StructuredContent, &page2)
		if len(page2.Links) != 1 {
			t.Fatalf("second page len = %d, want 1", len(page2.Links))
		}
		if page2.NextCursor != "" {
			t.Fatalf("last page next_cursor = %q, want empty", page2.NextCursor)
		}

		badLimit := decodeCall(t, postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"list_links","arguments":{"limit":3}}}`, ""))
		if !badLimit.Result.IsError || !strings.Contains(toolText(badLimit.Result.Content), "limit is invalid") {
			t.Fatalf("limit error = %s", recBody(badLimit, t))
		}

		cardRec := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"get_link","arguments":{"id":"%s"}}}`, newestID), ""))
		if cardRec.Result.IsError {
			t.Fatalf("get_link error: %s", toolText(cardRec.Result.Content))
		}
		var card linkCardResult
		decodeRaw(t, cardRec.Result.StructuredContent, &card)
		if card.ID != newestID || card.Generation != 0 || card.ResourceURI != "linkbook://links/"+newestID {
			t.Fatalf("card = %+v", card)
		}
	})

	t.Run("missing_link_is_tool_error", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-missing@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		got := decodeCall(t, postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"get_link","arguments":{"id":"550e8400-e29b-41d4-a716-446655440000"}}}`, ""))
		if got.Error != nil {
			t.Fatalf("missing link must be a tool error, got %+v", got.Error)
		}
		if !got.Result.IsError || !strings.Contains(toolText(got.Result.Content), "link not found") {
			t.Fatalf("missing link error = %s", toolText(got.Result.Content))
		}
	})

	t.Run("retry_generation_and_delete", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-retry@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)
		id := "550e8400-e29b-41d4-a716-446655440201"
		plantCard(t, gdb, owner.ID, id, "https://example.com/retry", link.StatusError, "", "", 0, time.Now().UTC())

		wrong := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"retry_link","arguments":{"id":"%s","generation":7}}}`, id), ""))
		if !wrong.Result.IsError || !strings.Contains(toolText(wrong.Result.Content), "generation is invalid") {
			t.Fatalf("wrong generation = %s", toolText(wrong.Result.Content))
		}

		ok := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"retry_link","arguments":{"id":"%s","generation":0}}}`, id), ""))
		if ok.Result.IsError {
			t.Fatalf("retry error: %s", toolText(ok.Result.Content))
		}
		var retried linkCardResult
		decodeRaw(t, ok.Result.StructuredContent, &retried)
		if retried.Status != "processing" || retried.Generation != 1 {
			t.Fatalf("retried card = %+v", retried)
		}

		notAllowed := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"retry_link","arguments":{"id":"%s","generation":1}}}`, id), ""))
		if notAllowed.Result.IsError {
			t.Fatalf("retry while already processing after retry should be idempotent, got %s", toolText(notAllowed.Result.Content))
		}

		deleted := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"delete_link","arguments":{"id":"%s"}}}`, id), ""))
		if deleted.Result.IsError {
			t.Fatalf("delete error: %s", toolText(deleted.Result.Content))
		}
		var del deleteLinkResult
		decodeRaw(t, deleted.Result.StructuredContent, &del)
		if !del.Deleted || del.ID != id {
			t.Fatalf("delete result = %+v", del)
		}

		missing := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"get_link","arguments":{"id":"%s"}}}`, id), ""))
		if !missing.Result.IsError || !strings.Contains(toolText(missing.Result.Content), "link not found") {
			t.Fatalf("deleted card still visible: %s", toolText(missing.Result.Content))
		}
	})

	t.Run("resource_ready_processing_and_truncate", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-resource@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		readyID := "550e8400-e29b-41d4-a716-446655440301"
		plantCard(t, gdb, owner.ID, readyID, "https://example.com/ready", link.StatusReady, "Ready title", "<p>Saved article text for the resource.</p>", 0, time.Now().UTC())
		processingID := "550e8400-e29b-41d4-a716-446655440302"
		plantCard(t, gdb, owner.ID, processingID, "https://example.com/processing", link.StatusProcessing, "", "", 0, time.Now().UTC())
		longID := "550e8400-e29b-41d4-a716-446655440303"
		plantCard(t, gdb, owner.ID, longID, "https://example.com/long", link.StatusReady, "Long title", "<p>"+strings.Repeat("word ", 9000)+"</p>", 0, time.Now().UTC())

		templates := postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":14,"method":"resources/templates/list","params":{}}`, "")
		if templates.Code != http.StatusOK {
			t.Fatalf("templates status = %d, body = %s", templates.Code, templates.Body.String())
		}
		if !strings.Contains(templates.Body.String(), "linkbook://links/{id}") {
			t.Fatalf("templates body = %s", templates.Body.String())
		}

		ready := postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":15,"method":"resources/read","params":{"uri":"linkbook://links/%s"}}`, readyID), "")
		var readyBody resourceReadResponse
		decodeJSON(t, ready.Body, &readyBody)
		if readyBody.Error != nil {
			t.Fatalf("ready resource error: %+v body=%s", readyBody.Error, ready.Body.String())
		}
		if len(readyBody.Result.Contents) == 0 || !strings.Contains(readyBody.Result.Contents[0].Text, "Saved article text for the resource.") {
			t.Fatalf("ready resource = %s", ready.Body.String())
		}
		if !strings.Contains(readyBody.Result.Contents[0].Text, "# Ready title") {
			t.Fatalf("ready resource missing title: %s", readyBody.Result.Contents[0].Text)
		}

		processing := postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":16,"method":"resources/read","params":{"uri":"linkbook://links/%s"}}`, processingID), "")
		var processingBody resourceReadResponse
		decodeJSON(t, processing.Body, &processingBody)
		if processingBody.Error == nil || !strings.Contains(processingBody.Error.Message, "not processed yet") {
			t.Fatalf("processing resource = %s", processing.Body.String())
		}

		long := postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":17,"method":"resources/read","params":{"uri":"linkbook://links/%s"}}`, longID), "")
		var longBody resourceReadResponse
		if long.Code != http.StatusOK {
			t.Fatalf("long resource status = %d, body = %s", long.Code, long.Body.String())
		}
		decodeJSON(t, long.Body, &longBody)
		if longBody.Error != nil {
			t.Fatalf("long resource error: %+v", longBody.Error)
		}
		if len(longBody.Result.Contents) == 0 || !strings.Contains(longBody.Result.Contents[0].Text, "Article truncated") {
			t.Fatalf("long resource missing truncate note: %s", long.Body.String())
		}
	})

	t.Run("origin_forbidden", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-origin@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		rec := postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":18,"method":"tools/list","params":{}}`, "http://localhost:3000")
		if rec.Code != http.StatusForbidden {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})
}

func TestMCPRequiresPersonalToken(t *testing.T) {
	gdb := testutil.OpenDB(t)
	users := user.NewService(user.NewRepository(gdb))
	links := link.NewService(link.NewRepository(gdb))
	api := httpapi.NewRouter(gdb, "", "test-jwt-secret-for-mcp")
	listBody := `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}`

	t.Run("missing_token", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-missing-token@example.com")
		handler, _ := mcpClient(t, gdb, links, owner)
		rec := postMCP(t, handler, "", listBody, "")
		assertMCPUnauthorized(t, rec)
	})

	t.Run("unknown_token", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-unknown-token@example.com")
		handler, _ := mcpClient(t, gdb, links, owner)
		rec := postMCP(t, handler, "lb_not-a-real-token", listBody, "")
		assertMCPUnauthorized(t, rec)
	})

	t.Run("session_bearer_rejected", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-session@example.com")
		handler, _ := mcpClient(t, gdb, links, owner)
		session := loginMCPUser(t, api, "mcp-session@example.com")
		rec := postMCP(t, handler, session, listBody, "")
		assertMCPUnauthorized(t, rec)
	})

	t.Run("revoked_token", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-revoked@example.com")
		tokens := mcptoken.NewStore(gdb)
		created, err := tokens.Create(owner.ID)
		if err != nil {
			t.Fatalf("create mcp token: %v", err)
		}
		if err := tokens.Revoke(owner.ID, created.Token.ID); err != nil {
			t.Fatalf("revoke mcp token: %v", err)
		}
		handler := mcpserver.NewHandler(links, tokens)
		rec := postMCP(t, handler, created.Raw, listBody, "")
		assertMCPUnauthorized(t, rec)
	})

	t.Run("expired_token", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-expired-token@example.com")
		tokens := mcptoken.NewStore(gdb)
		created, err := tokens.Create(owner.ID)
		if err != nil {
			t.Fatalf("create mcp token: %v", err)
		}
		if err := gdb.Exec("UPDATE mcp_tokens SET expires_at = ? WHERE id = ?", time.Now().Add(-time.Minute), created.Token.ID).Error; err != nil {
			t.Fatalf("expire token: %v", err)
		}
		handler := mcpserver.NewHandler(links, tokens)
		rec := postMCP(t, handler, created.Raw, listBody, "")
		assertMCPUnauthorized(t, rec)
	})

	t.Run("users_see_only_own_links", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-owner-iso@example.com")
		other := registerMCPUser(t, api, users, "mcp-other-iso@example.com")
		ownerHandler, ownerToken := mcpClient(t, gdb, links, owner)
		otherHandler, otherToken := mcpClient(t, gdb, links, other)

		saved := decodeCall(t, postMCP(t, ownerHandler, ownerToken, `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"save_link","arguments":{"url":"https://example.com/owner-only"}}}`, ""))
		if saved.Result.IsError {
			t.Fatalf("owner save error: %s", toolText(saved.Result.Content))
		}
		var out saveLinkResult
		decodeRaw(t, saved.Result.StructuredContent, &out)

		foreign := decodeCall(t, postMCP(t, otherHandler, otherToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_link","arguments":{"id":"%s"}}}`, out.ID), ""))
		if !foreign.Result.IsError || !strings.Contains(toolText(foreign.Result.Content), "link not found") {
			t.Fatalf("foreign get_link = %s", toolText(foreign.Result.Content))
		}

		listed := decodeCall(t, postMCP(t, otherHandler, otherToken, `{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"list_links","arguments":{}}}`, ""))
		var page listLinksResult
		decodeRaw(t, listed.Result.StructuredContent, &page)
		if len(page.Links) != 0 {
			t.Fatalf("other user list len = %d, want 0", len(page.Links))
		}

		if err := gdb.Model(&link.Link{}).Where("id = ?", out.ID).Updates(map[string]any{
			"status":       link.StatusReady,
			"title":        "Owner article",
			"content_html": "<p>Secret article text.</p>",
		}).Error; err != nil {
			t.Fatalf("mark owner card ready: %v", err)
		}
		foreignResource := postMCP(t, otherHandler, otherToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":5,"method":"resources/read","params":{"uri":"linkbook://links/%s"}}`, out.ID), "")
		var foreignBody resourceReadResponse
		decodeJSON(t, foreignResource.Body, &foreignBody)
		if foreignBody.Error == nil || !strings.Contains(foreignBody.Error.Message, "link not found") {
			t.Fatalf("foreign resource = %s", foreignResource.Body.String())
		}
		if strings.Contains(foreignResource.Body.String(), "Secret article text.") {
			t.Fatal("foreign resource leaked owner article text")
		}
	})

	t.Run("database_error_is_internal", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-db-error@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)
		if err := gdb.Exec("ALTER TABLE mcp_tokens RENAME TO mcp_tokens_unavailable").Error; err != nil {
			t.Fatalf("hide mcp_tokens: %v", err)
		}
		t.Cleanup(func() {
			if err := gdb.Exec("ALTER TABLE mcp_tokens_unavailable RENAME TO mcp_tokens").Error; err != nil {
				t.Errorf("restore mcp_tokens: %v", err)
			}
		})

		rec := postMCP(t, handler, mcpToken, listBody, "")
		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("status = %d, want 500; body = %s", rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), "unauthorized") {
			t.Fatalf("database error looked like a bad token: %s", rec.Body.String())
		}
	})

	t.Run("successful_call_sets_last_used_at", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-last-used@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)
		rec := postMCP(t, handler, mcpToken, listBody, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var lastUsed *time.Time
		if err := gdb.Raw("SELECT last_used_at FROM mcp_tokens LIMIT 1").Scan(&lastUsed).Error; err != nil {
			t.Fatalf("lookup last_used_at: %v", err)
		}
		if lastUsed == nil || lastUsed.IsZero() {
			t.Fatal("expected last_used_at after a successful /mcp call")
		}
	})
}

func loginMCPUser(t *testing.T, api http.Handler, email string) string {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/users/login", bytes.NewBufferString(`{"email":"`+email+`","password":"password1"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	api.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("login status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var got struct {
		AccessToken string `json:"access_token"`
	}
	decodeJSON(t, rec.Body, &got)
	if got.AccessToken == "" {
		t.Fatal("expected access_token")
	}
	return got.AccessToken
}

func assertMCPUnauthorized(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401; body = %s", rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	if strings.Contains(body, "expired") || strings.Contains(body, "revoked") || strings.Contains(body, "lb_") {
		t.Fatalf("401 body leaked token details: %s", body)
	}
}

type toolsListResponse struct {
	Error  *mcpError `json:"error"`
	Result struct {
		Tools []struct {
			Name         string          `json:"name"`
			Description  string          `json:"description"`
			OutputSchema json.RawMessage `json:"outputSchema"`
			Annotations  toolAnnotations `json:"annotations"`
		} `json:"tools"`
	} `json:"result"`
}

type toolAnnotations struct {
	ReadOnlyHint    bool  `json:"readOnlyHint"`
	DestructiveHint *bool `json:"destructiveHint"`
	OpenWorldHint   *bool `json:"openWorldHint"`
}

type callResponse struct {
	Error  *mcpError `json:"error"`
	Result struct {
		IsError           bool            `json:"isError"`
		StructuredContent json.RawMessage `json:"structuredContent"`
		Content           []contentItem   `json:"content"`
	} `json:"result"`
}

type contentItem struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type saveLinkResult struct {
	ID     string `json:"id"`
	URL    string `json:"url"`
	Status string `json:"status"`
}

type listLinksResult struct {
	Links []struct {
		ID          string `json:"id"`
		ResourceURI string `json:"resource_uri"`
	} `json:"links"`
	NextCursor string `json:"next_cursor"`
}

type linkCardResult struct {
	ID          string `json:"id"`
	Status      string `json:"status"`
	Generation  int    `json:"generation"`
	ResourceURI string `json:"resource_uri"`
}

type deleteLinkResult struct {
	ID      string `json:"id"`
	Deleted bool   `json:"deleted"`
}

type resourceReadResponse struct {
	Error  *mcpError `json:"error"`
	Result struct {
		Contents []struct {
			Text string `json:"text"`
		} `json:"contents"`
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

func plantCard(t *testing.T, gdb *gorm.DB, userID, id, rawURL, status, title, html string, retryCount int, created time.Time) {
	t.Helper()
	row := link.Link{
		ID:             id,
		UserID:         userID,
		URL:            rawURL,
		NormalizedURL:  rawURL,
		Status:         status,
		Title:          title,
		ContentHTML:    html,
		Domain:         "example.com",
		RetryCount:     retryCount,
		ReadingMinutes: 1,
		CreatedAt:      created,
		UpdatedAt:      created,
	}
	if err := gdb.Create(&row).Error; err != nil {
		t.Fatalf("plant card: %v", err)
	}
}

func mcpClient(t *testing.T, gdb *gorm.DB, links *link.Service, owner *user.User) (http.Handler, string) {
	t.Helper()
	tokens := mcptoken.NewStore(gdb)
	created, err := tokens.Create(owner.ID)
	if err != nil {
		t.Fatalf("create mcp token: %v", err)
	}
	return mcpserver.NewHandler(links, tokens), created.Raw
}

func postMCP(t *testing.T, handler http.Handler, token, body, origin string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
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

func decodeCall(t *testing.T, rec *httptest.ResponseRecorder) callResponse {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var got callResponse
	decodeJSON(t, rec.Body, &got)
	return got
}

func decodeRaw(t *testing.T, raw json.RawMessage, dest any) {
	t.Helper()
	if err := json.Unmarshal(raw, dest); err != nil {
		t.Fatalf("decode structured content: %v raw=%s", err, string(raw))
	}
}

func toolText(content []contentItem) string {
	parts := make([]string, 0, len(content))
	for _, item := range content {
		if item.Text != "" {
			parts = append(parts, item.Text)
		}
	}
	return strings.Join(parts, "\n")
}

func recBody(got callResponse, t *testing.T) string {
	t.Helper()
	raw, err := json.Marshal(got)
	if err != nil {
		t.Fatalf("marshal call: %v", err)
	}
	return string(raw)
}

func boolPtr(v bool) *bool {
	return &v
}
