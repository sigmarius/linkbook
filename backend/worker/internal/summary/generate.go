package summary

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"linkbook/worker/internal/readingtime"

	"github.com/pemistahl/lingua-go"
)

const (
	// ErrorNotConfigured means SUMMARY_* settings are missing.
	ErrorNotConfigured = "summary_not_configured"
	// ErrorInvalidKey means the provider rejected the API key.
	ErrorInvalidKey = "summary_invalid_key"
	// ErrorQuota means tokens, quota or balance ran out.
	ErrorQuota = "summary_quota"
	// ErrorFailed is any other generation failure, including an empty model reply.
	ErrorFailed = "summary_failed"

	// MaxTextRunes is the conservative article-text cap from the accepted plan.
	MaxTextRunes = 24000

	requestTimeout = 60 * time.Second
	maxBodyBytes   = 1 << 20
)

// Config holds the OpenAI-compatible endpoint. Empty values mean generation is not configured.
type Config struct {
	BaseURL string
	APIKey  string
	Model   string
	Client  *http.Client
}

// Article is the stored card data used to build a summary.
type Article struct {
	Title string
	HTML  string
}

// Result is either a ready paragraph or a machine error code.
type Result struct {
	Text      string
	ErrorCode string
}

// Prepared is cleaned article text ready for the prompt.
type Prepared struct {
	Title     string
	Text      string
	Language  string
	Truncated bool
}

// Generate builds a summary from stored HTML. Missing settings fail before any HTTP call.
func Generate(ctx context.Context, cfg Config, article Article) Result {
	if !configured(cfg) {
		return Result{ErrorCode: ErrorNotConfigured}
	}

	prepared := Prepare(article)
	payload, err := json.Marshal(chatRequest{
		Model: cfg.Model,
		Messages: []chatMessage{
			{Role: "system", Content: systemPrompt()},
			{Role: "user", Content: userPrompt(prepared)},
		},
	})
	if err != nil {
		return Result{ErrorCode: ErrorFailed}
	}

	endpoint := strings.TrimRight(cfg.BaseURL, "/") + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return Result{ErrorCode: ErrorFailed}
	}
	req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	req.Header.Set("Content-Type", "application/json")

	client := cfg.Client
	if client == nil {
		client = &http.Client{Timeout: requestTimeout}
	}
	resp, err := client.Do(req)
	if err != nil {
		return Result{ErrorCode: ErrorFailed}
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes))
	if err != nil {
		return Result{ErrorCode: ErrorFailed}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return Result{ErrorCode: mapStatus(resp.StatusCode, body)}
	}

	var parsed chatResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return Result{ErrorCode: ErrorFailed}
	}
	if len(parsed.Choices) == 0 {
		return Result{ErrorCode: ErrorFailed}
	}
	text := strings.TrimSpace(parsed.Choices[0].Message.Content)
	if text == "" {
		return Result{ErrorCode: ErrorFailed}
	}
	return Result{Text: text}
}

// Prepare strips HTML the same way as reading time, detects language and truncates the head.
func Prepare(article Article) Prepared {
	text := strings.TrimSpace(readingtime.TextFromHTML(article.HTML))
	truncated := false
	if utf8.RuneCountInString(text) > MaxTextRunes {
		text = string([]rune(text)[:MaxTextRunes])
		truncated = true
	}
	return Prepared{
		Title:     strings.TrimSpace(article.Title),
		Text:      text,
		Language:  detectLanguage(text),
		Truncated: truncated,
	}
}

func configured(cfg Config) bool {
	return strings.TrimSpace(cfg.BaseURL) != "" &&
		strings.TrimSpace(cfg.APIKey) != "" &&
		strings.TrimSpace(cfg.Model) != ""
}

// Language models are heavy; rebuild on every article would stall the single worker.
var (
	languageDetectorOnce sync.Once
	languageDetector     lingua.LanguageDetector
)

func cachedLanguageDetector() lingua.LanguageDetector {
	languageDetectorOnce.Do(func() {
		languageDetector = lingua.NewLanguageDetectorBuilder().FromAllLanguages().Build()
	})
	return languageDetector
}

func detectLanguage(text string) string {
	if strings.TrimSpace(text) == "" {
		return ""
	}
	language, exists := cachedLanguageDetector().DetectLanguageOf(text)
	if !exists {
		return ""
	}
	return language.String()
}

func systemPrompt() string {
	return "Write a short summary of the article in 2-4 sentences: what it is about and the main conclusion. Reply with the summary paragraph only."
}

func userPrompt(prepared Prepared) string {
	var b strings.Builder
	if prepared.Title != "" {
		fmt.Fprintf(&b, "Title: %s\n", prepared.Title)
	}
	if prepared.Language != "" {
		fmt.Fprintf(&b, "Write the summary in %s.\n", prepared.Language)
	} else {
		b.WriteString("Write the summary in the same language as the article.\n")
	}
	if prepared.Truncated {
		b.WriteString("This is only the beginning of the article.\n")
	}
	b.WriteString("Article:\n")
	b.WriteString(prepared.Text)
	return b.String()
}

func mapStatus(status int, body []byte) string {
	switch status {
	case http.StatusUnauthorized, http.StatusForbidden:
		return ErrorInvalidKey
	case http.StatusPaymentRequired:
		return ErrorQuota
	case http.StatusTooManyRequests:
		if looksLikeQuota(body) {
			return ErrorQuota
		}
		return ErrorFailed
	default:
		return ErrorFailed
	}
}

func looksLikeQuota(body []byte) bool {
	lower := strings.ToLower(string(body))
	for _, marker := range []string{"quota", "billing", "credits", "insufficient", "balance"} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

type chatRequest struct {
	Model    string        `json:"model"`
	Messages []chatMessage `json:"messages"`
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatResponse struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
}
