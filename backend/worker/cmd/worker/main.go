package main

import (
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"linkbook/worker/internal/config"
)

func main() {
	cfg := config.FromEnv()
	log.Printf("worker started (database configured: %t)", cfg.DatabaseURL != "")

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			// Placeholder for future link-processing jobs.
			log.Printf("worker idle")
		case sig := <-stop:
			log.Printf("worker stopping on %s", sig)
			return
		}
	}
}
