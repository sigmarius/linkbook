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
)

func TestPostgresClaimSummaryAndSkipOldReadyNone(t *testing.T) {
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
	oldID := uuid.NewString()
	pendingID := uuid.NewString()
	if err := gdb.Create(&store.Link{
		ID:            oldID,
		UserID:        uuid.NewString(),
		URL:           "https://example.com/old-ready",
		NormalizedURL: "https://example.com/old-ready",
		Status:        process.StatusReady,
		Title:         "Old ready",
		ContentHTML:   "<p>old</p>",
		SummaryStatus: process.SummaryNone,
		CreatedAt:     now,
		UpdatedAt:     now,
	}).Error; err != nil {
		t.Fatalf("insert old ready: %v", err)
	}
	if err := gdb.Create(&store.Link{
		ID:            pendingID,
		UserID:        uuid.NewString(),
		URL:           "https://example.com/pending-summary",
		NormalizedURL: "https://example.com/pending-summary",
		Status:        process.StatusReady,
		Title:         "Pending summary",
		ContentHTML:   "<p>pending</p>",
		SummaryStatus: process.SummaryPending,
		CreatedAt:     now.Add(time.Second),
		UpdatedAt:     now,
	}).Error; err != nil {
		t.Fatalf("insert pending summary: %v", err)
	}

	claimed, err := pg.ClaimSummary(context.Background())
	if err != nil {
		t.Fatalf("ClaimSummary: %v", err)
	}
	if claimed == nil || claimed.ID != pendingID {
		t.Fatalf("claimed = %+v, want pending id %s", claimed, pendingID)
	}

	second, err := pg.ClaimSummary(context.Background())
	if err != nil {
		t.Fatalf("second ClaimSummary: %v", err)
	}
	if second != nil {
		t.Fatalf("claimed again or claimed old ready none: %+v", second)
	}

	if err := pg.FinalizeSummary(context.Background(), process.Card{
		ID:            pendingID,
		SummaryStatus: process.SummaryReady,
		SummaryText:   "Ready paragraph.",
	}); err != nil {
		t.Fatalf("FinalizeSummary: %v", err)
	}

	var old store.Link
	if err := gdb.First(&old, "id = ?", oldID).Error; err != nil {
		t.Fatalf("reload old: %v", err)
	}
	if old.SummaryStatus != process.SummaryNone {
		t.Fatalf("old summary status = %q, want none", old.SummaryStatus)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", pendingID).Error; err != nil {
		t.Fatalf("reload pending: %v", err)
	}
	if got.SummaryStatus != process.SummaryReady {
		t.Fatalf("summary status = %q, want ready", got.SummaryStatus)
	}
	if got.SummaryText != "Ready paragraph." {
		t.Fatalf("summary text = %q", got.SummaryText)
	}
}

func TestPostgresExtractFinalizeSetsSummaryPending(t *testing.T) {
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
	if err := gdb.Create(&store.Link{
		ID:            id,
		UserID:        uuid.NewString(),
		URL:           "https://example.com/extract-then-summary",
		NormalizedURL: "https://example.com/extract-then-summary",
		Status:        process.StatusProcessing,
		SummaryStatus: process.SummaryNone,
		CreatedAt:     now,
		UpdatedAt:     now,
	}).Error; err != nil {
		t.Fatalf("insert link: %v", err)
	}

	claimed, err := pg.Claim(context.Background())
	if err != nil {
		t.Fatalf("Claim: %v", err)
	}
	if claimed == nil {
		t.Fatal("expected extract claim")
	}

	if err := pg.Finalize(context.Background(), process.Card{
		ID:             id,
		URL:            claimed.URL,
		Status:         process.StatusReady,
		Title:          "Ready title",
		HTML:           "<p>ready</p>",
		Domain:         "example.com",
		ReadingMinutes: 1,
		RetryCount:     claimed.RetryCount,
	}); err != nil {
		t.Fatalf("Finalize: %v", err)
	}

	var got store.Link
	if err := gdb.First(&got, "id = ?", id).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	if got.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready", got.Status)
	}
	if got.SummaryStatus != process.SummaryPending {
		t.Fatalf("summary status = %q, want pending", got.SummaryStatus)
	}
}
