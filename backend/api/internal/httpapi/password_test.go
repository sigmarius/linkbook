package httpapi_test

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"
)

const passwordPath = "/api/users/password"

func TestChangePasswordRejectsWrongCurrentWithoutTouchingSession(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("without_secret", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		rec := postPassword(t, handler, "", nil, `{"current_password":"password1","new_password":"password2"}`)
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("wrong_current_password", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "password-wrong@example.com")
		if sessionCount(t, gdb) != 1 {
			t.Fatalf("sessions = %d, want 1 after login", sessionCount(t, gdb))
		}

		rec := postPassword(t, handler, login.token, nil, `{"current_password":"password9","new_password":"password2"}`)
		assertError(t, rec, http.StatusBadRequest, "invalid_current_password")
		if rec.Code == http.StatusUnauthorized {
			t.Fatal("wrong current password must not look like a dead session")
		}
		if sessionCount(t, gdb) != 1 {
			t.Fatalf("sessions = %d, want 1 after rejected change", sessionCount(t, gdb))
		}

		still := getLinks(t, handler, login.token)
		if still.Code != http.StatusOK {
			t.Fatalf("session must stay alive, status = %d, body = %s", still.Code, still.Body.String())
		}
		cookieStill := getLinksWithCookie(t, handler, login.cookie)
		if cookieStill.Code != http.StatusOK {
			t.Fatalf("cookie session must stay alive, status = %d, body = %s", cookieStill.Code, cookieStill.Body.String())
		}

		oldLogin := postLogin(t, handler, `{"email":"password-wrong@example.com","password":"password1"}`)
		if oldLogin.Code != http.StatusOK {
			t.Fatalf("old password must still work, status = %d, body = %s", oldLogin.Code, oldLogin.Body.String())
		}
	})

	t.Run("invalid_new_password", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "password-short@example.com")

		rec := postPassword(t, handler, login.token, nil, `{"current_password":"password1","new_password":"short"}`)
		assertError(t, rec, http.StatusBadRequest, "invalid_password")
		if sessionCount(t, gdb) != 1 {
			t.Fatalf("sessions = %d, want 1 after invalid new password", sessionCount(t, gdb))
		}

		oldLogin := postLogin(t, handler, `{"email":"password-short@example.com","password":"password1"}`)
		if oldLogin.Code != http.StatusOK {
			t.Fatalf("password must stay unchanged, status = %d, body = %s", oldLogin.Code, oldLogin.Body.String())
		}
	})
}

func TestChangePasswordRevokesAllSessions(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_from_web_origin", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		first := loginAccount(t, handler, "password-cookie@example.com")
		second := loginExisting(t, handler, "password-cookie@example.com")
		if sessionCount(t, gdb) != 2 {
			t.Fatalf("sessions = %d, want 2 after two logins", sessionCount(t, gdb))
		}

		rec := postPasswordWithCookie(t, handler, first.cookie, webOrigin, "same-origin", `{"current_password":"password1","new_password":"password2"}`)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		cleared := sessionCookie(t, rec)
		if cleared.Value != "" || cleared.MaxAge >= 0 {
			t.Fatalf("success must clear session cookie, got value=%q MaxAge=%d", cleared.Value, cleared.MaxAge)
		}
		if sessionCount(t, gdb) != 0 {
			t.Fatalf("sessions = %d, want 0 after password change", sessionCount(t, gdb))
		}

		assertError(t, getLinksWithCookie(t, handler, first.cookie), http.StatusUnauthorized, "session_expired")
		assertError(t, getLinks(t, handler, first.token), http.StatusUnauthorized, "session_expired")
		assertError(t, getLinksWithCookie(t, handler, second.cookie), http.StatusUnauthorized, "session_expired")
		assertError(t, getLinks(t, handler, second.token), http.StatusUnauthorized, "session_expired")

		oldLogin := postLogin(t, handler, `{"email":"password-cookie@example.com","password":"password1"}`)
		assertError(t, oldLogin, http.StatusUnauthorized, "invalid_credentials")
		newLogin := postLogin(t, handler, `{"email":"password-cookie@example.com","password":"password2"}`)
		if newLogin.Code != http.StatusOK {
			t.Fatalf("new password login status = %d, body = %s", newLogin.Code, newLogin.Body.String())
		}
	})

	t.Run("bearer_like_postman", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "password-bearer@example.com")

		rec := postPassword(t, handler, login.token, nil, `{"current_password":"password1","new_password":"password2"}`)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		cleared := sessionCookie(t, rec)
		if cleared.Value != "" || cleared.MaxAge >= 0 {
			t.Fatalf("bearer success must clear session cookie, got value=%q MaxAge=%d", cleared.Value, cleared.MaxAge)
		}

		assertError(t, getLinks(t, handler, login.token), http.StatusUnauthorized, "session_expired")
		assertError(t, getLinksWithCookie(t, handler, login.cookie), http.StatusUnauthorized, "session_expired")
	})
}

func TestChangePasswordCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)
	body := `{"current_password":"password1","new_password":"password2"}`

	t.Run("cookie_from_web_origin_after_rewrite_host", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "password-rewrite@example.com")

		req := httptest.NewRequest(http.MethodPost, passwordPath, bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		req.Host = "api:8080"
		req.Header.Set("Origin", webOrigin)
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_without_origin_like_curl", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "password-curl@example.com")

		req := httptest.NewRequest(http.MethodPost, passwordPath, bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("bearer_without_origin_like_postman", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "password-postman@example.com")

		rec := postPassword(t, handler, login.token, nil, body)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_cross_site_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "password-cross@example.com")

		req := httptest.NewRequest(http.MethodPost, passwordPath, bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		still := getLinksWithCookie(t, handler, login.cookie)
		if still.Code != http.StatusOK {
			t.Fatalf("csrf reject must keep session, status = %d, body = %s", still.Code, still.Body.String())
		}
	})
}

func postPassword(t *testing.T, handler http.Handler, token string, cookie *http.Cookie, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, passwordPath, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func postPasswordWithCookie(t *testing.T, handler http.Handler, cookie *http.Cookie, origin, fetchSite, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, passwordPath, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if fetchSite != "" {
		req.Header.Set("Sec-Fetch-Site", fetchSite)
	}
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}
