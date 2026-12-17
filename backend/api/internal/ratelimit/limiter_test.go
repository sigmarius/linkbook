package ratelimit_test

import (
	"testing"
	"time"

	"linkbook/api/internal/ratelimit"
)

func TestLimiterAllow(t *testing.T) {
	lim := ratelimit.New(2, time.Minute)

	if !lim.Allow("a") || !lim.Allow("a") {
		t.Fatal("first two attempts must be allowed")
	}
	if lim.Allow("a") {
		t.Fatal("third attempt must be denied")
	}
	if !lim.Allow("b") {
		t.Fatal("other key must stay independent")
	}
}

func TestNilLimiterAllows(t *testing.T) {
	var lim *ratelimit.Limiter
	if !lim.Allow("any") {
		t.Fatal("nil limiter must allow")
	}
}
