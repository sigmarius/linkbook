package urlnormalize

import (
	"errors"
	"testing"
)

func TestNormalizeURL(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		raw     string
		want    string
		wantErr error
	}{
		{
			name: "already_normalized",
			raw:  "https://example.com",
			want: "https://example.com",
		},
		{
			name: "http_to_https",
			raw:  "http://example.com",
			want: "https://example.com",
		},
		{
			name: "scheme_missing",
			raw:  "example.com",
			want: "https://example.com",
		},
		{
			name: "strip_utm_fragment_lowercase_host_trim_slash",
			raw:  "https://Example.COM/Path/?utm_source=x&q=1#content",
			want: "https://example.com/Path?q=1",
		},
		{
			name: "strip_fbclid_keep_other_query",
			raw:  "https://example.com/?fbclid=abc&id=5",
			want: "https://example.com?id=5",
		},
		{
			name: "strip_gclid_and_mailchimp",
			raw:  "https://example.com/a?gclid=1&mc_cid=2&mc_eid=3&keep=yes",
			want: "https://example.com/a?keep=yes",
		},
		{
			name: "strip_ysclid_keep_other_query",
			raw:  "https://habr.com/ru/articles/724556/?ysclid=mxri95suwg229120725&from=feed",
			want: "https://habr.com/ru/articles/724556?from=feed",
		},
		{
			name: "keep_www",
			raw:  "https://www.example.com/page",
			want: "https://www.example.com/page",
		},
		{
			name:    "not_a_url",
			raw:     "not a url",
			wantErr: ErrInvalidURL,
		},
		{
			name:    "empty",
			raw:     "",
			wantErr: ErrInvalidURL,
		},
		{
			name:    "whitespace_only",
			raw:     "   ",
			wantErr: ErrInvalidURL,
		},
		{
			name:    "bad_scheme_separator",
			raw:     "://bad",
			wantErr: ErrInvalidURL,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := NormalizeURL(tt.raw)
			if tt.wantErr != nil {
				if !errors.Is(err, tt.wantErr) {
					t.Fatalf("NormalizeURL(%q) error = %v, want %v", tt.raw, err, tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("NormalizeURL(%q) unexpected error: %v", tt.raw, err)
			}
			if got != tt.want {
				t.Fatalf("NormalizeURL(%q) = %q, want %q", tt.raw, got, tt.want)
			}
		})
	}
}
