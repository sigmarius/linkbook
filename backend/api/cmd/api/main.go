// Package main is the Linkbook HTTP API entrypoint.
//
// @title			Linkbook API
// @version		1.0
// @description	HTTP API Linkbook (сервис отложенного чтения ссылок). Логин создает серверную сессию на 30 дней, ставит cookie и возвращает access_token. Регистрация сессию не выдает. Закрытые методы принимают cookie или Bearer той же сессии.
// @license.name	MIT
// @servers.url	http://localhost:8080
// @servers.description	Локальная разработка
//
// @tag.name		Users
// @tag.description	Регистрация, вход, текущий пользователь, выход из текущей сессии и смена пароля
// @tag.name		Links
// @tag.description	Сохранение, список, фильтр непрочитанных, чтение, пометка "прочитано" и удаление карточек текущего пользователя. Все методы требуют cookie или Bearer серверной сессии.
// @tag.name		System
// @tag.description	Служебные эндпоинты: health-check и состояние инфраструктуры
//
// @securitydefinitions.bearerauth	BearerAuth
// @description					Секрет серверной сессии; клиент передает заголовок Authorization: Bearer {access_token}.
package main

import (
	"log"
	"net/http"
	"strings"

	"linkbook/api/internal/config"
	"linkbook/api/internal/db"
	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/link"
	"linkbook/api/internal/mcpserver"
	"linkbook/api/internal/session"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

func main() {
	cfg, err := config.FromEnv()
	if err != nil {
		log.Fatalf("config: %v", err)
	}

	gdb, err := db.Open(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("database: %v", err)
	}

	if err := gdb.AutoMigrate(&user.User{}, &link.Link{}, &session.Session{}); err != nil {
		log.Fatalf("automigrate: %v", err)
	}
	if err := link.BackfillReadyReadingMinutes(gdb); err != nil {
		log.Fatalf("backfill reading minutes: %v", err)
	}

	handler := httpapi.NewRouter(gdb, cfg.DocsDir, cfg.JWTSecret)
	if mcpHandler := mcpHandlerFromEnv(gdb, cfg.MCPDevUserEmail); mcpHandler != nil {
		mux := http.NewServeMux()
		mux.Handle("/mcp", mcpHandler)
		mux.Handle("/", handler)
		handler = mux
	}

	server := &http.Server{
		Addr:    cfg.Addr,
		Handler: handler,
	}

	log.Printf("api listening on %s", cfg.Addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server: %v", err)
	}
}

// mcpHandlerFromEnv enables /mcp only when the temporary development owner exists.
// Empty email or a missing user leaves MCP off and writes one log line explaining why.
// Temporary: every MCP call acts as this user. Replace with a user token later.
func mcpHandlerFromEnv(gdb *gorm.DB, email string) http.Handler {
	email = strings.TrimSpace(email)
	if email == "" {
		log.Printf("mcp: disabled because MCP_DEV_USER_EMAIL is not set")
		return nil
	}

	users := user.NewService(user.NewRepository(gdb))
	owner, err := users.ByEmail(email)
	if err != nil {
		log.Printf("mcp: disabled because MCP_DEV_USER_EMAIL does not match a registered user")
		return nil
	}

	links := link.NewService(link.NewRepository(gdb))
	log.Printf("mcp: enabled on /mcp")
	return mcpserver.NewHandler(links, owner.ID)
}

// cookieAuthScheme keeps the cookie security scheme in its own comment block.
// swag v2 stores every scheme from one block under the first definition name.
//
// @securitydefinitions.apikey	CookieAuth
// @in							cookie
// @name						linkbook_session
// @description				HttpOnly cookie серверной сессии, которую ставит POST /api/users/login.
var cookieAuthScheme int
