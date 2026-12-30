package mcpserver_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"linkbook/api/internal/httpapi"
	"linkbook/api/internal/link"
	"linkbook/api/internal/testutil"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

func TestMCPSummaryFields(t *testing.T) {
	gdb := testutil.OpenDB(t)
	users := user.NewService(user.NewRepository(gdb))
	links := link.NewService(link.NewRepository(gdb))
	api := httpapi.NewRouter(gdb, "", "test-jwt-secret-for-mcp")

	t.Run("tools_list_has_no_summary_generation", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-summary-tools@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		rec := postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}`, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}

		var got toolsListResponse
		decodeJSON(t, rec.Body, &got)
		if got.Error != nil {
			t.Fatalf("unexpected error: %+v", got.Error)
		}
		for _, tool := range got.Result.Tools {
			name := strings.ToLower(tool.Name)
			if strings.Contains(name, "summary") || strings.Contains(name, "generate") {
				t.Fatalf("unexpected generation tool %q", tool.Name)
			}
		}
	})

	t.Run("get_and_list_return_status_and_ready_text", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-summary-fields@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)
		now := time.Now().UTC()

		noneID := "550e8400-e29b-41d4-a716-446655440401"
		pendingID := "550e8400-e29b-41d4-a716-446655440402"
		readyID := "550e8400-e29b-41d4-a716-446655440403"
		errorID := "550e8400-e29b-41d4-a716-446655440404"
		readyText := "Short ready summary paragraph."
		providerLeak := "upstream 500: model overloaded"

		plantCard(t, gdb, owner.ID, noneID, "https://example.com/summary-none", link.StatusReady, "None title", "<p>None article.</p>", 0, now.Add(-4*time.Minute))
		plantSummary(t, gdb, noneID, link.SummaryNone, "stale none text must stay hidden", "")

		plantCard(t, gdb, owner.ID, pendingID, "https://example.com/summary-pending", link.StatusReady, "Pending title", "<p>Pending article.</p>", 0, now.Add(-3*time.Minute))
		plantSummary(t, gdb, pendingID, link.SummaryPending, "stale pending text must stay hidden", "")

		plantCard(t, gdb, owner.ID, readyID, "https://example.com/summary-ready", link.StatusReady, "Ready title", "<p>Ready article.</p>", 0, now.Add(-2*time.Minute))
		plantSummary(t, gdb, readyID, link.SummaryReady, readyText, "")

		plantCard(t, gdb, owner.ID, errorID, "https://example.com/summary-error", link.StatusReady, "Error title", "<p>Error article.</p>", 0, now.Add(-time.Minute))
		plantSummary(t, gdb, errorID, link.SummaryError, providerLeak, link.SummaryErrorFailed)

		want := map[string]summaryWant{
			noneID:    {Status: link.SummaryNone},
			pendingID: {Status: link.SummaryPending},
			readyID:   {Status: link.SummaryReady, Text: readyText},
			errorID:   {Status: link.SummaryError},
		}

		listed := decodeCall(t, postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_links","arguments":{}}}`, ""))
		if listed.Result.IsError {
			t.Fatalf("list_links error: %s", toolText(listed.Result.Content))
		}
		if strings.Contains(string(listed.Result.StructuredContent), providerLeak) {
			t.Fatal("list_links leaked a raw provider error")
		}
		var page listSummaryPage
		decodeRaw(t, listed.Result.StructuredContent, &page)
		if len(page.Links) != 4 {
			t.Fatalf("list len = %d, want 4", len(page.Links))
		}
		for _, item := range page.Links {
			expect, ok := want[item.ID]
			if !ok {
				t.Fatalf("unexpected list card %q", item.ID)
			}
			assertSummaryFields(t, "list_links "+item.ID, item.SummaryStatus, item.SummaryText, expect)
		}

		for id, expect := range want {
			cardRec := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_link","arguments":{"id":"%s"}}}`, id), ""))
			if cardRec.Result.IsError {
				t.Fatalf("get_link %s error: %s", id, toolText(cardRec.Result.Content))
			}
			if strings.Contains(string(cardRec.Result.StructuredContent), providerLeak) {
				t.Fatalf("get_link %s leaked a raw provider error", id)
			}
			var card getSummaryCard
			decodeRaw(t, cardRec.Result.StructuredContent, &card)
			if card.ID != id {
				t.Fatalf("get_link id = %q, want %q", card.ID, id)
			}
			assertSummaryFields(t, "get_link "+id, card.SummaryStatus, card.SummaryText, expect)
		}
	})

	t.Run("save_retry_delete_do_not_start_summary", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-summary-write@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		saved := decodeCall(t, postMCP(t, handler, mcpToken, `{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"save_link","arguments":{"url":"https://example.com/summary-save"}}}`, ""))
		if saved.Result.IsError {
			t.Fatalf("save_link error: %s", toolText(saved.Result.Content))
		}
		var created saveLinkResult
		decodeRaw(t, saved.Result.StructuredContent, &created)
		stored, err := links.Get(owner.ID, created.ID)
		if err != nil {
			t.Fatalf("load saved card: %v", err)
		}
		if stored.SummaryStatus != link.SummaryNone {
			t.Fatalf("save_link summary_status = %q, want none", stored.SummaryStatus)
		}

		retryID := "550e8400-e29b-41d4-a716-446655440501"
		plantCard(t, gdb, owner.ID, retryID, "https://example.com/summary-retry", link.StatusError, "", "", 0, time.Now().UTC())
		plantSummary(t, gdb, retryID, link.SummaryReady, "old summary must not survive retry", "")
		retried := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"retry_link","arguments":{"id":"%s","generation":0}}}`, retryID), ""))
		if retried.Result.IsError {
			t.Fatalf("retry_link error: %s", toolText(retried.Result.Content))
		}
		afterRetry, err := links.Get(owner.ID, retryID)
		if err != nil {
			t.Fatalf("load retried card: %v", err)
		}
		if afterRetry.Status != link.StatusProcessing {
			t.Fatalf("retry status = %q, want processing", afterRetry.Status)
		}
		if afterRetry.SummaryStatus != link.SummaryNone {
			t.Fatalf("retry_link summary_status = %q, want none", afterRetry.SummaryStatus)
		}

		deleteID := "550e8400-e29b-41d4-a716-446655440502"
		plantCard(t, gdb, owner.ID, deleteID, "https://example.com/summary-delete", link.StatusReady, "Delete title", "<p>Delete article.</p>", 0, time.Now().UTC())
		plantSummary(t, gdb, deleteID, link.SummaryPending, "", "")
		deleted := decodeCall(t, postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"delete_link","arguments":{"id":"%s"}}}`, deleteID), ""))
		if deleted.Result.IsError {
			t.Fatalf("delete_link error: %s", toolText(deleted.Result.Content))
		}
		if _, err := links.Get(owner.ID, deleteID); err == nil {
			t.Fatal("deleted card is still readable")
		}
	})

	t.Run("foreign_token_does_not_read_summary", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-summary-owner@example.com")
		other := registerMCPUser(t, api, users, "mcp-summary-other@example.com")
		ownerHandler, ownerToken := mcpClient(t, gdb, links, owner)
		otherHandler, otherToken := mcpClient(t, gdb, links, other)

		id := "550e8400-e29b-41d4-a716-446655440601"
		secret := "Owner-only ready summary."
		plantCard(t, gdb, owner.ID, id, "https://example.com/summary-owner", link.StatusReady, "Owner title", "<p>Owner article.</p>", 0, time.Now().UTC())
		plantSummary(t, gdb, id, link.SummaryReady, secret, "")

		ownerCard := decodeCall(t, postMCP(t, ownerHandler, ownerToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"get_link","arguments":{"id":"%s"}}}`, id), ""))
		if ownerCard.Result.IsError {
			t.Fatalf("owner get_link error: %s", toolText(ownerCard.Result.Content))
		}

		foreign := decodeCall(t, postMCP(t, otherHandler, otherToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"get_link","arguments":{"id":"%s"}}}`, id), ""))
		if !foreign.Result.IsError || !strings.Contains(toolText(foreign.Result.Content), "link not found") {
			t.Fatalf("foreign get_link = %s", toolText(foreign.Result.Content))
		}
		if strings.Contains(string(foreign.Result.StructuredContent), secret) || strings.Contains(toolText(foreign.Result.Content), secret) {
			t.Fatal("foreign get_link leaked owner summary")
		}

		listed := decodeCall(t, postMCP(t, otherHandler, otherToken, `{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"list_links","arguments":{}}}`, ""))
		var page listSummaryPage
		decodeRaw(t, listed.Result.StructuredContent, &page)
		if len(page.Links) != 0 {
			t.Fatalf("other user list len = %d, want 0", len(page.Links))
		}
	})

	t.Run("resource_returns_article_text_without_summary", func(t *testing.T) {
		resetMCPFixtures(t, gdb)
		owner := registerMCPUser(t, api, users, "mcp-summary-resource@example.com")
		handler, mcpToken := mcpClient(t, gdb, links, owner)

		id := "550e8400-e29b-41d4-a716-446655440701"
		summary := "Unique summary that must stay off the article resource."
		plantCard(t, gdb, owner.ID, id, "https://example.com/summary-resource", link.StatusReady, "Resource title", "<p>Article body for the resource.</p>", 0, time.Now().UTC())
		plantSummary(t, gdb, id, link.SummaryReady, summary, "")

		ready := postMCP(t, handler, mcpToken, fmt.Sprintf(`{"jsonrpc":"2.0","id":10,"method":"resources/read","params":{"uri":"linkbook://links/%s"}}`, id), "")
		var readyBody resourceReadResponse
		decodeJSON(t, ready.Body, &readyBody)
		if readyBody.Error != nil {
			t.Fatalf("ready resource error: %+v body=%s", readyBody.Error, ready.Body.String())
		}
		if len(readyBody.Result.Contents) == 0 || !strings.Contains(readyBody.Result.Contents[0].Text, "Article body for the resource.") {
			t.Fatalf("ready resource = %s", ready.Body.String())
		}
		if strings.Contains(ready.Body.String(), summary) {
			t.Fatal("article resource included summary text")
		}
	})
}

type summaryWant struct {
	Status string
	Text   string
}

type listSummaryPage struct {
	Links []struct {
		ID            string `json:"id"`
		SummaryStatus string `json:"summary_status"`
		SummaryText   string `json:"summary_text"`
	} `json:"links"`
}

type getSummaryCard struct {
	ID            string `json:"id"`
	SummaryStatus string `json:"summary_status"`
	SummaryText   string `json:"summary_text"`
}

func plantSummary(t *testing.T, gdb *gorm.DB, id, status, text, errorCode string) {
	t.Helper()
	if err := gdb.Model(&link.Link{}).Where("id = ?", id).Updates(map[string]any{
		"summary_status":     status,
		"summary_text":       text,
		"summary_error_code": errorCode,
	}).Error; err != nil {
		t.Fatalf("plant summary: %v", err)
	}
}

func assertSummaryFields(t *testing.T, label, status, text string, want summaryWant) {
	t.Helper()
	if status != want.Status {
		t.Fatalf("%s summary_status = %q, want %q", label, status, want.Status)
	}
	if text != want.Text {
		t.Fatalf("%s summary_text = %q, want %q", label, text, want.Text)
	}
}
