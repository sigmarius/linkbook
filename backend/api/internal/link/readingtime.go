package link

import (
	"html"
	"strings"

	"gorm.io/gorm"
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
// Used to fill minutes on ready cards that were saved before the column existed.
func MinutesFromHTML(rawHTML string) int {
	return MinutesFromText(TextFromHTML(rawHTML))
}

// TextFromHTML strips tags and unescapes entities so old ready cards can be
// recounted without a second HTML library in the API module.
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

// BackfillReadyReadingMinutes writes minutes for ready cards that still have 0.
// List must not read HTML, so this runs once after migrate on deploy.
func BackfillReadyReadingMinutes(db *gorm.DB) error {
	var rows []Link
	if err := db.Select("id", "content_html").
		Where("status = ? AND reading_minutes = 0", StatusReady).
		Find(&rows).Error; err != nil {
		return err
	}
	for i := range rows {
		minutes := MinutesFromHTML(rows[i].ContentHTML)
		if err := db.Model(&Link{}).
			Where("id = ? AND status = ?", rows[i].ID, StatusReady).
			Update("reading_minutes", minutes).Error; err != nil {
			return err
		}
	}
	return nil
}
