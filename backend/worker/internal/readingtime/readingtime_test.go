package readingtime

import "testing"

func TestMinutesFromText(t *testing.T) {
	t.Run("empty_or_short_text_is_one_minute", func(t *testing.T) {
		if got := MinutesFromText(""); got != 1 {
			t.Fatalf("empty minutes = %d, want 1", got)
		}
		if got := MinutesFromText("one two three"); got != 1 {
			t.Fatalf("short minutes = %d, want 1", got)
		}
	})

	t.Run("exactly_265_words_is_one_minute", func(t *testing.T) {
		if got := MinutesFromText(words(265)); got != 1 {
			t.Fatalf("265 words minutes = %d, want 1", got)
		}
	})

	t.Run("266_words_rounds_up_to_two_minutes", func(t *testing.T) {
		if got := MinutesFromText(words(266)); got != 2 {
			t.Fatalf("266 words minutes = %d, want 2", got)
		}
	})
}

func TestMinutesFromHTML(t *testing.T) {
	html := "<h1>Title</h1><p>Hello&nbsp;world from saved article.</p>"
	if got := MinutesFromHTML(html); got != 1 {
		t.Fatalf("html minutes = %d, want 1", got)
	}

	long := "<p>" + words(266) + "</p>"
	if got := MinutesFromHTML(long); got != 2 {
		t.Fatalf("long html minutes = %d, want 2", got)
	}
}

func words(n int) string {
	out := make([]byte, 0, n*2)
	for i := 0; i < n; i++ {
		if i > 0 {
			out = append(out, ' ')
		}
		out = append(out, 'w')
	}
	return string(out)
}
