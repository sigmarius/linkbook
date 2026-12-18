#!/usr/bin/env bash
# Regenerates docs/api swagger + ReDoc HTML from swaggo annotations.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

docker compose run --rm --no-deps api sh -c \
  'go install github.com/swaggo/swag/v2/cmd/swag@v2.0.0-rc6 && swag init -g main.go -d ./cmd/api,./internal/httpapi -o ./docs --outputTypes yaml,json --v3.1'

mkdir -p docs/api
cp -f backend/api/docs/swagger.yaml docs/api/swagger.yaml
cp -f backend/api/docs/swagger.json docs/api/swagger.json
rm -rf backend/api/docs

npx --yes @redocly/cli@1.25.0 lint docs/api/swagger.yaml --config docs/api/redocly.yaml
npx --yes @redocly/cli@1.25.0 build-docs docs/api/swagger.yaml -o docs/api/index.html

echo "OK: docs/api/swagger.yaml, swagger.json, index.html updated"
