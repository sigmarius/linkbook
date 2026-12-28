package config

import "os"

// Config holds runtime settings for the worker process.
type Config struct {
	// DatabaseURL is the Postgres DSN shared with the API.
	DatabaseURL string
	// SummaryAPIBaseURL is the OpenAI-compatible API root without /chat/completions.
	SummaryAPIBaseURL string
	// SummaryAPIKey is the model provider key. Empty means generation is not configured.
	SummaryAPIKey string
	// SummaryModel is the model name sent in Chat Completions.
	SummaryModel string
}

// FromEnv loads config from environment variables.
func FromEnv() Config {
	return Config{
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		SummaryAPIBaseURL: os.Getenv("SUMMARY_API_BASE_URL"),
		SummaryAPIKey:     os.Getenv("SUMMARY_API_KEY"),
		SummaryModel:      os.Getenv("SUMMARY_MODEL"),
	}
}
