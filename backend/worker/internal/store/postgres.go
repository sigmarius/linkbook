package store

import (
	"context"
	"fmt"
	"time"

	"linkbook/worker/internal/process"
	"linkbook/worker/internal/readingtime"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

// Link maps the shared links table. Schema is owned by API AutoMigrate;
// the worker keeps the same columns so claim and result writes stay compatible.
type Link struct {
	ID                   string     `gorm:"type:uuid;primaryKey"`
	UserID               string     `gorm:"type:uuid;not null"`
	URL                  string     `gorm:"not null"`
	NormalizedURL        string     `gorm:"not null"`
	Status               string     `gorm:"not null"`
	Title                string     `gorm:"not null;default:''"`
	ContentHTML          string     `gorm:"column:content_html;not null;default:''"`
	Domain               string     `gorm:"not null;default:''"`
	ClaimedAt            *time.Time `gorm:"column:claimed_at"`
	ProcessingDeadlineAt *time.Time `gorm:"column:processing_deadline_at"`
	RetryCount           int        `gorm:"not null;default:0"`
	ViewCount            int        `gorm:"not null;default:0"`
	ReadingMinutes       int        `gorm:"not null;default:0"`
	ReadAt               *time.Time `gorm:"column:read_at"`
	SummaryStatus        string     `gorm:"column:summary_status;not null;default:'none'"`
	SummaryText          string     `gorm:"column:summary_text;not null;default:''"`
	SummaryErrorCode     string     `gorm:"column:summary_error_code;not null;default:''"`
	SummaryClaimedAt     *time.Time `gorm:"column:summary_claimed_at"`
	SummaryDeadlineAt    *time.Time `gorm:"column:summary_deadline_at"`
	CreatedAt            time.Time  `gorm:"not null"`
	UpdatedAt            time.Time  `gorm:"not null"`
}

// TableName keeps the worker model on the API links table.
func (Link) TableName() string {
	return "links"
}

// Postgres claims processing rows with SKIP LOCKED and writes terminal status.
type Postgres struct {
	db *gorm.DB
}

// Open connects to Postgres and migrates worker columns on links.
func Open(databaseURL string) (*Postgres, error) {
	gdb, err := gorm.Open(postgres.Open(databaseURL), &gorm.Config{
		Logger:         logger.Default.LogMode(logger.Warn),
		TranslateError: true,
	})
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	sqlDB, err := gdb.DB()
	if err != nil {
		return nil, fmt.Errorf("sql db handle: %w", err)
	}
	if err := sqlDB.Ping(); err != nil {
		return nil, fmt.Errorf("ping database: %w", err)
	}
	if err := gdb.AutoMigrate(&Link{}); err != nil {
		return nil, fmt.Errorf("automigrate links: %w", err)
	}
	pg := &Postgres{db: gdb}
	if err := pg.BackfillReadyReadingMinutes(context.Background()); err != nil {
		return nil, fmt.Errorf("backfill reading minutes: %w", err)
	}
	return pg, nil
}

// Claim locks one unclaimed processing row and marks it claimed.
func (p *Postgres) Claim(ctx context.Context) (*process.Card, error) {
	var claimed *process.Card

	err := p.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row Link
		now := time.Now().UTC()
		result := tx.Clauses(clause.Locking{Strength: "UPDATE", Options: "SKIP LOCKED"}).
			Where(
				"status = ? AND claimed_at IS NULL AND (processing_deadline_at IS NULL OR processing_deadline_at > ?)",
				process.StatusProcessing,
				now,
			).
			Order("created_at ASC").
			Limit(1).
			Find(&row)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return nil
		}

		if err := tx.Model(&Link{}).Where("id = ?", row.ID).Updates(map[string]any{
			"claimed_at": now,
			"updated_at": now,
		}).Error; err != nil {
			return err
		}

		claimed = &process.Card{
			ID:                   row.ID,
			URL:                  row.URL,
			Status:               row.Status,
			Title:                row.Title,
			HTML:                 row.ContentHTML,
			Domain:               row.Domain,
			RetryCount:           row.RetryCount,
			ProcessingDeadlineAt: row.ProcessingDeadlineAt,
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("claim link: %w", err)
	}
	return claimed, nil
}

