package httpapi_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

func TestLinkSummaryFields(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("new_card_has_summary_status_none", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-new@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-new")

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		assertListSummary(t, list.Body.Bytes(), created.ID, "none", "", "")
		assertListOmitsHTML(t, list.Body.Bytes())

		got := getLink(t, handler, token, created.ID)
		if got.Code != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", got.Code, got.Body.String())
		}
		assertReadSummary(t, got.Body.Bytes(), "none", "", "")
	})

	t.Run("old_ready_without_summary_stays_none", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-old@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-old")
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ? WHERE id = ?",
			"ready",
			"Old ready article",
			"example.com",
			"<p>Old article body.</p>",
			"none",
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark old ready: %v", err)
		}

		list := getLinks(t, handler, token)
		assertListSummary(t, list.Body.Bytes(), created.ID, "none", "", "")
		assertListOmitsHTML(t, list.Body.Bytes())

		got := getLink(t, handler, token, created.ID)
		assertReadSummary(t, got.Body.Bytes(), "none", "", "")
		var read linkRead
		decodeJSON(t, got.Body, &read)
		if read.ContentHTML == "" {
			t.Fatal("ready article must stay readable without a summary")
		}
	})

	t.Run("pending_ready_card_omits_summary_text", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-pending@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-pending")
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ?, summary_text = ? WHERE id = ?",
			"ready",
			"Pending summary article",
			"example.com",
			"<p>Readable while summary is pending.</p>",
			"pending",
			"stale text must not leak",
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark pending summary: %v", err)
		}

		list := getLinks(t, handler, token)
		assertListSummary(t, list.Body.Bytes(), created.ID, "pending", "", "")
		assertListOmitsHTML(t, list.Body.Bytes())

		got := getLink(t, handler, token, created.ID)
		assertReadSummary(t, got.Body.Bytes(), "pending", "", "")
		var read linkRead
		decodeJSON(t, got.Body, &read)
		if read.ContentHTML == "" {
			t.Fatal("article must be readable while summary is pending")
		}
	})

	t.Run("ready_summary_returns_text", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-ready@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-ready")
		summary := "Статья объясняет, зачем нужен короткий абзац. Главный вывод: читать можно сразу."
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ?, summary_text = ? WHERE id = ?",
			"ready",
			"Ready summary article",
			"example.com",
			"<p>Full article.</p>",
			"ready",
			summary,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark ready summary: %v", err)
		}

		list := getLinks(t, handler, token)
		assertListSummary(t, list.Body.Bytes(), created.ID, "ready", summary, "")
		assertListOmitsHTML(t, list.Body.Bytes())

		got := getLink(t, handler, token, created.ID)
		assertReadSummary(t, got.Body.Bytes(), "ready", summary, "")
	})

	t.Run("error_summary_returns_machine_code", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-error@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-error")
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ?, summary_text = ?, summary_error_code = ? WHERE id = ?",
			"ready",
			"Failed summary article",
			"example.com",
			"<p>Still readable after summary error.</p>",
			"error",
			"provider said quota exceeded",
			"summary_not_configured",
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark error summary: %v", err)
		}

		list := getLinks(t, handler, token)
		assertListSummary(t, list.Body.Bytes(), created.ID, "error", "", "summary_not_configured")
		assertListOmitsHTML(t, list.Body.Bytes())
		if strings.Contains(list.Body.String(), "provider said quota exceeded") {
			t.Fatalf("list leaked stored summary text on error: %s", list.Body.String())
		}

		got := getLink(t, handler, token, created.ID)
		assertReadSummary(t, got.Body.Bytes(), "error", "", "summary_not_configured")
		var read linkRead
		decodeJSON(t, got.Body, &read)
		if read.ContentHTML == "" {
			t.Fatal("article must stay readable after summary error")
		}
		if strings.Contains(got.Body.String(), "provider said quota exceeded") {
			t.Fatalf("reading leaked stored summary text on error: %s", got.Body.String())
		}
	})

	t.Run("expired_pending_summary_becomes_error_and_keeps_html", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-expired@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-expired")
		past := time.Now().UTC().Add(-time.Minute)
		processingPast := time.Now().UTC().Add(-3 * time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ?, summary_deadline_at = ?, processing_deadline_at = ? WHERE id = ?",
			"ready",
			"Expired pending summary",
			"example.com",
			"<p>Article stays readable after summary timeout.</p>",
			"pending",
			past,
			processingPast,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark expired pending summary: %v", err)
		}

		got := getLink(t, handler, token, created.ID)
		if got.Code != http.StatusOK {
			t.Fatalf("get status = %d, body = %s", got.Code, got.Body.String())
		}
		assertReadSummary(t, got.Body.Bytes(), "error", "", "summary_failed")
		var read linkRead
		decodeJSON(t, got.Body, &read)
		if read.Status != "ready" {
			t.Fatalf("extract status = %q, want ready after summary timeout", read.Status)
		}
		if read.ContentHTML == "" {
			t.Fatal("article must stay readable after summary timeout")
		}

		list := getLinks(t, handler, token)
		assertListSummary(t, list.Body.Bytes(), created.ID, "error", "", "summary_failed")
		assertListOmitsHTML(t, list.Body.Bytes())
	})

	t.Run("guest_cannot_read_summary_fields", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-guest@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-guest")

		list := getLinks(t, handler, "")
		assertError(t, list, http.StatusUnauthorized, "unauthorized")
		got := getLink(t, handler, "", created.ID)
		assertError(t, got, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("foreign_card_is_not_found_without_summary_leak", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "summary-owner-a@example.com")
		tokenB := registerAndLogin(t, handler, "summary-owner-b@example.com")
		created := createOwnedLink(t, handler, tokenA, "https://example.com/summary-foreign")
		secret := "Owner A private summary"
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, content_html = ?, summary_status = ?, summary_text = ? WHERE id = ?",
			"ready",
			"Private title",
			"<p>Private html</p>",
			"ready",
			secret,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark foreign summary: %v", err)
		}

		got := getLink(t, handler, tokenB, created.ID)
		assertError(t, got, http.StatusNotFound, "not_found")
		body := got.Body.String()
		if strings.Contains(body, secret) || strings.Contains(body, "Private title") || strings.Contains(body, "summary_status") {
			t.Fatalf("foreign response leaked summary data: %s", body)
		}

		missing := getLink(t, handler, tokenB, "550e8400-e29b-41d4-a716-446655440099")
		assertError(t, missing, http.StatusNotFound, "not_found")
	})
}

