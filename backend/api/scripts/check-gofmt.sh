#!/bin/sh
# Runs inside the api container (workdir /app). Fail if gofmt would rewrite any file.
set -e
files=$(gofmt -l .)
if [ -n "$files" ]; then
  printf "%s\n" "$files"
  exit 1
fi
