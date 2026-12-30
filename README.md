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

Саммари статьи считает worker. Адрес, ключ и модель задаются в `.env`: `SUMMARY_API_BASE_URL`, `SUMMARY_API_KEY`, `SUMMARY_MODEL`. Base URL без хвоста `/chat/completions`. Без этих переменных библиотека и чтение работают, на экране чтения будет ошибка "Генерация саммари не настроена." Бесплатные или пробные квоты принадлежат внешнему провайдеру и могут кончиться. Ключ модели читает только worker, не API и не web. Как завести ключ OpenRouter с лимитом `$0` и включить `openrouter/free`: [docs/guides/openrouter-free-summary.md](docs/guides/openrouter-free-summary.md).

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
| MCP | http://localhost:8080/mcp |
| Postgres | localhost:5432 |

`/mcp` всегда смонтирован вместе с API. Каждый вызов идет от владельца личного MCP-токена в заголовке `Authorization: Bearer`. Токен создают на `/profile` и сами кладут в клиентскую переменную `LINKBOOK_TOKEN` на каждом устройстве, не в `.env` репозитория. Агент о новом токене сам не узнает. Куда класть секрет, как работать с двух устройств, что делать после отзыва и как это будет на проде: [docs/guides/linkbook-mcp.md](docs/guides/linkbook-mcp.md).

Hot reload: Air для Go, `next dev` для фронта (исходники смонтированы volume'ами). На Windows Docker Desktop сервисы опрашивают файлы, потому что события изменений часто не доходят до контейнера: см. [docs/rules/go-and-docker.md](docs/rules/go-and-docker.md).

## Тесты

Go на хосте не обязателен - тесты API через образ Compose.

Unit-тесты без БД (`--no-deps`):

```bash
docker compose run --rm --no-deps api go test ./internal/urlnormalize/...
```

Пакеты с интеграцией к Postgres (например `httpapi`) - **без** `--no-deps`, чтобы поднялся `db`. Тесты используют отдельную базу `linkbook_test` и не очищают рабочую `linkbook`:

```bash
docker compose run --rm api go test ./internal/httpapi/...
```

Весь модуль API (unit + integration):

```bash
docker compose run --rm api go test ./...
```

Контракт API: [docs/api/README.md](docs/api/README.md), в браузере: http://localhost:8080/docs/. Перегенерация: `bash scripts/generate-api-docs.sh`. Подробности для агента: [AGENTS.md](AGENTS.md).

## Git hooks

В корне - конфиг [Lefthook](https://github.com/evilmartians/lefthook) (`lefthook.yml`): на `commit` - lint / format / typecheck (web) и gofmt / go vet (backend через Docker); на `push` - unit/integration-тесты без Playwright e2e. CLI ставится глобально на машину, не через корневой `package.json`.

**Обязательно после клона** - без `lefthook install` git hooks молча не работают (проверки не запускаются и ошибки нет):

```bash
cp .env.example .env      # нужен JWT_SECRET для Go-jobs через Compose
npm install -g lefthook   # один раз на машину (если еще нет)
lefthook install          # в корне этого репо - иначе hooks не активны
cd web && npm install
docker compose build      # образы для gofmt / go vet / go test
```

Проверка, что hooks встали: в `.git/hooks/pre-commit` и `pre-push` должен вызываться lefthook (или `lefthook run pre-commit --all-files` не пишет, что hook не установлен).

Гайд (локальный npm, Husky, CRLF/LF, glob'ы): [docs/guides/lefthook.md](docs/guides/lefthook.md).

## Структура

```
backend/api      # HTTP API
backend/worker   # фоновый worker
web              # Next.js
docker/postgres  # init-скрипты БД (pgvector)
docs/            # документация (api и др.)
tools/ralph      # автономный цикл Ralph Loop по задачам фазы
```

## Ralph Loop

Автономно закрывает открытые GitHub Issues фазы. Что это и зачем: [docs/ralph/README.md](docs/ralph/README.md). Запуск: [docs/guides/ralph-loop.md](docs/guides/ralph-loop.md).

```bash
node tools/ralph/ralph.ts --feature session-and-password-change --phase 2 --dry-run
make ralph FEATURE=session-and-password-change PHASE=3
```

