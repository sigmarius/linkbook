package user

import (
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

const (
	minPasswordRunes = 8
	maxPasswordRunes = 72
	// bcrypt rejects secrets longer than 72 bytes.
	maxPasswordBytes = 72
)

// Precomputed so unknown-email logins still pay bcrypt cost (timing parity with wrong password).
var dummyPasswordHash = mustBcryptHash("timing-dummy-password-not-a-real-secret")

func mustBcryptHash(plain string) string {
	hash, err := bcrypt.GenerateFromPassword([]byte(plain), bcrypt.DefaultCost)
	if err != nil {
		panic("user: bcrypt dummy hash: " + err.Error())
	}
	return string(hash)
}

// Service registers and authenticates users with validation and password hashing.
type Service struct {
	repo *Repository
}

// NewService constructs a user auth service.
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

// Login validates credentials and returns the matching user.
// Unknown email and wrong password both yield ErrInvalidCredentials.
func (s *Service) Login(rawEmail, rawPassword string) (*User, error) {
	email, err := normalizeEmail(rawEmail)
	if err != nil {
		return nil, err
	}
	if err := validatePassword(rawPassword); err != nil {
		return nil, err
	}

	u, err := s.repo.FindByEmail(email)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			_ = bcrypt.CompareHashAndPassword([]byte(dummyPasswordHash), []byte(rawPassword))
			return nil, ErrInvalidCredentials
		}
		return nil, fmt.Errorf("find user: %w", err)
	}

	if err := bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(rawPassword)); err != nil {
		return nil, ErrInvalidCredentials
	}
	return u, nil
}

// ByID returns the user for a live session. Missing rows surface as gorm.ErrRecordNotFound.
func (s *Service) ByID(id string) (*User, error) {
	u, err := s.repo.FindByID(id)
	if err != nil {
		return nil, err
	}
	return u, nil
}

// ByEmail returns the user for a normalized email.
// Invalid format yields ErrInvalidEmail. Missing rows surface as gorm.ErrRecordNotFound.
func (s *Service) ByEmail(rawEmail string) (*User, error) {
	email, err := normalizeEmail(rawEmail)
	if err != nil {
		return nil, err
	}
	u, err := s.repo.FindByEmail(email)
	if err != nil {
		return nil, err
	}
	return u, nil
}

// CheckCurrentPassword verifies the live user's current password.
// A mismatch yields ErrInvalidCurrentPassword. Length rules of a new password are not applied here:
// a short wrong secret is still a wrong current password.
func (s *Service) CheckCurrentPassword(userID, rawPassword string) error {
	u, err := s.repo.FindByID(userID)
	if err != nil {
		return fmt.Errorf("find user: %w", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(rawPassword)); err != nil {
		return ErrInvalidCurrentPassword
	}
	return nil
}

// HashNewPassword applies registration length rules and returns a bcrypt hash.
func (s *Service) HashNewPassword(rawPassword string) (string, error) {
	if err := validatePassword(rawPassword); err != nil {
		return "", err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(rawPassword), bcrypt.DefaultCost)
	if err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	return string(hash), nil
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
