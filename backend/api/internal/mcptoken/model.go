package mcptoken

import "time"

// TTL is the MCP token lifetime after it is created.
// B-72 will later let the owner change this default in settings.
const TTL = 90 * 24 * time.Hour

const displayPrefixLen = 8

// Token is a personal MCP credential. SecretHash stores a hash of the
// bearer value, never the raw token.
type Token struct {
	ID          string     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	UserID      string     `gorm:"type:uuid;not null;index"`
	SecretHash  string     `gorm:"not null;uniqueIndex"`
	TokenPrefix string     `gorm:"not null"`
	ExpiresAt   time.Time  `gorm:"not null"`
	CreatedAt   time.Time  `gorm:"not null"`
	LastUsedAt  *time.Time `gorm:""`
}

// TableName keeps the personal-token table named mcp_tokens.
func (Token) TableName() string {
	return "mcp_tokens"
}

func displayPrefix(id string) string {
	if len(id) < displayPrefixLen {
		return id
	}
	return id[:displayPrefixLen]
}
