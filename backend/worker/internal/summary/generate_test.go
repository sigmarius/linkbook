package summary_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"unicode/utf8"

	"linkbook/worker/internal/summary"
)

func TestGenerateWithoutSettingsDoesNotCallModel(t *testing.T) {
	called := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	got := summary.Generate(context.Background(), summary.Config{}, summary.Article{
		Title: "Title",
		HTML:  "<p>Article text for summary generation.</p>",
	})
	if got.ErrorCode != summary.ErrorNotConfigured {
		t.Fatalf("error code = %q, want %q", got.ErrorCode, summary.ErrorNotConfigured)
	}
	if called {
		t.Fatal("missing settings must not call the model")
	}
	if got.Text != "" {
		t.Fatalf("text = %q, want empty", got.Text)
	}
}

func TestGenerateUsesStoredHTMLAndChatCompletions(t *testing.T) {
	var gotPath string
	var gotAuth string
	var payload map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		body, _ := io.ReadAll(r.Body)
		if err := json.Unmarshal(body, &payload); err != nil {
			t.Errorf("decode request: %v", err)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []map[string]any{
				{"message": map[string]any{"content": "  Short summary paragraph.  "}},
			},
		})
	}))
	defer server.Close()

	got := summary.Generate(context.Background(), summary.Config{
		BaseURL: server.URL,
		APIKey:  "test-key",
		Model:   "test-model",
		Client:  server.Client(),
	}, summary.Article{
		Title: "How read-later lists keep articles",
		HTML:  "<p>Read-later lists keep articles for later reading and a short summary helps decide.</p>",
	})
	if got.ErrorCode != "" {
		t.Fatalf("error code = %q, want empty", got.ErrorCode)
	}
	if got.Text != "Short summary paragraph." {
		t.Fatalf("text = %q, want trimmed summary", got.Text)
	}
	if gotPath != "/chat/completions" {
		t.Fatalf("path = %q, want /chat/completions", gotPath)
	}
	if gotAuth != "Bearer test-key" {
		t.Fatalf("authorization = %q", gotAuth)
	}
	if payload["model"] != "test-model" {
		t.Fatalf("model = %#v", payload["model"])
	}
	if _, ok := payload["stream"]; ok {
		t.Fatal("request must not send stream")
	}
	userContent := userMessageContent(t, payload)
	if !strings.Contains(userContent, "Write the summary in English.") {
		t.Fatalf("user prompt missing article language: %q", userContent)
	}
	if strings.Contains(userContent, "This is only the beginning of the article.") {
		t.Fatal("short article must not be marked as a truncated fragment")
	}
	if !strings.Contains(userContent, "Read-later lists keep articles") {
		t.Fatalf("user prompt missing article text: %q", userContent)
	}
}

func TestGenerateSendsTruncatedHeadNote(t *testing.T) {
	var payload map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if err := json.Unmarshal(body, &payload); err != nil {
			t.Errorf("decode request: %v", err)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []map[string]any{
				{"message": map[string]any{"content": "Короткое саммари."}},
			},
		})
	}))
	defer server.Close()

	paragraph := "Статья объясняет, зачем нужен короткий абзац саммари. Главный вывод: читать полный текст можно сразу после извлечения. "
	var long strings.Builder
	for utf8.RuneCountInString(long.String()) <= summary.MaxTextRunes+50 {
		long.WriteString(paragraph)
	}

	got := summary.Generate(context.Background(), summary.Config{
		BaseURL: server.URL,
		APIKey:  "test-key",
		Model:   "test-model",
		Client:  server.Client(),
	}, summary.Article{
		Title: "Заголовок",
		HTML:  "<p>" + long.String() + "</p>",
	})
	if got.ErrorCode != "" {
		t.Fatalf("error code = %q, want empty", got.ErrorCode)
	}
	userContent := userMessageContent(t, payload)
	if !strings.Contains(userContent, "Write the summary in Russian.") {
		t.Fatalf("user prompt missing article language: %q", userContent)
	}
	if !strings.Contains(userContent, "This is only the beginning of the article.") {
		t.Fatal("truncated article must tell the model it sees only the head")
	}
}

