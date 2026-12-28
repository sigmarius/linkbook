package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"
)

func TestGenerateLinkSummary(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("old_ready_without_summary_becomes_pending", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-old@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-gen-old")
		markOldReadyWithoutSummary(t, gdb, created.ID)

		rec := postGenerateSummary(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		assertCardSummary(t, rec.Body.Bytes(), "pending", "", "")

		var got linkCard
		decodeJSON(t, rec.Body, &got)
		if got.Status != "ready" {
			t.Fatalf("status = %q, want ready", got.Status)
		}

		row := loadLinkRow(t, gdb, created.ID)
		if row.Status != "ready" {
			t.Fatalf("extract status = %q, want ready", row.Status)
		}
		if row.SummaryStatus != "pending" {
			t.Fatalf("summary_status = %q, want pending", row.SummaryStatus)
		}
		if row.SummaryText != "" || row.SummaryErrorCode != "" {
			t.Fatalf("generate wrote summary result: text=%q code=%q", row.SummaryText, row.SummaryErrorCode)
		}
		if row.SummaryClaimedAt != nil {
			t.Fatal("API must queue summary without claiming it")
		}
		if row.SummaryDeadlineAt == nil || !row.SummaryDeadlineAt.After(time.Now().UTC()) {
			t.Fatalf("summary_deadline_at = %v, want a future deadline", row.SummaryDeadlineAt)
		}
		if row.ContentHTML == "" {
			t.Fatal("article HTML must stay after manual summary start")
		}

		read := getLink(t, handler, token, created.ID)
		assertReadSummary(t, read.Body.Bytes(), "pending", "", "")
		var reading linkRead
		decodeJSON(t, read.Body, &reading)
		if reading.ContentHTML == "" {
			t.Fatal("article must stay readable after manual summary start")
		}
	})

	t.Run("error_summary_can_be_started_again_with_new_deadline", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-error@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-gen-error")
		past := time.Now().UTC().Add(-time.Hour)
		if err := gdb.Exec(
			`UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ?, summary_text = ?, summary_error_code = ?, summary_claimed_at = ?, summary_deadline_at = ? WHERE id = ?`,
			"ready",
			"Failed summary article",
			"example.com",
			"<p>Readable after summary error.</p>",
			"error",
			"",
			"summary_failed",
			past,
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark summary error: %v", err)
		}

		rec := postGenerateSummary(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		assertCardSummary(t, rec.Body.Bytes(), "pending", "", "")

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryStatus != "pending" {
			t.Fatalf("summary_status = %q, want pending", row.SummaryStatus)
		}
		if row.SummaryErrorCode != "" {
			t.Fatalf("summary_error_code = %q, want empty", row.SummaryErrorCode)
		}
		if row.SummaryClaimedAt != nil {
			t.Fatal("manual start must clear previous summary claim")
		}
		if row.SummaryDeadlineAt == nil || !row.SummaryDeadlineAt.After(time.Now().UTC()) {
			t.Fatalf("summary_deadline_at = %v, want a new future deadline", row.SummaryDeadlineAt)
		}
		if !row.SummaryDeadlineAt.After(past.Add(30 * time.Minute)) {
			t.Fatalf("summary_deadline_at = %v, want later than the old deadline", row.SummaryDeadlineAt)
		}
	})

	t.Run("pending_summary_is_idempotent_and_keeps_deadline", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-pending@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-gen-pending")
		markPendingSummary(t, gdb, created.ID, "Pending summary article")
		deadline := time.Now().UTC().Add(90 * time.Second).Truncate(time.Microsecond)
		claimed := time.Now().UTC().Add(-time.Second).Truncate(time.Microsecond)
		if err := gdb.Exec(
			"UPDATE links SET summary_deadline_at = ?, summary_claimed_at = ? WHERE id = ?",
			deadline,
			claimed,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set pending deadline: %v", err)
		}

		rec := postGenerateSummary(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		assertCardSummary(t, rec.Body.Bytes(), "pending", "", "")

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryStatus != "pending" {
			t.Fatalf("summary_status = %q, want pending", row.SummaryStatus)
		}
		if row.SummaryDeadlineAt == nil || !row.SummaryDeadlineAt.Equal(deadline) {
			t.Fatalf("summary_deadline_at = %v, want unchanged %v", row.SummaryDeadlineAt, deadline)
		}
		if row.SummaryClaimedAt == nil || !row.SummaryClaimedAt.Equal(claimed) {
			t.Fatalf("summary_claimed_at = %v, want unchanged %v", row.SummaryClaimedAt, claimed)
		}
	})

	t.Run("ready_summary_is_rejected_without_regeneration", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-ready@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-gen-ready")
		summary := "Ready paragraph must stay."
		markReadySummary(t, gdb, created.ID, summary)

		rec := postGenerateSummary(t, handler, token, created.ID)
		assertError(t, rec, http.StatusConflict, "summary_not_allowed")

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryStatus != "ready" || row.SummaryText != summary {
			t.Fatalf("ready summary changed: status=%q text=%q", row.SummaryStatus, row.SummaryText)
		}
	})

	t.Run("processing_and_error_cards_are_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-not-ready@example.com")
		processing := createOwnedLink(t, handler, token, "https://example.com/summary-gen-processing")

		rec := postGenerateSummary(t, handler, token, processing.ID)
		assertError(t, rec, http.StatusConflict, "summary_not_allowed")
		row := loadLinkRow(t, gdb, processing.ID)
		if row.Status != "processing" || row.SummaryStatus != "none" {
			t.Fatalf("processing card changed: status=%q summary=%q", row.Status, row.SummaryStatus)
		}

		failed := createOwnedLink(t, handler, token, "https://example.com/summary-gen-extract-error")
		plantErrorCard(t, gdb, failed.ID)
		rec = postGenerateSummary(t, handler, token, failed.ID)
		assertError(t, rec, http.StatusConflict, "summary_not_allowed")
		row = loadLinkRow(t, gdb, failed.ID)
		if row.Status != "error" {
			t.Fatalf("error card status = %q, want error", row.Status)
		}
	})

	t.Run("guest_cannot_generate_summary", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-guest@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-gen-guest")
		markOldReadyWithoutSummary(t, gdb, created.ID)

		rec := postGenerateSummary(t, handler, "", created.ID)
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryStatus != "none" {
			t.Fatalf("guest generate changed summary_status to %q", row.SummaryStatus)
		}
	})

	t.Run("foreign_card_is_not_found_without_generation", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "summary-gen-owner-a@example.com")
		tokenB := registerAndLogin(t, handler, "summary-gen-owner-b@example.com")
		created := createOwnedLink(t, handler, tokenA, "https://example.com/secret-summary-gen")
		markOldReadyWithoutSummary(t, gdb, created.ID)

		rec := postGenerateSummary(t, handler, tokenB, created.ID)
		assertError(t, rec, http.StatusNotFound, "not_found")
		body := rec.Body.String()
		if strings.Contains(body, "secret-summary-gen") || strings.Contains(body, created.ID) || strings.Contains(body, "Old ready card") {
			t.Fatalf("foreign generate leaked owner data: %s", body)
		}

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryStatus != "none" {
			t.Fatalf("foreign generate changed summary_status to %q", row.SummaryStatus)
		}
	})

	t.Run("missing_card_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-missing@example.com")

		rec := postGenerateSummary(t, handler, token, "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusNotFound, "not_found")
	})

	t.Run("expired_pending_becomes_error_then_can_start", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-gen-expired@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-gen-expired")
		markPendingSummary(t, gdb, created.ID, "Expired pending summary")
		past := time.Now().UTC().Add(-time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET summary_deadline_at = ? WHERE id = ?",
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set expired summary deadline: %v", err)
		}

		rec := postGenerateSummary(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		assertCardSummary(t, rec.Body.Bytes(), "pending", "", "")

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryDeadlineAt == nil || !row.SummaryDeadlineAt.After(time.Now().UTC()) {
			t.Fatalf("summary_deadline_at = %v, want a new future deadline", row.SummaryDeadlineAt)
		}
	})
}

func TestGenerateLinkSummaryCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_from_web_origin", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-summary-web@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-summary-web")
		markOldReadyWithoutSummary(t, gdb, created.ID)

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/summary", nil)
		req.Header.Set("Origin", webOrigin)
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("bearer_without_origin_like_postman", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "csrf-summary-postman@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/csrf-summary-postman")
		markOldReadyWithoutSummary(t, gdb, created.ID)

		rec := postGenerateSummary(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_without_csrf_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-summary-missing@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-summary-missing")
		markOldReadyWithoutSummary(t, gdb, created.ID)

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/summary", nil)
		req.Header.Set("Origin", "https://evil.example")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryStatus != "none" {
			t.Fatalf("csrf generate changed summary_status to %q", row.SummaryStatus)
		}
	})

	t.Run("cookie_cross_site_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-summary-cross@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-summary-cross")
		markOldReadyWithoutSummary(t, gdb, created.ID)

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/summary", nil)
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		row := loadLinkRow(t, gdb, created.ID)
		if row.SummaryStatus != "none" {
			t.Fatalf("csrf generate changed summary_status to %q", row.SummaryStatus)
		}
	})
}

func postGenerateSummary(t *testing.T, handler http.Handler, token, id string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, linksPath+"/"+id+"/summary", nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func assertCardSummary(t *testing.T, body []byte, status, text, errorCode string) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode card json: %v", err)
	}
	assertSummaryFields(t, raw, status, text, errorCode)
}
