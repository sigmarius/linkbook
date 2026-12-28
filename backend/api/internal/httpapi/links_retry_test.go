package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/link"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

func TestRetryLink(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("error_returns_processing_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-error@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-error")
		plantErrorCard(t, gdb, created.ID)

		rec := postRetry(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got linkCard
		decodeJSON(t, rec.Body, &got)
		if got.ID != created.ID {
			t.Fatalf("id = %q, want %q", got.ID, created.ID)
		}
		if got.Status != "processing" {
			t.Fatalf("status = %q, want processing", got.Status)
		}
		if got.Title != "" {
			t.Fatalf("title = %q, want empty", got.Title)
		}
		if got.Domain != "" {
			t.Fatalf("domain = %q, want empty", got.Domain)
		}
		if got.URL != created.URL {
			t.Fatalf("url = %q, want %q", got.URL, created.URL)
		}
	})

	t.Run("retry_resets_deadline_claim_and_extracted_fields", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-reset@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-reset")
		plantErrorCard(t, gdb, created.ID)

		before := time.Now().UTC()
		rec := postRetry(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		row := loadLinkRow(t, gdb, created.ID)
		if row.Status != "processing" {
			t.Fatalf("status = %q, want processing", row.Status)
		}
		if row.ClaimedAt != nil {
			t.Fatalf("claimed_at = %v, want empty", row.ClaimedAt)
		}
		if row.Title != "" || row.ContentHTML != "" || row.Domain != "" {
			t.Fatalf("extracted fields not cleared: title=%q html=%q domain=%q", row.Title, row.ContentHTML, row.Domain)
		}
		if row.ReadingMinutes != 0 {
			t.Fatalf("reading_minutes = %d, want 0 after retry", row.ReadingMinutes)
		}
		if row.SummaryStatus != "none" || row.SummaryText != "" || row.SummaryErrorCode != "" {
			t.Fatalf("summary fields not cleared: status=%q text=%q code=%q", row.SummaryStatus, row.SummaryText, row.SummaryErrorCode)
		}
		if row.SummaryClaimedAt != nil || row.SummaryDeadlineAt != nil {
			t.Fatalf("summary claim/deadline not cleared: claimed=%v deadline=%v", row.SummaryClaimedAt, row.SummaryDeadlineAt)
		}
		if row.ProcessingDeadlineAt == nil {
			t.Fatal("expected new processing_deadline_at")
		}
		deadline := row.ProcessingDeadlineAt.UTC()
		minDeadline := before.Add(link.ProcessingLimit - 15*time.Second)
		maxDeadline := time.Now().UTC().Add(link.ProcessingLimit + 15*time.Second)
		if deadline.Before(minDeadline) || deadline.After(maxDeadline) {
			t.Fatalf("deadline = %s, want about %s from now", deadline, link.ProcessingLimit)
		}
	})

	t.Run("timeout_error_can_be_retried", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-timeout@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-timeout")
		past := time.Now().UTC().Add(-time.Minute)
		claimed := time.Now().UTC().Add(-2 * time.Minute)
		if err := gdb.Exec(
			`UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, claimed_at = ?, processing_deadline_at = ? WHERE id = ?`,
			"processing",
			"Timed out title",
			"example.com",
			"<p>timed out</p>",
			claimed,
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("plant overdue processing: %v", err)
		}

		rec := postRetry(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var got linkCard
		decodeJSON(t, rec.Body, &got)
		if got.Status != "processing" {
			t.Fatalf("status = %q, want processing", got.Status)
		}

		row := loadLinkRow(t, gdb, created.ID)
		if row.ClaimedAt != nil {
			t.Fatalf("claimed_at = %v, want empty after timeout retry", row.ClaimedAt)
		}
		if row.Title != "" || row.ContentHTML != "" || row.Domain != "" {
			t.Fatalf("timeout retry left extracted fields: %+v", row)
		}
		if row.ProcessingDeadlineAt == nil || !row.ProcessingDeadlineAt.After(time.Now().UTC()) {
			t.Fatalf("deadline = %v, want a future retry deadline", row.ProcessingDeadlineAt)
		}
	})

	t.Run("second_retry_on_processing_after_success_keeps_deadline", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-idempotent@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-idempotent")
		plantErrorCard(t, gdb, created.ID)

		first := postRetry(t, handler, token, created.ID)
		if first.Code != http.StatusOK {
			t.Fatalf("first retry status = %d, body = %s", first.Code, first.Body.String())
		}
		afterFirst := loadLinkRow(t, gdb, created.ID)
		if afterFirst.ProcessingDeadlineAt == nil {
			t.Fatal("expected deadline after first retry")
		}
		firstDeadline := afterFirst.ProcessingDeadlineAt.UTC()

		time.Sleep(20 * time.Millisecond)

		second := postRetry(t, handler, token, created.ID)
		if second.Code != http.StatusOK {
			t.Fatalf("second retry status = %d, body = %s", second.Code, second.Body.String())
		}
		var got linkCard
		decodeJSON(t, second.Body, &got)
		if got.Status != "processing" {
			t.Fatalf("status = %q, want processing", got.Status)
		}

		afterSecond := loadLinkRow(t, gdb, created.ID)
		if afterSecond.ProcessingDeadlineAt == nil {
			t.Fatal("expected deadline after second retry")
		}
		if !afterSecond.ProcessingDeadlineAt.UTC().Equal(firstDeadline) {
			t.Fatalf("deadline moved from %s to %s", firstDeadline, afterSecond.ProcessingDeadlineAt.UTC())
		}
	})

	t.Run("ready_is_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-ready@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-ready")
		markLinkStatus(t, gdb, created.ID, "ready")

		rec := postRetry(t, handler, token, created.ID)
		assertError(t, rec, http.StatusConflict, "retry_not_allowed")

		row := loadLinkRow(t, gdb, created.ID)
		if row.Status != "ready" {
			t.Fatalf("status = %q, want ready", row.Status)
		}
	})

	t.Run("fresh_processing_without_retry_is_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-processing@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-processing")
		before := loadLinkRow(t, gdb, created.ID)

		rec := postRetry(t, handler, token, created.ID)
		assertError(t, rec, http.StatusConflict, "retry_not_allowed")

		after := loadLinkRow(t, gdb, created.ID)
		if after.Status != "processing" {
			t.Fatalf("status = %q, want processing", after.Status)
		}
		if before.ProcessingDeadlineAt == nil || after.ProcessingDeadlineAt == nil {
			t.Fatal("expected processing deadline to stay set")
		}
		if !after.ProcessingDeadlineAt.UTC().Equal(before.ProcessingDeadlineAt.UTC()) {
			t.Fatalf("deadline moved from %s to %s", before.ProcessingDeadlineAt.UTC(), after.ProcessingDeadlineAt.UTC())
		}
	})

	t.Run("retry_clears_summary_text_code_and_status", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-summary-clear@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-summary-clear")
		plantErrorCard(t, gdb, created.ID)
		claimed := time.Now().UTC().Add(-time.Minute)
		deadline := time.Now().UTC().Add(time.Minute)
		if err := gdb.Exec(
			`UPDATE links SET summary_status = ?, summary_text = ?, summary_error_code = ?, summary_claimed_at = ?, summary_deadline_at = ? WHERE id = ?`,
			"ready",
			"Old summary paragraph must not survive retry.",
			"summary_failed",
			claimed,
			deadline,
			created.ID,
		).Error; err != nil {
			t.Fatalf("plant leftover summary: %v", err)
		}

		rec := postRetry(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		assertReadSummary(t, rec.Body.Bytes(), "none", "", "")
		if strings.Contains(rec.Body.String(), "Old summary paragraph must not survive retry.") {
			t.Fatalf("retry leaked old summary text: %s", rec.Body.String())
		}

		row := loadLinkRow(t, gdb, created.ID)
		if row.Status != "processing" {
			t.Fatalf("status = %q, want processing", row.Status)
		}
		if row.SummaryStatus != "none" || row.SummaryText != "" || row.SummaryErrorCode != "" {
			t.Fatalf("retry left summary fields: status=%q text=%q code=%q", row.SummaryStatus, row.SummaryText, row.SummaryErrorCode)
		}
		if row.SummaryClaimedAt != nil || row.SummaryDeadlineAt != nil {
			t.Fatalf("retry left summary claim/deadline: claimed=%v deadline=%v", row.SummaryClaimedAt, row.SummaryDeadlineAt)
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}
		assertReadSummary(t, gotRec.Body.Bytes(), "none", "", "")
		var got linkRead
		decodeJSON(t, gotRec.Body, &got)
		if got.Status != "processing" {
			t.Fatalf("status = %q, want processing while extract retries", got.Status)
		}
	})

	t.Run("guest_cannot_retry", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-guest@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-guest")
		plantErrorCard(t, gdb, created.ID)

		rec := postRetry(t, handler, "", created.ID)
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")

		row := loadLinkRow(t, gdb, created.ID)
		if row.Status != "error" {
			t.Fatalf("guest retry changed status to %q", row.Status)
		}
	})

	t.Run("foreign_card_is_not_found_without_leak", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "retry-owner-a@example.com")
		tokenB := registerAndLogin(t, handler, "retry-owner-b@example.com")
		created := createOwnedLink(t, handler, tokenA, "https://example.com/secret-retry")
		plantErrorCard(t, gdb, created.ID)

		rec := postRetry(t, handler, tokenB, created.ID)
		assertError(t, rec, http.StatusNotFound, "not_found")
		body := rec.Body.String()
		if strings.Contains(body, "secret-retry") || strings.Contains(body, created.ID) || strings.Contains(body, "Old retry title") {
			t.Fatalf("foreign retry leaked owner data: %s", body)
		}

		row := loadLinkRow(t, gdb, created.ID)
		if row.Status != "error" {
			t.Fatalf("foreign retry changed status to %q", row.Status)
		}
	})

	t.Run("missing_card_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-missing@example.com")

		rec := postRetry(t, handler, token, "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusNotFound, "not_found")
	})
}

