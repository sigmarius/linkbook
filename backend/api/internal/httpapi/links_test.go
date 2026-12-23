package httpapi_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

const linksPath = "/api/links"

type linkCard struct {
	ID             string    `json:"id"`
	URL            string    `json:"url"`
	Status         string    `json:"status"`
	Title          string    `json:"title"`
	Domain         string    `json:"domain"`
	CreatedAt      time.Time `json:"created_at"`
	ViewCount      int       `json:"view_count"`
	ReadingMinutes *int      `json:"reading_minutes"`
}

type listLinksOK struct {
	Links    []linkCard `json:"links"`
	Page     int        `json:"page"`
	PageSize int        `json:"page_size"`
	Total    int        `json:"total"`
}

type linkRead struct {
	ID             string    `json:"id"`
	URL            string    `json:"url"`
	Status         string    `json:"status"`
	Title          string    `json:"title"`
	Domain         string    `json:"domain"`
	ContentHTML    string    `json:"content_html"`
	CreatedAt      time.Time `json:"created_at"`
	ViewCount      int       `json:"view_count"`
	ReadingMinutes *int      `json:"reading_minutes"`
}

func TestLinksRequireBearer(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)
	testutil.TruncateLinks(t, gdb)
	testutil.TruncateUsers(t, gdb)

	t.Run("list_without_bearer", func(t *testing.T) {
		rec := getLinks(t, handler, "")
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("create_without_bearer", func(t *testing.T) {
		rec := postLink(t, handler, "", `{"url":"https://example.com/article"}`)
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("list_with_invalid_bearer", func(t *testing.T) {
		rec := getLinks(t, handler, "not-a-jwt")
		assertError(t, rec, http.StatusUnauthorized, "session_expired")
	})

	t.Run("get_without_bearer", func(t *testing.T) {
		rec := getLink(t, handler, "", "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("get_with_invalid_bearer", func(t *testing.T) {
		rec := getLink(t, handler, "not-a-jwt", "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusUnauthorized, "session_expired")
	})

	t.Run("delete_without_bearer", func(t *testing.T) {
		rec := deleteLink(t, handler, "", "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusUnauthorized, "unauthorized")
	})

	t.Run("delete_with_invalid_bearer", func(t *testing.T) {
		rec := deleteLink(t, handler, "not-a-jwt", "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusUnauthorized, "session_expired")
	})
}

func TestCreateAndListLinks(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("empty_list", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "empty@example.com")

		rec := getLinks(t, handler, token)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got listLinksOK
		decodeJSON(t, rec.Body, &got)
		if got.Links == nil {
			t.Fatal("expected links array, got null")
		}
		if len(got.Links) != 0 {
			t.Fatalf("links len = %d, want 0", len(got.Links))
		}
		assertListPage(t, got, 1, 10, 0)
	})

	t.Run("create_valid_url", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "save@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/article"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var created linkCard
		decodeJSON(t, rec.Body, &created)
		if created.ID == "" {
			t.Fatal("expected non-empty id")
		}
		if created.URL != "https://example.com/article" {
			t.Fatalf("url = %q, want https://example.com/article", created.URL)
		}
		if created.Status != "processing" {
			t.Fatalf("status = %q, want processing", created.Status)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		var got listLinksOK
		decodeJSON(t, list.Body, &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].ID != created.ID {
			t.Fatalf("list id = %q, want %q", got.Links[0].ID, created.ID)
		}
		if got.Links[0].Status != "processing" {
			t.Fatalf("list status = %q, want processing", got.Links[0].Status)
		}
		if got.Links[0].URL != "https://example.com/article" {
			t.Fatalf("list url = %q, want https://example.com/article", got.Links[0].URL)
		}

		var deadline *time.Time
		if err := gdb.Raw(
			"SELECT processing_deadline_at FROM links WHERE id = ?",
			created.ID,
		).Scan(&deadline).Error; err != nil {
			t.Fatalf("read processing_deadline_at: %v", err)
		}
		if deadline == nil || deadline.IsZero() {
			t.Fatal("expected processing_deadline_at to be set on create")
		}
		delta := deadline.Sub(time.Now().UTC())
		if delta < 90*time.Second || delta > 150*time.Second {
			t.Fatalf("processing deadline delta = %s, want about 2 minutes", delta)
		}
	})

	t.Run("list_expires_overdue_processing", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "deadline@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/stuck"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var created linkCard
		decodeJSON(t, rec.Body, &created)

		past := time.Now().UTC().Add(-time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET processing_deadline_at = ? WHERE id = ?",
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set expired deadline: %v", err)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		var got listLinksOK
		decodeJSON(t, list.Body, &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].Status != "error" {
			t.Fatalf("status = %q, want error after expired deadline", got.Links[0].Status)
		}
		if got.Links[0].URL != "https://example.com/stuck" {
			t.Fatalf("url = %q, want saved URL", got.Links[0].URL)
		}

		again := getLinks(t, handler, token)
		if again.Code != http.StatusOK {
			t.Fatalf("reload list status = %d, body = %s", again.Code, again.Body.String())
		}
		decodeJSON(t, again.Body, &got)
		if len(got.Links) != 1 || got.Links[0].Status != "error" {
			t.Fatalf("reload status = %+v, want persisted error", got.Links)
		}
	})

	t.Run("list_returns_title_after_ready", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "ready@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/article"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var created linkCard
		decodeJSON(t, rec.Body, &created)

		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ? WHERE id = ?",
			"ready",
			"Saved article title",
			"example.com",
			"<article>body</article>",
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark ready: %v", err)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		// decodeJSON consumes the recorder body; keep a copy for the HTML check.
		body := append([]byte(nil), list.Body.Bytes()...)
		var got listLinksOK
		decodeJSON(t, bytes.NewReader(body), &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].Status != "ready" {
			t.Fatalf("status = %q, want ready", got.Links[0].Status)
		}
		if got.Links[0].Title != "Saved article title" {
			t.Fatalf("title = %q, want Saved article title", got.Links[0].Title)
		}
		if got.Links[0].Domain != "example.com" {
			t.Fatalf("domain = %q, want example.com", got.Links[0].Domain)
		}
		if got.Links[0].URL != "https://example.com/article" {
			t.Fatalf("url = %q, want original normalized URL", got.Links[0].URL)
		}
		assertListOmitsHTML(t, body)
	})

	t.Run("list_returns_reading_minutes_for_ready_and_omits_html", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "list-minutes@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/list-minutes")

		secretHTML := "<p>List must not read this saved html body</p>"
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, reading_minutes = ? WHERE id = ?",
			"ready",
			"Minutes article",
			"example.com",
			secretHTML,
			4,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark ready: %v", err)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		body := append([]byte(nil), list.Body.Bytes()...)
		var got listLinksOK
		decodeJSON(t, bytes.NewReader(body), &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].ReadingMinutes == nil || *got.Links[0].ReadingMinutes != 4 {
			t.Fatalf("reading_minutes = %v, want 4", got.Links[0].ReadingMinutes)
		}
		assertListOmitsHTML(t, body)
		if strings.Contains(string(body), secretHTML) {
			t.Fatalf("list leaked saved html: %s", body)
		}
	})

	t.Run("list_omits_reading_minutes_for_processing_and_error", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "list-no-minutes@example.com")
		processing := createOwnedLink(t, handler, token, "https://example.com/list-processing-minutes")
		failed := createOwnedLink(t, handler, token, "https://example.com/list-error-minutes")

		if err := gdb.Exec(
			"UPDATE links SET reading_minutes = ? WHERE id IN (?, ?)",
			7,
			processing.ID,
			failed.ID,
		).Error; err != nil {
			t.Fatalf("plant leftover minutes: %v", err)
		}
		if err := gdb.Exec(
			"UPDATE links SET status = ? WHERE id = ?",
			"error",
			failed.ID,
		).Error; err != nil {
			t.Fatalf("mark error: %v", err)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		body := append([]byte(nil), list.Body.Bytes()...)
		var got listLinksOK
		decodeJSON(t, bytes.NewReader(body), &got)
		if len(got.Links) != 2 {
			t.Fatalf("links len = %d, want 2", len(got.Links))
		}
		for _, card := range got.Links {
			if card.ReadingMinutes != nil {
				t.Fatalf("status %s leaked reading_minutes %d", card.Status, *card.ReadingMinutes)
			}
		}
		assertListOmitsReadingMinutes(t, body)
	})

	t.Run("list_returns_created_at", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "saved-at@example.com")

		created := createOwnedLink(t, handler, token, "https://example.com/saved-at")
		savedAt := time.Date(2026, 12, 19, 10, 30, 0, 0, time.UTC)
		if err := gdb.Exec(
			"UPDATE links SET created_at = ? WHERE id = ?",
			savedAt,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set created_at: %v", err)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		body := append([]byte(nil), list.Body.Bytes()...)
		var got listLinksOK
		decodeJSON(t, bytes.NewReader(body), &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].CreatedAt.IsZero() {
			t.Fatal("list card missing created_at")
		}
		if !got.Links[0].CreatedAt.UTC().Equal(savedAt) {
			t.Fatalf(
				"created_at = %s, want %s",
				got.Links[0].CreatedAt.UTC().Format(time.RFC3339Nano),
				savedAt.Format(time.RFC3339Nano),
			)
		}
		assertListOmitsHTML(t, body)
		assertListHasCreatedAt(t, body)
	})

	t.Run("list_keeps_url_after_error", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "error@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/missing"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var created linkCard
		decodeJSON(t, rec.Body, &created)

		if err := gdb.Exec(
			"UPDATE links SET status = ? WHERE id = ?",
			"error",
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark error: %v", err)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		var got listLinksOK
		decodeJSON(t, list.Body, &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].Status != "error" {
			t.Fatalf("status = %q, want error", got.Links[0].Status)
		}
		if got.Links[0].URL != "https://example.com/missing" {
			t.Fatalf("url = %q, want saved URL", got.Links[0].URL)
		}
	})

	t.Run("create_returns_normalized_url_without_tracking", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "normalize@example.com")

		rec := postLink(t, handler, token, `{"url":"https://habr.com/ru/articles/724556/?ysclid=mxri95suwg229120725"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var created linkCard
		decodeJSON(t, rec.Body, &created)
		want := "https://habr.com/ru/articles/724556"
		if created.URL != want {
			t.Fatalf("url = %q, want %q", created.URL, want)
		}

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		var got listLinksOK
		decodeJSON(t, list.Body, &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].URL != want {
			t.Fatalf("list url = %q, want %q", got.Links[0].URL, want)
		}

		dup := postLink(t, handler, token, `{"url":"https://habr.com/ru/articles/724556"}`)
		assertAlreadySaved(t, dup, created.ID)
	})

	t.Run("invalid_url_does_not_create_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "invalid@example.com")

		rec := postLink(t, handler, token, `{"url":"not a url"}`)
		assertError(t, rec, http.StatusBadRequest, "invalid_url")

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		var got listLinksOK
		decodeJSON(t, list.Body, &got)
		if len(got.Links) != 0 {
			t.Fatalf("links len = %d, want 0 after invalid url", len(got.Links))
		}
	})

	t.Run("duplicate_normalized_url", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "dup@example.com")

		first := postLink(t, handler, token, `{"url":"https://Example.COM/Path/?utm_source=x"}`)
		if first.Code != http.StatusCreated {
			t.Fatalf("first status = %d, body = %s", first.Code, first.Body.String())
		}
		var created linkCard
		decodeJSON(t, first.Body, &created)
		if created.ID == "" {
			t.Fatal("expected non-empty id")
		}

		second := postLink(t, handler, token, `{"url":"http://example.com/Path"}`)
		assertAlreadySaved(t, second, created.ID)

		list := getLinks(t, handler, token)
		if list.Code != http.StatusOK {
			t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
		}
		var got listLinksOK
		decodeJSON(t, list.Body, &got)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1 after duplicate", len(got.Links))
		}
		if got.Links[0].ID != created.ID {
			t.Fatalf("list id = %q, want original %q", got.Links[0].ID, created.ID)
		}
	})

	t.Run("owner_isolation", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "owner-a@example.com")
		tokenB := registerAndLogin(t, handler, "owner-b@example.com")

		created := postLink(t, handler, tokenA, `{"url":"https://example.com/a-only"}`)
		if created.Code != http.StatusCreated {
			t.Fatalf("create status = %d, body = %s", created.Code, created.Body.String())
		}

		listB := getLinks(t, handler, tokenB)
		if listB.Code != http.StatusOK {
			t.Fatalf("list B status = %d, body = %s", listB.Code, listB.Body.String())
		}
		var gotB listLinksOK
		decodeJSON(t, listB.Body, &gotB)
		if len(gotB.Links) != 0 {
			t.Fatalf("user B saw %d links, want 0", len(gotB.Links))
		}

		listA := getLinks(t, handler, tokenA)
		if listA.Code != http.StatusOK {
			t.Fatalf("list A status = %d, body = %s", listA.Code, listA.Body.String())
		}
		var gotA listLinksOK
		decodeJSON(t, listA.Body, &gotA)
		if len(gotA.Links) != 1 {
			t.Fatalf("user A links len = %d, want 1", len(gotA.Links))
		}
	})
}

func TestListLinksPage(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("default_page_is_first_ten_newest", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "page-default@example.com")
		created := createOwnedLinks(t, handler, token, 11)

		got := decodeList(t, getLinks(t, handler, token))
		assertListPage(t, got, 1, 10, 11)
		if len(got.Links) != 10 {
			t.Fatalf("links len = %d, want 10", len(got.Links))
		}
		if got.Links[0].ID != created[10].ID {
			t.Fatalf("first id = %q, want newest %q", got.Links[0].ID, created[10].ID)
		}
		if got.Links[9].ID != created[1].ID {
			t.Fatalf("tenth id = %q, want %q", got.Links[9].ID, created[1].ID)
		}
	})

	t.Run("second_page_returns_remaining_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "page-two@example.com")
		created := createOwnedLinks(t, handler, token, 11)

		got := decodeList(t, getLinksQuery(t, handler, token, "page=2"))
		assertListPage(t, got, 2, 10, 11)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].ID != created[0].ID {
			t.Fatalf("page 2 id = %q, want oldest %q", got.Links[0].ID, created[0].ID)
		}
	})

	t.Run("order_created_at_desc_id_desc", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "page-order@example.com")
		first := createOwnedLink(t, handler, token, "https://example.com/order-a")
		second := createOwnedLink(t, handler, token, "https://example.com/order-b")

		sameCreated := time.Now().UTC().Add(-time.Hour)
		if err := gdb.Exec(
			"UPDATE links SET created_at = ? WHERE id IN (?, ?)",
			sameCreated,
			first.ID,
			second.ID,
		).Error; err != nil {
			t.Fatalf("align created_at: %v", err)
		}

		got := decodeList(t, getLinksQuery(t, handler, token, "page=1"))
		assertListPage(t, got, 1, 10, 2)
		if len(got.Links) != 2 {
			t.Fatalf("links len = %d, want 2", len(got.Links))
		}
		wantFirst, wantSecond := first.ID, second.ID
		if second.ID > first.ID {
			wantFirst, wantSecond = second.ID, first.ID
		}
		if got.Links[0].ID != wantFirst || got.Links[1].ID != wantSecond {
			t.Fatalf("order = [%s %s], want [%s %s] by id DESC", got.Links[0].ID, got.Links[1].ID, wantFirst, wantSecond)
		}
	})

	t.Run("invalid_page_is_bad_request", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "page-invalid@example.com")

		for _, query := range []string{"page=0", "page=-1", "page=abc", "page=1.5", "page=", "page=01"} {
			rec := getLinksQuery(t, handler, token, query)
			assertError(t, rec, http.StatusBadRequest, "invalid_page")
		}
	})

	t.Run("page_past_end_is_empty_with_same_total", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "page-past@example.com")
		createOwnedLinks(t, handler, token, 11)

		got := decodeList(t, getLinksQuery(t, handler, token, "page=3"))
		assertListPage(t, got, 3, 10, 11)
		if got.Links == nil {
			t.Fatal("expected links array, got null")
		}
		if len(got.Links) != 0 {
			t.Fatalf("links len = %d, want 0 past the end", len(got.Links))
		}
	})

	t.Run("list_expires_overdue_before_page", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "page-deadline@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/page-stuck")

		past := time.Now().UTC().Add(-time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET processing_deadline_at = ? WHERE id = ?",
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set expired deadline: %v", err)
		}

		got := decodeList(t, getLinksQuery(t, handler, token, "page=1"))
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].Status != "error" {
			t.Fatalf("status = %q, want error after expired deadline", got.Links[0].Status)
		}
	})
}

func TestListLinksStatus(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("missing_status_returns_all_cards", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "status-all@example.com")
		ready := createOwnedLink(t, handler, token, "https://example.com/status-ready")
		failed := createOwnedLink(t, handler, token, "https://example.com/status-error")
		processing := createOwnedLink(t, handler, token, "https://example.com/status-processing")
		markLinkStatus(t, gdb, ready.ID, "ready")
		markLinkStatus(t, gdb, failed.ID, "error")

		got := decodeList(t, getLinks(t, handler, token))
		assertListPage(t, got, 1, 10, 3)
		if len(got.Links) != 3 {
			t.Fatalf("links len = %d, want 3", len(got.Links))
		}
		ids := map[string]bool{ready.ID: true, failed.ID: true, processing.ID: true}
		for _, card := range got.Links {
			if !ids[card.ID] {
				t.Fatalf("unexpected card %q in unfiltered list", card.ID)
			}
		}
	})

	t.Run("status_ready_filters_whole_library_and_total", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "status-ready@example.com")
		oldestReady := createOwnedLink(t, handler, token, "https://example.com/ready-old")
		markLinkStatus(t, gdb, oldestReady.ID, "ready")
		for i := 1; i <= 10; i++ {
			created := createOwnedLink(t, handler, token, fmt.Sprintf("https://example.com/ready-new/%d", i))
			markLinkStatus(t, gdb, created.ID, "ready")
		}
		failed := createOwnedLink(t, handler, token, "https://example.com/ready-error")
		markLinkStatus(t, gdb, failed.ID, "error")
		createOwnedLink(t, handler, token, "https://example.com/ready-processing")

		got := decodeList(t, getLinksQuery(t, handler, token, "status=ready"))
		assertListPage(t, got, 1, 10, 11)
		if len(got.Links) != 10 {
			t.Fatalf("links len = %d, want 10", len(got.Links))
		}
		for _, card := range got.Links {
			if card.Status != "ready" {
				t.Fatalf("status = %q, want ready", card.Status)
			}
			if card.ID == oldestReady.ID {
				t.Fatal("oldest ready card should be on page 2 of the filtered set")
			}
		}

		page2 := decodeList(t, getLinksQuery(t, handler, token, "page=2&status=ready"))
		assertListPage(t, page2, 2, 10, 11)
		if len(page2.Links) != 1 {
			t.Fatalf("page 2 links len = %d, want 1", len(page2.Links))
		}
		if page2.Links[0].ID != oldestReady.ID {
			t.Fatalf("page 2 id = %q, want oldest ready %q", page2.Links[0].ID, oldestReady.ID)
		}
	})

	t.Run("status_error_returns_only_error_cards", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "status-error@example.com")
		failed := createOwnedLink(t, handler, token, "https://example.com/error-only")
		markLinkStatus(t, gdb, failed.ID, "error")
		ready := createOwnedLink(t, handler, token, "https://example.com/error-ready")
		markLinkStatus(t, gdb, ready.ID, "ready")
		createOwnedLink(t, handler, token, "https://example.com/error-processing")

		got := decodeList(t, getLinksQuery(t, handler, token, "status=error"))
		assertListPage(t, got, 1, 10, 1)
		if len(got.Links) != 1 {
			t.Fatalf("links len = %d, want 1", len(got.Links))
		}
		if got.Links[0].ID != failed.ID {
			t.Fatalf("id = %q, want error card %q", got.Links[0].ID, failed.ID)
		}
	})

	t.Run("status_processing_stays_page_of_ten", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "status-processing@example.com")
		created := createOwnedLinks(t, handler, token, 11)
		ready := createOwnedLink(t, handler, token, "https://example.com/processing-ready")
		markLinkStatus(t, gdb, ready.ID, "ready")

		got := decodeList(t, getLinksQuery(t, handler, token, "status=processing"))
		assertListPage(t, got, 1, 10, 11)
		if len(got.Links) != 10 {
			t.Fatalf("links len = %d, want 10", len(got.Links))
		}
		if got.Links[0].ID != created[10].ID {
			t.Fatalf("first id = %q, want newest processing %q", got.Links[0].ID, created[10].ID)
		}
		for _, card := range got.Links {
			if card.Status != "processing" {
				t.Fatalf("status = %q, want processing", card.Status)
			}
		}
	})

	t.Run("unknown_status_is_bad_request", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "status-invalid@example.com")

		for _, query := range []string{"status=all", "status=Ready", "status=foo", "status=", "status=unread"} {
			rec := getLinksQuery(t, handler, token, query)
			assertError(t, rec, http.StatusBadRequest, "invalid_status")
		}
	})

	t.Run("expired_processing_matches_error_filter", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "status-deadline@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/status-stuck")

		past := time.Now().UTC().Add(-time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET processing_deadline_at = ? WHERE id = ?",
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set expired deadline: %v", err)
		}

		processing := decodeList(t, getLinksQuery(t, handler, token, "status=processing"))
		assertListPage(t, processing, 1, 10, 0)
		if len(processing.Links) != 0 {
			t.Fatalf("processing links len = %d, want 0 after expired deadline", len(processing.Links))
		}

		failed := decodeList(t, getLinksQuery(t, handler, token, "status=error"))
		assertListPage(t, failed, 1, 10, 1)
		if len(failed.Links) != 1 || failed.Links[0].ID != created.ID {
			t.Fatalf("error filter = %+v, want expired card %q", failed.Links, created.ID)
		}
	})
}

func TestListLinksProcessingPoll(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("poll_returns_owner_processing_above_page_of_ten", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "poll-many@example.com")
		created := createOwnedLinks(t, handler, token, 11)
		ready := createOwnedLink(t, handler, token, "https://example.com/poll-ready")
		markLinkStatus(t, gdb, ready.ID, "ready")
		failed := createOwnedLink(t, handler, token, "https://example.com/poll-error")
		markLinkStatus(t, gdb, failed.ID, "error")

		rec := getLinksQuery(t, handler, token, "page=1&status=processing&poll=1")
		body := append([]byte(nil), rec.Body.Bytes()...)
		got := decodeList(t, rec)
		assertListPage(t, got, 1, 100, 11)
		if len(got.Links) != 11 {
			t.Fatalf("poll links len = %d, want 11 processing cards", len(got.Links))
		}
		if got.Links[0].ID != created[10].ID {
			t.Fatalf("first poll id = %q, want newest processing %q", got.Links[0].ID, created[10].ID)
		}
		for _, card := range got.Links {
			if card.Status != "processing" {
				t.Fatalf("poll status = %q, want processing", card.Status)
			}
			if card.ID == ready.ID || card.ID == failed.ID {
				t.Fatalf("poll included non-processing card %q", card.ID)
			}
		}
		assertListOmitsHTML(t, body)

		paged := decodeList(t, getLinksQuery(t, handler, token, "status=processing"))
		assertListPage(t, paged, 1, 10, 11)
		if len(paged.Links) != 10 {
			t.Fatalf("status=processing without poll links len = %d, want 10", len(paged.Links))
		}
	})

	t.Run("poll_omits_html_and_foreign_cards", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "poll-owner-a@example.com")
		tokenB := registerAndLogin(t, handler, "poll-owner-b@example.com")
		owned := createOwnedLink(t, handler, tokenA, "https://example.com/poll-owned")
		foreign := createOwnedLink(t, handler, tokenB, "https://example.com/poll-foreign")
		if err := gdb.Exec(
			"UPDATE links SET title = ?, content_html = ? WHERE id = ?",
			"Owner A processing title",
			"<p>Owner A secret html</p>",
			owned.ID,
		).Error; err != nil {
			t.Fatalf("set processing html: %v", err)
		}

		rec := getLinksQuery(t, handler, tokenA, "status=processing&poll=1")
		body := append([]byte(nil), rec.Body.Bytes()...)
		got := decodeList(t, rec)
		assertListPage(t, got, 1, 100, 1)
		if len(got.Links) != 1 || got.Links[0].ID != owned.ID {
			t.Fatalf("poll links = %+v, want owner card %q", got.Links, owned.ID)
		}
		if got.Links[0].Title != "Owner A processing title" {
			t.Fatalf("poll title = %q, want processing title", got.Links[0].Title)
		}
		assertListOmitsHTML(t, body)
		assertListHasCreatedAt(t, body)
		if strings.Contains(string(body), "Owner A secret html") || strings.Contains(string(body), foreign.ID) {
			t.Fatalf("poll leaked html or foreign card: %s", body)
		}
	})

	t.Run("poll_without_processing_status_is_bad_request", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "poll-invalid@example.com")

		for _, query := range []string{
			"poll=1",
			"page=1&poll=1",
			"status=ready&poll=1",
			"status=error&poll=1",
			"status=processing&poll=0",
			"status=processing&poll=true",
			"status=processing&poll=",
		} {
			rec := getLinksQuery(t, handler, token, query)
			assertError(t, rec, http.StatusBadRequest, "invalid_poll")
		}
	})

	t.Run("poll_expires_overdue_processing", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "poll-deadline@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/poll-stuck")

		past := time.Now().UTC().Add(-time.Minute)
		if err := gdb.Exec(
			"UPDATE links SET processing_deadline_at = ? WHERE id = ?",
			past,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set expired deadline: %v", err)
		}

		got := decodeList(t, getLinksQuery(t, handler, token, "status=processing&poll=1"))
		assertListPage(t, got, 1, 100, 0)
		if len(got.Links) != 0 {
			t.Fatalf("poll links len = %d, want 0 after expired deadline", len(got.Links))
		}
	})
}

func TestGetLink(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("owner_gets_ready_card_with_title_and_html", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "reader@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/article"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var created linkCard
		decodeJSON(t, rec.Body, &created)

		cleanedHTML := `<h2>Section</h2><p>Readable paragraph.</p><ul><li>Item</li></ul><blockquote>Quote</blockquote><pre><code>code</code></pre><p><a href="https://example.com/src">Source</a></p><figure><img src="https://example.com/img/library.jpg" alt="Desk"></figure>`
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ? WHERE id = ?",
			"ready",
			"Saved article title",
			"example.com",
			cleanedHTML,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark ready: %v", err)
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}

		var got linkRead
		decodeJSON(t, gotRec.Body, &got)
		if got.ID != created.ID {
			t.Fatalf("id = %q, want %q", got.ID, created.ID)
		}
		if got.Status != "ready" {
			t.Fatalf("status = %q, want ready", got.Status)
		}
		if got.Title != "Saved article title" {
			t.Fatalf("title = %q, want Saved article title", got.Title)
		}
		if got.ContentHTML != cleanedHTML {
			t.Fatalf("content_html = %q, want cleaned HTML", got.ContentHTML)
		}
		if got.URL != "https://example.com/article" {
			t.Fatalf("url = %q, want https://example.com/article", got.URL)
		}
	})

	t.Run("read_returns_reading_minutes_for_ready", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-minutes@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/read-minutes")

		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ?, reading_minutes = ? WHERE id = ?",
			"ready",
			"Readable minutes",
			"example.com",
			"<p>Ready body</p>",
			3,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark ready: %v", err)
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}
		var got linkRead
		decodeJSON(t, gotRec.Body, &got)
		if got.ReadingMinutes == nil || *got.ReadingMinutes != 3 {
			t.Fatalf("reading_minutes = %v, want 3", got.ReadingMinutes)
		}
	})

	t.Run("read_omits_reading_minutes_for_processing_and_error", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-no-minutes@example.com")
		processing := createOwnedLink(t, handler, token, "https://example.com/read-processing-minutes")
		failed := createOwnedLink(t, handler, token, "https://example.com/read-error-minutes")

		if err := gdb.Exec(
			"UPDATE links SET reading_minutes = ? WHERE id IN (?, ?)",
			5,
			processing.ID,
			failed.ID,
		).Error; err != nil {
			t.Fatalf("plant leftover minutes: %v", err)
		}
		if err := gdb.Exec(
			"UPDATE links SET status = ? WHERE id = ?",
			"error",
			failed.ID,
		).Error; err != nil {
			t.Fatalf("mark error: %v", err)
		}

		for _, id := range []string{processing.ID, failed.ID} {
			gotRec := getLink(t, handler, token, id)
			if gotRec.Code != http.StatusOK {
				t.Fatalf("status = %d, body = %s", gotRec.Code, gotRec.Body.String())
			}
			body := append([]byte(nil), gotRec.Body.Bytes()...)
			var got linkRead
			decodeJSON(t, bytes.NewReader(body), &got)
			if got.ReadingMinutes != nil {
				t.Fatalf("status %s leaked reading_minutes %d", got.Status, *got.ReadingMinutes)
			}
			assertReadOmitsReadingMinutes(t, body)
		}
	})

	t.Run("read_returns_created_at", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "read-saved-at@example.com")

		created := createOwnedLink(
			t,
			handler,
			token,
			"https://example.com/read-saved-at",
		)
		savedAt := time.Date(2026, 12, 19, 10, 30, 0, 0, time.UTC)
		if err := gdb.Exec(
			"UPDATE links SET created_at = ? WHERE id = ?",
			savedAt,
			created.ID,
		).Error; err != nil {
			t.Fatalf("set created_at: %v", err)
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}
		body := append([]byte(nil), gotRec.Body.Bytes()...)
		var got linkRead
		decodeJSON(t, bytes.NewReader(body), &got)
		if got.CreatedAt.IsZero() {
			t.Fatal("reading card missing created_at")
		}
		if !got.CreatedAt.UTC().Equal(savedAt) {
			t.Fatalf(
				"created_at = %s, want %s",
				got.CreatedAt.UTC().Format(time.RFC3339Nano),
				savedAt.Format(time.RFC3339Nano),
			)
		}
		assertReadHasCreatedAt(t, body)
	})

	t.Run("foreign_card_is_not_found_without_leak", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "owner-read-a@example.com")
		tokenB := registerAndLogin(t, handler, "owner-read-b@example.com")

		created := postLink(t, handler, tokenA, `{"url":"https://example.com/secret-article"}`)
		if created.Code != http.StatusCreated {
			t.Fatalf("create status = %d, body = %s", created.Code, created.Body.String())
		}
		var card linkCard
		decodeJSON(t, created.Body, &card)

		secretTitle := "Owner A private title"
		secretHTML := "<p>Owner A private html body</p>"
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ? WHERE id = ?",
			"ready",
			secretTitle,
			"example.com",
			secretHTML,
			card.ID,
		).Error; err != nil {
			t.Fatalf("mark ready: %v", err)
		}

		got := getLink(t, handler, tokenB, card.ID)
		assertError(t, got, http.StatusNotFound, "not_found")
		body := got.Body.String()
		if strings.Contains(body, secretTitle) || strings.Contains(body, secretHTML) || strings.Contains(body, "secret-article") {
			t.Fatalf("foreign response leaked owner data: %s", body)
		}
		if strings.Contains(body, "reading_minutes") {
			t.Fatalf("foreign response leaked reading minutes: %s", body)
		}
	})

	t.Run("owner_gets_processing_card_without_reading_html", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "processing-read@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/processing-article"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var created linkCard
		decodeJSON(t, rec.Body, &created)

		plantedHTML := "<p>Should not be readable while processing</p>"
		if err := gdb.Exec(
			"UPDATE links SET content_html = ? WHERE id = ?",
			plantedHTML,
			created.ID,
		).Error; err != nil {
			t.Fatalf("plant html: %v", err)
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}

		body := append([]byte(nil), gotRec.Body.Bytes()...)
		var got linkRead
		decodeJSON(t, bytes.NewReader(body), &got)
		if got.ID != created.ID {
			t.Fatalf("id = %q, want %q", got.ID, created.ID)
		}
		if got.Status != "processing" {
			t.Fatalf("status = %q, want processing", got.Status)
		}
		if got.URL != "https://example.com/processing-article" {
			t.Fatalf("url = %q, want saved URL", got.URL)
		}
		if got.ContentHTML != "" {
			t.Fatalf("content_html = %q, want empty while processing", got.ContentHTML)
		}
		if strings.Contains(string(body), plantedHTML) {
			t.Fatalf("processing response leaked reading html: %s", body)
		}
		assertReadHasCreatedAt(t, body)
	})

	t.Run("owner_gets_error_card_without_reading_html", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "error-read@example.com")

		rec := postLink(t, handler, token, `{"url":"https://example.com/error-article"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var created linkCard
		decodeJSON(t, rec.Body, &created)

		plantedHTML := "<p>Should not be readable after error</p>"
		if err := gdb.Exec(
			"UPDATE links SET status = ?, content_html = ? WHERE id = ?",
			"error",
			plantedHTML,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark error: %v", err)
		}

		gotRec := getLink(t, handler, token, created.ID)
		if gotRec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", gotRec.Code, gotRec.Body.String())
		}

		body := append([]byte(nil), gotRec.Body.Bytes()...)
		var got linkRead
		decodeJSON(t, bytes.NewReader(body), &got)
		if got.ID != created.ID {
			t.Fatalf("id = %q, want %q", got.ID, created.ID)
		}
		if got.Status != "error" {
			t.Fatalf("status = %q, want error", got.Status)
		}
		if got.URL != "https://example.com/error-article" {
			t.Fatalf("url = %q, want saved URL", got.URL)
		}
		if got.ContentHTML != "" {
			t.Fatalf("content_html = %q, want empty after error", got.ContentHTML)
		}
		if strings.Contains(string(body), plantedHTML) {
			t.Fatalf("error response leaked reading html: %s", body)
		}
		assertReadHasCreatedAt(t, body)
	})

	t.Run("foreign_processing_card_is_not_found_without_leak", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "owner-processing-a@example.com")
		tokenB := registerAndLogin(t, handler, "owner-processing-b@example.com")

		created := postLink(t, handler, tokenA, `{"url":"https://example.com/secret-processing"}`)
		if created.Code != http.StatusCreated {
			t.Fatalf("create status = %d, body = %s", created.Code, created.Body.String())
		}
		var card linkCard
		decodeJSON(t, created.Body, &card)

		got := getLink(t, handler, tokenB, card.ID)
		assertError(t, got, http.StatusNotFound, "not_found")
		body := got.Body.String()
		if strings.Contains(body, "secret-processing") || strings.Contains(body, card.ID) {
			t.Fatalf("foreign processing response leaked owner data: %s", body)
		}
	})

	t.Run("foreign_error_card_is_not_found_without_leak", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "owner-error-a@example.com")
		tokenB := registerAndLogin(t, handler, "owner-error-b@example.com")

		created := postLink(t, handler, tokenA, `{"url":"https://example.com/secret-error"}`)
		if created.Code != http.StatusCreated {
			t.Fatalf("create status = %d, body = %s", created.Code, created.Body.String())
		}
		var card linkCard
		decodeJSON(t, created.Body, &card)

		secretHTML := "<p>Owner A error html body</p>"
		if err := gdb.Exec(
			"UPDATE links SET status = ?, content_html = ? WHERE id = ?",
			"error",
			secretHTML,
			card.ID,
		).Error; err != nil {
			t.Fatalf("mark error: %v", err)
		}

		got := getLink(t, handler, tokenB, card.ID)
		assertError(t, got, http.StatusNotFound, "not_found")
		body := got.Body.String()
		if strings.Contains(body, "secret-error") || strings.Contains(body, secretHTML) || strings.Contains(body, card.ID) {
			t.Fatalf("foreign error response leaked owner data: %s", body)
		}
	})

	t.Run("missing_card_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "missing-read@example.com")

		got := getLink(t, handler, token, "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, got, http.StatusNotFound, "not_found")
	})
}

