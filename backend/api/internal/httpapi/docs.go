package httpapi

import (
	"net/http"
	"os"
	"path/filepath"
)

// mountDocs serves ReDoc and related files from docsDir under /docs/.
// No-op when docsDir is empty or missing.
func mountDocs(mux *http.ServeMux, docsDir string) {
	if docsDir == "" {
		return
	}
	if st, err := os.Stat(docsDir); err != nil || !st.IsDir() {
		return
	}
	// Ensure we can resolve the directory even if a relative path is given.
	abs, err := filepath.Abs(docsDir)
	if err != nil {
		return
	}

	fileServer := http.FileServer(http.Dir(abs))
	mux.Handle("GET /docs/", http.StripPrefix("/docs/", fileServer))
	mux.HandleFunc("GET /docs", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/docs/", http.StatusFound)
	})
}
