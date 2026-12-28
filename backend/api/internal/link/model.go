package link

import "time"

const (
	// StatusProcessing means the card is saved and waiting for background extraction.
	StatusProcessing = "processing"
	// StatusReady means extraction succeeded and the card has a title.
	StatusReady = "ready"
	// StatusError means fetch or extract failed; the URL stays on the card.
	StatusError = "error"

	// SummaryNone means the card has no summary job. Old ready cards stay here.
	SummaryNone = "none"
	// SummaryPending means generation is queued or running.
	SummaryPending = "pending"
	// SummaryReady means summary_text is available.
	SummaryReady = "ready"
	// SummaryError means generation failed; the article stays readable.
	SummaryError = "error"
)

// ProcessingLimit is how long a saved card may stay in processing before it becomes an error.
const ProcessingLimit = 2 * time.Minute

// SummaryLimit is how long a pending summary may stay in generation before it becomes an error.
// It is independent of ProcessingLimit and processing_deadline_at.
const SummaryLimit = 2 * time.Minute

// SummaryErrorFailed is the machine code for a timed-out or otherwise failed generation.
const SummaryErrorFailed = "summary_failed"

// ListPageSize is the fixed number of cards on one library page.
const ListPageSize = 10

// ListPollLimit is the ceiling for the light processing and pending-summary polls.
// It is higher than ListPageSize so polling can see more than one UI page of in-flight cards.
const ListPollLimit = 100

// Link is a saved URL owned by one user.
// idx_links_user_created_id matches the library list: owner filter, then created_at DESC, id DESC.
type Link struct {
	ID                   string     `gorm:"type:uuid;primaryKey;default:gen_random_uuid();index:idx_links_user_created_id,priority:3,sort:desc"`
	UserID               string     `gorm:"type:uuid;not null;uniqueIndex:idx_links_user_normalized_url;index:idx_links_user_created_id,priority:1"`
	URL                  string     `gorm:"not null"`
	NormalizedURL        string     `gorm:"not null;uniqueIndex:idx_links_user_normalized_url"`
	Status               string     `gorm:"not null"`
	Title                string     `gorm:"not null;default:''"`
	ContentHTML          string     `gorm:"column:content_html;not null;default:''"`
	Domain               string     `gorm:"not null;default:''"`
	ClaimedAt            *time.Time `gorm:"column:claimed_at"`
	ProcessingDeadlineAt *time.Time `gorm:"column:processing_deadline_at"`
	// RetryCount is how many successful retries moved this card from error back to processing.
	// A second POST while the card is already processing after retry uses this to avoid shifting the deadline.
	RetryCount int `gorm:"not null;default:0"`
	// ViewCount is how many times the owner opened the reading screen.
	// Existing cards start at 0; past openings are not restored (ADR 0014).
	ViewCount int `gorm:"not null;default:0"`
	// ReadingMinutes is the cleaned-text estimate written when the card becomes ready.
	// Processing and error keep 0; the API omits the field unless status is ready.
	ReadingMinutes int `gorm:"not null;default:0"`
	// ReadAt is when the owner marked the card read. Empty means unread.
	ReadAt *time.Time `gorm:"column:read_at"`
	// SummaryStatus is none, pending, ready or error. Existing cards start at none.
	SummaryStatus string `gorm:"column:summary_status;not null;default:'none'"`
	// SummaryText is the generated paragraph. Empty unless SummaryStatus is ready.
	SummaryText string `gorm:"column:summary_text;not null;default:''"`
	// SummaryErrorCode is a machine code. Empty unless SummaryStatus is error.
	SummaryErrorCode string `gorm:"column:summary_error_code;not null;default:''"`
	// SummaryClaimedAt is set while the worker generates this card's summary.
	SummaryClaimedAt *time.Time `gorm:"column:summary_claimed_at"`
	// SummaryDeadlineAt is when a pending summary expires. Separate from processing_deadline_at.
	SummaryDeadlineAt *time.Time `gorm:"column:summary_deadline_at"`
	CreatedAt         time.Time  `gorm:"not null;index:idx_links_user_created_id,priority:2,sort:desc"`
	UpdatedAt         time.Time  `gorm:"not null"`
}
