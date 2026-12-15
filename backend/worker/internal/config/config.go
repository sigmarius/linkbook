package config

import "os"

// Config holds runtime settings for the worker process.
type Config struct {
	// DatabaseURL is reserved for future job persistence; optional on the stub.
	DatabaseURL string
}

// FromEnv loads config from environment variables.
func FromEnv() Config {
	return Config{
		DatabaseURL: os.Getenv("DATABASE_URL"),
	}
}
