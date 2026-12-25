package testutil

import (
	"fmt"
	"os"
	"testing"

	"linkbook/api/internal/db"
	"linkbook/api/internal/link"
	"linkbook/api/internal/mcptoken"
	"linkbook/api/internal/session"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

// OpenDB opens the isolated test Postgres from TEST_DATABASE_URL, migrates models,
// and skips the test if the DSN is unset. It refuses to use the application database.
func OpenDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	if err := ensureTestDatabase(dsn, os.Getenv("DATABASE_URL")); err != nil {
		t.Fatalf("prepare test database: %v", err)
	}

	gdb, err := db.Open(dsn)
	if err != nil {
		t.Fatalf("open database: %v", err)
	}

	if err := gdb.AutoMigrate(&user.User{}, &link.Link{}, &session.Session{}, &mcptoken.Token{}); err != nil {
		t.Fatalf("automigrate: %v", err)
	}

	return gdb
}

// TruncateUsers removes all rows from users so each test starts clean.
func TruncateUsers(t *testing.T, gdb *gorm.DB) {
	t.Helper()

	if gdb.Migrator().HasTable("sessions") {
		if err := gdb.Exec("TRUNCATE TABLE sessions").Error; err != nil {
			t.Fatalf("truncate sessions: %v", err)
		}
	}
	if gdb.Migrator().HasTable("mcp_tokens") {
		if err := gdb.Exec("TRUNCATE TABLE mcp_tokens").Error; err != nil {
			t.Fatalf("truncate mcp_tokens: %v", err)
		}
	}
	if err := gdb.Exec("TRUNCATE TABLE users CASCADE").Error; err != nil {
		t.Fatalf("truncate users: %v", err)
	}
}

// TruncateLinks removes saved links. No-op until the links table exists.
func TruncateLinks(t *testing.T, gdb *gorm.DB) {
	t.Helper()

	if !gdb.Migrator().HasTable("links") {
		return
	}
	if err := gdb.Exec("TRUNCATE TABLE links").Error; err != nil {
		t.Fatalf("truncate links: %v", err)
	}
}

func ensureTestDatabase(testDSN, appDSN string) error {
	if err := rejectAppDatabase(testDSN, appDSN); err != nil {
		return err
	}

	name, err := databaseName(testDSN)
	if err != nil {
		return err
	}

	adminDSN, err := replaceDBName(testDSN, "postgres")
	if err != nil {
		return err
	}

	admin, err := db.Open(adminDSN)
	if err != nil {
		return fmt.Errorf("open admin database: %w", err)
	}
	sqlAdmin, err := admin.DB()
	if err != nil {
		return fmt.Errorf("admin sql db handle: %w", err)
	}
	defer sqlAdmin.Close()

	var exists bool
	if err := admin.Raw("SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = ?)", name).Scan(&exists).Error; err != nil {
		return fmt.Errorf("lookup test database: %w", err)
	}
	if !exists {
		if err := admin.Exec("CREATE DATABASE " + quoteIdent(name)).Error; err != nil {
			var created bool
			lookupErr := admin.Raw("SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = ?)", name).Scan(&created).Error
			if lookupErr != nil || !created {
				return fmt.Errorf("create test database: %w", err)
			}
		}
	}

	gdb, err := db.Open(testDSN)
	if err != nil {
		return fmt.Errorf("open test database: %w", err)
	}
	sqlDB, err := gdb.DB()
	if err != nil {
		return fmt.Errorf("test sql db handle: %w", err)
	}
	defer sqlDB.Close()

	if err := gdb.Exec("CREATE EXTENSION IF NOT EXISTS vector").Error; err != nil {
		return fmt.Errorf("enable vector extension: %w", err)
	}

	return nil
}
