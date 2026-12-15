package httpapi

import (
	"encoding/json"
	"net/http"

	"gorm.io/gorm"
)

// NewRouter builds the HTTP mux for the API.
func NewRouter(gdb *gorm.DB) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", healthHandler(gdb))
	return mux
}

func healthHandler(gdb *gorm.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		status := "ok"
		dbStatus := "ok"

		sqlDB, err := gdb.DB()
		if err != nil || sqlDB.Ping() != nil {
			status = "degraded"
			dbStatus = "unavailable"
			w.WriteHeader(http.StatusServiceUnavailable)
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"status":   status,
			"database": dbStatus,
		})
	}
}
