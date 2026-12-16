# Agent notes (Linkbook)

Краткие инструкции для агента: как поднять стек и гонять Go-тесты в этом репозитории.

## Локальный Go

На Windows в PATH часто нет `go`. Не предполагай локальный toolchain - по умолчанию гоняй тесты через Docker Compose (образ API уже на `golang:1.27-alpine`).

Если вызываешь `docker run` с `-v`/`-w` из Git Bash, пути ломаются (`MSYS` path conversion). Предпочитай `docker compose run` из корня репо.

## Запуск проекта

Из корня репозитория:

```bash
cp .env.example .env
docker compose up --build
```

- Frontend: http://localhost:3000
- API health: http://localhost:8080/health
- Postgres: localhost:5432

Остановка: `docker compose down`. С данными БД: `docker compose down -v`.

## Тесты backend/api

Из корня репозитория (образ `api` должен быть собран хотя бы раз через `docker compose build api` или `up --build`):

```bash
docker compose run --rm --no-deps api go test ./...
```

Один пакет:

```bash
docker compose run --rm --no-deps api go test ./internal/urlnormalize/...
```

`--no-deps` - без поднятия Postgres; для unit-тестов без БД этого достаточно.

## Тесты backend/worker

```bash
docker compose run --rm --no-deps worker go test ./...
```

## Модули

- API: `linkbook/api` в `backend/api`
- Worker: `linkbook/worker` в `backend/worker`
- Workspace: корневой `go.work`
