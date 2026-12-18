package fetch_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"linkbook/worker/internal/fetch"
)

func TestFetchReturnsBodyOnOK(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("User-Agent") == "" {
			t.Error("expected User-Agent")
		}
		_, _ = w.Write([]byte("<html>ok</html>"))
	}))
	t.Cleanup(server.Close)

	got, err := fetch.New(2*time.Second).Fetch(context.Background(), server.URL)
	if err != nil {
		t.Fatalf("Fetch: %v", err)
	}
	if got != "<html>ok</html>" {
		t.Fatalf("body = %q", got)
	}
}

func TestFetchErrorOnHTTPFailure(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	}))
	t.Cleanup(server.Close)

	_, err := fetch.New(2*time.Second).Fetch(context.Background(), server.URL)
	if err == nil {
		t.Fatal("expected error on HTTP 404")
	}
}
