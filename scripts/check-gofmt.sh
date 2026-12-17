#!/usr/bin/env sh
# Fail if gofmt would change any file in the Compose service workdir.
# Usage (from repo root): scripts/check-gofmt.sh api|worker
set -e

service="${1:?service name required (api or worker)}"

docker compose run --rm --no-deps -T "$service" sh -c '
  files=$(gofmt -l .)
  if [ -n "$files" ]; then
    printf "%s\n" "$files"
    exit 1
  fi
'
