// Package main is the Linkbook HTTP API entrypoint.
//
// @title			Linkbook API
// @version		1.0
// @description	HTTP API Linkbook (сервис отложенного чтения ссылок). Логин возвращает JWT; регистрация токен не выдает. Список и сохранение ссылок требуют Bearer.
// @license.name	MIT
// @host			localhost:8080
// @BasePath		/
// @schemes		http
//
// @securityDefinitions.apikey	BearerAuth
// @in							header
// @name						Authorization
// @description				JWT access token. Format: Bearer {token}
//
// @tag.name		Users
// @tag.description	Регистрация, вход и управление аккаунтами пользователей
// @tag.name		Links
// @tag.description	Сохранение ссылок и список карточек текущего пользователя
// @tag.name		System
// @tag.description	Служебные эндпоинты: health-check и состояние инфраструктуры
package main

import (
	"log"
	"net/http"

	"linkbook/api/internal/config"
	"linkbook/api/internal/db"
	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/link"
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

	if err := gdb.AutoMigrate(&user.User{}, &link.Link{}); err != nil {
		log.Fatalf("automigrate: %v", err)
	}

	server := &http.Server{
		Addr:    cfg.Addr,
		Handler: httpapi.NewRouter(gdb, cfg.DocsDir, cfg.JWTSecret),
	}

	log.Printf("api listening on %s", cfg.Addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server: %v", err)
	}
}
