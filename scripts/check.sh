#!/usr/bin/env bash
# Тихий make check: при успехе одна строка, при ошибке - лог упавшего шага.
# Полный вывод: VERBOSE=1 bash scripts/check.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

verbose="${VERBOSE:-0}"
step_log=""

cleanup_step_log() {
  if [[ -n "$step_log" ]]; then
    rm -f "$step_log"
    step_log=""
  fi
}

trap cleanup_step_log EXIT
trap 'cleanup_step_log; exit 130' INT
trap 'cleanup_step_log; exit 143' TERM

run_step() {
  local name="$1"
  shift

  if [[ "$verbose" == "1" ]]; then
    printf '==> %s\n' "$name"
    "$@"
    return
  fi

  local code
  step_log="$(mktemp)"
  set +e
  "$@" >"$step_log" 2>&1
  code=$?
  set -e
  if [[ "$code" -eq 0 ]]; then
    cleanup_step_log
    return 0
  fi

  printf 'check failed: %s\n' "$name" >&2
  cat "$step_log" >&2
  cleanup_step_log
  return "$code"
}

web_lint() { (cd web && npm run lint); }
web_format() { (cd web && npm run format:check); }
web_typecheck() { (cd web && npm run typecheck); }
gofmt_api() { bash scripts/check-gofmt.sh api; }
gofmt_worker() { bash scripts/check-gofmt.sh worker; }
vet_api() { docker compose run --rm --no-deps -T api go vet ./...; }
vet_worker() { docker compose run --rm --no-deps -T worker go vet ./...; }

run_step "web lint" web_lint
run_step "web format" web_format
run_step "web typecheck" web_typecheck
run_step "gofmt api" gofmt_api
run_step "gofmt worker" gofmt_worker
run_step "go vet api" vet_api
run_step "go vet worker" vet_worker

printf 'check: ok\n'
