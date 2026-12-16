package httpapi_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"
	"linkbook/api/internal/user"
)

const registerPath = "/api/users/register"

type errorBody struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

type registerOK struct {
	ID    string `json:"id"`
	Email string `json:"email"`
}

func TestRegisterUser(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouter(gdb, "")

	t.Run("success", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postRegister(t, handler, `{"email":"alice@example.com","password":"password1"}`)
		rawBody := rec.Body.String()
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rawBody)
		}
		if strings.Contains(strings.ToLower(rawBody), "password") {
			t.Fatalf("response must not mention password: %s", rawBody)
		}

		var got registerOK
		decodeJSON(t, strings.NewReader(rawBody), &got)
		if got.ID == "" {
			t.Fatal("expected non-empty id")
		}
		if got.Email != "alice@example.com" {
			t.Fatalf("email = %q, want alice@example.com", got.Email)
		}

		var stored user.User
		if err := gdb.Where("email = ?", "alice@example.com").First(&stored).Error; err != nil {
			t.Fatalf("load user: %v", err)
		}
		if stored.ID != got.ID {
			t.Fatalf("db id = %q, response id = %q", stored.ID, got.ID)
		}
		if stored.PasswordHash == "" || stored.PasswordHash == "password1" {
			t.Fatalf("password_hash must be a non-plaintext hash, got %q", stored.PasswordHash)
		}
	})

	t.Run("email_trimmed_lowercased", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postRegister(t, handler, `{"email":"  User@Example.COM ","password":"password1"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got registerOK
		decodeJSON(t, rec.Body, &got)
		if got.Email != "user@example.com" {
			t.Fatalf("email = %q, want user@example.com", got.Email)
		}
	})

	t.Run("email_plus_tag_independent", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		first := postRegister(t, handler, `{"email":"user@ex.com","password":"password1"}`)
		second := postRegister(t, handler, `{"email":"user+tag@ex.com","password":"password1"}`)
		assertCreatedDistinct(t, first, second)
	})

	t.Run("email_dots_independent", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		first := postRegister(t, handler, `{"email":"user@ex.com","password":"password1"}`)
		second := postRegister(t, handler, `{"email":"u.ser@ex.com","password":"password1"}`)
		assertCreatedDistinct(t, first, second)
	})

	t.Run("password_with_emoji", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postRegister(t, handler, `{"email":"emoji-pass@example.com","password":"passw0rd😀"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("password_emoji_too_many_bytes", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		// 20 runes of U+1F600 -> 80 UTF-8 bytes, above bcrypt's 72-byte limit.
		body := `{"email":"emoji-bytes@example.com","password":"` + strings.Repeat("😀", 20) + `"}`
		rec := postRegister(t, handler, body)
		assertError(t, rec, http.StatusBadRequest, "invalid_password")
	})

	t.Run("email_with_emoji", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postRegister(t, handler, `{"email":"😀@example.com","password":"password1"}`)
		assertError(t, rec, http.StatusBadRequest, "invalid_email")
	})

	t.Run("duplicate_email", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		first := postRegister(t, handler, `{"email":"dup@example.com","password":"password1"}`)
		if first.Code != http.StatusCreated {
			t.Fatalf("first status = %d, body = %s", first.Code, first.Body.String())
		}

		second := postRegister(t, handler, `{"email":"dup@example.com","password":"password1"}`)
		assertError(t, second, http.StatusConflict, "email_taken")
	})

	t.Run("duplicate_email_case", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		first := postRegister(t, handler, `{"email":"a@b.com","password":"password1"}`)
		if first.Code != http.StatusCreated {
			t.Fatalf("first status = %d, body = %s", first.Code, first.Body.String())
		}

		second := postRegister(t, handler, `{"email":"A@B.com","password":"password1"}`)
		assertError(t, second, http.StatusConflict, "email_taken")
	})

	t.Run("duplicate_plus_tag_exact", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		first := postRegister(t, handler, `{"email":"user+tag@ex.com","password":"password1"}`)
		if first.Code != http.StatusCreated {
			t.Fatalf("first status = %d, body = %s", first.Code, first.Body.String())
		}

		second := postRegister(t, handler, `{"email":"user+tag@ex.com","password":"password1"}`)
		assertError(t, second, http.StatusConflict, "email_taken")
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

			rec := postRegister(t, handler, tc.body)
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

			rec := postRegister(t, handler, tc.body)
			assertError(t, rec, http.StatusBadRequest, "invalid_password")
		})
	}

	t.Run("password_min_ok", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postRegister(t, handler, `{"email":"min@example.com","password":"12345678"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("password_max_ok", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		body := `{"email":"max@example.com","password":"` + strings.Repeat("a", 72) + `"}`
		rec := postRegister(t, handler, body)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("malformed_json", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postRegister(t, handler, `{"email":`)
		assertError(t, rec, http.StatusBadRequest, "invalid_body")
	})

	t.Run("empty_body", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		rec := postRegister(t, handler, ``)
		assertError(t, rec, http.StatusBadRequest, "invalid_body")
	})

	t.Run("body_too_large", func(t *testing.T) {
		testutil.TruncateUsers(t, gdb)

		// Over maxRegisterBodyBytes (1024) so MaxBytesReader rejects before field validation.
		body := `{"email":"big@example.com","password":"` + strings.Repeat("a", 2000) + `"}`
		rec := postRegister(t, handler, body)
		assertError(t, rec, http.StatusRequestEntityTooLarge, "invalid_body")
	})
}

func postRegister(t *testing.T, handler http.Handler, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, registerPath, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func decodeJSON(t *testing.T, r io.Reader, dst any) {
	t.Helper()
	if err := json.NewDecoder(r).Decode(dst); err != nil {
		t.Fatalf("decode json: %v", err)
	}
}

func assertCreatedDistinct(t *testing.T, first, second *httptest.ResponseRecorder) {
	t.Helper()

	if first.Code != http.StatusCreated {
		t.Fatalf("first status = %d, body = %s", first.Code, first.Body.String())
	}
	if second.Code != http.StatusCreated {
		t.Fatalf("second status = %d, body = %s", second.Code, second.Body.String())
	}

	var a, b registerOK
	decodeJSON(t, first.Body, &a)
	decodeJSON(t, second.Body, &b)
	if a.ID == "" || b.ID == "" {
		t.Fatal("expected non-empty ids")
	}
	if a.ID == b.ID {
		t.Fatalf("expected distinct ids, both %q", a.ID)
	}
}

func assertError(t *testing.T, rec *httptest.ResponseRecorder, status int, code string) {
	t.Helper()

	if rec.Code != status {
		t.Fatalf("status = %d, want %d; body = %s", rec.Code, status, rec.Body.String())
	}

	var got errorBody
	decodeJSON(t, rec.Body, &got)
	if got.Error.Code != code {
		t.Fatalf("error.code = %q, want %q; body = %s", got.Error.Code, code, rec.Body.String())
	}
	if got.Error.Message == "" {
		t.Fatal("expected non-empty error.message")
	}
}