func userMessageContent(t *testing.T, payload map[string]any) string {
	t.Helper()
	messages, _ := payload["messages"].([]any)
	if len(messages) != 2 {
		t.Fatalf("messages len = %d, want 2", len(messages))
	}
	user, _ := messages[1].(map[string]any)
	content, _ := user["content"].(string)
	if content == "" {
		t.Fatal("user message content is empty")
	}
	return content
}

func TestGenerateEmptyModelContentIsError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []map[string]any{
				{"message": map[string]any{"content": "   "}},
			},
		})
	}))
	defer server.Close()

	got := summary.Generate(context.Background(), summary.Config{
		BaseURL: server.URL,
		APIKey:  "test-key",
		Model:   "test-model",
		Client:  server.Client(),
	}, summary.Article{
		Title: "Title",
		HTML:  "<p>Article text for summary generation.</p>",
	})
	if got.ErrorCode != summary.ErrorFailed {
		t.Fatalf("error code = %q, want %q", got.ErrorCode, summary.ErrorFailed)
	}
	if got.Text != "" {
		t.Fatalf("text = %q, want empty", got.Text)
	}
}

func TestGenerateMapsProviderErrorsToMachineCodes(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
		want   string
	}{
		{name: "unauthorized", status: http.StatusUnauthorized, body: `{"error":{"message":"bad key"}}`, want: summary.ErrorInvalidKey},
		{name: "forbidden", status: http.StatusForbidden, body: `{"error":{"message":"forbidden"}}`, want: summary.ErrorInvalidKey},
		{name: "payment", status: http.StatusPaymentRequired, body: `{"error":{"message":"no credits"}}`, want: summary.ErrorQuota},
		{name: "quota_429", status: http.StatusTooManyRequests, body: `{"error":{"message":"insufficient quota"}}`, want: summary.ErrorQuota},
		{name: "rate_429", status: http.StatusTooManyRequests, body: `{"error":{"message":"rate limit"}}`, want: summary.ErrorFailed},
		{name: "other", status: http.StatusInternalServerError, body: `oops`, want: summary.ErrorFailed},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer server.Close()

			got := summary.Generate(context.Background(), summary.Config{
				BaseURL: server.URL,
				APIKey:  "test-key",
				Model:   "test-model",
				Client:  server.Client(),
			}, summary.Article{
				Title: "Title",
				HTML:  "<p>Article text for summary generation.</p>",
			})
			if got.ErrorCode != tc.want {
				t.Fatalf("error code = %q, want %q", got.ErrorCode, tc.want)
			}
			if strings.Contains(got.ErrorCode, "bad key") || strings.Contains(got.Text, "bad key") {
				t.Fatal("provider phrase leaked into result")
			}
		})
	}
}

func TestPrepareTextTruncatesHeadAndDetectsRussian(t *testing.T) {
	paragraph := "Статья объясняет, зачем нужен короткий абзац саммари. Главный вывод: читать полный текст можно сразу после извлечения. "
	var long strings.Builder
	for utf8.RuneCountInString(long.String()) <= summary.MaxTextRunes+50 {
		long.WriteString(paragraph)
	}
	prepared := summary.Prepare(summary.Article{
		Title: "Заголовок",
		HTML:  "<p>" + long.String() + "</p>",
	})
	if utf8.RuneCountInString(prepared.Text) != summary.MaxTextRunes {
		t.Fatalf("runes = %d, want %d", utf8.RuneCountInString(prepared.Text), summary.MaxTextRunes)
	}
	if !prepared.Truncated {
		t.Fatal("expected truncated fragment")
	}
	if !strings.HasPrefix(prepared.Text, "Статья объясняет") {
		t.Fatalf("truncated text = %q, want the head of the article", prepared.Text[:min(40, len(prepared.Text))])
	}
	if prepared.Language != "Russian" {
		t.Fatalf("language = %q, want Russian", prepared.Language)
	}
	if prepared.Title != "Заголовок" {
		t.Fatalf("title = %q", prepared.Title)
	}
}
