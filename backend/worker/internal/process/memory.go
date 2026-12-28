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

// ClaimSummary returns the first ready card with a pending summary.
// Cards with summary status none are skipped.
func (s *MemoryStore) ClaimSummary(ctx context.Context) (*Card, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for i := range s.cards {
		if s.cards[i].Status == StatusReady && s.cards[i].SummaryStatus == SummaryPending && s.cards[i].SummaryClaimedAt == nil {
			now := time.Now().UTC()
			s.cards[i].SummaryClaimedAt = &now
			card := s.cards[i]
			return &card, nil
		}
	}
	return nil, nil
}

// FinalizeSummary writes the summary result of a pending card.
func (s *MemoryStore) FinalizeSummary(ctx context.Context, card Card) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	for i := range s.cards {
		if s.cards[i].ID != card.ID {
			continue
		}
		if s.cards[i].Status != StatusReady || s.cards[i].SummaryStatus != SummaryPending {
			return nil
		}
		s.cards[i].SummaryStatus = card.SummaryStatus
		s.cards[i].SummaryText = card.SummaryText
		s.cards[i].SummaryErrorCode = card.SummaryErrorCode
		s.cards[i].SummaryClaimedAt = nil
		return nil
	}
	return nil
}

// Finalize writes the terminal status of the current processing attempt.
// A later write must not wipe a card that is already ready or error, and a
// stale attempt must not close processing that started after retry.
// A canceled context fails the write, matching Postgres.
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
		if !sameProcessingAttempt(s.cards[i], card) {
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
		s.cards[i].ReadingMinutes = 0
		n++
	}
	return n, nil
}

// sameProcessingAttempt reports whether write belongs to the processing cycle
// currently stored on the card. Retry increments RetryCount and replaces the deadline.
func sameProcessingAttempt(stored, write Card) bool {
	if stored.RetryCount != write.RetryCount {
		return false
	}
	if stored.ProcessingDeadlineAt == nil || write.ProcessingDeadlineAt == nil {
		return stored.ProcessingDeadlineAt == nil && write.ProcessingDeadlineAt == nil
	}
	return stored.ProcessingDeadlineAt.UTC().Equal(write.ProcessingDeadlineAt.UTC())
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
