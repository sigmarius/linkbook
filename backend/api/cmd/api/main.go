package main

import (
	"log"
	"net/http"

	"linkbook/api/internal/config"
	"linkbook/api/internal/db"
	"linkbook/api/internal/httpapi"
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

	server := &http.Server{
		Addr:    cfg.Addr,
		Handler: httpapi.NewRouter(gdb),
	}

	log.Printf("api listening on %s", cfg.Addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server: %v", err)
	}
}
