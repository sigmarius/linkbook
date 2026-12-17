package httpapi_test

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/ratelimit"
	"linkbook/api/internal/testutil"

	"github.com/golang-jwt/jwt/v5"
)

const (
	loginPath     = "/api/users/login"
	testJWTSecret = "test-jwt-secret-for-login-tdd"
)

type loginOK struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	User        struct {
		ID    string `json:"id"`
		Email string `json:"email"`
	} `json:"user"`
}

func TestLoginUser(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("success", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		reg := postRegister(t, handler, `{"email":"alice@example.com","password":"password1"}`)
		if reg.Code != http.StatusCreated {
			t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
		}
		var registered registerOK
		decodeJSON(t, reg.Body, &registered)

		rec := postLogin(t, handler, `{"email":"alice@example.com","password":"password1"}`)
		rawBody := rec.Body.String()
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rawBody)
		}
		if strings.Contains(strings.ToLower(rawBody), "password") {
			t.Fatalf("response must not mention password: %s", rawBody)
		}

		var got loginOK
		decodeJSON(t, strings.NewReader(rawBody), &got)
		if got.AccessToken == "" {
			t.Fatal("expected non-empty access_token")
		}
		if got.TokenType != "Bearer" {
			t.Fatalf("token_type = %q, want Bearer", got.TokenType)
		}
		if got.User.ID != registered.ID {
			t.Fatalf("user.id = %q, want %q", got.User.ID, registered.ID)
		}
		if got.User.Email != "alice@example.com" {
			t.Fatalf("user.email = %q, want alice@example.com", got.User.Email)
		}
		assertAccessToken(t, got.AccessToken, registered.ID)
	})

	t.Run("email_trimmed_lowercased", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		reg := postRegister(t, handler, `{"email":"user@example.com","password":"password1"}`)
		if reg.Code != http.StatusCreated {
			t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
		}

		rec := postLogin(t, handler, `{"email":"  User@Example.COM ","password":"password1"}`)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got loginOK
		decodeJSON(t, rec.Body, &got)
		if got.User.Email != "user@example.com" {
			t.Fatalf("user.email = %q, want user@example.com", got.User.Email)
		}
		if got.AccessToken == "" {
			t.Fatal("expected non-empty access_token")
		}
	})

	t.Run("password_with_emoji", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		reg := postRegister(t, handler, `{"email":"emoji-pass@example.com","password":"passw0rd😀"}`)
		if reg.Code != http.StatusCreated {
			t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
		}

		rec := postLogin(t, handler, `{"email":"emoji-pass@example.com","password":"passw0rd😀"}`)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("email_with_emoji", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postLogin(t, handler, `{"email":"😀@example.com","password":"password1"}`)
		assertError(t, rec, http.StatusBadRequest, "invalid_email")
	})

	t.Run("wrong_password", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		reg := postRegister(t, handler, `{"email":"alice@example.com","password":"password1"}`)
		if reg.Code != http.StatusCreated {
			t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
		}

		rec := postLogin(t, handler, `{"email":"alice@example.com","password":"password2"}`)
		assertError(t, rec, http.StatusUnauthorized, "invalid_credentials")
	})

	t.Run("unknown_email", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postLogin(t, handler, `{"email":"nobody@example.com","password":"password1"}`)
		assertError(t, rec, http.StatusUnauthorized, "invalid_credentials")
	})

	t.Run("empty_jwt_secret_no_credential_oracle", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		withSecret := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)
		withoutSecret := httpapi.NewRouterWithLoginLimiter(gdb, "", "", nil)

		reg := postRegister(t, withSecret, `{"email":"alice@example.com","password":"password1"}`)
		if reg.Code != http.StatusCreated {
			t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
		}

		okAttempt := postLogin(t, withoutSecret, `{"email":"alice@example.com","password":"password1"}`)
		badAttempt := postLogin(t, withoutSecret, `{"email":"alice@example.com","password":"password2"}`)
		assertError(t, okAttempt, http.StatusInternalServerError, "internal_error")
		assertError(t, badAttempt, http.StatusInternalServerError, "internal_error")
	})

	invalidEmailBodies := []struct {
		name string
		body string
	}{
		{name: "not_an_email", body: `{"email":"not-an-email","password":"password1"}`},
		{name: "empty_email", body: `{"email":"","password":"password1"}`},
		{name: "whitespace_email", body: `{"email":"   ","password":"password1"}`},
		{name: "missing_email", body: `{"password":"password1"}`},
		{name: "null_email", body: `{"email":null,"password":"password1"}`},
	}
	for _, tc := range invalidEmailBodies {
		t.Run("invalid_email_"+tc.name, func(t *testing.T) {
			testutil.TruncateUsers(t, gdb)

			rec := postLogin(t, handler, tc.body)
			assertError(t, rec, http.StatusBadRequest, "invalid_email")
		})
	}

	invalidPasswordBodies := []struct {
		name string
		body string
	}{
		{name: "missing_password", body: `{"email":"pw@example.com"}`},
		{name: "null_password", body: `{"email":"pw@example.com","password":null}`},
		{name: "too_short", body: `{"email":"pw@example.com","password":"1234567"}`},
		{name: "too_long", body: `{"email":"pw@example.com","password":"` + strings.Repeat("a", 73) + `"}`},
	}
	for _, tc := range invalidPasswordBodies {
		t.Run("invalid_password_"+tc.name, func(t *testing.T) {
			testutil.TruncateUsers(t, gdb)

			rec := postLogin(t, handler, tc.body)
			assertError(t, rec, http.StatusBadRequest, "invalid_password")
		})
	}

	t.Run("malformed_json", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postLogin(t, handler, `{"email":`)
		assertError(t, rec, http.StatusBadRequest, "invalid_body")
	})

	t.Run("empty_body", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postLogin(t, handler, ``)
		assertError(t, rec, http.StatusBadRequest, "invalid_body")
	})

	t.Run("body_too_large", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		body := `{"email":"big@example.com","password":"` + strings.Repeat("a", 2000) + `"}`
		rec := postLogin(t, handler, body)
		assertError(t, rec, http.StatusRequestEntityTooLarge, "invalid_body")
	})

	t.Run("rate_limited", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		lim := ratelimit.New(2, time.Minute)
		limited := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, lim)
		body := `{"email":"nobody@example.com","password":"password1"}`

		first := postLogin(t, limited, body)
		second := postLogin(t, limited, body)
		third := postLogin(t, limited, body)
		assertError(t, first, http.StatusUnauthorized, "invalid_credentials")
		assertError(t, second, http.StatusUnauthorized, "invalid_credentials")
		assertError(t, third, http.StatusTooManyRequests, "rate_limited")
	})

	t.Run("rate_limited_uses_forwarded_for", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		lim := ratelimit.New(2, time.Minute)
		limited := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, lim)
		body := `{"email":"nobody@example.com","password":"password1"}`

		// Same peer (proxy), different clients via X-Forwarded-For.
		a1 := postLoginWithHeaders(t, limited, body, map[string]string{"X-Forwarded-For": "203.0.113.10"})
		a2 := postLoginWithHeaders(t, limited, body, map[string]string{"X-Forwarded-For": "203.0.113.10"})
		b1 := postLoginWithHeaders(t, limited, body, map[string]string{"X-Forwarded-For": "203.0.113.20"})
		a3 := postLoginWithHeaders(t, limited, body, map[string]string{"X-Forwarded-For": "203.0.113.10"})

		assertError(t, a1, http.StatusUnauthorized, "invalid_credentials")
		assertError(t, a2, http.StatusUnauthorized, "invalid_credentials")
		assertError(t, b1, http.StatusUnauthorized, "invalid_credentials")
		assertError(t, a3, http.StatusTooManyRequests, "rate_limited")
	})
}

func postLogin(t *testing.T, handler http.Handler, body string) *httptest.ResponseRecorder {
	t.Helper()
	return postLoginWithHeaders(t, handler, body, nil)
}

func postLoginWithHeaders(t *testing.T, handler http.Handler, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, loginPath, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func assertAccessToken(t *testing.T, rawToken, wantSubject string) {
	t.Helper()

	parsed, err := jwt.ParseWithClaims(rawToken, &jwt.RegisteredClaims{}, func(token *jwt.Token) (any, error) {
		if token.Method != jwt.SigningMethodHS256 {
			t.Fatalf("alg = %v, want HS256", token.Method.Alg())
		}
		return []byte(testJWTSecret), nil
	})
	if err != nil {
		t.Fatalf("parse jwt: %v", err)
	}
	claims, ok := parsed.Claims.(*jwt.RegisteredClaims)
	if !ok || !parsed.Valid {
		t.Fatal("expected valid registered claims")
	}
	if claims.Subject != wantSubject {
		t.Fatalf("sub = %q, want %q", claims.Subject, wantSubject)
	}
	if claims.ExpiresAt == nil || !claims.ExpiresAt.After(time.Now()) {
		t.Fatalf("exp missing or already expired: %v", claims.ExpiresAt)
	}
}
