package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"linkbook/api/internal/session"
)

// requireAuth accepts the session cookie, otherwise Bearer of the same server session.
// Missing secret: 401 unauthorized. Presented dead secret: 401 session_expired.
// A dead cookie is cleared on the response.
func requireAuth(sessions *session.Store, next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		raw, fromCookie := presentedSessionSecret(r)
		if raw == "" {
			writeError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		userID, err := sessions.UserIDBySecret(raw)
		if err != nil {
			if fromCookie {
				clearSessionCookie(w)
			}
			if errors.Is(err, session.ErrInvalid) {
				writeError(w, http.StatusUnauthorized, "session_expired", "session expired")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		next(w, r, userID)
	}
}

func presentedSessionSecret(r *http.Request) (secret string, fromCookie bool) {
	if cookie := sessionCookieValue(r); cookie != "" {
		return cookie, true
	}
	if bearer := bearerToken(r.Header.Get("Authorization")); bearer != "" {
		return bearer, false
	}
	return "", false
}

func bearerToken(header string) string {
	const prefix = "Bearer "
	if len(header) < len(prefix) || !strings.EqualFold(header[:len(prefix)], prefix) {
		return ""
	}
	return strings.TrimSpace(header[len(prefix):])
}
