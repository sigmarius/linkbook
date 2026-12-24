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
	// JWTSecret signs HS256 access tokens for login.
	JWTSecret string
	// MCPDevUserEmail is the temporary owner of every /mcp call.
	// Empty leaves the MCP route disabled until token auth replaces this.
	MCPDevUserEmail string
}

// FromEnv loads config from environment variables.
// Returns an error if required values are missing.
func FromEnv() (Config, error) {
	cfg := Config{
		DatabaseURL:     os.Getenv("DATABASE_URL"),
		Addr:            os.Getenv("API_ADDR"),
		DocsDir:         os.Getenv("API_DOCS_DIR"),
		JWTSecret:       os.Getenv("JWT_SECRET"),
		MCPDevUserEmail: os.Getenv("MCP_DEV_USER_EMAIL"),
	}
	if cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.JWTSecret == "" {
		return Config{}, fmt.Errorf("JWT_SECRET is required")
	}
	if cfg.Addr == "" {
		cfg.Addr = ":8080"
	}
	return cfg, nil
}
