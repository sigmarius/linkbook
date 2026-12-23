package readingtime

import (
	"html"
	"strings"
)

// WordsPerMinute is the Medium-style reading speed from ADR 0015.
const WordsPerMinute = 265

// MinutesFromText estimates reading minutes from cleaned article text.
// Word count uses strings.Fields. The result is rounded up and never below 1.
func MinutesFromText(text string) int {
	words := len(strings.Fields(text))
	if words <= 0 {
		return 1
	}
	minutes := (words + WordsPerMinute - 1) / WordsPerMinute
	if minutes < 1 {
		return 1
	}
	return minutes
}

// MinutesFromHTML estimates reading minutes from stored cleaned HTML.
// Old ready cards have HTML but no distilled text, so deploy recounts from markup.
func MinutesFromHTML(rawHTML string) int {
	return MinutesFromText(TextFromHTML(rawHTML))
}

// TextFromHTML strips tags and unescapes entities in stored article HTML.
func TextFromHTML(rawHTML string) string {
	var b strings.Builder
	inTag := false
	for i := 0; i < len(rawHTML); i++ {
		c := rawHTML[i]
		switch {
		case c == '<':
			inTag = true
			b.WriteByte(' ')
		case c == '>':
			inTag = false
		case !inTag:
			b.WriteByte(c)
		}
	}
	return html.UnescapeString(b.String())
}
