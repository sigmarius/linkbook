package httpapi

import (
	"net/http"
	"strings"

	"linkbook/api/internal/auth"
)

// requireAuth rejects requests without a valid Bearer access token.
// On success it calls next with the token subject as the owner id.
func requireAuth(jwtSecret string, next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		raw := bearerToken(r.Header.Get("Authorization"))
		userID, err := auth.ParseAccessToken(jwtSecret, raw)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		next(w, r, userID)
	}
}

func bearerToken(header string) string {
	const prefix = "Bearer "
	if len(header) < len(prefix) || !strings.EqualFold(header[:len(prefix)], prefix) {
		return ""
	}
	return strings.TrimSpace(header[len(prefix):])
}
