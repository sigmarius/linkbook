package httpapi

import (
	"net/http"
	"time"

	"linkbook/api/internal/link"
	"linkbook/api/internal/mcptoken"
	"linkbook/api/internal/ratelimit"
	"linkbook/api/internal/session"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

const (
	loginRateLimit  = 10
	loginRateWindow = time.Minute
)

// NewRouter builds the HTTP mux for the API.
// docsDir is the filesystem path to ReDoc assets (docs/api); empty disables /docs.
// jwtSecret is kept for login misconfiguration checks; empty makes every credentialed login attempt return 500
// (no 401/500 oracle). Production loads a non-empty value via JWT_SECRET.
// Login is limited to loginRateLimit attempts per client IP per loginRateWindow.
func NewRouter(gdb *gorm.DB, docsDir, jwtSecret string) http.Handler {
	return NewRouterWithLoginLimiter(gdb, docsDir, jwtSecret, ratelimit.New(loginRateLimit, loginRateWindow))
}

// NewRouterWithLoginLimiter is like NewRouter but uses the given login limiter.
// Pass nil to disable login rate limiting (tests).
func NewRouterWithLoginLimiter(gdb *gorm.DB, docsDir, jwtSecret string, loginLimiter *ratelimit.Limiter) http.Handler {
	repo := user.NewRepository(gdb)
	svc := user.NewService(repo)
	sessions := session.NewStore(gdb)
	linkSvc := link.NewService(link.NewRepository(gdb))
	mcpTokens := mcptoken.NewStore(gdb)
	auth := func(next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
		return requireAuth(sessions, next)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", healthHandler(gdb))
	mux.HandleFunc("POST /api/users/register", registerUserHandler(svc))
	mux.HandleFunc("POST /api/users/login", loginUserHandler(svc, sessions, jwtSecret, loginLimiter))
	mux.HandleFunc("GET /api/users/me", auth(meHandler(svc)))
	mux.HandleFunc("POST /api/users/logout", csrfProtect(auth(logoutHandler(sessions))))
	mux.HandleFunc("POST /api/users/password", csrfProtect(auth(changePasswordHandler(svc, gdb))))
	mux.HandleFunc("GET /api/mcp-tokens", auth(listMCPTokensHandler(mcpTokens)))
	mux.HandleFunc("POST /api/mcp-tokens", csrfProtect(auth(createMCPTokenHandler(mcpTokens))))
	mux.HandleFunc("DELETE /api/mcp-tokens/{id}", csrfProtect(auth(deleteMCPTokenHandler(mcpTokens))))
	mux.HandleFunc("POST /api/links", csrfProtect(auth(createLinkHandler(linkSvc))))
	mux.HandleFunc("GET /api/links", auth(listLinksHandler(linkSvc)))
	mux.HandleFunc("GET /api/links/{id}", auth(getLinkHandler(linkSvc)))
	mux.HandleFunc("DELETE /api/links/{id}", csrfProtect(auth(deleteLinkHandler(linkSvc))))
	mux.HandleFunc("POST /api/links/{id}/retry", csrfProtect(auth(retryLinkHandler(linkSvc))))
	mux.HandleFunc("POST /api/links/{id}/summary", csrfProtect(auth(generateSummaryHandler(linkSvc))))
	mux.HandleFunc("POST /api/links/{id}/view", csrfProtect(auth(viewLinkHandler(linkSvc))))
	mux.HandleFunc("POST /api/links/{id}/read", csrfProtect(auth(readLinkHandler(linkSvc))))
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