func TestDeleteLink(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("owner_deletes_processing_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "delete-processing@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/delete-processing")

		rec := deleteLink(t, handler, token, created.ID)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want 204; body = %s", rec.Code, rec.Body.String())
		}
		assertListEmpty(t, handler, token)
		assertGetNotFound(t, handler, token, created.ID)
	})

	t.Run("owner_deletes_ready_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "delete-ready@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/delete-ready")
		markLinkStatus(t, gdb, created.ID, "ready")

		rec := deleteLink(t, handler, token, created.ID)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want 204; body = %s", rec.Code, rec.Body.String())
		}
		assertListEmpty(t, handler, token)
		assertGetNotFound(t, handler, token, created.ID)
	})

	t.Run("owner_deletes_error_card", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "delete-error@example.com")
		created := createOwnedLink(t, handler, token, "https://example.com/delete-error")
		markLinkStatus(t, gdb, created.ID, "error")

		rec := deleteLink(t, handler, token, created.ID)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want 204; body = %s", rec.Code, rec.Body.String())
		}
		assertListEmpty(t, handler, token)
		assertGetNotFound(t, handler, token, created.ID)
	})

	t.Run("foreign_card_is_not_deleted_without_leak", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		tokenA := registerAndLogin(t, handler, "delete-owner-a@example.com")
		tokenB := registerAndLogin(t, handler, "delete-owner-b@example.com")
		created := createOwnedLink(t, handler, tokenA, "https://example.com/secret-delete")

		secretTitle := "Owner A private delete title"
		secretHTML := "<p>Owner A private delete html</p>"
		if err := gdb.Exec(
			"UPDATE links SET status = ?, title = ?, domain = ?, content_html = ? WHERE id = ?",
			"ready",
			secretTitle,
			"example.com",
			secretHTML,
			created.ID,
		).Error; err != nil {
			t.Fatalf("mark ready: %v", err)
		}

		rec := deleteLink(t, handler, tokenB, created.ID)
		assertError(t, rec, http.StatusNotFound, "not_found")
		body := rec.Body.String()
		if strings.Contains(body, secretTitle) || strings.Contains(body, secretHTML) || strings.Contains(body, "secret-delete") || strings.Contains(body, created.ID) {
			t.Fatalf("foreign delete leaked owner data: %s", body)
		}

		ownerGet := getLink(t, handler, tokenA, created.ID)
		if ownerGet.Code != http.StatusOK {
			t.Fatalf("owner get status = %d, body = %s", ownerGet.Code, ownerGet.Body.String())
		}
		listA := getLinks(t, handler, tokenA)
		if listA.Code != http.StatusOK {
			t.Fatalf("owner list status = %d, body = %s", listA.Code, listA.Body.String())
		}
		var gotA listLinksOK
		decodeJSON(t, listA.Body, &gotA)
		if len(gotA.Links) != 1 || gotA.Links[0].ID != created.ID {
			t.Fatalf("owner list after foreign delete = %+v, want original card", gotA.Links)
		}
	})

	t.Run("missing_card_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "delete-missing@example.com")

		rec := deleteLink(t, handler, token, "550e8400-e29b-41d4-a716-446655440000")
		assertError(t, rec, http.StatusNotFound, "not_found")
	})

	t.Run("malformed_id_is_not_found", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "delete-malformed@example.com")

		rec := deleteLink(t, handler, token, "not-a-uuid")
		assertError(t, rec, http.StatusNotFound, "not_found")
	})
}

