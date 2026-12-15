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
}

// FromEnv loads config from environment variables.
// Returns an error if required values are missing.
func FromEnv() (Config, error) {
	cfg := Config{
		DatabaseURL: os.Getenv("DATABASE_URL"),
		Addr:        os.Getenv("API_ADDR"),
	}
	if cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.Addr == "" {
		cfg.Addr = ":8080"
	}
	return cfg, nil
}
