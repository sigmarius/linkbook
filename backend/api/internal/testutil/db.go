package testutil

import (
	"os"
	"testing"

	"linkbook/api/internal/db"
	"linkbook/api/internal/link"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

// OpenDB opens Postgres from DATABASE_URL, migrates User, and skips the test if DSN is unset.
func OpenDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Skip("DATABASE_URL is not set")
	}

	gdb, err := db.Open(dsn)
	if err != nil {
		t.Fatalf("open database: %v", err)
	}

	if err := gdb.AutoMigrate(&user.User{}, &link.Link{}); err != nil {
		t.Fatalf("automigrate: %v", err)
	}

	return gdb
}

// TruncateUsers removes all rows from users so each test starts clean.
func TruncateUsers(t *testing.T, gdb *gorm.DB) {
	t.Helper()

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
