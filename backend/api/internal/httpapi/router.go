package httpapi

import (
	"net/http"

	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

// NewRouter builds the HTTP mux for the API.
// docsDir is the filesystem path to ReDoc assets (docs/api); empty disables /docs.
func NewRouter(gdb *gorm.DB, docsDir string) http.Handler {
	repo := user.NewRepository(gdb)
	svc := user.NewService(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", healthHandler(gdb))
	mux.HandleFunc("POST /api/users/register", registerUserHandler(svc))
	mountDocs(mux, docsDir)
	return mux
}

// healthHandler serves GET /health.
//
// @Summary		Health check
// @Description	Показывает, что API жив и принимает ли соединения база данных.
// @Tags			System
// @ID				getHealth
// @Produce		json
// @Success		200	{object}	HealthResponse
// @Failure		503	{object}	HealthResponse
// @Router			/health [get]
func healthHandler(gdb *gorm.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		status := "ok"
		dbStatus := "ok"
		code := http.StatusOK

		sqlDB, err := gdb.DB()
		if err != nil || sqlDB.Ping() != nil {
			status = "degraded"
			dbStatus = "unavailable"
			code = http.StatusServiceUnavailable
		}

		writeJSON(w, code, HealthResponse{
			Status:   status,
			Database: dbStatus,
		})
	}
}
