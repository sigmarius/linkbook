package link_test

import (
	"testing"
	"time"

	"linkbook/api/internal/link"
	"linkbook/api/internal/testutil"
)

func TestListByUserPageDoesNotLoadHTML(t *testing.T) {
	gdb := testutil.OpenDB(t)
	testutil.TruncateLinks(t, gdb)
	testutil.TruncateUsers(t, gdb)

	userID := "550e8400-e29b-41d4-a716-446655440101"
	now := time.Now().UTC()
	row := link.Link{
		ID:             "550e8400-e29b-41d4-a716-446655440102",
		UserID:         userID,
		URL:            "https://example.com/list-html",
		NormalizedURL:  "https://example.com/list-html",
		Status:         link.StatusReady,
		Title:          "Saved article",
		ContentHTML:    "<p>Saved html must stay unread by the list</p>",
		Domain:         "example.com",
		ReadingMinutes: 2,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	if err := gdb.Create(&row).Error; err != nil {
		t.Fatalf("insert ready link: %v", err)
	}

	repo := link.NewRepository(gdb)
	items, err := repo.ListByUserPage(userID, "", false, 10, 0)
	if err != nil {
		t.Fatalf("ListByUserPage: %v", err)
	}
	if len(items) != 1 {
		t.Fatalf("items len = %d, want 1", len(items))
	}
	if items[0].ContentHTML != "" {
		t.Fatalf("list loaded content_html = %q", items[0].ContentHTML)
	}
	if items[0].ReadingMinutes != 2 {
		t.Fatalf("reading_minutes = %d, want 2", items[0].ReadingMinutes)
	}
}

func TestBackfillReadyReadingMinutesFromSavedHTML(t *testing.T) {
	gdb := testutil.OpenDB(t)
	testutil.TruncateLinks(t, gdb)
	testutil.TruncateUsers(t, gdb)

	now := time.Now().UTC()
	ready := link.Link{
		ID:            "550e8400-e29b-41d4-a716-446655440103",
		UserID:        "550e8400-e29b-41d4-a716-446655440104",
		URL:           "https://example.com/old-ready",
		NormalizedURL: "https://example.com/old-ready",
		Status:        link.StatusReady,
		Title:         "Old ready",
		ContentHTML:   "<p>" + words(266) + "</p>",
		Domain:        "example.com",
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	processing := link.Link{
		ID:            "550e8400-e29b-41d4-a716-446655440105",
		UserID:        "550e8400-e29b-41d4-a716-446655440106",
		URL:           "https://example.com/still-processing",
		NormalizedURL: "https://example.com/still-processing",
		Status:        link.StatusProcessing,
		ContentHTML:   "<p>" + words(266) + "</p>",
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	if err := gdb.Create(&ready).Error; err != nil {
		t.Fatalf("insert ready: %v", err)
	}
	if err := gdb.Create(&processing).Error; err != nil {
		t.Fatalf("insert processing: %v", err)
	}

	if err := link.BackfillReadyReadingMinutes(gdb); err != nil {
		t.Fatalf("BackfillReadyReadingMinutes: %v", err)
	}

	var gotReady link.Link
	if err := gdb.First(&gotReady, "id = ?", ready.ID).Error; err != nil {
		t.Fatalf("reload ready: %v", err)
	}
	if gotReady.ReadingMinutes != 2 {
		t.Fatalf("ready reading_minutes = %d, want 2 from saved html", gotReady.ReadingMinutes)
	}

	var gotProcessing link.Link
	if err := gdb.First(&gotProcessing, "id = ?", processing.ID).Error; err != nil {
		t.Fatalf("reload processing: %v", err)
	}
	if gotProcessing.ReadingMinutes != 0 {
		t.Fatalf("processing reading_minutes = %d, want 0", gotProcessing.ReadingMinutes)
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