// ClaimSummary locks one unclaimed pending summary on a ready card.
// Old ready cards with summary status none are not selected.
func (p *Postgres) ClaimSummary(ctx context.Context) (*process.Card, error) {
	var claimed *process.Card

	err := p.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var row Link
		now := time.Now().UTC()
		result := tx.Clauses(clause.Locking{Strength: "UPDATE", Options: "SKIP LOCKED"}).
			Where(
				"status = ? AND summary_status = ? AND summary_claimed_at IS NULL AND (summary_deadline_at IS NULL OR summary_deadline_at > ?)",
				process.StatusReady,
				process.SummaryPending,
				now,
			).
			Order("created_at ASC").
			Limit(1).
			Find(&row)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return nil
		}

		deadline := row.SummaryDeadlineAt
		updates := map[string]any{
			"summary_claimed_at": now,
			"updated_at":         now,
		}
		if deadline == nil {
			set := now.Add(process.SummaryTimeout)
			deadline = &set
			updates["summary_deadline_at"] = set
		}
		if err := tx.Model(&Link{}).Where("id = ?", row.ID).Updates(updates).Error; err != nil {
			return err
		}

		claimed = &process.Card{
			ID:                row.ID,
			URL:               row.URL,
			Status:            row.Status,
			Title:             row.Title,
			HTML:              row.ContentHTML,
			Domain:            row.Domain,
			SummaryStatus:     row.SummaryStatus,
			SummaryText:       row.SummaryText,
			SummaryErrorCode:  row.SummaryErrorCode,
			SummaryDeadlineAt: deadline,
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("claim summary: %w", err)
	}
	return claimed, nil
}

// FinalizeSummary writes ready or error only for the pending attempt that was claimed.
// A late ready write after the summary deadline, or after reaper already stored error, is a no-op.
func (p *Postgres) FinalizeSummary(ctx context.Context, card process.Card) error {
	now := time.Now().UTC()
	query := p.db.WithContext(ctx).Model(&Link{}).
		Where("id = ? AND status = ? AND summary_status = ?", card.ID, process.StatusReady, process.SummaryPending)
	if card.SummaryDeadlineAt != nil {
		query = query.Where("summary_deadline_at = ?", card.SummaryDeadlineAt.UTC())
	}
	if card.SummaryStatus == process.SummaryReady {
		query = query.Where("summary_deadline_at IS NULL OR summary_deadline_at > ?", now)
	}
	result := query.Updates(map[string]any{
		"summary_status":     card.SummaryStatus,
		"summary_text":       card.SummaryText,
		"summary_error_code": card.SummaryErrorCode,
		"summary_claimed_at": nil,
		"updated_at":         now,
	})
	if result.Error != nil {
		return fmt.Errorf("finalize summary: %w", result.Error)
	}
	return nil
}

// Finalize writes ready or error only for the processing attempt that was claimed.
// A write after a terminal status or from a previous retry cycle is a no-op, so a
// late result cannot close the current processing or wipe a finished card.
func (p *Postgres) Finalize(ctx context.Context, card process.Card) error {
	now := time.Now().UTC()
	query := p.db.WithContext(ctx).Model(&Link{}).
		Where("id = ? AND status = ? AND retry_count = ?", card.ID, process.StatusProcessing, card.RetryCount)
	if card.ProcessingDeadlineAt != nil {
		query = query.Where("processing_deadline_at = ?", card.ProcessingDeadlineAt.UTC())
	} else {
		query = query.Where("processing_deadline_at IS NULL")
	}
	minutes := 0
	if card.Status == process.StatusReady {
		minutes = card.ReadingMinutes
	}
	updates := map[string]any{
		"status":          card.Status,
		"title":           card.Title,
		"content_html":    card.HTML,
		"domain":          card.Domain,
		"reading_minutes": minutes,
		"claimed_at":      nil,
		"updated_at":      now,
	}
	if card.Status == process.StatusReady {
		deadline := now.Add(process.SummaryTimeout)
		updates["summary_status"] = process.SummaryPending
		updates["summary_text"] = ""
		updates["summary_error_code"] = ""
		updates["summary_claimed_at"] = nil
		updates["summary_deadline_at"] = deadline
	}
	result := query.Updates(updates)
	if result.Error != nil {
		return fmt.Errorf("finalize link: %w", result.Error)
	}
	return nil
}

