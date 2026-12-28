package link

import (
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"
)

// Repository persists saved links in Postgres via GORM.
type Repository struct {
	db *gorm.DB
}

// NewRepository wires a GORM handle into the link store.
func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

// Create inserts a link. Returns ErrAlreadySaved on unique owner+normalized URL conflict.
func (r *Repository) Create(item *Link) error {
	err := r.db.Create(item).Error
	if err == nil {
		return nil
	}
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return ErrAlreadySaved
	}
	return fmt.Errorf("create link: %w", err)
}

// ExpireOverdue marks processing cards as error when their deadline has passed.
// Cards created before the deadline column existed use created_at plus ProcessingLimit.
// Pending summaries with their own expired deadline become a generation error;
// extraction status and article HTML stay unchanged.
func (r *Repository) ExpireOverdue(now time.Time) error {
	cutoff := now.Add(-ProcessingLimit)
	err := r.db.Model(&Link{}).
		Where(
			"status = ? AND ((processing_deadline_at IS NOT NULL AND processing_deadline_at <= ?) OR (processing_deadline_at IS NULL AND created_at <= ?))",
			StatusProcessing,
			now,
			cutoff,
		).
		Updates(map[string]any{
			"status":          StatusError,
			"title":           "",
			"content_html":    "",
			"reading_minutes": 0,
			"claimed_at":      nil,
			"updated_at":      now,
		}).Error
	if err != nil {
		return fmt.Errorf("expire overdue links: %w", err)
	}

	summaryCutoff := now.Add(-SummaryLimit)
	err = r.db.Model(&Link{}).
		Where(
			"status = ? AND summary_status = ? AND ((summary_deadline_at IS NOT NULL AND summary_deadline_at <= ?) OR (summary_deadline_at IS NULL AND COALESCE(summary_claimed_at, updated_at) <= ?))",
			StatusReady,
			SummaryPending,
			now,
			summaryCutoff,
		).
		Updates(map[string]any{
			"summary_status":     SummaryError,
			"summary_text":       "",
			"summary_error_code": SummaryErrorFailed,
			"summary_claimed_at": nil,
			"updated_at":         now,
		}).Error
	if err != nil {
		return fmt.Errorf("expire overdue summaries: %w", err)
	}
	return nil
}

// GetByIDForUser returns the card when it belongs to the owner.
// Missing rows and other users' cards both yield ErrNotFound.
func (r *Repository) GetByIDForUser(id, userID string) (*Link, error) {
	var item Link
	err := r.db.Where("id = ? AND user_id = ?", id, userID).First(&item).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get link: %w", err)
	}
	return &item, nil
}

