package session

import (
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"
)

// ErrInvalid is returned when the presented secret is unknown, expired, or empty.
var ErrInvalid = errors.New("invalid session")

// Store persists server-side sessions in Postgres via GORM.
type Store struct {
	db *gorm.DB
}

// NewStore wires a GORM handle into the session store.
func NewStore(db *gorm.DB) *Store {
	return &Store{db: db}
}

// Create issues a new session for userID and returns the raw secret.
// Other sessions of the same user stay valid.
func (s *Store) Create(userID string) (rawSecret string, expiresAt time.Time, err error) {
	if userID == "" {
		return "", time.Time{}, fmt.Errorf("user id is empty")
	}

	rawSecret, err = NewSecret()
	if err != nil {
		return "", time.Time{}, err
	}

	now := time.Now()
	expiresAt = now.Add(TTL)
	row := Session{
		UserID:     userID,
		SecretHash: HashSecret(rawSecret),
		ExpiresAt:  expiresAt,
		CreatedAt:  now,
	}
	if err := s.db.Create(&row).Error; err != nil {
		return "", time.Time{}, fmt.Errorf("create session: %w", err)
	}
	return rawSecret, expiresAt, nil
}

// UserIDBySecret looks up a live session by the raw cookie or Bearer secret.
// Unknown, empty, or expired secrets return ErrInvalid.
func (s *Store) UserIDBySecret(rawSecret string) (string, error) {
	if rawSecret == "" {
		return "", ErrInvalid
	}

	var row Session
	err := s.db.Where("secret_hash = ?", HashSecret(rawSecret)).First(&row).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return "", ErrInvalid
		}
		return "", fmt.Errorf("find session: %w", err)
	}
	if !row.ExpiresAt.After(time.Now()) {
		return "", ErrInvalid
	}
	return row.UserID, nil
}

// DeleteBySecret removes the session row for this cookie or Bearer secret.
// Other sessions of the same user stay in the table. Missing rows are not an error.
func (s *Store) DeleteBySecret(rawSecret string) error {
	if rawSecret == "" {
		return ErrInvalid
	}
	if err := s.db.Where("secret_hash = ?", HashSecret(rawSecret)).Delete(&Session{}).Error; err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}
