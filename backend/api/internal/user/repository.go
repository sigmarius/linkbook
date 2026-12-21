package user

import (
	"errors"
	"fmt"

	"gorm.io/gorm"
)

// Repository persists users in Postgres via GORM.
type Repository struct {
	db *gorm.DB
}

// NewRepository wires a GORM handle into the user store.
func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

// Create inserts a user. Returns ErrEmailTaken on unique email conflict.
func (r *Repository) Create(u *User) error {
	err := r.db.Create(u).Error
	if err == nil {
		return nil
	}
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return ErrEmailTaken
	}
	return fmt.Errorf("create user: %w", err)
}

// FindByEmail loads a user by normalized email.
func (r *Repository) FindByEmail(email string) (*User, error) {
	var u User
	err := r.db.Where("email = ?", email).First(&u).Error
	if err != nil {
		return nil, err
	}
	return &u, nil
}

// FindByID loads a user by primary key.
func (r *Repository) FindByID(id string) (*User, error) {
	var u User
	err := r.db.Where("id = ?", id).First(&u).Error
	if err != nil {
		return nil, err
	}
	return &u, nil
}
