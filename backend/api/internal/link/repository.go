package link

import (
	"errors"
	"fmt"

	"gorm.io/gorm"
)

// Repository persists saved links in Postgres via GORM.
type Repository struct {
	db *gorm.DB
}

// NewRepository wires a GORM handle into the link store.
func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

// Create inserts a link. Returns ErrAlreadySaved on unique owner+normalized URL conflict.
func (r *Repository) Create(item *Link) error {
	err := r.db.Create(item).Error
	if err == nil {
		return nil
	}
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return ErrAlreadySaved
	}
	return fmt.Errorf("create link: %w", err)
}

// ListByUser returns the owner's links, newest first.
func (r *Repository) ListByUser(userID string) ([]Link, error) {
	var items []Link
	err := r.db.Where("user_id = ?", userID).Order("created_at DESC").Find(&items).Error
	if err != nil {
		return nil, fmt.Errorf("list links: %w", err)
	}
	if items == nil {
		items = []Link{}
	}
	return items, nil
}
