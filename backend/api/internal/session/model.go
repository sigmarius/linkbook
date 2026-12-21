package session

import "time"

// TTL is the server-side session lifetime after a successful login.
const TTL = 30 * 24 * time.Hour

// Session is a server-side login on one device.
// SecretHash stores a hash of the cookie/Bearer secret, never the raw value.
type Session struct {
	ID         string    `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	UserID     string    `gorm:"type:uuid;not null;index"`
	SecretHash string    `gorm:"not null;uniqueIndex"`
	ExpiresAt  time.Time `gorm:"not null"`
	CreatedAt  time.Time `gorm:"not null"`
}
