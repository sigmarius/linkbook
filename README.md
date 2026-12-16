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
| Postgres | localhost:5432 |

Hot reload: Air для Go, `next dev` для фронта (исходники смонтированы volume'ами).

## Тесты

Go на хосте не обязателен - тесты API через образ Compose:

```bash
docker compose run --rm --no-deps api go test ./...
```

Один пакет, например нормализация URL:

```bash
docker compose run --rm --no-deps api go test ./internal/urlnormalize/...
```

Подробности для агента: [AGENTS.md](AGENTS.md).

## Структура

```
backend/api      # HTTP API
backend/worker   # фоновый worker
web              # Next.js
docker/postgres  # init-скрипты БД (pgvector)
```
