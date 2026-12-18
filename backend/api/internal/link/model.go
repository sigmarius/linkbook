package link

import "time"

const (
	// StatusProcessing means the card is saved and waiting for background extraction.
	StatusProcessing = "processing"
	// StatusReady means extraction succeeded and the card has a title.
	StatusReady = "ready"
	// StatusError means fetch or extract failed; the URL stays on the card.
	StatusError = "error"
)

// Link is a saved URL owned by one user.
type Link struct {
	ID            string     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	UserID        string     `gorm:"type:uuid;not null;uniqueIndex:idx_links_user_normalized_url"`
	URL           string     `gorm:"not null"`
	NormalizedURL string     `gorm:"not null;uniqueIndex:idx_links_user_normalized_url"`
	Status        string     `gorm:"not null"`
	Title         string     `gorm:"not null;default:''"`
	ContentHTML   string     `gorm:"column:content_html;not null;default:''"`
	Domain        string     `gorm:"not null;default:''"`
	ClaimedAt     *time.Time `gorm:"column:claimed_at"`
	CreatedAt     time.Time  `gorm:"not null"`
	UpdatedAt     time.Time  `gorm:"not null"`
}
