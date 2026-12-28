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
	if got.SummaryDeadlineAt == nil || got.SummaryDeadlineAt.IsZero() {
		t.Fatal("expected summary_deadline_at after extract sets pending")
	}
	if got.ProcessingDeadlineAt != nil && got.SummaryDeadlineAt.Equal(*got.ProcessingDeadlineAt) {
		t.Fatal("summary deadline must not reuse processing_deadline_at")
	}
	delta := got.SummaryDeadlineAt.Sub(time.Now().UTC())
	if delta < 90*time.Second || delta > 150*time.Second {
		t.Fatalf("summary deadline delta = %s, want about 2 minutes", delta)
	}
}

func TestPostgresSummaryDeadlineReaperAndStaleWrite(t *testing.T) {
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
	past := now.Add(-time.Minute)
	future := now.Add(2 * time.Minute)
	expiredID := uuid.NewString()
	freshID := uuid.NewString()
	processingPast := now.Add(-3 * time.Minute)

	if err := gdb.Create(&store.Link{
		ID:                   expiredID,
		UserID:               uuid.NewString(),
		URL:                  "https://example.com/summary-expired",
		NormalizedURL:        "https://example.com/summary-expired",
		Status:               process.StatusReady,
		Title:                "Ready article",
		ContentHTML:          "<p>Saved html</p>",
		SummaryStatus:        process.SummaryPending,
		SummaryDeadlineAt:    &past,
		ProcessingDeadlineAt: &processingPast,
		CreatedAt:            now.Add(-3 * time.Minute),
		UpdatedAt:            now.Add(-3 * time.Minute),
	}).Error; err != nil {
		t.Fatalf("insert expired summary: %v", err)
	}
	if err := gdb.Create(&store.Link{
		ID:                freshID,
		UserID:            uuid.NewString(),
		URL:               "https://example.com/summary-fresh",
		NormalizedURL:     "https://example.com/summary-fresh",
		Status:            process.StatusReady,
		Title:             "Fresh article",
		ContentHTML:       "<p>Fresh html</p>",
		SummaryStatus:     process.SummaryPending,
		SummaryDeadlineAt: &future,
		CreatedAt:         now,
		UpdatedAt:         now,
	}).Error; err != nil {
		t.Fatalf("insert fresh summary: %v", err)
	}

	if err := pg.FinalizeSummary(context.Background(), process.Card{
		ID:                expiredID,
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Late paragraph.",
		SummaryDeadlineAt: &past,
	}); err != nil {
		t.Fatalf("stale FinalizeSummary: %v", err)
	}
	var stale store.Link
	if err := gdb.First(&stale, "id = ?", expiredID).Error; err != nil {
		t.Fatalf("reload stale: %v", err)
	}
	if stale.SummaryStatus == process.SummaryReady {
		t.Fatal("late write of an expired summary attempt must not make summary ready")
	}

	n, err := pg.ReapExpiredSummaries(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpiredSummaries: %v", err)
	}
	if n != 1 {
		t.Fatalf("reaped summaries = %d, want 1", n)
	}

	var expired store.Link
	if err := gdb.First(&expired, "id = ?", expiredID).Error; err != nil {
		t.Fatalf("reload expired: %v", err)
	}
	if expired.Status != process.StatusReady {
		t.Fatalf("extract status = %q, want ready after summary reaper", expired.Status)
	}
	if expired.ContentHTML != "<p>Saved html</p>" {
		t.Fatal("summary reaper must keep article html")
	}
	if expired.SummaryStatus != process.SummaryError {
		t.Fatalf("summary status = %q, want error", expired.SummaryStatus)
	}
	if expired.SummaryErrorCode != process.SummaryErrorFailed {
		t.Fatalf("summary error code = %q, want %q", expired.SummaryErrorCode, process.SummaryErrorFailed)
	}

	if err := pg.FinalizeSummary(context.Background(), process.Card{
		ID:                expiredID,
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Late paragraph after reaper.",
		SummaryDeadlineAt: &past,
	}); err != nil {
		t.Fatalf("late FinalizeSummary after reaper: %v", err)
	}
	if err := gdb.First(&expired, "id = ?", expiredID).Error; err != nil {
		t.Fatalf("reload after late write: %v", err)
	}
	if expired.SummaryStatus != process.SummaryError {
		t.Fatalf("summary status = %q, want error after late write", expired.SummaryStatus)
	}

	extractReaped, err := pg.ReapExpired(context.Background(), now)
	if err != nil {
		t.Fatalf("ReapExpired: %v", err)
	}
	if extractReaped != 0 {
		t.Fatalf("extract reaper touched %d ready cards, want 0", extractReaped)
	}

	claimed, err := pg.ClaimSummary(context.Background())
	if err != nil {
		t.Fatalf("ClaimSummary: %v", err)
	}
	if claimed == nil || claimed.ID != freshID {
		t.Fatalf("claimed = %+v, want fresh pending id %s and skip expired", claimed, freshID)
	}
}

