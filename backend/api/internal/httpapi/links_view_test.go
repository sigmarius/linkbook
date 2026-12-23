package httpapi_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

func TestViewLink(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("new_card_starts_at_zero", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-zero@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/view-zero")

		listRec := getLinks(t, handler, token)
		if listRec.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", listRec.Code, listRec.Body.String())
		}
		listBody := append([]byte(nil), listRec.Body.Bytes()...)
		var list listLinksOK
		decodeJSON(t, bytes.NewReader(listBody), &list)
		if len(list.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(list.Links))
		}
		if list.Links[0].ViewCount != 0 {
			t.Fatalf("list view_count = %d, want 0", list.Links[0].ViewCount)
		}
		assertListHasViewCount(t, listBody, 0)

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}
		gotBody := append([]byte(nil), gotRec.Body.Bytes()...)
		var got linkRead
		decodeJSON(t, bytes.NewReader(gotBody), &got)
		if got.ViewCount != 0 {
			t.Fatalf("read view_count = %d, want 0", got.ViewCount)
		}
		assertReadHasViewCount(t, gotBody, 0)
	})

	t.Run("get_does_not_write_counter", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-get@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/view-get")

		for i := 0; i < 3; i++ {
			gotRec := getLink(t, handler, token, created.ID)
			if gotRec.Code != http.StatusOK {
				t.Fatalf("get status = %d, body = %s", gotRec.Code, gotRec.Body.String())
			}
			var got linkRead
			decodeJSON(t, gotRec.Body, &got)
			if got.ViewCount != 0 {
				t.Fatalf("get %d view_count = %d, want 0", i+1, got.ViewCount)
			}
		}

		if count := loadViewCount(t, gdb, created.ID); count != 0 {
			t.Fatalf("stored view_count = %d, want 0 after GET", count)
		}
	})

	t.Run("post_increments_own_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-post@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/view-post")

		rec := postView(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		body := append([]byte(nil), rec.Body.Bytes()...)
		var got linkCard
		decodeJSON(t, bytes.NewReader(body), &got)
		if got.ID != created.ID {
			t.Fatalf("id = %q, want %q", got.ID, created.ID)
		}
		if got.ViewCount != 1 {
			t.Fatalf("view_count = %d, want 1", got.ViewCount)
		}
		assertCardHasViewCount(t, body, 1)

		if count := loadViewCount(t, gdb, created.ID); count != 1 {
			t.Fatalf("stored view_count = %d, want 1", count)
		}
	})

	t.Run("repeat_post_increments_again", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-repeat@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/view-repeat")

		first := postView(t, handler, token, created.ID)
		if first.Code != http.StatusOK {
			t.Fatalf("first status = %d, body = %s", first.Code, first.Body.String())
		}
		second := postView(t, handler, token, created.ID)
		if second.Code != http.StatusOK {
			t.Fatalf("second status = %d, body = %s", second.Code, second.Body.String())
		}
		var got linkCard
		decodeJSON(t, second.Body, &got)
		if got.ViewCount != 2 {
			t.Fatalf("view_count = %d, want 2", got.ViewCount)
		}

		list := decodeList(t, getLinks(t, handler, token))
		if len(list.Links) != 1 || list.Links[0].ViewCount != 2 {
			t.Fatalf("list = %+v, want view_count 2", list.Links)
		}
		readRec := getLink(t, handler, token, created.ID)
		var read linkRead
		decodeJSON(t, readRec.Body, &read)
		if read.ViewCount != 2 {
			t.Fatalf("read view_count = %d, want 2", read.ViewCount)
		}
	})

	t.Run("increments_processing_ready_and_error", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-status@example.com")

		processing := createOwnedLink(t, handler, token, "https://example.com/view-processing")
		ready := createOwnedLink(t, handler, token, "https://example.com/view-ready")
		failed := createOwnedLink(t, handler, token, "https://example.com/view-error")
		markLinkStatus(t, gdb, ready.ID, "ready")
		plantErrorCard(t, gdb, failed.ID)

		for _, id := range []string{processing.ID, ready.ID, failed.ID} {
			rec := postView(t, handler, token, id)
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
			}
			var got linkCard
			decodeJSON(t, rec.Body, &got)
			if got.ViewCount != 1 {
				t.Fatalf("card %s view_count = %d, want 1", id, got.ViewCount)
			}
		}
	})

	t.Run("guest_does_not_change_counter", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-guest@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/view-guest")

		rec := postView(t, handler, "", created.ID)
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
		if count := loadViewCount(t, gdb, created.ID); count != 0 {
			t.Fatalf("stored view_count = %d, want 0 after guest", count)
		}
	})

	t.Run("foreign_card_is_not_found_and_keeps_counter", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "view-owner@example.com")
		tokenB := registerAndLogin(t, handler, "view-foreign@example.com")
		created := createOwnedLink(t, handler, tokenA, "https://example.com/view-secret")

		rec := postView(t, handler, tokenB, created.ID)
		assertError(t, rec, http.StatusNotFound, "not_found")
		if count := loadViewCount(t, gdb, created.ID); count != 0 {
			t.Fatalf("stored view_count = %d, want 0 after foreign view", count)
		}
	})

	t.Run("missing_card_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-missing@example.com")

		rec := postView(t, handler, token, "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusNotFound, "not_found")
	})

	t.Run("malformed_id_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "view-malformed@example.com")

		rec := postView(t, handler, token, "not-a-uuid")
		assertError(t, rec, http.StatusNotFound, "not_found")
	})
}

func TestViewLinkCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_from_web_origin", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-view-web@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-view-web")

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/view", nil)
		req.Header.Set("Origin", webOrigin)
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		if count := loadViewCount(t, gdb, created.ID); count != 1 {
			t.Fatalf("stored view_count = %d, want 1", count)
		}
	})

	t.Run("bearer_without_origin_like_postman", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "csrf-view-postman@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/csrf-view-postman")

		rec := postView(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_cross_site_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-view-cross@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-view-cross")

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/view", nil)
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		if count := loadViewCount(t, gdb, created.ID); count != 0 {
			t.Fatalf("csrf view changed view_count to %d", count)
		}
	})

	t.Run("cookie_untrusted_origin_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-view-missing@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-view-missing")

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/view", nil)
		req.Header.Set("Origin", "https://evil.example")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		if count := loadViewCount(t, gdb, created.ID); count != 0 {
			t.Fatalf("cookie view without CSRF changed view_count to %d", count)
		}
	})
}

func postView(t *testing.T, handler http.Handler, token, id string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, linksPath+"/"+id+"/view", nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func loadViewCount(t *testing.T, gdb *gorm.DB, id string) int {
	t.Helper()
	var row struct {
		ViewCount int `gorm:"column:view_count"`
	}
	if err := gdb.Table("links").Select("view_count").Where("id = ?", id).Take(&row).Error; err != nil {
		t.Fatalf("load view_count %s: %v", id, err)
	}
	return row.ViewCount
}

func assertListHasViewCount(t *testing.T, body []byte, want int) {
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
	assertJSONViewCount(t, card, want, "list card")
}

func assertReadHasViewCount(t *testing.T, body []byte, want int) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode reading json: %v", err)
	}
	assertJSONViewCount(t, raw, want, "reading card")
}

func assertCardHasViewCount(t *testing.T, body []byte, want int) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode card json: %v", err)
	}
	assertJSONViewCount(t, raw, want, "card")
}

func assertJSONViewCount(t *testing.T, card map[string]any, want int, label string) {
	t.Helper()
	value, ok := card["view_count"]
	if !ok {
		t.Fatalf("%s missing view_count", label)
	}
	got, ok := value.(float64)
	if !ok {
		t.Fatalf("%s view_count = %v, want number", label, value)
	}
	if int(got) != want {
		t.Fatalf("%s view_count = %d, want %d", label, int(got), want)
	}
}
