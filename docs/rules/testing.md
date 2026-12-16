# Тесты backend

Образ сервиса должен быть собран хотя бы раз (`docker compose build api` / `up --build`). Команды - из корня репозитория.

## backend/api

Unit без БД - с `--no-deps`:

```bash
docker compose run --rm --no-deps api go test ./internal/urlnormalize/...
```

Интеграционные тесты `httpapi` (нужен Postgres) - **без** `--no-deps`:

```bash
docker compose run --rm api go test ./internal/httpapi/...
```

Весь модуль API (unit + integration):

```bash
docker compose run --rm api go test ./...
```

`--no-deps` поднимает только контейнер `api` без Postgres. Для `./internal/httpapi/...` и полного `./...` deps нужны: иначе тесты с `DATABASE_URL` либо skip, либо падают на недоступной БД.

## backend/worker

```bash
docker compose run --rm --no-deps worker go test ./...
```
