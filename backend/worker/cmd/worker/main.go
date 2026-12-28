package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"linkbook/worker/internal/config"
	"linkbook/worker/internal/fetch"
	"linkbook/worker/internal/process"
	"linkbook/worker/internal/store"
	"linkbook/worker/internal/summary"
)

func main() {
	cfg := config.FromEnv()
	if cfg.DatabaseURL == "" {
		log.Fatal("DATABASE_URL is required")
	}

	pg, err := store.Open(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("database: %v", err)
	}

	worker := &process.Worker{
		Store:   pg,
		Fetcher: fetch.New(20 * time.Second),
		GenerateSummary: func(ctx context.Context, card process.Card) process.SummaryResult {
			got := summary.Generate(ctx, summary.Config{
				BaseURL: cfg.SummaryAPIBaseURL,
				APIKey:  cfg.SummaryAPIKey,
				Model:   cfg.SummaryModel,
			}, summary.Article{
				Title: card.Title,
				HTML:  card.HTML,
			})
			return process.SummaryResult{Text: got.Text, ErrorCode: got.ErrorCode}
		},
	}

	log.Printf("worker started")

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)

	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	reapOnce := func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		now := time.Now().UTC()
		n, err := pg.ReapExpired(ctx, now)
		if err != nil {
			log.Printf("reap: %v", err)
			return
		}
		if n > 0 {
			log.Printf("reaped %d expired card(s)", n)
		}
		summaries, err := pg.ReapExpiredSummaries(ctx, now)
		if err != nil {
			log.Printf("reap summaries: %v", err)
			return
		}
		if summaries > 0 {
			log.Printf("reaped %d expired summary(ies)", summaries)
		}
	}

	processOnce := func() {
		reapOnce()
		extractCtx, extractCancel := context.WithTimeout(context.Background(), process.ProcessingTimeout)
		claimed, err := worker.RunOnce(extractCtx)
		extractCancel()
		if err != nil {
			log.Printf("process: %v", err)
			return
		}
		if claimed {
			log.Printf("processed one card")
			return
		}
		summaryCtx, summaryCancel := context.WithTimeout(context.Background(), process.SummaryTimeout)
		defer summaryCancel()
		claimed, err = worker.RunSummaryOnce(summaryCtx)
		if err != nil {
			log.Printf("summary: %v", err)
			return
		}
		if claimed {
			log.Printf("generated one summary")
		}
	}

	processOnce()

	for {
		select {
		case <-ticker.C:
			processOnce()
		case sig := <-stop:
			log.Printf("worker stopping on %s", sig)
			return
		}
	}
}
