package link

import (
	"errors"
	"regexp"
	"strings"
	"time"

	"linkbook/api/internal/urlnormalize"
)

var linkIDPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// Service saves, lists, reads and deletes links for an authenticated owner.
type Service struct {
	repo *Repository
}

// NewService constructs a link service.
func NewService(repo *Repository) *Service {
	return &Service{repo: repo}
}

// Create normalizes the URL and stores a processing card for the owner.
// Duplicate normalized URLs return AlreadySavedError with the existing card id
// and do not insert a second row.
func (s *Service) Create(userID, rawURL string) (*Link, error) {
	normalized, err := urlnormalize.NormalizeURL(rawURL)
	if err != nil {
		return nil, ErrInvalidURL
	}

	existingID, err := s.existingDuplicateID(userID, normalized)
	if err != nil {
		return nil, err
	}
	if existingID != "" {
		return nil, &AlreadySavedError{ExistingID: existingID}
	}

	deadline := time.Now().UTC().Add(ProcessingLimit)
	item := &Link{
		UserID:               userID,
		URL:                  strings.TrimSpace(rawURL),
		NormalizedURL:        normalized,
		Status:               StatusProcessing,
		SummaryStatus:        SummaryNone,
		ProcessingDeadlineAt: &deadline,
	}
	if err := s.repo.Create(item); err != nil {
		if errors.Is(err, ErrAlreadySaved) {
			existingID, lookupErr := s.existingDuplicateID(userID, normalized)
			if lookupErr != nil {
				return nil, lookupErr
			}
			if existingID == "" {
				return nil, ErrAlreadySaved
			}
			return nil, &AlreadySavedError{ExistingID: existingID}
		}
		return nil, err
	}
	return item, nil
}

// existingDuplicateID returns the owner's card id for this normalized URL.
// Empty id means the owner does not have the URL yet.
func (s *Service) existingDuplicateID(userID, normalized string) (string, error) {
	existing, err := s.repo.ListByUser(userID)
	if err != nil {
		return "", err
	}
	for i := range existing {
		if sameNormalizedURL(&existing[i], normalized) {
			return existing[i].ID, nil
		}
	}
	return "", nil
}

// ListPage is one page of the owner's cards plus the total after the current filter.
type ListPage struct {
	Items    []Link
	Page     int
	PageSize int
	Total    int
}

// List returns one page of the owner's cards. Other users' links are never included.
// Overdue processing cards are persisted as error before the page is read, so a
// stopped worker still lets polling and reload leave "processing".
// page is 1-based. Empty status lists every card. A page past the end returns
// no items and the same filtered total.
func (s *Service) List(userID string, page int, status string, unread bool) (ListPage, error) {
	if page < 1 {
		return ListPage{}, ErrInvalidPage
	}
	if status != "" && status != StatusReady && status != StatusError && status != StatusProcessing {
		return ListPage{}, ErrInvalidStatus
	}
	if unread && (status == StatusError || status == StatusProcessing) {
		return ListPage{}, ErrInvalidUnread
	}
	if err := s.repo.ExpireOverdue(time.Now().UTC()); err != nil {
		return ListPage{}, err
	}
	total, err := s.repo.CountByUser(userID, status, unread)
	if err != nil {
		return ListPage{}, err
	}
	offset := 0
	if page > 1 {
		maxOffset := int(^uint(0) >> 1)
		if page-1 > maxOffset/ListPageSize {
			return ListPage{
				Items:    []Link{},
				Page:     page,
				PageSize: ListPageSize,
				Total:    total,
			}, nil
		}
		offset = (page - 1) * ListPageSize
	}
	items, err := s.repo.ListByUserPage(userID, status, unread, ListPageSize, offset)
	if err != nil {
		return ListPage{}, err
	}
	return ListPage{
		Items:    items,
		Page:     page,
		PageSize: ListPageSize,
		Total:    total,
	}, nil
}

// ListProcessingPoll returns the owner's processing cards for status polling.
// The result is not cut to the UI page of 10: it uses ListPollLimit and still
// omits HTML because the handler maps cards the same way as the list.
// Overdue processing is expired first, same as List.
func (s *Service) ListProcessingPoll(userID string) (ListPage, error) {
	if err := s.repo.ExpireOverdue(time.Now().UTC()); err != nil {
		return ListPage{}, err
	}
	total, err := s.repo.CountByUser(userID, StatusProcessing, false)
	if err != nil {
		return ListPage{}, err
	}
	items, err := s.repo.ListByUserPage(userID, StatusProcessing, false, ListPollLimit, 0)
	if err != nil {
		return ListPage{}, err
	}
	return ListPage{
		Items:    items,
		Page:     1,
		PageSize: ListPollLimit,
		Total:    total,
	}, nil
}

// ListPendingSummaryPoll returns the owner's cards whose summary is still pending.
// The result ignores the UI status and unread filters, is not cut to the page of 10,
// uses ListPollLimit and still omits HTML. Overdue pending summaries expire first.
func (s *Service) ListPendingSummaryPoll(userID string) (ListPage, error) {
	if err := s.repo.ExpireOverdue(time.Now().UTC()); err != nil {
		return ListPage{}, err
	}
	total, err := s.repo.CountPendingSummaryByUser(userID)
	if err != nil {
		return ListPage{}, err
	}
	items, err := s.repo.ListPendingSummaryByUser(userID, ListPollLimit)
	if err != nil {
		return ListPage{}, err
	}
	return ListPage{
		Items:    items,
		Page:     1,
		PageSize: ListPollLimit,
		Total:    total,
	}, nil
}

