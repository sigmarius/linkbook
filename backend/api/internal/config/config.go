package config

import (
	"fmt"
	"os"
)

// Config holds runtime settings for the API process.
type Config struct {
	// DatabaseURL is a GORM/pgx DSN, for example:
	// host=db user=linkbook password=linkbook dbname=linkbook port=5432 sslmode=disable
	DatabaseURL string
	// Addr is the HTTP listen address, for example ":8080".
	Addr string
	// DocsDir is the directory with ReDoc HTML (index.html). Empty disables /docs.
	DocsDir string
}

// FromEnv loads config from environment variables.
// Returns an error if required values are missing.
func FromEnv() (Config, error) {
	cfg := Config{
		DatabaseURL: os.Getenv("DATABASE_URL"),
		Addr:        os.Getenv("API_ADDR"),
		DocsDir:     os.Getenv("API_DOCS_DIR"),
	}
	if cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.Addr == "" {
		cfg.Addr = ":8080"
	}
	return cfg, nil
}
