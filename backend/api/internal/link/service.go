package link

import (
	"errors"
	"strings"
	"time"

	"linkbook/api/internal/urlnormalize"
)

// Service saves and lists links for an authenticated owner.
type Service struct {
	repo *Repository
}

// NewService constructs a link service.
func NewService(repo *Repository) *Service {
	return &Service{repo: repo}
}

// Create normalizes the URL and stores a processing card for the owner.
// Duplicate normalized URLs return ErrAlreadySaved without inserting a second row.
func (s *Service) Create(userID, rawURL string) (*Link, error) {
	normalized, err := urlnormalize.NormalizeURL(rawURL)
	if err != nil {
		return nil, ErrInvalidURL
	}

	existing, err := s.repo.ListByUser(userID)
	if err != nil {
		return nil, err
	}
	for i := range existing {
		if sameNormalizedURL(&existing[i], normalized) {
			return nil, ErrAlreadySaved
		}
	}

	deadline := time.Now().UTC().Add(ProcessingLimit)
	item := &Link{
		UserID:               userID,
		URL:                  strings.TrimSpace(rawURL),
		NormalizedURL:        normalized,
		Status:               StatusProcessing,
		ProcessingDeadlineAt: &deadline,
	}
	if err := s.repo.Create(item); err != nil {
		if errors.Is(err, ErrAlreadySaved) {
			return nil, ErrAlreadySaved
		}
		return nil, err
	}
	return item, nil
}

// List returns the owner's cards. Other users' links are never included.
// Overdue processing cards are persisted as error before the list is read, so a
// stopped worker still lets polling and reload leave "processing".
func (s *Service) List(userID string) ([]Link, error) {
	if err := s.repo.ExpireOverdue(time.Now().UTC()); err != nil {
		return nil, err
	}
	return s.repo.ListByUser(userID)
}

func sameNormalizedURL(item *Link, normalized string) bool {
	if item.NormalizedURL == normalized {
		return true
	}
	current, err := urlnormalize.NormalizeURL(item.URL)
	return err == nil && current == normalized
}
