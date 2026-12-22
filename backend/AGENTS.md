# Agent notes (backend)

Шпаргалка по backend Linkbook. Корневой [AGENTS.md](../AGENTS.md) - правила, которые действуют всегда, и запуск стека. Toolchain: [docs/rules/go-and-docker.md](../docs/rules/go-and-docker.md). Тесты: [docs/rules/testing.md](../docs/rules/testing.md).

## Тесты

```bash
# unit без БД
docker compose run --rm --no-deps api go test ./internal/urlnormalize/...

# httpapi / весь api - с Postgres, база linkbook_test
docker compose run --rm api go test ./internal/httpapi/...
docker compose run --rm api go test ./...
```

Правила и worker: [docs/rules/testing.md](../docs/rules/testing.md).

## Документация API

Перегенерация: `bash scripts/generate-api-docs.sh`. Процесс и Postman: [docs/rules/api-docs-and-postman.md](../docs/rules/api-docs-and-postman.md). Spec Hub и Collection синхронизировать через Postman CLI, не через MCP. Правило: [`.cursor/rules/api-docs-postman-sync.mdc`](../.cursor/rules/api-docs-postman-sync.mdc).

## Модули

- API: `linkbook/api` в `backend/api`
- Worker: `linkbook/worker` в `backend/worker`
- Workspace: корневой `go.work`
