package process

import (
	"context"
	"sync"
	"time"
)

// MemoryStore is an in-memory queue used by unit tests.
type MemoryStore struct {
	mu    sync.Mutex
	cards []Card
}

// NewMemoryStore seeds cards for claim tests.
func NewMemoryStore(cards ...Card) *MemoryStore {
	copied := make([]Card, len(cards))
	copy(copied, cards)
	return &MemoryStore{cards: copied}
}

// Claim returns the first processing card and leaves its status unchanged
// until Finalize. A second claim of the same card is possible until Finalize,
// which matches at-least-once delivery.
func (s *MemoryStore) Claim(ctx context.Context) (*Card, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for i := range s.cards {
		if s.cards[i].Status == StatusProcessing {
			card := s.cards[i]
			return &card, nil
		}
	}
	return nil, nil
}

// Finalize writes the terminal status. A later write must not wipe a card
// that is already ready or error. A canceled context fails the write, matching Postgres.
func (s *MemoryStore) Finalize(ctx context.Context, card Card) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	for i := range s.cards {
		if s.cards[i].ID != card.ID {
			continue
		}
		if s.cards[i].Status != StatusProcessing {
			return nil
		}
		s.cards[i] = card
		return nil
	}
	return nil
}

// ReapExpired marks processing cards whose deadline is at or before now as error.
func (s *MemoryStore) ReapExpired(ctx context.Context, now time.Time) (int, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	n := 0
	for i := range s.cards {
		if s.cards[i].Status != StatusProcessing {
			continue
		}
		deadline := s.cards[i].ProcessingDeadlineAt
		if deadline == nil || deadline.After(now) {
			continue
		}
		s.cards[i].Status = StatusError
		s.cards[i].Title = ""
		s.cards[i].HTML = ""
		n++
	}
	return n, nil
}

// Get returns a card by id.
func (s *MemoryStore) Get(id string) (Card, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, card := range s.cards {
		if card.ID == id {
			return card, true
		}
	}
	return Card{}, false
}
