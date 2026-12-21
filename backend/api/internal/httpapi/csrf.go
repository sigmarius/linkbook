package httpapi

import (
	"net/http"
	"net/url"
	"strings"
)

var trustedWebOrigins = []string{
	"http://localhost:3000",
	"http://127.0.0.1:3000",
}

// csrfProtect rejects cross-site mutating requests that carry the session cookie.
// Postman and curl omit Origin and Sec-Fetch-Site, so they are not blocked.
// After Next rewrite Host is the API, so Origin is compared with the web origin,
// not with r.Host (ADR 0009).
func csrfProtect(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if sessionCookieValue(r) != "" && !csrfAllowed(r) {
			writeError(w, http.StatusForbidden, "csrf_rejected", "cross-site request blocked")
			return
		}
		next(w, r)
	}
}

func csrfAllowed(r *http.Request) bool {
	if site := strings.ToLower(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site"))); site != "" {
		switch site {
		case "same-origin", "same-site", "none":
			return true
		default:
			return false
		}
	}

	if origin := strings.TrimSpace(r.Header.Get("Origin")); origin != "" {
		return originTrusted(origin)
	}

	if referer := strings.TrimSpace(r.Header.Get("Referer")); referer != "" {
		parsed, err := url.Parse(referer)
		if err != nil || parsed.Scheme == "" || parsed.Host == "" {
			return false
		}
		return originTrusted(parsed.Scheme + "://" + parsed.Host)
	}

	return true
}

func originTrusted(origin string) bool {
	for _, trusted := range trustedWebOrigins {
		if strings.EqualFold(origin, trusted) {
			return true
		}
	}
	return false
}