func TestListLinksPendingSummaryPoll(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("poll_returns_owner_pending_summaries_above_page_of_ten", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-poll-many@example.com")
		created := createOwnedLinks(t, handler, token, 11)
		for i, card := range created {
			markPendingSummary(t, gdb, card.ID, "Pending summary "+fmt.Sprintf("%d", i+1))
		}
		ready := createOwnedLink(t, handler, token, "https://example.com/summary-poll-ready")
		markReadySummary(t, gdb, ready.ID, "Ready summary must stay out of pending poll")
		none := createOwnedLink(t, handler, token, "https://example.com/summary-poll-none")
		markOldReadyWithoutSummary(t, gdb, none.ID)

		rec := getLinksQuery(t, handler, token, "page=1&summary_status=pending&poll=1")
		body := append([]byte(nil), rec.Body.Bytes()...)
		got := decodeList(t, rec)
		assertListPage(t, got, 1, 100, 11)
		if len(got.Links) != 11 {
			t.Fatalf("poll links len = %d, want 11 pending summaries", len(got.Links))
		}
		if got.Links[0].ID != created[10].ID {
			t.Fatalf("first poll id = %q, want newest pending %q", got.Links[0].ID, created[10].ID)
		}
		for _, card := range got.Links {
			if card.ID == ready.ID || card.ID == none.ID {
				t.Fatalf("poll included non-pending card %q", card.ID)
			}
			assertListSummary(t, body, card.ID, "pending", "", "")
		}
		assertListOmitsHTML(t, body)

		paged := decodeList(t, getLinksQuery(t, handler, token, "status=ready"))
		assertListPage(t, paged, 1, 10, 13)
		if len(paged.Links) != 10 {
			t.Fatalf("ready page without poll links len = %d, want 10", len(paged.Links))
		}
	})

	t.Run("poll_ignores_ui_filter_and_unread", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-poll-filter@example.com")
		pending := createOwnedLink(t, handler, token, "https://example.com/summary-poll-hidden")
		markPendingSummary(t, gdb, pending.ID, "Hidden pending summary")
		markLinkReadAt(t, gdb, pending.ID)
		failed := createOwnedLink(t, handler, token, "https://example.com/summary-poll-error")
		markLinkStatus(t, gdb, failed.ID, "error")

		filtered := decodeList(t, getLinksQuery(t, handler, token, "status=error"))
		if len(filtered.Links) != 1 || filtered.Links[0].ID != failed.ID {
			t.Fatalf("error filter = %+v, want only %q", filtered.Links, failed.ID)
		}

		got := decodeList(t, getLinksQuery(t, handler, token, "summary_status=pending&poll=1&unread=1"))
		assertListPage(t, got, 1, 100, 1)
		if len(got.Links) != 1 || got.Links[0].ID != pending.ID {
			t.Fatalf("poll links = %+v, want pending card even if marked read", got.Links)
		}
	})

	t.Run("poll_omits_html_and_foreign_cards", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "summary-poll-owner-a@example.com")
		tokenB := registerAndLogin(t, handler, "summary-poll-owner-b@example.com")
		owned := createOwnedLink(t, handler, tokenA, "https://example.com/summary-poll-owned")
		foreign := createOwnedLink(t, handler, tokenB, "https://example.com/summary-poll-foreign")
		markPendingSummary(t, gdb, owned.ID, "Owner A pending")
		markPendingSummary(t, gdb, foreign.ID, "Owner B pending")
		if err := gdb.Exec(
			"UPDATE links SET content_html = ? WHERE id = ?",
			"<p>Owner A secret html</p>",
			owned.ID,
		).Error; err != nil {
			t.Fatalf("set pending html: %v", err)
		}

		rec := getLinksQuery(t, handler, tokenA, "summary_status=pending&poll=1")
		body := append([]byte(nil), rec.Body.Bytes()...)
		got := decodeList(t, rec)
		assertListPage(t, got, 1, 100, 1)
		if len(got.Links) != 1 || got.Links[0].ID != owned.ID {
			t.Fatalf("poll links = %+v, want owner card %q", got.Links, owned.ID)
		}
		assertListOmitsHTML(t, body)
		if strings.Contains(string(body), "Owner A secret html") || strings.Contains(string(body), foreign.ID) {
			t.Fatalf("poll leaked html or foreign card: %s", body)
		}

		guest := getLinksQuery(t, handler, "", "summary_status=pending&poll=1")
		assertError(t, guest, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("poll_expires_overdue_pending_summary", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-poll-deadline@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/summary-poll-stuck")
		markPendingSummary(t, gdb, created.ID, "Stuck pending")
		past := time.Now().UTC().Add(-time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET summary_deadline_at = ? WHERE id = ?",
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set expired summary deadline: %v", err)
		}

		got := decodeList(t, getLinksQuery(t, handler, token, "summary_status=pending&poll=1"))
		assertListPage(t, got, 1, 100, 0)
		if len(got.Links) != 0 {
			t.Fatalf("poll links len = %d, want 0 after expired summary deadline", len(got.Links))
		}
	})

	t.Run("invalid_pending_summary_poll_is_bad_request", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "summary-poll-invalid@example.com")

		for _, query := range []string{
			"summary_status=pending",
			"summary_status=pending&poll=0",
			"summary_status=ready&poll=1",
			"summary_status=none&poll=1",
			"summary_status=error&poll=1",
			"status=processing&summary_status=pending&poll=1",
			"status=ready&summary_status=pending&poll=1",
			"poll=1",
			"status=ready&poll=1",
		} {
			rec := getLinksQuery(t, handler, token, query)
			assertError(t, rec, http.StatusBadRequest, "invalid_poll")
		}
	})
}

