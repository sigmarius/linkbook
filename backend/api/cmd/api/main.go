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
// @tag.name		MCP tokens
// @tag.description	Выдача, список и отзыв личных MCP-токенов текущего пользователя. Методы требуют cookie или Bearer серверной сессии. Сам /mcp этими токенами открывается отдельно и в эту спецификацию не входит.
// @tag.name		System
// @tag.description	Служебные эндпоинты: health-check и состояние инфраструктуры
//
// @securitydefinitions.bearerauth	BearerAuth
// @description					Секрет серверной сессии; клиент передает заголовок Authorization: Bearer {access_token}.
package main

import (
	"log"
	"net/http"

	"linkbook/api/internal/config"
	"linkbook/api/internal/db"
	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/link"
	"linkbook/api/internal/mcpserver"
	"linkbook/api/internal/mcptoken"
	"linkbook/api/internal/session"
	"linkbook/api/internal/user"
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

	if err := gdb.AutoMigrate(&user.User{}, &link.Link{}, &session.Session{}, &mcptoken.Token{}); err != nil {
		log.Fatalf("automigrate: %v", err)
	}
	if err := link.BackfillReadyReadingMinutes(gdb); err != nil {
		log.Fatalf("backfill reading minutes: %v", err)
	}

	handler := httpapi.NewRouter(gdb, cfg.DocsDir, cfg.JWTSecret)
	mux := http.NewServeMux()
	mux.Handle("/mcp", mcpserver.NewHandler(link.NewService(link.NewRepository(gdb)), mcptoken.NewStore(gdb)))
	mux.Handle("/", handler)
	handler = mux
	log.Printf("mcp: enabled on /mcp")

	server := &http.Server{
		Addr:    cfg.Addr,
		Handler: handler,
	}

	log.Printf("api listening on %s", cfg.Addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server: %v", err)
	}
}

// cookieAuthScheme keeps the cookie security scheme in its own comment block.
// swag v2 stores every scheme from one block under the first definition name.
//
// @securitydefinitions.apikey	CookieAuth
// @in							cookie
// @name						linkbook_session
// @description				HttpOnly cookie серверной сессии, которую ставит POST /api/users/login.
var cookieAuthScheme int
