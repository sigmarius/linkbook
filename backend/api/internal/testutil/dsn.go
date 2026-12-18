package testutil

import (
	"fmt"
	"strings"
	"unicode"
)

const (
	appDatabaseName  = "linkbook"
	testDatabaseName = "linkbook_test"
)

// databaseName returns the dbname value from a libpq keyword/value DSN.
func databaseName(dsn string) (string, error) {
	fields, err := parseDSN(dsn)
	if err != nil {
		return "", err
	}
	name := fields["dbname"]
	if name == "" {
		return "", fmt.Errorf("dsn is missing dbname")
	}
	if err := validateDatabaseName(name); err != nil {
		return "", err
	}
	return name, nil
}

func parseDSN(dsn string) (map[string]string, error) {
	fields := make(map[string]string)
	for _, part := range strings.Fields(dsn) {
		key, value, ok := strings.Cut(part, "=")
		if !ok || key == "" {
			return nil, fmt.Errorf("invalid dsn field %q", part)
		}
		fields[strings.ToLower(key)] = value
	}
	return fields, nil
}

func replaceDBName(dsn, name string) (string, error) {
	if err := validateDatabaseName(name); err != nil {
		return "", err
	}
	parts := strings.Fields(dsn)
	replaced := false
	for i, part := range parts {
		key, _, ok := strings.Cut(part, "=")
		if !ok {
			return "", fmt.Errorf("invalid dsn field %q", part)
		}
		if strings.EqualFold(key, "dbname") {
			parts[i] = key + "=" + name
			replaced = true
		}
	}
	if !replaced {
		return "", fmt.Errorf("dsn is missing dbname")
	}
	return strings.Join(parts, " "), nil
}

func validateDatabaseName(name string) error {
	if name == "" {
		return fmt.Errorf("database name is empty")
	}
	for i, r := range name {
		if i == 0 && r != '_' && !unicode.IsLetter(r) {
			return fmt.Errorf("invalid database name %q", name)
		}
		if r != '_' && !unicode.IsLetter(r) && !unicode.IsDigit(r) {
			return fmt.Errorf("invalid database name %q", name)
		}
	}
	return nil
}

func rejectAppDatabase(testDSN, appDSN string) error {
	testName, err := databaseName(testDSN)
	if err != nil {
		return err
	}

	switch testName {
	case appDatabaseName, "postgres", "template0", "template1":
		return fmt.Errorf("refusing to run tests against database %q", testName)
	}

	if appDSN == "" {
		return nil
	}
	appName, err := databaseName(appDSN)
	if err != nil {
		return fmt.Errorf("DATABASE_URL: %w", err)
	}
	if testName == appName {
		return fmt.Errorf("TEST_DATABASE_URL must not use application database %q", appName)
	}
	return nil
}

func quoteIdent(name string) string {
	return `"` + strings.ReplaceAll(name, `"`, `""`) + `"`
}
