package user

import (
	"fmt"
	"net/mail"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const (
	minPasswordRunes = 8
	maxPasswordRunes = 72
	// bcrypt rejects secrets longer than 72 bytes.
	maxPasswordBytes = 72
)

// Service registers users with validation and password hashing.
type Service struct {
	repo *Repository
}

// NewService constructs a registration service.
func NewService(repo *Repository) *Service {
	return &Service{repo: repo}
}

// Register validates input, hashes the password, and creates a user.
func (s *Service) Register(rawEmail, rawPassword string) (*User, error) {
	email, err := normalizeEmail(rawEmail)
	if err != nil {
		return nil, err
	}
	if err := validatePassword(rawPassword); err != nil {
		return nil, err
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(rawPassword), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}

	u := &User{
		Email:        email,
		PasswordHash: string(hash),
	}
	if err := s.repo.Create(u); err != nil {
		return nil, err
	}
	return u, nil
}

func normalizeEmail(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", ErrInvalidEmail
	}
	if !isASCII(trimmed) {
		return "", ErrInvalidEmail
	}

	addr, err := mail.ParseAddress(trimmed)
	if err != nil || addr.Name != "" {
		return "", ErrInvalidEmail
	}
	if addr.Address != trimmed {
		// Reject display-name forms like "Alice <a@b.com>" after trim.
		// ParseAddress sets Address without the name wrapper; mismatch means wrapping.
		return "", ErrInvalidEmail
	}

	return strings.ToLower(addr.Address), nil
}

func isASCII(s string) bool {
	for _, r := range s {
		if r > unicode.MaxASCII {
			return false
		}
	}
	return true
}

func validatePassword(password string) error {
	runes := utf8.RuneCountInString(password)
	if runes < minPasswordRunes || runes > maxPasswordRunes {
		return ErrInvalidPassword
	}
	if len(password) > maxPasswordBytes {
		return ErrInvalidPassword
	}
	return nil
}