func createOwnedLink(t *testing.T, handler http.Handler, token, rawURL string) linkCard {
	t.Helper()
	rec := postLink(t, handler, token, `{"url":"`+rawURL+`"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var created linkCard
	decodeJSON(t, rec.Body, &created)
	if created.ID == "" {
		t.Fatal("expected non-empty id")
	}
	return created
}

func createOwnedLinks(t *testing.T, handler http.Handler, token string, n int) []linkCard {
	t.Helper()
	created := make([]linkCard, 0, n)
	for i := 1; i <= n; i++ {
		created = append(created, createOwnedLink(t, handler, token, fmt.Sprintf("https://example.com/page/%d", i)))
	}
	return created
}

func decodeList(t *testing.T, rec *httptest.ResponseRecorder) listLinksOK {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("list status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var got listLinksOK
	decodeJSON(t, rec.Body, &got)
	return got
}

func assertListPage(t *testing.T, got listLinksOK, page, pageSize, total int) {
	t.Helper()
	if got.Page != page {
		t.Fatalf("page = %d, want %d", got.Page, page)
	}
	if got.PageSize != pageSize {
		t.Fatalf("page_size = %d, want %d", got.PageSize, pageSize)
	}
	if got.Total != total {
		t.Fatalf("total = %d, want %d", got.Total, total)
	}
}

func assertListOmitsReadingMinutes(t *testing.T, body []byte) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode list json: %v", err)
	}
	links, _ := raw["links"].([]any)
	for i, item := range links {
		card, _ := item.(map[string]any)
		if _, ok := card["reading_minutes"]; ok {
			t.Fatalf("list card %d includes reading_minutes", i)
		}
	}
}

func assertReadOmitsReadingMinutes(t *testing.T, body []byte) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode reading json: %v", err)
	}
	if _, ok := raw["reading_minutes"]; ok {
		t.Fatal("reading card includes reading_minutes")
	}
}

func assertListOmitsHTML(t *testing.T, body []byte) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode list json: %v", err)
	}
	links, _ := raw["links"].([]any)
	for i, item := range links {
		card, _ := item.(map[string]any)
		if _, ok := card["content_html"]; ok {
			t.Fatalf("list card %d includes content_html", i)
		}
	}
}

func assertReadHasCreatedAt(t *testing.T, body []byte) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode reading json: %v", err)
	}
	value, ok := raw["created_at"]
	if !ok {
		t.Fatal("reading card missing created_at")
	}
	text, _ := value.(string)
	if text == "" {
		t.Fatal("reading card created_at is empty")
	}
	if _, err := time.Parse(time.RFC3339Nano, text); err != nil {
		if _, err = time.Parse(time.RFC3339, text); err != nil {
			t.Fatalf("reading card created_at = %q, want RFC3339", text)
		}
	}
}

func assertListHasCreatedAt(t *testing.T, body []byte) {
	t.Helper()
	var raw map[string]any
	if err := json.Unmarshal(body, &raw); err != nil {
		t.Fatalf("decode list json: %v", err)
	}
	links, _ := raw["links"].([]any)
	for i, item := range links {
		card, _ := item.(map[string]any)
		value, ok := card["created_at"]
		if !ok {
			t.Fatalf("list card %d missing created_at", i)
		}
		text, _ := value.(string)
		if text == "" {
			t.Fatalf("list card %d created_at is empty", i)
		}
		if _, err := time.Parse(time.RFC3339Nano, text); err != nil {
			if _, err = time.Parse(time.RFC3339, text); err != nil {
				t.Fatalf("list card %d created_at = %q, want RFC3339", i, text)
			}
		}
	}
}

func markLinkStatus(t *testing.T, gdb *gorm.DB, id, status string) {
	t.Helper()
	if err := gdb.Exec("UPDATE links SET status = ? WHERE id = ?", status, id).Error; err != nil {
		t.Fatalf("mark %s: %v", status, err)
	}
}

func assertAlreadySaved(t *testing.T, rec *httptest.ResponseRecorder, existingID string) {
	t.Helper()

	body := append([]byte(nil), rec.Body.Bytes()...)
	rec.Body = bytes.NewBuffer(body)
	assertError(t, rec, http.StatusConflict, "link_already_saved")

	var got struct {
		Error struct {
			ID string `json:"id"`
		} `json:"error"`
	}
	if err := json.Unmarshal(body, &got); err != nil {
		t.Fatalf("decode duplicate body: %v", err)
	}
	if existingID == "" {
		t.Fatal("expected non-empty existing id")
	}
	if got.Error.ID != existingID {
		t.Fatalf("error.id = %q, want existing card %q; body = %s", got.Error.ID, existingID, body)
	}
}

func assertListEmpty(t *testing.T, handler http.Handler, token string) {
	t.Helper()
	list := getLinks(t, handler, token)
	if list.Code != http.StatusOK {
		t.Fatalf("list status = %d, body = %s", list.Code, list.Body.String())
	}
	var got listLinksOK
	decodeJSON(t, list.Body, &got)
	if len(got.Links) != 0 {
		t.Fatalf("links len = %d, want 0 after delete", len(got.Links))
	}
	assertListPage(t, got, 1, 10, 0)
}

func assertGetNotFound(t *testing.T, handler http.Handler, token, id string) {
	t.Helper()
	got := getLink(t, handler, token, id)
	assertError(t, got, http.StatusNotFound, "not_found")
}

func resetLinkFixtures(t *testing.T, gdb *gorm.DB) {
	t.Helper()
	testutil.TruncateLinks(t, gdb)
	testutil.TruncateUsers(t, gdb)
}

func registerAndLogin(t *testing.T, handler http.Handler, email string) string {
	t.Helper()

	reg := postRegister(t, handler, `{"email":"`+email+`","password":"password1"}`)
	if reg.Code != http.StatusCreated {
		t.Fatalf("register status = %d, body = %s", reg.Code, reg.Body.String())
	}

	login := postLogin(t, handler, `{"email":"`+email+`","password":"password1"}`)
	if login.Code != http.StatusOK {
		t.Fatalf("login status = %d, body = %s", login.Code, login.Body.String())
	}

	var got loginOK
	decodeJSON(t, login.Body, &got)
	if got.AccessToken == "" {
		t.Fatal("expected access_token")
	}
	return got.AccessToken
}

func postLink(t *testing.T, handler http.Handler, token, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodPost, linksPath, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func getLinks(t *testing.T, handler http.Handler, token string) *httptest.ResponseRecorder {
	t.Helper()
	return getLinksQuery(t, handler, token, "")
}

func getLinksQuery(t *testing.T, handler http.Handler, token, query string) *httptest.ResponseRecorder {
	t.Helper()

	path := linksPath
	if query != "" {
		path += "?" + query
	}
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func getLink(t *testing.T, handler http.Handler, token, id string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodGet, linksPath+"/"+id, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func deleteLink(t *testing.T, handler http.Handler, token, id string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(http.MethodDelete, linksPath+"/"+id, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}
