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
)
