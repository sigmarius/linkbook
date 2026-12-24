package httpapi_test

import (
	"net/http"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/testutil"

	"gorm.io/gorm"
)

func TestListLinksUnread(t *testing.T) {
	gdb := testutil.OpenDB(t)
	handler := httpapi.NewRouterWithLoginLimiter(gdb, "", testJWTSecret, nil)

	t.Run("unread_filters_whole_library_and_total", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "unread-all@example.com")
		unreadReady := createOwnedLink(t, handler, token, "https://example.com/unread-ready")
		readReady := createOwnedLink(t, handler, token, "https://example.com/read-ready")
		unreadError := createOwnedLink(t, handler, token, "https://example.com/unread-error")
		markLinkStatus(t, gdb, unreadReady.ID, "ready")
		markLinkStatus(t, gdb, readReady.ID, "ready")
		markLinkStatus(t, gdb, unreadError.ID, "error")
		markLinkReadAt(t, gdb, readReady.ID)

		all := decodeList(t, getLinks(t, handler, token))
		assertListPage(t, all, 1, 10, 3)

		got := decodeList(t, getLinksQuery(t, handler, token, "unread=1"))
		assertListPage(t, got, 1, 10, 2)
		ids := map[string]bool{}
		for _, card := range got.Links {
			ids[card.ID] = true
		}
		if !ids[unreadReady.ID] || !ids[unreadError.ID] {
			t.Fatalf("unread list ids = %v, want unread ready and error", ids)
		}
		if ids[readReady.ID] {
			t.Fatal("read card leaked into unread list")
		}
	})

	t.Run("unread_with_ready_filters_ready_unread_only", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "unread-ready@example.com")
		unreadReady := createOwnedLink(t, handler, token, "https://example.com/unread-ready-only")
		readReady := createOwnedLink(t, handler, token, "https://example.com/read-ready-only")
		unreadError := createOwnedLink(t, handler, token, "https://example.com/unread-error-only")
		markLinkStatus(t, gdb, unreadReady.ID, "ready")
		markLinkStatus(t, gdb, readReady.ID, "ready")
		markLinkStatus(t, gdb, unreadError.ID, "error")
		markLinkReadAt(t, gdb, readReady.ID)

		got := decodeList(t, getLinksQuery(t, handler, token, "status=ready&unread=1"))
		assertListPage(t, got, 1, 10, 1)
		if len(got.Links) != 1 || got.Links[0].ID != unreadReady.ID {
			t.Fatalf("ready unread links = %+v, want %s", got.Links, unreadReady.ID)
		}
	})

	t.Run("unread_page_cuts_already_filtered_set", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "unread-page@example.com")
		created := make([]linkCard, 0, 12)
		for i := 1; i <= 12; i++ {
			card := createOwnedLink(t, handler, token, "https://example.com/unread-page/"+string(rune('a'+i-1)))
			created = append(created, card)
		}
		markLinkReadAt(t, gdb, created[11].ID)

		got := decodeList(t, getLinksQuery(t, handler, token, "page=1&unread=1"))
		assertListPage(t, got, 1, 10, 11)
		if len(got.Links) != 10 {
			t.Fatalf("page 1 unread links len = %d, want 10", len(got.Links))
		}
		page2 := decodeList(t, getLinksQuery(t, handler, token, "page=2&unread=1"))
		assertListPage(t, page2, 2, 10, 11)
		if len(page2.Links) != 1 {
			t.Fatalf("page 2 unread links len = %d, want 1", len(page2.Links))
		}
		if page2.Links[0].ID != created[0].ID {
			t.Fatalf("page 2 id = %q, want oldest unread %q", page2.Links[0].ID, created[0].ID)
		}
	})

	t.Run("unread_with_error_or_processing_is_bad_request", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "unread-invalid-combo@example.com")
		for _, query := range []string{
			"unread=1&status=error",
			"unread=1&status=processing",
		} {
			rec := getLinksQuery(t, handler, token, query)
			assertError(t, rec, http.StatusBadRequest, "invalid_unread")
		}
	})

	t.Run("invalid_unread_is_bad_request", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "unread-invalid@example.com")
		for _, query := range []string{"unread=0", "unread=true", "unread=", "unread=yes"} {
			rec := getLinksQuery(t, handler, token, query)
			assertError(t, rec, http.StatusBadRequest, "invalid_unread")
		}
	})

	t.Run("processing_poll_ignores_unread_filter", func(t *testing.T) {
		resetLinkFixtures(t, gdb)
		token := registerAndLogin(t, handler, "unread-poll@example.com")
		processing := createOwnedLink(t, handler, token, "https://example.com/unread-poll")
		markLinkReadAt(t, gdb, processing.ID)

		got := decodeList(t, getLinksQuery(t, handler, token, "status=processing&poll=1&unread=1"))
		assertListPage(t, got, 1, 100, 1)
		if len(got.Links) != 1 || got.Links[0].ID != processing.ID {
			t.Fatalf("poll links = %+v, want processing card even if marked read", got.Links)
		}
	})
}

func markLinkReadAt(t *testing.T, gdb *gorm.DB, id string) {
	t.Helper()
	now := time.Now().UTC()
	if err := gdb.Exec("UPDATE links SET read_at = ? WHERE id = ?", now, id).Error; err != nil {
		t.Fatalf("mark read_at %s: %v", id, err)
	}
}
