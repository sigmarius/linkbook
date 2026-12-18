package urlnormalize

import (
	"errors"
	"net"
	"net/url"
	"strings"
)

// ErrInvalidURL is returned when the input is empty, whitespace-only, or not a usable URL.
var ErrInvalidURL = errors.New("invalid URL")

var trackingQueryKeys = map[string]struct{}{
	"fbclid": {},
	"gclid":  {},
	"mc_cid": {},
	"mc_eid": {},
	"ysclid": {},
}

// NormalizeURL returns a canonical https URL: lowercase host, no fragment,
// tracking query params stripped, trailing slash removed from non-root paths.
// A missing scheme is treated as https; http is upgraded to https.
func NormalizeURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", ErrInvalidURL
	}

	if !hasHTTPScheme(raw) {
		if strings.HasPrefix(raw, "://") {
			return "", ErrInvalidURL
		}
		raw = "https://" + raw
	}

	u, err := url.Parse(raw)
	if err != nil {
		return "", ErrInvalidURL
	}

	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", ErrInvalidURL
	}

	u.Scheme = "https"
	u.Host = strings.ToLower(u.Host)
	u.Fragment = ""
	u.RawFragment = ""
	u.ForceQuery = false

	if !looksLikeHost(u.Host) {
		return "", ErrInvalidURL
	}

	q := u.Query()
	for key := range q {
		if isTrackingQueryKey(key) {
			q.Del(key)
		}
	}
	u.RawQuery = q.Encode()

	if u.Path == "/" {
		// Root path without a slash: https://example.com?q=1, not .../?q=1.
		u.Path = ""
	} else {
		u.Path = strings.TrimRight(u.Path, "/")
	}

	return u.String(), nil
}

func hasHTTPScheme(raw string) bool {
	lower := strings.ToLower(raw)
	return strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://")
}

func isTrackingQueryKey(key string) bool {
	lower := strings.ToLower(key)
	if strings.HasPrefix(lower, "utm_") {
		return true
	}
	_, ok := trackingQueryKeys[lower]
	return ok
}

func looksLikeHost(host string) bool {
	if host == "" || strings.ContainsAny(host, " /?#") {
		return false
	}

	hostname := host
	if h, _, err := net.SplitHostPort(host); err == nil {
		hostname = h
	}
	hostname = strings.Trim(hostname, "[]")

	if hostname == "localhost" {
		return true
	}
	return strings.Contains(hostname, ".")
}