func TestRetryKeepsProcessingUntilCurrentAttemptEnds(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("card_stays_processing_after_retry", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-stays-processing@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-stays-processing")
		plantErrorCard(t, gdb, created.ID)

		rec := postRetry(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("retry status = %d, body = %s", rec.Code, rec.Body.String())
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}
		var got linkRead
		decodeJSON(t, gotRec.Body, &got)
		if got.Status != "processing" {
			t.Fatalf("status = %q, want processing until current attempt finishes", got.Status)
		}

		list := decodeList(t, getLinks(t, handler, token))
		if len(list.Links) != 1 || list.Links[0].Status != "processing" {
			t.Fatalf("list = %+v, want the retried card still processing", list.Links)
		}
	})

	t.Run("new_deadline_expiry_moves_retried_card_to_error", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "retry-new-deadline@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/retry-new-deadline")
		plantErrorCard(t, gdb, created.ID)

		rec := postRetry(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("retry status = %d, body = %s", rec.Code, rec.Body.String())
		}

		past := time.Now().UTC().Add(-time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET processing_deadline_at = ? WHERE id = ?",
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("expire retried deadline: %v", err)
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}
		var got linkRead
		decodeJSON(t, gotRec.Body, &got)
		if got.Status != "error" {
			t.Fatalf("status = %q, want error after new deadline", got.Status)
		}

		list := decodeList(t, getLinks(t, handler, token))
		if len(list.Links) != 1 || list.Links[0].Status != "error" {
			t.Fatalf("list = %+v, want error after new deadline", list.Links)
		}
	})
}

