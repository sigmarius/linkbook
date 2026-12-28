package link

import "errors"

var (
	// ErrInvalidURL is returned when the submitted URL cannot be normalized.
	ErrInvalidURL = errors.New("invalid URL")
	// ErrAlreadySaved is returned when the owner already has this normalized URL.
	ErrAlreadySaved = errors.New("link already saved")
	// ErrNotFound is returned when the card is missing or belongs to another user.
	ErrNotFound = errors.New("link not found")
	// ErrInvalidPage is returned when the list page is not a positive integer.
	ErrInvalidPage = errors.New("invalid page")
	// ErrInvalidStatus is returned when the list status filter is not a known card status.
	ErrInvalidStatus = errors.New("invalid status")
	// ErrInvalidPoll is returned when poll is not 1 or is used without a supported light-poll filter.
	ErrInvalidPoll = errors.New("invalid poll")
	// ErrInvalidUnread is returned when unread is not 1 or is combined with error/processing.
	ErrInvalidUnread = errors.New("invalid unread")
	// ErrRetryNotAllowed is returned when the owner retries a card that is not a failed attempt.
	ErrRetryNotAllowed = errors.New("retry not allowed")
	// ErrSummaryNotAllowed is returned when the owner starts summary generation
	// on a card that is not ready or already has a finished summary.
	ErrSummaryNotAllowed = errors.New("summary not allowed")
)

// AlreadySavedError is ErrAlreadySaved plus the id of the card that already holds the URL.
// The list uses ExistingID to highlight the card when it is on the current page.
type AlreadySavedError struct {
	ExistingID string
}

func (e *AlreadySavedError) Error() string {
	return ErrAlreadySaved.Error()
}

func (e *AlreadySavedError) Unwrap() error {
	return ErrAlreadySaved
}
