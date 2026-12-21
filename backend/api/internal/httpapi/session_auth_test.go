package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

const (
	sessionCookieName = "linkbook_session"
	mePath            = "/api/users/me"
	webOrigin         = "http://localhost:3000"
)

func TestLoginSetsSessionCookie(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)
	testutil.TruncateUsers(t, gdb)

	reg := postRegister(t, handler, `{"email":"cookie@example.com","password":"password1"}`)
	if reg.Code != http.StatusCreated {
		t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
	}

	rec := postLogin(t, handler, `{"email":"cookie@example.com","password":"password1"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("login status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var got loginOK
	decodeJSON(t, rec.Body, &got)
	if got.AccessToken == "" {
		t.Fatal("expected access_token")
	}

	cookie := sessionCookie(t, rec)
	if cookie.Value == "" {
		t.Fatal("expected session cookie value")
	}
	if cookie.Value != got.AccessToken {
		t.Fatal("cookie secret must match access_token of the same server session")
	}
	if !cookie.HttpOnly {
		t.Fatal("session cookie must be HttpOnly")
	}
	if !cookie.Secure {
		t.Fatal("session cookie must be Secure")
	}
	if cookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("SameSite = %v, want Lax", cookie.SameSite)
	}
	if cookie.Path != "/" {
		t.Fatalf("Path = %q, want /", cookie.Path)
	}
	if cookie.Domain != "" {
		t.Fatalf("Domain = %q, want empty host-only cookie", cookie.Domain)
	}
	wantMaxAge := int((30 * 24 * time.Hour).Seconds())
	if cookie.MaxAge != wantMaxAge {
		t.Fatalf("MaxAge = %d, want %d", cookie.MaxAge, wantMaxAge)
	}

	var expiresAt time.Time
	if err := gdb.Raw("SELECT expires_at FROM sessions LIMIT 1").Scan(&expiresAt).Error; err != nil {
		t.Fatalf("lookup expires_at: %v", err)
	}
	if expiresAt.Before(time.Now().Add(29*24*time.Hour)) || expiresAt.After(time.Now().Add(31*24*time.Hour)) {
		t.Fatalf("expires_at = %v, want about 30 days from now", expiresAt)
	}

	var storedHash string
	if err := gdb.Raw("SELECT secret_hash FROM sessions LIMIT 1").Scan(&storedHash).Error; err != nil {
		t.Fatalf("lookup secret_hash: %v", err)
	}
	if storedHash == "" || storedHash == cookie.Value {
		t.Fatal("sessions.secret_hash must store a hash, not the raw secret")
	}
}

func TestCookieAndBearerAuth(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_lists_links_and_me", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "cookie-auth@example.com")

		list := getLinksWithCookie(t, handler, login.cookie)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}

		me := getMeWithCookie(t, handler, login.cookie)
		if me.Code != http.StatusOK {
			t.Fatalf("me status = %d, body = %s", me.Code, me.Body.String())
		}
		var user loginOK
		decodeJSON(t, me.Body, &user.User)
		if user.User.Email != "cookie-auth@example.com" {
			t.Fatalf("me email = %q", user.User.Email)
		}
		if strings.Contains(strings.ToLower(me.Body.String()), "password") {
			t.Fatalf("me must not mention password: %s", me.Body.String())
		}
	})

	t.Run("bearer_lists_links_and_me", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "bearer-auth@example.com")

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}

		me := getMe(t, handler, token)
		if me.Code != http.StatusOK {
			t.Fatalf("me status = %d, body = %s", me.Code, me.Body.String())
		}
	})

	t.Run("cookie_wins_over_bearer", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		first := loginAccount(t, handler, "cookie-first@example.com")
		secondToken := registerAndLogin(t, handler, "cookie-second@example.com")

		req := httptest.NewRequest(http.MethodGet, mePath, nil)
		req.AddCookie(first.cookie)
		req.Header.Set("Authorization", "Bearer "+secondToken)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var got struct {
			Email string `json:"email"`
		}
		decodeJSON(t, rec.Body, &got)
		if got.Email != "cookie-first@example.com" {
			t.Fatalf("email = %q, want cookie owner", got.Email)
		}
	})
}

func TestClosedAPIUnauthorizedAndExpired(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("me_without_secret", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		rec := getMe(t, handler, "")
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("list_without_secret", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		rec := getLinks(t, handler, "")
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("expired_cookie", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "expired-cookie@example.com")
		expireSessions(t, gdb)

		rec := getLinksWithCookie(t, handler, login.cookie)
		assertError(t, rec, http.StatusUnauthorized, "session_expired")
		cleared := sessionCookie(t, rec)
		if cleared.Value != "" || cleared.MaxAge >= 0 {
			t.Fatalf("expired cookie response must clear session cookie, got value=%q MaxAge=%d", cleared.Value, cleared.MaxAge)
		}
	})

	t.Run("expired_bearer", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "expired-bearer@example.com")
		expireSessions(t, gdb)

		rec := getLinks(t, handler, token)
		assertError(t, rec, http.StatusUnauthorized, "session_expired")
	})

	t.Run("unknown_bearer", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		rec := getLinks(t, handler, "not-a-session-secret")
		assertError(t, rec, http.StatusUnauthorized, "session_expired")
	})

	t.Run("unknown_cookie", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		rec := getLinksWithCookie(t, handler, &http.Cookie{Name: sessionCookieName, Value: "dead-secret"})
		assertError(t, rec, http.StatusUnauthorized, "session_expired")
		cleared := sessionCookie(t, rec)
		if cleared.Value != "" || cleared.MaxAge >= 0 {
			t.Fatalf("unknown cookie must be cleared, got value=%q MaxAge=%d", cleared.Value, cleared.MaxAge)
		}
	})
}

func TestCreateLinkCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_from_web_origin", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-web@example.com")

		req := httptest.NewRequest(http.MethodPost, linksPath, strings.NewReader(`{"url":"https://example.com/csrf-web"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", webOrigin)
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("bearer_without_origin_like_postman", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "csrf-postman@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/csrf-postman"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_cross_site_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-cross@example.com")

		req := httptest.NewRequest(http.MethodPost, linksPath, strings.NewReader(`{"url":"https://example.com/csrf-cross"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")
	})
}

type loggedInAccount struct {
	token  string
	cookie *http.Cookie
}

func loginAccount(t *testing.T, handler http.Handler, email string) loggedInAccount {
	t.Helper()

	reg := postRegister(t, handler, `{"email":"`+email+`","password":"password1"}`)
	if reg.Code != http.StatusCreated {
		t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
	}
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

func sessionCookie(t *testing.T, rec *httptest.ResponseRecorder) *http.Cookie {
	t.Helper()
	for _, cookie := range rec.Result().Cookies() {
		if cookie.Name == sessionCookieName {
			return cookie
		}
	}
	t.Fatalf("missing %s cookie; headers = %v", sessionCookieName, rec.Header().Values("Set-Cookie"))
	return nil
}

func getLinksWithCookie(t *testing.T, handler http.Handler, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, linksPath, nil)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func getMe(t *testing.T, handler http.Handler, token string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, mePath, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func getMeWithCookie(t *testing.T, handler http.Handler, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, mePath, nil)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func expireSessions(t *testing.T, gdb *gorm.DB) {
	t.Helper()
	if err := gdb.Exec("UPDATE sessions SET expires_at = NOW() - INTERVAL '1 hour'").Error; err != nil {
		t.Fatalf("expire sessions: %v", err)
	}
}