func markPendingSummary(t *testing.T, gdb *gorm.DB, id, title string) {
	t.Helper()
	if err := gdb.Exec(
		"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ?, summary_text = ? WHERE id = ?",
		"ready",
		title,
		"example.com",
		"<p>Readable while summary is pending.</p>",
		"pending",
		"stale text must not leak",
		id,
	).Error; err != nil {
		t.Fatalf("mark pending summary %s: %v", id, err)
	}
}

func markReadySummary(t *testing.T, gdb *gorm.DB, id, summary string) {
	t.Helper()
	if err := gdb.Exec(
		"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ?, summary_text = ? WHERE id = ?",
		"ready",
		"Ready summary card",
		"example.com",
		"<p>Ready article.</p>",
		"ready",
		summary,
		id,
	).Error; err != nil {
		t.Fatalf("mark ready summary %s: %v", id, err)
	}
}

func markOldReadyWithoutSummary(t *testing.T, gdb *gorm.DB, id string) {
	t.Helper()
	if err := gdb.Exec(
		"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, summary_status = ? WHERE id = ?",
		"ready",
		"Old ready card",
		"example.com",
		"<p>Old article.</p>",
		"none",
		id,
	).Error; err != nil {
		t.Fatalf("mark old ready %s: %v", id, err)
	}
}

func assertListSummary(t *testing.T, body []byte, id, status, text, errorCode string) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode list json: %v", err)
	}
	links, _ := raw["links"].([]any)
	for _, item := range links {
		card, _ := item.(map[string]any)
		if card["id"] != id {
			continue
		}
		assertSummaryFields(t, card, status, text, errorCode)
		return
	}
	t.Fatalf("list missing card %s: %s", id, body)
}

func assertReadSummary(t *testing.T, body []byte, status, text, errorCode string) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode reading json: %v", err)
	}
	assertSummaryFields(t, raw, status, text, errorCode)
}

func assertSummaryFields(t *testing.T, card map[string]any, status, text, errorCode string) {
	t.Helper()
	gotStatus, _ := card["summary_status"].(string)
	if gotStatus != status {
		t.Fatalf("summary_status = %q, want %q; card = %#v", gotStatus, status, card)
	}
	gotText, hasText := card["summary_text"]
	if text == "" {
		if hasText && gotText != "" {
			t.Fatalf("summary_text = %#v, want omitted or empty", gotText)
		}
	} else if gotText != text {
		t.Fatalf("summary_text = %#v, want %q", gotText, text)
	}
	gotCode, hasCode := card["summary_error_code"]
	if errorCode == "" {
		if hasCode && gotCode != "" {
			t.Fatalf("summary_error_code = %#v, want omitted or empty", gotCode)
		}
	} else if gotCode != errorCode {
		t.Fatalf("summary_error_code = %#v, want %q", gotCode, errorCode)
	}
}
