package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

const logoutPath = "/api/users/logout"

func TestLogoutRevokesCurrentSession(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("without_secret", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		rec := postLogout(t, handler, "", nil)
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("cookie_from_web_origin", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "logout-cookie@example.com")
		if sessionCount(t, gdb) != 1 {
			t.Fatalf("sessions = %d, want 1 after login", sessionCount(t, gdb))
		}

		rec := postLogoutWithCookie(t, handler, login.cookie, webOrigin, "same-origin")
		if rec.Code != http.StatusNoContent {
			t.Fatalf("logout status = %d, body = %s", rec.Code, rec.Body.String())
		}
		cleared := sessionCookie(t, rec)
		if cleared.Value != "" || cleared.MaxAge >= 0 {
			t.Fatalf("logout must clear session cookie, got value=%q MaxAge=%d", cleared.Value, cleared.MaxAge)
		}
		if sessionCount(t, gdb) != 0 {
			t.Fatalf("sessions = %d, want 0 after logout", sessionCount(t, gdb))
		}

		closed := getLinksWithCookie(t, handler, login.cookie)
		assertError(t, closed, http.StatusUnauthorized, "session_expired")
		bearer := getLinks(t, handler, login.token)
		assertError(t, bearer, http.StatusUnauthorized, "session_expired")
	})

	t.Run("bearer_like_postman", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "logout-bearer@example.com")

		rec := postLogout(t, handler, login.token, nil)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("logout status = %d, body = %s", rec.Code, rec.Body.String())
		}
		cleared := sessionCookie(t, rec)
		if cleared.Value != "" || cleared.MaxAge >= 0 {
			t.Fatalf("bearer logout must clear session cookie, got value=%q MaxAge=%d", cleared.Value, cleared.MaxAge)
		}

		closed := getLinks(t, handler, login.token)
		assertError(t, closed, http.StatusUnauthorized, "session_expired")
		cookie := getLinksWithCookie(t, handler, login.cookie)
		assertError(t, cookie, http.StatusUnauthorized, "session_expired")
	})

	t.Run("second_session_of_same_user_stays", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		first := loginAccount(t, handler, "logout-two@example.com")
		second := loginExisting(t, handler, "logout-two@example.com")
		if sessionCount(t, gdb) != 2 {
			t.Fatalf("sessions = %d, want 2 after two logins", sessionCount(t, gdb))
		}

		rec := postLogoutWithCookie(t, handler, first.cookie, webOrigin, "same-origin")
		if rec.Code != http.StatusNoContent {
			t.Fatalf("logout status = %d, body = %s", rec.Code, rec.Body.String())
		}
		if sessionCount(t, gdb) != 1 {
			t.Fatalf("sessions = %d, want 1 after logout of one device", sessionCount(t, gdb))
		}

		dead := getLinksWithCookie(t, handler, first.cookie)
		assertError(t, dead, http.StatusUnauthorized, "session_expired")
		alive := getLinks(t, handler, second.token)
		if alive.Code != http.StatusOK {
			t.Fatalf("second session status = %d, body = %s", alive.Code, alive.Body.String())
		}
		aliveCookie := getLinksWithCookie(t, handler, second.cookie)
		if aliveCookie.Code != http.StatusOK {
			t.Fatalf("second cookie status = %d, body = %s", aliveCookie.Code, aliveCookie.Body.String())
		}
	})
}

func TestLogoutCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_from_web_origin_after_rewrite_host", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "logout-rewrite@example.com")

		req := httptest.NewRequest(http.MethodPost, logoutPath, nil)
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
		login := loginAccount(t, handler, "logout-curl@example.com")

		req := httptest.NewRequest(http.MethodPost, logoutPath, nil)
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_cross_site_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "logout-cross@example.com")

		req := httptest.NewRequest(http.MethodPost, logoutPath, nil)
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

func loginExisting(t *testing.T, handler http.Handler, email string) loggedInAccount {
	t.Helper()

	rec := postLogin(t, handler, `{"email":"`+email+`","password":"password1"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("login status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var got loginOK
	decodeJSON(t, rec.Body, &got)
	if got.AccessToken == "" {
		t.Fatal("expected access_token")
	}
	return loggedInAccount{token: got.AccessToken, cookie: sessionCookie(t, rec)}
}

func postLogout(t *testing.T, handler http.Handler, token string, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, logoutPath, nil)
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

func postLogoutWithCookie(t *testing.T, handler http.Handler, cookie *http.Cookie, origin, fetchSite string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, logoutPath, nil)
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

func sessionCount(t *testing.T, gdb *gorm.DB) int64 {
	t.Helper()
	var n int64
	if err := gdb.Raw("SELECT COUNT(*) FROM sessions").Scan(&n).Error; err != nil {
		t.Fatalf("count sessions: %v", err)
	}
	return n
}
