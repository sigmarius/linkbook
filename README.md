# Linkbook

Монорепозиторий для хранения и обработки ссылок на статьи (read-later).

## Стек

- **web** - Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui
- **backend/api** - Go 1.27, `net/http`, GORM
- **backend/worker** - Go 1.27, заглушка под фоновую обработку ссылок
- **db** - Postgres 16 + pgvector

Go-модули: `linkbook/api`, `linkbook/worker`, объединены корневым `go.work`.

## Быстрый старт

```bash
cp .env.example .env
docker compose up --build
```

Остановка:

```bash
docker compose down
```

Чтобы также удалить volume с данными Postgres: `docker compose down -v`.

Сервисы:

| Сервис | URL |
|--------|-----|
| Frontend | http://localhost:3000 |
| API health | http://localhost:8080/health |
| API docs (ReDoc) | http://localhost:8080/docs/ |
| Postgres | localhost:5432 |

Hot reload: Air для Go, `next dev` для фронта (исходники смонтированы volume'ами).

## Тесты

Go на хосте не обязателен - тесты API через образ Compose.

Unit-тесты без БД (`--no-deps`):

```bash
docker compose run --rm --no-deps api go test ./internal/urlnormalize/...
```

Пакеты с интеграцией к Postgres (например `httpapi`) - **без** `--no-deps`, чтобы поднялся `db`:

```bash
docker compose run --rm api go test ./internal/httpapi/...
```

Весь модуль API (unit + integration):

```bash
docker compose run --rm api go test ./...
```

Контракт API: [docs/api/README.md](docs/api/README.md), в браузере: http://localhost:8080/docs/. Перегенерация: `bash scripts/generate-api-docs.sh`. Подробности для агента: [AGENTS.md](AGENTS.md).

## Структура

```
backend/api      # HTTP API
backend/worker   # фоновый worker
web              # Next.js
docker/postgres  # init-скрипты БД (pgvector)
docs/            # документация (api и др.)
```
