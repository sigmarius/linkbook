# Agent notes (Linkbook)

Краткая шпаргалка для агента. Детали и соглашения - в [docs/rules/](docs/rules/).

## Запуск

```bash
cp .env.example .env
docker compose up --build
```

- Frontend: http://localhost:3000
- API health: http://localhost:8080/health
- API docs (ReDoc): http://localhost:8080/docs/
- Postgres: localhost:5432

Остановка: `docker compose down` (с данными: `docker compose down -v`). Подробнее: [README.md](README.md), toolchain: [docs/rules/go-and-docker.md](docs/rules/go-and-docker.md).

## Git hooks

Lefthook (CLI глобально): после клона нужны `.env`, `lefthook install`, `cd web && npm install`, собранные Docker-образы. Без `lefthook install` проверки на commit/push **не запускаются**. Гайд: [docs/guides/lefthook.md](docs/guides/lefthook.md).

## Тесты

```bash
# unit без БД
docker compose run --rm --no-deps api go test ./internal/urlnormalize/...

# httpapi / весь api - с Postgres, база linkbook_test
docker compose run --rm api go test ./internal/httpapi/...
docker compose run --rm api go test ./...
```

Правила и worker: [docs/rules/testing.md](docs/rules/testing.md).  
TDD (Red-Green и безопасный Refactor): skill [`.agents/skills/tdd-red-green-refactor/`](.agents/skills/tdd-red-green-refactor/).

## PRD

Продуктовые требования фич: [docs/prd/](docs/prd/). Пишется только по явному запросу скиллом [`.agents/skills/prd/`](.agents/skills/prd/) (интервью, без выдуманных требований).

## Research

Открытые вопросы PRD → отчет в [docs/research/](docs/research/), прототип при необходимости в `docs/tmp/research/`, принятые решения в [docs/decisions/](docs/decisions/). Только по явному запросу скиллом [`.agents/skills/research/`](.agents/skills/research/) (проверка источников, без догадок).

## Feature plan

План реализации фичи по фазам из PRD, ADR и кода: [docs/plans/](docs/plans/) (под git). Только по **явному** запросу скиллом [`.agents/skills/feature-plan/`](.agents/skills/feature-plan/). Не путать с режимом Plan Cursor и операционными планами в `docs/tmp/plans/`.

## Issues

Одна фаза плана → задачи в GitHub Issues. Только по **явному** запросу скиллом [`.agents/skills/issues/`](.agents/skills/issues/). Можно вызвать отдельно по готовому плану; чаще идет после PRD → research → feature-plan. Цепочка этапов: [docs/guides/feature-delivery.md](docs/guides/feature-delivery.md).

## Implement

Одна GitHub Issue → готовый PR. Только по **явному** запросу скиллом [`.agents/skills/implement/`](.agents/skills/implement/) или промптом Ralph. Нужен номер задачи. Реализация - по TDD, без ожидания подтверждения списка файлов. PR - только после зеленой автопроверки. Цепочка этапов: [docs/guides/feature-delivery.md](docs/guides/feature-delivery.md).

## Ralph Loop

Автономный цикл по открытым задачам фазы: `make ralph PHASE=N` или `node tools/ralph/ralph.ts --phase N`. Конфиг и Makefile перед следующей фазой не правят: метка и ветка собираются как `phase-N`. Скрипт ведет git и GitHub, агент меняет файлы. После зеленых проверок цикл гоняет отдельное read-only ревью и только потом коммитит. Запуск цикла уже разрешает правки текущей issue. Визуальная проверка UI цикл не блокирует. AFK: одна `ralph-failed` не стопает прогон, красный preflight стопает сразу, в конце `summary.md`. На Windows песочница Grok выключена, проверки и stash идут с хоста. Что это и как работать: [docs/ralph/README.md](docs/ralph/README.md), [docs/guides/ralph-loop.md](docs/guides/ralph-loop.md). Чем Ralph отличается от Goal: [docs/guides/ralph-and-goal.md](docs/guides/ralph-and-goal.md).

## Документация API

Перегенерация: `bash scripts/generate-api-docs.sh`. Процесс и Postman: [docs/rules/api-docs-and-postman.md](docs/rules/api-docs-and-postman.md). Spec Hub и Collection синхронизировать через Postman CLI, не через MCP. Правило: [`.cursor/rules/api-docs-postman-sync.mdc`](.cursor/rules/api-docs-postman-sync.mdc).

## Проверка фронтенда

После правок UI при ручной сдаче - чеклист в [`web/AGENTS.md`](web/AGENTS.md). Детали: [docs/rules/frontend-verification.md](docs/rules/frontend-verification.md). E2e: [`web/e2e/`](web/e2e/). В Ralph Loop headed-проверка не обязательна.

## Playwright CLI

Проверка UI из терминала/чата. Если пользователь должен видеть окно - всегда `--headed`:

```bash
playwright-cli open http://localhost:3000 --headed --browser=chrome
```

Гайд: [docs/guides/playwright-cli.md](docs/guides/playwright-cli.md). Правило: [`.cursor/rules/playwright-cli.mdc`](.cursor/rules/playwright-cli.mdc).

## UI/UX Pro Max

При дизайне, ревью или правках UI - skill `.agents/skills/ui-ux-pro-max/` (`search.py`, нужен Python 3 на хосте). Гайд: [docs/guides/ui-ux-pro-max.md](docs/guides/ui-ux-pro-max.md). После правок UI - шаг 2 в [`web/AGENTS.md`](web/AGENTS.md).

## Правила проекта

Оглавление: [docs/rules/README.md](docs/rules/README.md). Структура `docs/` - по skill `project-docs`.

## Модули

- API: `linkbook/api` в `backend/api`
- Worker: `linkbook/worker` в `backend/worker`
- Workspace: корневой `go.work`
