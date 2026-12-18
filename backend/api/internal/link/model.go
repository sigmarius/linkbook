package link

import "time"

const (
	// StatusProcessing means the card is saved and waiting for background extraction.
	StatusProcessing = "processing"
)

// Link is a saved URL owned by one user.
type Link struct {
	ID            string    `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	UserID        string    `gorm:"type:uuid;not null;uniqueIndex:idx_links_user_normalized_url"`
	URL           string    `gorm:"not null"`
	NormalizedURL string    `gorm:"not null;uniqueIndex:idx_links_user_normalized_url"`
	Status        string    `gorm:"not null"`
	CreatedAt     time.Time `gorm:"not null"`
	UpdatedAt     time.Time `gorm:"not null"`
}