// ReapExpired marks processing cards as error when the current deadline has passed.
// After retry the row has a new deadline, so an old cycle cannot expire the new processing.
// Rows without a deadline expire from created_at plus the same processing limit.
func (p *Postgres) ReapExpired(ctx context.Context, now time.Time) (int64, error) {
	cutoff := now.Add(-process.ProcessingTimeout)
	result := p.db.WithContext(ctx).Model(&Link{}).
		Where(
			"status = ? AND ((processing_deadline_at IS NOT NULL AND processing_deadline_at <= ?) OR (processing_deadline_at IS NULL AND created_at <= ?))",
			process.StatusProcessing,
			now,
			cutoff,
		).
		Updates(map[string]any{
			"status":          process.StatusError,
			"title":           "",
			"content_html":    "",
			"reading_minutes": 0,
			"claimed_at":      nil,
			"updated_at":      now,
		})
	if result.Error != nil {
		return 0, fmt.Errorf("reap expired links: %w", result.Error)
	}
	return result.RowsAffected, nil
}

// ReapExpiredSummaries marks pending summaries as generation error when their deadline has passed.
// Ready extraction status and article HTML stay unchanged.
// Rows without a summary deadline expire from claim or update time plus the same summary limit.
func (p *Postgres) ReapExpiredSummaries(ctx context.Context, now time.Time) (int64, error) {
	cutoff := now.Add(-process.SummaryTimeout)
	result := p.db.WithContext(ctx).Model(&Link{}).
		Where(
			"status = ? AND summary_status = ? AND ((summary_deadline_at IS NOT NULL AND summary_deadline_at <= ?) OR (summary_deadline_at IS NULL AND COALESCE(summary_claimed_at, updated_at) <= ?))",
			process.StatusReady,
			process.SummaryPending,
			now,
			cutoff,
		).
		Updates(map[string]any{
			"summary_status":     process.SummaryError,
			"summary_text":       "",
			"summary_error_code": process.SummaryErrorFailed,
			"summary_claimed_at": nil,
			"updated_at":         now,
		})
	if result.Error != nil {
		return 0, fmt.Errorf("reap expired summaries: %w", result.Error)
	}
	return result.RowsAffected, nil
}

// BackfillReadyReadingMinutes fills minutes on ready cards saved before the column existed.
// List does not read HTML, so recounting happens at worker start from stored markup.
func (p *Postgres) BackfillReadyReadingMinutes(ctx context.Context) error {
	var rows []Link
	if err := p.db.WithContext(ctx).
		Select("id", "content_html").
		Where("status = ? AND reading_minutes = 0", process.StatusReady).
		Find(&rows).Error; err != nil {
		return fmt.Errorf("list ready links for reading minutes: %w", err)
	}
	for i := range rows {
		minutes := readingtime.MinutesFromHTML(rows[i].ContentHTML)
		if err := p.db.WithContext(ctx).Model(&Link{}).
			Where("id = ? AND status = ?", rows[i].ID, process.StatusReady).
			Update("reading_minutes", minutes).Error; err != nil {
			return fmt.Errorf("backfill reading minutes: %w", err)
		}
	}
	return nil
}
