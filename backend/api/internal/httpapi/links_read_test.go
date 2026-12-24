package httpapi_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

func TestReadLink(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("new_card_is_unread_because_read_at_is_empty", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-empty@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/read-empty")

		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("stored read_at = %v, want empty", at)
		}

		listRec := getLinks(t, handler, token)
		if listRec.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", listRec.Code, listRec.Body.String())
		}
		listBody := append([]byte(nil), listRec.Body.Bytes()...)
		assertListHasRead(t, listBody, false)

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}
		gotBody := append([]byte(nil), gotRec.Body.Bytes()...)
		assertReadHasRead(t, gotBody, false)
	})

	t.Run("get_does_not_mark_read", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-get@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/read-get")
		markLinkStatus(t, gdb, created.ID, "ready")

		for i := 0; i < 3; i++ {
			gotRec := getLink(t, handler, token, created.ID)
			if gotRec.Code != http.StatusOK {
				t.Fatalf("get status = %d, body = %s", gotRec.Code, gotRec.Body.String())
			}
			assertReadHasRead(t, append([]byte(nil), gotRec.Body.Bytes()...), false)
		}

		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("stored read_at = %v, want empty after GET", at)
		}
	})

	t.Run("post_sets_and_clears_own_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-toggle@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/read-toggle")
		markLinkStatus(t, gdb, created.ID, "ready")

		setRec := postRead(t, handler, token, created.ID, `{"read":true}`)
		if setRec.Code != http.StatusOK {
			t.Fatalf("set status = %d, body = %s", setRec.Code, setRec.Body.String())
		}
		setBody := append([]byte(nil), setRec.Body.Bytes()...)
		assertCardHasRead(t, setBody, true)
		if at := loadReadAt(t, gdb, created.ID); at == nil {
			t.Fatal("stored read_at is empty after mark")
		}

		listRec := getLinks(t, handler, token)
		listBody := append([]byte(nil), listRec.Body.Bytes()...)
		assertListHasRead(t, listBody, true)
		var list listLinksOK
		decodeJSON(t, bytes.NewReader(listBody), &list)
		if len(list.Links) != 1 {
			t.Fatalf("links len = %d, want 1: read cards stay in the list", len(list.Links))
		}

		gotRec := getLink(t, handler, token, created.ID)
		assertReadHasRead(t, append([]byte(nil), gotRec.Body.Bytes()...), true)

		clearRec := postRead(t, handler, token, created.ID, `{"read":false}`)
		if clearRec.Code != http.StatusOK {
			t.Fatalf("clear status = %d, body = %s", clearRec.Code, clearRec.Body.String())
		}
		assertCardHasRead(t, append([]byte(nil), clearRec.Body.Bytes()...), false)
		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("stored read_at = %v, want empty after unmark", at)
		}
		assertReadHasRead(t, append([]byte(nil), getLink(t, handler, token, created.ID).Body.Bytes()...), false)
	})

	t.Run("retry_keeps_read_mark", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-retry@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/read-retry")
		markLinkStatus(t, gdb, created.ID, "ready")

		setRec := postRead(t, handler, token, created.ID, `{"read":true}`)
		if setRec.Code != http.StatusOK {
			t.Fatalf("set status = %d, body = %s", setRec.Code, setRec.Body.String())
		}
		before := loadReadAt(t, gdb, created.ID)
		if before == nil {
			t.Fatal("stored read_at is empty after mark")
		}

		plantErrorCard(t, gdb, created.ID)
		retryRec := postRetry(t, handler, token, created.ID)
		if retryRec.Code != http.StatusOK {
			t.Fatalf("retry status = %d, body = %s", retryRec.Code, retryRec.Body.String())
		}
		assertCardHasRead(t, append([]byte(nil), retryRec.Body.Bytes()...), true)

		after := loadReadAt(t, gdb, created.ID)
		if after == nil {
			t.Fatal("retry cleared read_at")
		}
		if !after.Equal(*before) {
			t.Fatalf("read_at = %v, want %v after retry", after, before)
		}
		assertReadHasRead(t, append([]byte(nil), getLink(t, handler, token, created.ID).Body.Bytes()...), true)
	})

	t.Run("guest_cannot_change_mark", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-guest@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/read-guest")

		rec := postRead(t, handler, "", created.ID, `{"read":true}`)
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("stored read_at = %v, want empty after guest", at)
		}
	})

	t.Run("foreign_card_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "read-owner@example.com")
		tokenB := registerAndLogin(t, handler, "read-foreign@example.com")
		created := createOwnedLink(t, handler, tokenA, "https://example.com/read-secret")

		rec := postRead(t, handler, tokenB, created.ID, `{"read":true}`)
		assertError(t, rec, http.StatusNotFound, "not_found")
		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("stored read_at = %v, want empty after foreign mark", at)
		}
	})

	t.Run("missing_card_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-missing@example.com")

		rec := postRead(t, handler, token, "550e8400-e29b-41d4-a716-446655440000", `{"read":true}`)
		assertError(t, rec, http.StatusNotFound, "not_found")
	})

	t.Run("malformed_id_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-malformed@example.com")

		rec := postRead(t, handler, token, "not-a-uuid", `{"read":true}`)
		assertError(t, rec, http.StatusNotFound, "not_found")
	})

	t.Run("missing_read_flag_is_invalid_body", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-body@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/read-body")

		rec := postRead(t, handler, token, created.ID, `{}`)
		assertError(t, rec, http.StatusBadRequest, "invalid_body")
		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("stored read_at = %v, want empty after invalid body", at)
		}
	})
}

func TestReadLinkCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_from_web_origin", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-read-web@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-read-web")

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/read", bytes.NewBufferString(`{"read":true}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", webOrigin)
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		if at := loadReadAt(t, gdb, created.ID); at == nil {
			t.Fatal("cookie mark did not store read_at")
		}
	})

	t.Run("bearer_without_origin_like_postman", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "csrf-read-postman@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/csrf-read-postman")

		rec := postRead(t, handler, token, created.ID, `{"read":true}`)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_cross_site_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-read-cross@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-read-cross")

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/read", bytes.NewBufferString(`{"read":true}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("csrf mark changed read_at to %v", at)
		}
	})

	t.Run("cookie_untrusted_origin_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-read-missing@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-read-missing")

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/read", bytes.NewBufferString(`{"read":true}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://evil.example")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		if at := loadReadAt(t, gdb, created.ID); at != nil {
			t.Fatalf("cookie mark without CSRF changed read_at to %v", at)
		}
	})
}

func postRead(t *testing.T, handler http.Handler, token, id, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, linksPath+"/"+id+"/read", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func loadReadAt(t *testing.T, gdb *gorm.DB, id string) *time.Time {
	t.Helper()
	var row struct {
		ReadAt *time.Time `gorm:"column:read_at"`
	}
	if err := gdb.Table("links").Select("read_at").Where("id = ?", id).Take(&row).Error; err != nil {
		t.Fatalf("load read_at %s: %v", id, err)
	}
	return row.ReadAt
}

func assertListHasRead(t *testing.T, body []byte, want bool) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode list json: %v", err)
	}
	links, _ := raw["links"].([]any)
	if len(links) == 0 {
		t.Fatal("list has no cards")
	}
	card, _ := links[0].(map[string]any)
	assertJSONRead(t, card, want, "list card")
}

func assertReadHasRead(t *testing.T, body []byte, want bool) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode reading json: %v", err)
	}
	assertJSONRead(t, raw, want, "reading card")
}

func assertCardHasRead(t *testing.T, body []byte, want bool) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode card json: %v", err)
	}
	assertJSONRead(t, raw, want, "card")
}

func assertJSONRead(t *testing.T, card map[string]any, want bool, label string) {
	t.Helper()
	value, ok := card["read"]
	if !ok {
		t.Fatalf("%s missing read", label)
	}
	got, ok := value.(bool)
	if !ok {
		t.Fatalf("%s read = %v, want bool", label, value)
	}
	if got != want {
		t.Fatalf("%s read = %v, want %v", label, got, want)
	}
}