func TestRetryLinkCSRF(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("cookie_from_web_origin", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-retry-web@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-retry-web")
		plantErrorCard(t, gdb, created.ID)

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/retry", nil)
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
		token := registerAndLogin(t, handler, "csrf-retry-postman@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/csrf-retry-postman")
		plantErrorCard(t, gdb, created.ID)

		rec := postRetry(t, handler, token, created.ID)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("cookie_cross_site_rejected", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		login := loginAccount(t, handler, "csrf-retry-cross@example.com")
		created := createOwnedLink(t, handler, login.token, "https://example.com/csrf-retry-cross")
		plantErrorCard(t, gdb, created.ID)

		req := httptest.NewRequest(http.MethodPost, linksPath+"/"+created.ID+"/retry", nil)
		req.Header.Set("Origin", "https://evil.example")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		req.AddCookie(login.cookie)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		assertError(t, rec, http.StatusForbidden, "csrf_rejected")

		row := loadLinkRow(t, gdb, created.ID)
		if row.Status != "error" {
			t.Fatalf("csrf retry changed status to %q", row.Status)
		}
	})
}

type storedLink struct {
	Status               string
	Title                string
	Domain               string
	ContentHTML          string     `gorm:"column:content_html"`
	ClaimedAt            *time.Time `gorm:"column:claimed_at"`
	ProcessingDeadlineAt *time.Time `gorm:"column:processing_deadline_at"`
	ReadingMinutes       int        `gorm:"column:reading_minutes"`
	SummaryStatus        string     `gorm:"column:summary_status"`
	SummaryText          string     `gorm:"column:summary_text"`
	SummaryErrorCode     string     `gorm:"column:summary_error_code"`
	SummaryClaimedAt     *time.Time `gorm:"column:summary_claimed_at"`
	SummaryDeadlineAt    *time.Time `gorm:"column:summary_deadline_at"`
}

func plantErrorCard(t *testing.T, gdb *gorm.DB, id string) {
	t.Helper()
	claimed := time.Now().UTC()
	if err := gdb.Exec(
		`UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, claimed_at = ?, reading_minutes = ? WHERE id = ?`,
		"error",
		"Old retry title",
		"example.com",
		"<p>old retry html</p>",
		claimed,
		6,
		id,
	).Error; err != nil {
		t.Fatalf("plant error card: %v", err)
	}
}

func loadLinkRow(t *testing.T, gdb *gorm.DB, id string) storedLink {
	t.Helper()
	var row storedLink
	if err := gdb.Table("links").Where("id = ?", id).Take(&row).Error; err != nil {
		t.Fatalf("load link %s: %v", id, err)
	}
	return row
}

func postRetry(t *testing.T, handler http.Handler, token, id string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, linksPath+"/"+id+"/retry", nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}