// RetryFromError moves the owner's error card back to processing.
// It sets a new deadline, clears claimed_at, extracted fields and summary fields, and increments retry_count.
// Zero rows means the card is missing, foreign, or no longer in error.
func (r *Repository) RetryFromError(id, userID string, now time.Time) (bool, error) {
	deadline := now.Add(ProcessingLimit)
	result := r.db.Model(&Link{}).
		Where("id = ? AND user_id = ? AND status = ?", id, userID, StatusError).
		Updates(map[string]any{
			"status":                 StatusProcessing,
			"title":                  "",
			"content_html":           "",
			"domain":                 "",
			"reading_minutes":        0,
			"claimed_at":             nil,
			"processing_deadline_at": deadline,
			"retry_count":            gorm.Expr("retry_count + 1"),
			"summary_status":         SummaryNone,
			"summary_text":           "",
			"summary_error_code":     "",
			"summary_claimed_at":     nil,
			"summary_deadline_at":    nil,
			"updated_at":             now,
		})
	if result.Error != nil {
		return false, fmt.Errorf("retry link: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}

// QueueSummary marks the owner's ready card as pending summary generation.
// It sets a new summary deadline and clears text, error code and claim.
// Zero rows means the card is missing, foreign, not ready, already pending or already summarized.
func (r *Repository) QueueSummary(id, userID string, now time.Time) (bool, error) {
	deadline := now.Add(SummaryLimit)
	result := r.db.Model(&Link{}).
		Where(
			"id = ? AND user_id = ? AND status = ? AND summary_status IN ?",
			id,
			userID,
			StatusReady,
			[]string{SummaryNone, SummaryError, ""},
		).
		Updates(map[string]any{
			"summary_status":      SummaryPending,
			"summary_text":        "",
			"summary_error_code":  "",
			"summary_claimed_at":  nil,
			"summary_deadline_at": deadline,
			"updated_at":          now,
		})
	if result.Error != nil {
		return false, fmt.Errorf("queue summary: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}

// SetReadAt writes or clears the owner's read moment.
// A nil readAt stores unread. Zero rows means the card is missing or belongs to someone else.
func (r *Repository) SetReadAt(id, userID string, readAt *time.Time, now time.Time) (bool, error) {
	result := r.db.Model(&Link{}).
		Where("id = ? AND user_id = ?", id, userID).
		Updates(map[string]any{
			"read_at":    readAt,
			"updated_at": now,
		})
	if result.Error != nil {
		return false, fmt.Errorf("set read_at: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}

// IncrementView adds one opening to the owner's card.
// Zero rows means the card is missing or belongs to someone else.
func (r *Repository) IncrementView(id, userID string, now time.Time) (bool, error) {
	result := r.db.Model(&Link{}).
		Where("id = ? AND user_id = ?", id, userID).
		Updates(map[string]any{
			"view_count": gorm.Expr("view_count + 1"),
			"updated_at": now,
		})
	if result.Error != nil {
		return false, fmt.Errorf("increment view: %w", result.Error)
	}
	return result.RowsAffected > 0, nil
}

// DeleteByIDForUser removes the card when it belongs to the owner.
// Missing rows and other users' cards both yield ErrNotFound.
func (r *Repository) DeleteByIDForUser(id, userID string) error {
	result := r.db.Where("id = ? AND user_id = ?", id, userID).Delete(&Link{})
	if result.Error != nil {
		return fmt.Errorf("delete link: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

// ListByUser returns the owner's links, newest first.
func (r *Repository) ListByUser(userID string) ([]Link, error) {
	var items []Link
	err := r.db.Where("user_id = ?", userID).Order("created_at DESC, id DESC").Find(&items).Error
	if err != nil {
		return nil, fmt.Errorf("list links: %w", err)
	}
	if items == nil {
		items = []Link{}
	}
	return items, nil
}

// CountByUser returns how many cards the owner has after the optional status and unread filters.
// Empty status counts the whole library. unread keeps only cards with empty read_at.
func (r *Repository) CountByUser(userID, status string, unread bool) (int, error) {
	var total int64
	query := r.listQuery(userID, status, unread)
	err := query.Count(&total).Error
	if err != nil {
		return 0, fmt.Errorf("count links: %w", err)
	}
	return int(total), nil
}

// ListByUserPage returns one page of the owner's cards, newest first.
// Empty status lists the whole library. unread keeps only cards with empty read_at.
// offset is zero-based. A page past the end yields an empty slice.
func (r *Repository) ListByUserPage(userID, status string, unread bool, limit, offset int) ([]Link, error) {
	var items []Link
	query := r.listQuery(userID, status, unread)
	err := query.
		Select(
			"id",
			"user_id",
			"url",
			"normalized_url",
			"status",
			"title",
			"domain",
			"view_count",
			"reading_minutes",
			"read_at",
			"summary_status",
			"summary_text",
			"summary_error_code",
			"created_at",
		).
		Order("created_at DESC, id DESC").
		Limit(limit).
		Offset(offset).
		Find(&items).Error
	if err != nil {
		return nil, fmt.Errorf("list links page: %w", err)
	}
	if items == nil {
		items = []Link{}
	}
	return items, nil
}

func (r *Repository) listQuery(userID, status string, unread bool) *gorm.DB {
	query := r.db.Model(&Link{}).Where("user_id = ?", userID)
	if status != "" {
		query = query.Where("status = ?", status)
	}
	if unread {
		query = query.Where("read_at IS NULL")
	}
	return query
}

func (r *Repository) pendingSummaryQuery(userID string) *gorm.DB {
	return r.db.Model(&Link{}).Where("user_id = ? AND summary_status = ?", userID, SummaryPending)
}

// CountPendingSummaryByUser returns how many of the owner's cards still have a pending summary.
func (r *Repository) CountPendingSummaryByUser(userID string) (int, error) {
	var total int64
	err := r.pendingSummaryQuery(userID).Count(&total).Error
	if err != nil {
		return 0, fmt.Errorf("count pending summaries: %w", err)
	}
	return int(total), nil
}

// ListPendingSummaryByUser returns the owner's pending-summary cards, newest first.
// The list omits HTML, same as the UI page Select.
func (r *Repository) ListPendingSummaryByUser(userID string, limit int) ([]Link, error) {
	var items []Link
	err := r.pendingSummaryQuery(userID).
		Select(
			"id",
			"user_id",
			"url",
			"normalized_url",
			"status",
			"title",
			"domain",
			"view_count",
			"reading_minutes",
			"read_at",
			"summary_status",
			"summary_text",
			"summary_error_code",
			"created_at",
		).
		Order("created_at DESC, id DESC").
		Limit(limit).
		Find(&items).Error
	if err != nil {
		return nil, fmt.Errorf("list pending summaries: %w", err)
	}
	if items == nil {
		items = []Link{}
	}
	return items, nil
}