// Get returns one card owned by userID.
// Unknown ids, malformed ids and other users' cards return ErrNotFound without
// revealing whether the row exists. Overdue processing is expired first so a
// stale card does not stay in processing on the reading request.
func (s *Service) Get(userID, id string) (*Link, error) {
	if !linkIDPattern.MatchString(id) {
		return nil, ErrNotFound
	}
	if err := s.repo.ExpireOverdue(time.Now().UTC()); err != nil {
		return nil, err
	}
	return s.repo.GetByIDForUser(id, userID)
}

// SetRead marks or unmarks the owner's card as read.
// Opening, scrolling and time on the reading screen do not call this.
// Unknown ids, malformed ids and other users' cards return ErrNotFound without
// revealing whether the row exists.
func (s *Service) SetRead(userID, id string, read bool) (*Link, error) {
	if !linkIDPattern.MatchString(id) {
		return nil, ErrNotFound
	}
	now := time.Now().UTC()
	var readAt *time.Time
	if read {
		readAt = &now
	}
	updated, err := s.repo.SetReadAt(id, userID, readAt, now)
	if err != nil {
		return nil, err
	}
	if !updated {
		return nil, ErrNotFound
	}
	return s.repo.GetByIDForUser(id, userID)
}

// RecordView counts one owner opening of the reading screen.
// Repeat calls increment again: this is openings, not unique readers.
// GET of the same card does not call this. Unknown ids, malformed ids and
// other users' cards return ErrNotFound without revealing whether the row exists.
func (s *Service) RecordView(userID, id string) (*Link, error) {
	if !linkIDPattern.MatchString(id) {
		return nil, ErrNotFound
	}
	updated, err := s.repo.IncrementView(id, userID, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	if !updated {
		return nil, ErrNotFound
	}
	return s.repo.GetByIDForUser(id, userID)
}

// Retry puts the owner's error card back into processing.
// Overdue processing is expired first, so a timed-out card can be retried.
// Extracted fields and summary fields are cleared together, so a later ready
// extract can queue a new automatic summary. A card that is already processing
// after a successful retry is returned as-is and the deadline is not moved.
// Ready cards and processing that never retried return ErrRetryNotAllowed.
// Unknown ids, malformed ids and other users' cards return ErrNotFound without
// revealing whether the row exists.
func (s *Service) Retry(userID, id string) (*Link, error) {
	if !linkIDPattern.MatchString(id) {
		return nil, ErrNotFound
	}
	if err := s.repo.ExpireOverdue(time.Now().UTC()); err != nil {
		return nil, err
	}
	item, err := s.repo.GetByIDForUser(id, userID)
	if err != nil {
		return nil, err
	}
	if item.Status == StatusProcessing && item.RetryCount > 0 {
		return item, nil
	}
	if item.Status != StatusError {
		return nil, ErrRetryNotAllowed
	}

	updated, err := s.repo.RetryFromError(id, userID, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	if updated {
		return s.repo.GetByIDForUser(id, userID)
	}

	item, err = s.repo.GetByIDForUser(id, userID)
	if err != nil {
		return nil, err
	}
	if item.Status == StatusProcessing && item.RetryCount > 0 {
		return item, nil
	}
	return nil, ErrRetryNotAllowed
}

// GenerateSummary queues summary generation for the owner's ready card.
// The API does not call the model: it only sets pending so the worker can claim the job.
// A card that is already pending is returned as-is and the deadline is not moved.
// Ready summaries, processing cards and extraction errors return ErrSummaryNotAllowed.
// Unknown ids, malformed ids and other users' cards return ErrNotFound without
// revealing whether the row exists. Overdue pending summaries expire first, so a
// timed-out generation can be started again with a new deadline.
func (s *Service) GenerateSummary(userID, id string) (*Link, error) {
	if !linkIDPattern.MatchString(id) {
		return nil, ErrNotFound
	}
	if err := s.repo.ExpireOverdue(time.Now().UTC()); err != nil {
		return nil, err
	}
	item, err := s.repo.GetByIDForUser(id, userID)
	if err != nil {
		return nil, err
	}
	if item.Status == StatusReady && item.SummaryStatus == SummaryPending {
		return item, nil
	}
	if item.Status != StatusReady || item.SummaryStatus == SummaryReady {
		return nil, ErrSummaryNotAllowed
	}

	updated, err := s.repo.QueueSummary(id, userID, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	if updated {
		return s.repo.GetByIDForUser(id, userID)
	}

	item, err = s.repo.GetByIDForUser(id, userID)
	if err != nil {
		return nil, err
	}
	if item.Status == StatusReady && item.SummaryStatus == SummaryPending {
		return item, nil
	}
	return nil, ErrSummaryNotAllowed
}

// Delete removes one card owned by userID.
// Unknown ids, malformed ids and other users' cards return ErrNotFound without
// revealing whether the row exists. Deletion is allowed in any status.
func (s *Service) Delete(userID, id string) error {
	if !linkIDPattern.MatchString(id) {
		return ErrNotFound
	}
	return s.repo.DeleteByIDForUser(id, userID)
}

func sameNormalizedURL(item *Link, normalized string) bool {
	if item.NormalizedURL == normalized {
		return true
	}
	current, err := urlnormalize.NormalizeURL(item.URL)
	return err == nil && current == normalized
}
