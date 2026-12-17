#!/usr/bin/env sh
# Host wrapper: run module gofmt check via Compose (no local go / bash required beyond sh or cmd+docker).
# Usage (from repo root): scripts/check-gofmt.sh api|worker
set -e

service="${1:?service name required (api or worker)}"

docker compose run --rm --no-deps -T "$service" sh scripts/check-gofmt.sh
