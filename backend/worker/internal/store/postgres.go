package store

import (
	"context"
	"fmt"
	"time"

	"linkbook/worker/internal/process"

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
	return &Postgres{db: gdb}, nil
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
	result := query.Updates(map[string]any{
		"status":       card.Status,
		"title":        card.Title,
		"content_html": card.HTML,
		"domain":       card.Domain,
		"claimed_at":   nil,
		"updated_at":   now,
	})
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
			"status":       process.StatusError,
			"title":        "",
			"content_html": "",
			"claimed_at":   nil,
			"updated_at":   now,
		})
	if result.Error != nil {
		return 0, fmt.Errorf("reap expired links: %w", result.Error)
	}
	return result.RowsAffected, nil
}
