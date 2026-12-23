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

Интеграционные тесты ходят в отдельную базу `linkbook_test` (`TEST_DATABASE_URL`), не в рабочую `linkbook`. `OpenDB` сам создает `linkbook_test`, если ее еще нет, и отказывается запускаться против прикладной базы. `TRUNCATE` в тестах чистит только тестовую базу, локальные пользователи и ссылки приложения сохраняются.

## backend/worker

Extract, fetch и claim на фикстурах не требуют Postgres:

```bash
docker compose run --rm --no-deps worker go test ./...
```

Интеграционный claim `SKIP LOCKED` ходит в `linkbook_test` и пропускается, если `TEST_DATABASE_URL` нет или база недоступна. Чтобы прогнать его вместе с Postgres:

```bash
docker compose run --rm worker go test ./internal/store/...
```
