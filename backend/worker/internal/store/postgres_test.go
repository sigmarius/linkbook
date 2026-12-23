package store_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"linkbook/worker/internal/process"
	"linkbook/worker/internal/store"

	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func TestPostgresClaimAndIdempotentFinalize(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	if !strings.Contains(dsn, "dbname=linkbook_test") {
		t.Fatalf("refusing to run store tests against DSN %q", dsn)
	}

	gdb := openTestDB(t, dsn)
	pg, err := store.Open(dsn)
	if err != nil {
		t.Skipf("test database unavailable: %v", err)
	}

	if err := gdb.Exec("TRUNCATE TABLE links").Error; err != nil {
		t.Fatalf("truncate links: %v", err)
	}

	id := uuid.NewString()
	now := time.Now().UTC()
	row := store.Link{
		ID:            id,
		UserID:        uuid.NewString(),
		URL:           "https://example.com/articles/read-later",
		NormalizedURL: "https://example.com/articles/read-later",
		Status:        process.StatusProcessing,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	if err := gdb.Create(&row).Error; err != nil {
		t.Fatalf("insert link: %v", err)
	}

	claimed, err := pg.Claim(context.Background())
	if err != nil {
		t.Fatalf("Claim: %v", err)
	}
	if claimed == nil || claimed.ID != id {
		t.Fatalf("claimed = %+v, want id %s", claimed, id)
	}

	second, err := pg.Claim(context.Background())
	if err != nil {
		t.Fatalf("second Claim: %v", err)
	}
	if second != nil {
		t.Fatalf("already claimed card was claimed again: %+v", second)
	}

	ready := process.Card{
		ID:     id,
		URL:    row.URL,
		Status: process.StatusReady,
		Title:  "How read-later lists keep articles",
		HTML:   "<article>ok</article>",
		Domain: "example.com",
	}
	if err := pg.Finalize(context.Background(), ready); err != nil {
		t.Fatalf("Finalize: %v", err)
	}
	if err := pg.Finalize(context.Background(), process.Card{
		ID:     id,
		URL:    row.URL,
		Status: process.StatusError,
	}); err != nil {
		t.Fatalf("second Finalize: %v", err)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	if got.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready", got.Status)
	}
	if got.Title != ready.Title {
		t.Fatalf("title = %q, want %q", got.Title, ready.Title)
	}
	if got.ContentHTML != ready.HTML {
		t.Fatalf("html overwritten: %q", got.ContentHTML)
	}
}

func TestPostgresClaimAfterRetry(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	if !strings.Contains(dsn, "dbname=linkbook_test") {
		t.Fatalf("refusing to run store tests against DSN %q", dsn)
	}

	gdb := openTestDB(t, dsn)
	pg, err := store.Open(dsn)
	if err != nil {
		t.Skipf("test database unavailable: %v", err)
	}

	if err := gdb.Exec("TRUNCATE TABLE links").Error; err != nil {
		t.Fatalf("truncate links: %v", err)
	}

	id := uuid.NewString()
	now := time.Now().UTC()
	claimedAt := now.Add(-3 * time.Minute)
	past := now.Add(-time.Minute)
	row := store.Link{
		ID:                   id,
		UserID:               uuid.NewString(),
		URL:                  "https://example.com/articles/retry-claim",
		NormalizedURL:        "https://example.com/articles/retry-claim",
		Status:               process.StatusError,
		Title:                "Old title",
		ContentHTML:          "<p>old</p>",
		Domain:               "example.com",
		ClaimedAt:            &claimedAt,
		ProcessingDeadlineAt: &past,
		CreatedAt:            now.Add(-5 * time.Minute),
		UpdatedAt:            now.Add(-time.Minute),
	}
	if err := gdb.Create(&row).Error; err != nil {
		t.Fatalf("insert error link: %v", err)
	}

	deadline := now.Add(2 * time.Minute)
	if err := gdb.Model(&store.Link{}).Where("id = ?", id).Updates(map[string]any{
		"status":                 process.StatusProcessing,
		"title":                  "",
		"content_html":           "",
		"domain":                 "",
		"claimed_at":             nil,
		"processing_deadline_at": deadline,
		"updated_at":             now,
	}).Error; err != nil {
		t.Fatalf("simulate retry: %v", err)
	}

	claimed, err := pg.Claim(context.Background())
	if err != nil {
		t.Fatalf("Claim: %v", err)
	}
	if claimed == nil || claimed.ID != id {
		t.Fatalf("claimed = %+v, want same retried id %s", claimed, id)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	if got.ClaimedAt == nil {
		t.Fatal("expected claimed_at after worker claim")
	}
	if got.Status != process.StatusProcessing {
		t.Fatalf("status = %q, want processing", got.Status)
	}
}

func TestPostgresReapExpiredProcessing(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	if !strings.Contains(dsn, "dbname=linkbook_test") {
		t.Fatalf("refusing to run store tests against DSN %q", dsn)
	}

	gdb := openTestDB(t, dsn)
	pg, err := store.Open(dsn)
	if err != nil {
		t.Skipf("test database unavailable: %v", err)
	}

	if err := gdb.Exec("TRUNCATE TABLE links").Error; err != nil {
		t.Fatalf("truncate links: %v", err)
	}

	now := time.Now().UTC()
	expiredID := uuid.NewString()
	freshID := uuid.NewString()
	past := now.Add(-time.Minute)
	future := now.Add(2 * time.Minute)

	expired := store.Link{
		ID:                   expiredID,
		UserID:               uuid.NewString(),
		URL:                  "https://example.com/expired",
		NormalizedURL:        "https://example.com/expired",
		Status:               process.StatusProcessing,
		ProcessingDeadlineAt: &past,
		CreatedAt:            now.Add(-3 * time.Minute),
		UpdatedAt:            now.Add(-3 * time.Minute),
	}
	fresh := store.Link{
		ID:                   freshID,
		UserID:               uuid.NewString(),
		URL:                  "https://example.com/fresh",
		NormalizedURL:        "https://example.com/fresh",
		Status:               process.StatusProcessing,
		ProcessingDeadlineAt: &future,
		CreatedAt:            now,
		UpdatedAt:            now,
	}
	if err := gdb.Create(&expired).Error; err != nil {
		t.Fatalf("insert expired: %v", err)
	}
	if err := gdb.Create(&fresh).Error; err != nil {
		t.Fatalf("insert fresh: %v", err)
	}

	n, err := pg.ReapExpired(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpired: %v", err)
	}
	if n != 1 {
		t.Fatalf("reaped = %d, want 1", n)
	}

	var gotExpired store.Link
	if err := gdb.First(&gotExpired, "id = ?", expiredID).Error; err != nil {
		t.Fatalf("reload expired: %v", err)
	}
	if gotExpired.Status != process.StatusError {
		t.Fatalf("expired status = %q, want error", gotExpired.Status)
	}

	var gotFresh store.Link
	if err := gdb.First(&gotFresh, "id = ?", freshID).Error; err != nil {
		t.Fatalf("reload fresh: %v", err)
	}
	if gotFresh.Status != process.StatusProcessing {
		t.Fatalf("fresh status = %q, want processing", gotFresh.Status)
	}
}

func openTestDB(t *testing.T, dsn string) *gorm.DB {
	t.Helper()
	gdb, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Skipf("test database unavailable: %v", err)
	}
	if err := gdb.AutoMigrate(&store.Link{}); err != nil {
		t.Fatalf("automigrate: %v", err)
	}
	return gdb
}
