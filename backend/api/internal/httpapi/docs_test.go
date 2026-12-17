package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"
)

func TestDocsIndex(t *testing.T) {
	gdb := testutil.OpenDB(t)

	dir := t.TempDir()
	index := filepath.Join(dir, "index.html")
	if err := os.WriteFile(index, []byte("<html>redoc</html>"), 0o644); err != nil {
		t.Fatalf("write index: %v", err)
	}

	handler := httpapi.NewRouter(gdb, dir, "")

	t.Run("redirect_docs", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/docs", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusFound {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusFound)
		}
		if loc := rec.Header().Get("Location"); loc != "/docs/" {
			t.Fatalf("Location = %q, want /docs/", loc)
		}
	})

	t.Run("serve_index", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/docs/", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		if got := rec.Body.String(); got != "<html>redoc</html>" {
			t.Fatalf("body = %q", got)
		}
	})
}
