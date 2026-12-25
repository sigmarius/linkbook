# Тесты backend

Образ сервиса должен быть собран хотя бы раз (`docker compose build api` / `up --build`). Команды - из корня репозитория.

Локальная проверка без тестов: `make check` (lint, format, typecheck, gofmt, go vet). При успехе печатает одну строку `check: ok`. Полный лог: `VERBOSE=1 make check`. При ошибке скрипт показывает вывод упавшего шага.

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

`--no-deps` поднимает только контейнер `api` без Postgres. Для `./internal/httpapi/...` и полного `./...` deps нужны: иначе тесты с `TEST_DATABASE_URL` либо skip, либо падают на недоступной БД.

Интеграционные тесты ходят в отдельную базу `linkbook_test` (`TEST_DATABASE_URL`), не в рабочую `linkbook`. `OpenDB` сам создает `linkbook_test`, если ее еще нет, и отказывается запускаться против прикладной базы. `TRUNCATE` в тестах чистит только тестовую базу, локальные пользователи и ссылки приложения сохраняются. Пакеты API (`httpapi`, `link`, `mcpserver`) делят эту базу: `OpenDB` держит advisory lock на время теста, поэтому `go test ./...` можно гонять без `-p 1`.

API и worker делят одну `linkbook_test`. Не запускай `docker compose run --rm api go test ./...` и тесты worker с Postgres одновременно: оба набора в начале делают `TRUNCATE`, и параллельный прогон дает ложные падения. Сначала дождись одного модуля, потом запускай второй. Pre-push в [`lefthook.yml`](../../lefthook.yml) гоняет эти два набора по очереди.

## backend/worker

Extract, fetch и claim на фикстурах не требуют Postgres:

```bash
docker compose run --rm --no-deps worker go test ./...
```

Полный `go test ./...` включает store-тесты в `linkbook_test`. С `--no-deps` они пропускаются, если база недоступна. `make test` и pre-push гоняют worker без `--no-deps`. Чтобы прогнать весь модуль вместе с Postgres:

```bash
docker compose run --rm worker go test ./...
docker compose run --rm worker go test ./internal/store/...
```
