package mcptoken

import (
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"
)

// ErrInvalid is returned when the presented MCP token is unknown, expired, or empty.
var ErrInvalid = errors.New("invalid mcp token")

// ErrNotFound is returned when the token id is missing or belongs to another user.
var ErrNotFound = errors.New("mcp token not found")

// Store persists personal MCP tokens in Postgres via GORM.
type Store struct {
	db *gorm.DB
}

// NewStore wires a GORM handle into the MCP token store.
func NewStore(db *gorm.DB) *Store {
	return &Store{db: db}
}

// Created is a newly issued token. Raw is shown once and is never stored.
type Created struct {
	Raw   string
	Token Token
}

// Create issues a new MCP token for userID. Other tokens of the same user stay valid.
func (s *Store) Create(userID string) (Created, error) {
	if userID == "" {
		return Created{}, fmt.Errorf("user id is empty")
	}

	raw, err := NewSecret()
	if err != nil {
		return Created{}, err
	}

	now := time.Now()
	row := Token{
		UserID:     userID,
		SecretHash: HashSecret(raw),
		ExpiresAt:  now.Add(TTL),
		CreatedAt:  now,
	}
	// Prefix is the first 8 chars of the generated id, so insert and prefix
	// update stay in one transaction: a failed prefix write must not leave a live token.
	if err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&row).Error; err != nil {
			return fmt.Errorf("create mcp token: %w", err)
		}
		prefix := displayPrefix(row.ID)
		if err := tx.Model(&row).Update("token_prefix", prefix).Error; err != nil {
			return fmt.Errorf("store mcp token prefix: %w", err)
		}
		row.TokenPrefix = prefix
		return nil
	}); err != nil {
		return Created{}, err
	}
	return Created{Raw: raw, Token: row}, nil
}

// ListActive returns live tokens of userID, newest first. The raw secret is not stored.
func (s *Store) ListActive(userID string) ([]Token, error) {
	var rows []Token
	err := s.db.Where("user_id = ? AND expires_at > ?", userID, time.Now()).
		Order("created_at DESC").
		Find(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list mcp tokens: %w", err)
	}
	if rows == nil {
		rows = []Token{}
	}
	return rows, nil
}

// Revoke deletes one token of userID. A missing or foreign id returns ErrNotFound.
func (s *Store) Revoke(userID, id string) error {
	if userID == "" || id == "" {
		return ErrNotFound
	}
	result := s.db.Where("id = ? AND user_id = ?", id, userID).Delete(&Token{})
	if result.Error != nil {
		return fmt.Errorf("revoke mcp token: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

// Authenticate looks up a live MCP token by the raw Bearer value.
// Unknown, empty, expired, or revoked tokens return ErrInvalid.
// A successful check updates last_used_at.
func (s *Store) Authenticate(raw string) (userID, tokenID string, err error) {
	if raw == "" {
		return "", "", ErrInvalid
	}

	var row Token
	lookup := s.db.Where("secret_hash = ?", HashSecret(raw)).First(&row).Error
	if lookup != nil {
		if errors.Is(lookup, gorm.ErrRecordNotFound) {
			return "", "", ErrInvalid
		}
		return "", "", fmt.Errorf("find mcp token: %w", lookup)
	}
	if !row.ExpiresAt.After(time.Now()) {
		return "", "", ErrInvalid
	}

	now := time.Now()
	if err := s.db.Model(&row).Update("last_used_at", now).Error; err != nil {
		return "", "", fmt.Errorf("touch mcp token: %w", err)
	}
	return row.UserID, row.ID, nil
}
