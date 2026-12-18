package testutil

import "testing"

func TestDatabaseName(t *testing.T) {
	t.Parallel()

	got, err := databaseName("host=db user=linkbook dbname=linkbook_test port=5432")
	if err != nil {
		t.Fatalf("databaseName() error = %v", err)
	}
	if got != testDatabaseName {
		t.Fatalf("databaseName() = %q, want %q", got, testDatabaseName)
	}
}

func TestRejectAppDatabase(t *testing.T) {
	t.Parallel()

	appDSN := "host=db user=linkbook dbname=linkbook port=5432"
	if err := rejectAppDatabase("host=db dbname=linkbook_test", appDSN); err != nil {
		t.Fatalf("rejectAppDatabase(test) error = %v", err)
	}
	if err := rejectAppDatabase("host=db dbname=linkbook", appDSN); err == nil {
		t.Fatal("rejectAppDatabase(app) error = nil, want refusal")
	}
}

func TestReplaceDBName(t *testing.T) {
	t.Parallel()

	got, err := replaceDBName("host=db dbname=linkbook_test port=5432", "postgres")
	if err != nil {
		t.Fatalf("replaceDBName() error = %v", err)
	}
	want := "host=db dbname=postgres port=5432"
	if got != want {
		t.Fatalf("replaceDBName() = %q, want %q", got, want)
	}
}