func TestPostgresRetryExtractSetsSummaryPendingAndRejectsStaleWrite(t *testing.T) {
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
	oldSummaryDeadline := now.Add(90 * time.Second)
	oldClaimed := now.Add(-20 * time.Second)
	if err := gdb.Create(&store.Link{
		ID:                id,
		UserID:            uuid.NewString(),
		URL:               "https://example.com/retry-then-summary",
		NormalizedURL:     "https://example.com/retry-then-summary",
		Status:            process.StatusReady,
		Title:             "Old ready title",
		ContentHTML:       "<p>old html</p>",
		SummaryStatus:     process.SummaryPending,
		SummaryText:       "",
		SummaryClaimedAt:  &oldClaimed,
		SummaryDeadlineAt: &oldSummaryDeadline,
		CreatedAt:         now.Add(-3 * time.Minute),
		UpdatedAt:         now.Add(-time.Minute),
	}).Error; err != nil {
		t.Fatalf("insert ready card with pending summary: %v", err)
	}

	retryDeadline := now.Add(2 * time.Minute)
	if err := gdb.Model(&store.Link{}).Where("id = ?", id).Updates(map[string]any{
		"status":                 process.StatusProcessing,
		"title":                  "",
		"content_html":           "",
		"domain":                 "",
		"claimed_at":             nil,
		"processing_deadline_at": retryDeadline,
		"retry_count":            1,
		"summary_status":         process.SummaryNone,
		"summary_text":           "",
		"summary_error_code":     "",
		"summary_claimed_at":     nil,
		"summary_deadline_at":    nil,
		"updated_at":             now,
	}).Error; err != nil {
		t.Fatalf("simulate retry: %v", err)
	}

	if err := pg.FinalizeSummary(context.Background(), process.Card{
		ID:                id,
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Old paragraph from the previous cycle.",
		SummaryDeadlineAt: &oldSummaryDeadline,
	}); err != nil {
		t.Fatalf("stale FinalizeSummary during retried processing: %v", err)
	}
	var duringRetry store.Link
	if err := gdb.First(&duringRetry, "id = ?", id).Error; err != nil {
		t.Fatalf("reload during retry: %v", err)
	}
	if duringRetry.Status != process.StatusProcessing {
		t.Fatalf("status = %q, want processing after stale summary write", duringRetry.Status)
	}
	if duringRetry.SummaryStatus == process.SummaryReady || duringRetry.SummaryText != "" {
		t.Fatalf("stale summary write closed retried processing: status=%q text=%q", duringRetry.SummaryStatus, duringRetry.SummaryText)
	}

	claimed, err := pg.Claim(context.Background())
	if err != nil {
		t.Fatalf("Claim: %v", err)
	}
	if claimed == nil || claimed.ID != id {
		t.Fatalf("claimed = %+v, want retried id %s", claimed, id)
	}

	if err := pg.Finalize(context.Background(), process.Card{
		ID:                   id,
		URL:                  claimed.URL,
		Status:               process.StatusReady,
		Title:                "Ready after retry",
		HTML:                 "<p>new html</p>",
		Domain:               "example.com",
		ReadingMinutes:       2,
		RetryCount:           claimed.RetryCount,
		ProcessingDeadlineAt: claimed.ProcessingDeadlineAt,
	}); err != nil {
		t.Fatalf("Finalize after retry: %v", err)
	}

	var afterExtract store.Link
	if err := gdb.First(&afterExtract, "id = ?", id).Error; err != nil {
		t.Fatalf("reload after extract: %v", err)
	}
	if afterExtract.Status != process.StatusReady {
		t.Fatalf("status = %q, want ready", afterExtract.Status)
	}
	if afterExtract.SummaryStatus != process.SummaryPending {
		t.Fatalf("summary status = %q, want pending after successful retry extract", afterExtract.SummaryStatus)
	}
	if afterExtract.SummaryText != "" {
		t.Fatalf("summary text = %q, want empty while pending", afterExtract.SummaryText)
	}
	if afterExtract.SummaryDeadlineAt == nil {
		t.Fatal("expected new summary_deadline_at after retry extract")
	}
	if afterExtract.SummaryDeadlineAt.Equal(oldSummaryDeadline) {
		t.Fatal("retry extract reused the previous summary deadline")
	}

	if err := pg.FinalizeSummary(context.Background(), process.Card{
		ID:                id,
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "Old paragraph must not return to the new text.",
		SummaryDeadlineAt: &oldSummaryDeadline,
	}); err != nil {
		t.Fatalf("stale FinalizeSummary after new pending: %v", err)
	}
	var afterStale store.Link
	if err := gdb.First(&afterStale, "id = ?", id).Error; err != nil {
		t.Fatalf("reload after stale write: %v", err)
	}
	if afterStale.SummaryStatus != process.SummaryPending {
		t.Fatalf("summary status = %q, want pending after stale write", afterStale.SummaryStatus)
	}
	if afterStale.SummaryText != "" {
		t.Fatalf("stale write stored summary text %q", afterStale.SummaryText)
	}

	current, err := pg.ClaimSummary(context.Background())
	if err != nil {
		t.Fatalf("ClaimSummary: %v", err)
	}
	if current == nil || current.ID != id {
		t.Fatalf("claimed summary = %+v, want id %s", current, id)
	}
	if err := pg.FinalizeSummary(context.Background(), process.Card{
		ID:                id,
		SummaryStatus:     process.SummaryReady,
		SummaryText:       "New paragraph for the retried article.",
		SummaryDeadlineAt: current.SummaryDeadlineAt,
	}); err != nil {
		t.Fatalf("current FinalizeSummary: %v", err)
	}
	var done store.Link
	if err := gdb.First(&done, "id = ?", id).Error; err != nil {
		t.Fatalf("reload after current summary: %v", err)
	}
	if done.SummaryStatus != process.SummaryReady {
		t.Fatalf("summary status = %q, want ready", done.SummaryStatus)
	}
	if done.SummaryText != "New paragraph for the retried article." {
		t.Fatalf("summary text = %q", done.SummaryText)
	}
}
