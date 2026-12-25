package httpapi_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/mcptoken"
	"linkbook/api/internal/testutil"
)

const mcpTokensPath = "/api/mcp-tokens"

type mcpTokenItem struct {
	ID         string `json:"id"`
	Prefix     string `json:"prefix"`
	CreatedAt  string `json:"created_at"`
	ExpiresAt  string `json:"expires_at"`
	LastUsedAt string `json:"last_used_at"`
	Token      string `json:"token"`
}

type mcpTokenList struct {
	Tokens []mcpTokenItem `json:"tokens"`
}

func TestMCPTokensRequireAuth(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)
	resetLinkFixtures(t, gdb)

	assertError(t, getMCPTokens(t, handler, ""), http.StatusUnauthorized, "unauthorized")
	assertError(t, postMCPToken(t, handler, ""), http.StatusUnauthorized, "unauthorized")
	assertError(t, deleteMCPToken(t, handler, "", "550e8400-e29b-41d4-a716-446655440000"), http.StatusUnauthorized, "unauthorized")
}

func TestCreateListAndRevokeMCPTokens(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("empty_list", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		session := registerAndLogin(t, handler, "mcp-empty@example.com")

		rec := getMCPTokens(t, handler, session)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var got mcpTokenList
		decodeJSON(t, rec.Body, &got)
		if got.Tokens == nil {
			t.Fatal("expected tokens array, got null")
		}
		if len(got.Tokens) != 0 {
			t.Fatalf("tokens len = %d, want 0", len(got.Tokens))
		}
	})

	t.Run("create_shows_secret_once_and_stores_hash", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		session := registerAndLogin(t, handler, "mcp-create@example.com")

		rec := postMCPToken(t, handler, session)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var created mcpTokenItem
		decodeJSON(t, rec.Body, &created)
		if created.ID == "" {
			t.Fatal("expected token id")
		}
		if created.Prefix != created.ID[:8] {
			t.Fatalf("prefix = %q, want first 8 of id %q", created.Prefix, created.ID)
		}
		if !strings.HasPrefix(created.Token, "lb_") {
			t.Fatalf("token = %q, want lb_ prefix", created.Token)
		}
		if created.LastUsedAt != "" {
			t.Fatalf("last_used_at = %q, want empty before first /mcp call", created.LastUsedAt)
		}
		createdAt, err := time.Parse(time.RFC3339Nano, created.CreatedAt)
		if err != nil {
			t.Fatalf("created_at: %v", err)
		}
		expiresAt, err := time.Parse(time.RFC3339Nano, created.ExpiresAt)
		if err != nil {
			t.Fatalf("expires_at: %v", err)
		}
		ttl := expiresAt.Sub(createdAt)
		if ttl < 89*24*time.Hour || ttl > 91*24*time.Hour {
			t.Fatalf("ttl = %s, want about 90 days", ttl)
		}

		var storedHash, storedPrefix string
		if err := gdb.Raw("SELECT secret_hash, token_prefix FROM mcp_tokens WHERE id = ?", created.ID).
			Row().Scan(&storedHash, &storedPrefix); err != nil {
			t.Fatalf("lookup mcp_tokens: %v", err)
		}
		if storedHash == created.Token {
			t.Fatal("database must store a hash, not the raw token")
		}
		if storedHash != mcptoken.HashSecret(created.Token) {
			t.Fatal("stored hash does not match sha256 of the issued token")
		}
		if storedPrefix != created.Prefix {
			t.Fatalf("stored prefix = %q, want %q", storedPrefix, created.Prefix)
		}

		listRec := getMCPTokens(t, handler, session)
		if listRec.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", listRec.Code, listRec.Body.String())
		}
		if strings.Contains(listRec.Body.String(), created.Token) {
			t.Fatal("list must not return the raw token")
		}
		var listed mcpTokenList
		decodeJSON(t, listRec.Body, &listed)
		if len(listed.Tokens) != 1 || listed.Tokens[0].ID != created.ID {
			t.Fatalf("listed = %+v, want the created token", listed.Tokens)
		}
		if listed.Tokens[0].Token != "" {
			t.Fatal("list item must not include token")
		}
	})

	t.Run("revoke_own_token", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		session := registerAndLogin(t, handler, "mcp-revoke@example.com")
		created := mustCreateMCPToken(t, handler, session)

		rec := deleteMCPToken(t, handler, session, created.ID)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		listRec := getMCPTokens(t, handler, session)
		var listed mcpTokenList
		decodeJSON(t, listRec.Body, &listed)
		if len(listed.Tokens) != 0 {
			t.Fatalf("tokens after revoke = %d, want 0", len(listed.Tokens))
		}

		again := deleteMCPToken(t, handler, session, created.ID)
		assertError(t, again, http.StatusNotFound, "not_found")
	})

	t.Run("foreign_token_looks_missing", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		owner := registerAndLogin(t, handler, "mcp-owner@example.com")
		other := registerAndLogin(t, handler, "mcp-other@example.com")
		created := mustCreateMCPToken(t, handler, owner)

		rec := deleteMCPToken(t, handler, other, created.ID)
		assertError(t, rec, http.StatusNotFound, "not_found")

		listRec := getMCPTokens(t, handler, owner)
		var listed mcpTokenList
		decodeJSON(t, listRec.Body, &listed)
		if len(listed.Tokens) != 1 {
			t.Fatalf("owner tokens = %d, want 1 after foreign revoke", len(listed.Tokens))
		}
	})

	t.Run("expired_token_hidden_from_list", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		session := registerAndLogin(t, handler, "mcp-expired@example.com")
		created := mustCreateMCPToken(t, handler, session)
		if err := gdb.Exec("UPDATE mcp_tokens SET expires_at = ? WHERE id = ?", time.Now().Add(-time.Minute), created.ID).Error; err != nil {
			t.Fatalf("expire token: %v", err)
		}

		listRec := getMCPTokens(t, handler, session)
		var listed mcpTokenList
		decodeJSON(t, listRec.Body, &listed)
		if len(listed.Tokens) != 0 {
			t.Fatalf("expired tokens listed = %d, want 0", len(listed.Tokens))
		}
	})
}

func TestMCPTokenCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_cross_site_create_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "mcp-csrf-create@example.com")

		req := httptest.NewRequest(http.MethodPost, mcpTokensPath, nil)
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")
	})

	t.Run("cookie_web_origin_create_allowed", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "mcp-csrf-ok@example.com")

		req := httptest.NewRequest(http.MethodPost, mcpTokensPath, nil)
		req.Header.Set("Origin", webOrigin)
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_cross_site_revoke_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "mcp-csrf-revoke@example.com")

		createReq := httptest.NewRequest(http.MethodPost, mcpTokensPath, nil)
		createReq.Header.Set("Origin", webOrigin)
		createReq.Header.Set("Sec-Fetch-Site", "same-origin")
		createReq.AddCookie(login.cookie)
		createRec := httptest.NewRecorder()
		handler.ServeHTTP(createRec, createReq)
		if createRec.Code != http.StatusCreated {
			t.Fatalf("create status = %d, body = %s", createRec.Code, createRec.Body.String())
		}
		var created mcpTokenItem
		decodeJSON(t, createRec.Body, &created)

		req := httptest.NewRequest(http.MethodDelete, mcpTokensPath+"/"+created.ID, nil)
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		listRec := getMCPTokens(t, handler, login.token)
		var listed mcpTokenList
		decodeJSON(t, listRec.Body, &listed)
		if len(listed.Tokens) != 1 || listed.Tokens[0].ID != created.ID {
			t.Fatalf("token after csrf revoke = %+v, want still active", listed.Tokens)
		}
	})
}

func TestPasswordChangeKeepsMCPTokens(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)
	resetLinkFixtures(t, gdb)

	session := registerAndLogin(t, handler, "mcp-password@example.com")
	created := mustCreateMCPToken(t, handler, session)

	rec := postPassword(t, handler, session, nil, `{"current_password":"password1","new_password":"password2"}`)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("password status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var count int64
	if err := gdb.Raw("SELECT COUNT(*) FROM mcp_tokens WHERE id = ?", created.ID).Scan(&count).Error; err != nil {
		t.Fatalf("count tokens: %v", err)
	}
	if count != 1 {
		t.Fatalf("mcp tokens after password change = %d, want 1", count)
	}
}

func getMCPTokens(t *testing.T, handler http.Handler, token string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, mcpTokensPath, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func postMCPToken(t *testing.T, handler http.Handler, token string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, mcpTokensPath, bytes.NewBuffer(nil))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func deleteMCPToken(t *testing.T, handler http.Handler, token, id string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodDelete, mcpTokensPath+"/"+id, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func mustCreateMCPToken(t *testing.T, handler http.Handler, session string) mcpTokenItem {
	t.Helper()
	rec := postMCPToken(t, handler, session)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create token status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var created mcpTokenItem
	if err := json.NewDecoder(rec.Body).Decode(&created); err != nil {
		t.Fatalf("decode created token: %v", err)
	}
	return created
}
