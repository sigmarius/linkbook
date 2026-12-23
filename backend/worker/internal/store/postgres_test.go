package store_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"linkbook/worker/internal/process"
	"linkbook/worker/internal/readingtime"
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
		ID:             id,
		URL:            row.URL,
		Status:         process.StatusReady,
		Title:          "How read-later lists keep articles",
		HTML:           "<article>ok</article>",
		Domain:         "example.com",
		ReadingMinutes: 3,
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
	if got.ReadingMinutes != 3 {
		t.Fatalf("reading_minutes = %d, want 3", got.ReadingMinutes)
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
		"retry_count":            1,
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

func TestPostgresStaleFinalizeDoesNotCloseRetriedProcessing(t *testing.T) {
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
	oldDeadline := now.Add(2 * time.Minute)
	row := store.Link{
		ID:                   id,
		UserID:               uuid.NewString(),
		URL:                  "https://example.com/articles/stale-finalize",
		NormalizedURL:        "https://example.com/articles/stale-finalize",
		Status:               process.StatusProcessing,
		ProcessingDeadlineAt: &oldDeadline,
		CreatedAt:            now,
		UpdatedAt:            now,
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

	newDeadline := now.Add(3 * time.Minute)
	if err := gdb.Model(&store.Link{}).Where("id = ?", id).Updates(map[string]any{
		"status":                 process.StatusProcessing,
		"title":                  "",
		"content_html":           "",
		"domain":                 "",
		"claimed_at":             nil,
		"processing_deadline_at": newDeadline,
		"retry_count":            1,
		"updated_at":             now,
	}).Error; err != nil {
		t.Fatalf("simulate retry: %v", err)
	}

	staleReady := *claimed
	staleReady.Status = process.StatusReady
	staleReady.Title = "Stale title"
	staleReady.HTML = "<article>stale</article>"
	staleReady.Domain = "example.com"
	if err := pg.Finalize(context.Background(), staleReady); err != nil {
		t.Fatalf("stale ready Finalize: %v", err)
	}

	staleError := *claimed
	staleError.Status = process.StatusError
	if err := pg.Finalize(context.Background(), staleError); err != nil {
		t.Fatalf("stale error Finalize: %v", err)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	if got.Status != process.StatusProcessing {
		t.Fatalf("status = %q, want processing after stale Finalize", got.Status)
	}
	if got.Title != "" || got.ContentHTML != "" {
		t.Fatalf("stale Finalize wrote extracted fields: title=%q html=%q", got.Title, got.ContentHTML)
	}

	current, err := pg.Claim(context.Background())
	if err != nil {
		t.Fatalf("Claim after retry: %v", err)
	}
	if current == nil || current.ID != id {
		t.Fatalf("claimed after retry = %+v, want id %s", current, id)
	}

	ready := *current
	ready.Status = process.StatusReady
	ready.Title = "Current title"
	ready.HTML = "<article>current</article>"
	ready.Domain = "example.com"
	ready.ReadingMinutes = 4
	if err := pg.Finalize(context.Background(), ready); err != nil {
		t.Fatalf("current Finalize: %v", err)
	}

	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload after current Finalize: %v", err)
	}
	if got.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready from current attempt", got.Status)
	}
	if got.Title != ready.Title {
		t.Fatalf("title = %q, want %q", got.Title, ready.Title)
	}
	if got.ReadingMinutes != 4 {
		t.Fatalf("reading_minutes = %d, want 4 after successful retry", got.ReadingMinutes)
	}
}

func TestPostgresCurrentAttemptAfterRetryCanFail(t *testing.T) {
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
	deadline := now.Add(2 * time.Minute)
	row := store.Link{
		ID:                   id,
		UserID:               uuid.NewString(),
		URL:                  "https://example.com/articles/retry-error",
		NormalizedURL:        "https://example.com/articles/retry-error",
		Status:               process.StatusProcessing,
		RetryCount:           1,
		ProcessingDeadlineAt: &deadline,
		CreatedAt:            now,
		UpdatedAt:            now,
	}
	if err := gdb.Create(&row).Error; err != nil {
		t.Fatalf("insert retried link: %v", err)
	}

	claimed, err := pg.Claim(context.Background())
	if err != nil {
		t.Fatalf("Claim: %v", err)
	}
	if claimed == nil || claimed.ID != id {
		t.Fatalf("claimed = %+v, want id %s", claimed, id)
	}

	failed := *claimed
	failed.Status = process.StatusError
	if err := pg.Finalize(context.Background(), failed); err != nil {
		t.Fatalf("current error Finalize: %v", err)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	if got.Status != process.StatusError {
		t.Fatalf("status = %q, want error from current attempt", got.Status)
	}
}

func TestPostgresReapExpiredDoesNotFailRetriedProcessingOnOldDeadline(t *testing.T) {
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
	oldDeadline := now.Add(-time.Minute)
	row := store.Link{
		ID:                   id,
		UserID:               uuid.NewString(),
		URL:                  "https://example.com/articles/retry-reap",
		NormalizedURL:        "https://example.com/articles/retry-reap",
		Status:               process.StatusProcessing,
		ProcessingDeadlineAt: &oldDeadline,
		CreatedAt:            now.Add(-3 * time.Minute),
		UpdatedAt:            now.Add(-3 * time.Minute),
	}
	if err := gdb.Create(&row).Error; err != nil {
		t.Fatalf("insert expired processing: %v", err)
	}

	newDeadline := now.Add(2 * time.Minute)
	if err := gdb.Model(&store.Link{}).Where("id = ?", id).Updates(map[string]any{
		"status":                 process.StatusProcessing,
		"claimed_at":             nil,
		"processing_deadline_at": newDeadline,
		"retry_count":            1,
		"updated_at":             now,
	}).Error; err != nil {
		t.Fatalf("simulate retry: %v", err)
	}

	n, err := pg.ReapExpired(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpired: %v", err)
	}
	if n != 0 {
		t.Fatalf("reaped = %d, want 0 while retried deadline is alive", n)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	if got.Status != process.StatusProcessing {
		t.Fatalf("status = %q, want processing after old deadline reap", got.Status)
	}

	pastNew := now.Add(-time.Second)
	if err := gdb.Model(&store.Link{}).Where("id = ?", id).Update("processing_deadline_at", pastNew).Error; err != nil {
		t.Fatalf("expire new deadline: %v", err)
	}
	n, err = pg.ReapExpired(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpired after new deadline: %v", err)
	}
	if n != 1 {
		t.Fatalf("reaped = %d, want 1 after new deadline", n)
	}
	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload after new deadline: %v", err)
	}
	if got.Status != process.StatusError {
		t.Fatalf("status = %q, want error after new deadline", got.Status)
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

func TestPostgresBackfillReadyReadingMinutesFromSavedHTML(t *testing.T) {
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
	html := "<p>one two three four five</p>"
	row := store.Link{
		ID:            uuid.NewString(),
		UserID:        uuid.NewString(),
		URL:           "https://example.com/old-ready-minutes",
		NormalizedURL: "https://example.com/old-ready-minutes",
		Status:        process.StatusReady,
		Title:         "Old ready",
		ContentHTML:   html,
		Domain:        "example.com",
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	if err := gdb.Create(&row).Error; err != nil {
		t.Fatalf("insert old ready: %v", err)
	}

	if err := pg.BackfillReadyReadingMinutes(context.Background()); err != nil {
		t.Fatalf("BackfillReadyReadingMinutes: %v", err)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", row.ID).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	want := readingtime.MinutesFromHTML(html)
	if got.ReadingMinutes != want {
		t.Fatalf("reading_minutes = %d, want %d from saved html", got.ReadingMinutes, want)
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
