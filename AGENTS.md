# Agent notes (Linkbook)

Краткая шпаргалка для агента. Правила, которые действуют всегда, лежат здесь. Перед работой в `backend/` прочитай [backend/AGENTS.md](backend/AGENTS.md). Перед работой в `web/` прочитай [web/AGENTS.md](web/AGENTS.md). Детали и соглашения - в [docs/rules/](docs/rules/).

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

TDD (Red-Green и безопасный Refactor): skill [`.agents/skills/tdd-red-green-refactor/`](.agents/skills/tdd-red-green-refactor/). Команды backend: [backend/AGENTS.md](backend/AGENTS.md). Правила и worker: [docs/rules/testing.md](docs/rules/testing.md).

## Беклог

Задачи и идеи на потом со статусами: [docs/backlog.md](docs/backlog.md). Ведется глобальным скиллом `backlog`: записать, показать, сверить после мержа PR. В `docs/tmp/notes/` беклог не писать. Запись в беклоге - не разрешение на реализацию. Перед запуском Ralph правку беклога нужно закоммитить: цикл не стартует с незакоммиченными файлами.

## PRD

Продуктовые требования фич: [docs/prd/](docs/prd/). Пишется только по явному запросу скиллом [`.agents/skills/prd/`](.agents/skills/prd/) (интервью, без выдуманных требований).

## Research

Открытые вопросы PRD → отчет в [docs/research/](docs/research/), прототип при необходимости в `docs/tmp/research/`, принятые решения в [docs/decisions/](docs/decisions/). Только по явному запросу скиллом [`.agents/skills/research/`](.agents/skills/research/) (проверка источников, без догадок).

## Feature plan

План реализации фичи по фазам из PRD, ADR и кода: [docs/plans/](docs/plans/) (под git). Только по **явному** запросу скиллом [`.agents/skills/feature-plan/`](.agents/skills/feature-plan/). Не путать с режимом Plan Cursor и операционными планами в `docs/tmp/plans/`.

## Issues

Одна фаза плана → задачи в GitHub Issues. Только по **явному** запросу скиллом [`.agents/skills/issues/`](.agents/skills/issues/). Можно вызвать отдельно по готовому плану; чаще идет после PRD → research → feature-plan. Цепочка этапов: [docs/guides/feature-delivery.md](docs/guides/feature-delivery.md).

## Implement

Одна GitHub Issue → готовый PR. Только по **явному** запросу скиллом [`.agents/skills/implement/`](.agents/skills/implement/) или промптом Ralph. Нужен номер задачи. Реализация - по TDD, без ожидания подтверждения списка файлов. PR - только после зеленой автопроверки. После проверки скилл пишет комментарий сдачи и закрывает issue, если все критерии готовности отмечены. В Ralph скрипт закрывает issue после успешного ship, даже если отметил не все критерии; агент цикла issue не закрывает. Цепочка этапов: [docs/guides/feature-delivery.md](docs/guides/feature-delivery.md).

## Ralph Loop

Автономный цикл по открытым задачам фазы: `make ralph FEATURE=<slug> PHASE=N` или `node tools/ralph/ralph.ts --feature <slug> --phase N`. Конфиг и Makefile перед следующей фазой не правят: метка и ветка собираются как `<slug>-phase-N`. Скрипт ведет git и GitHub, агент меняет файлы. После зеленых проверок цикл гоняет отдельное read-only ревью и только потом коммитит. Запуск цикла уже разрешает правки текущей issue. Визуальная проверка UI цикл не блокирует. AFK: одна `ralph-failed` не стопает прогон, красный preflight стопает сразу, в конце `summary.md`. На Windows песочница Grok выключена, проверки и stash идут с хоста. После PR фазы цикл заканчивается: до мержа в `main` нужно ревью всего PR фазы по [docs/rules/pr-review.md](docs/rules/pr-review.md). Что это и как работать: [docs/ralph/README.md](docs/ralph/README.md), [docs/guides/ralph-loop.md](docs/guides/ralph-loop.md). Чем Ralph отличается от Goal: [docs/guides/ralph-and-goal.md](docs/guides/ralph-and-goal.md).

## Backend

Тесты Go, документация API и модули `api`/`worker`: [backend/AGENTS.md](backend/AGENTS.md). Перед работой в `backend/` прочитай этот файл.

## Frontend

Проверка UI, Playwright CLI, UX и e2e: [web/AGENTS.md](web/AGENTS.md). Перед работой в `web/` прочитай этот файл. В Ralph Loop headed-проверка не обязательна.

## Дизайн-система

Визуальный язык, правила цвета, типа, отступов и состояний: [DESIGN.md](DESIGN.md). Значения токенов - CSS-переменные в [`web/src/_app/styles/globals.css`](web/src/_app/styles/globals.css). Страницы и компоненты подключаем к системе отдельно: новый UI берет семантические токены, сырой hex и базовую палитру в компонентах не использует.

## PR и ревью

Просьба сделать PR по умолчанию запускает цикл: открыть PR, сразу ревью, замечания в PR и в чат, спросить что исправлять. Без ответа замечания не чинить. После правок написать, что поправлено, и ждать ок; после ок запушить в тот же PR и отметить в PR, что исправлено по ревью. После мержа удалить связанные ветки фичи. Ревью пропускать только при явной просьбе "без ревью". Канон: [docs/rules/pr-review.md](docs/rules/pr-review.md).

## Временные файлы

Рабочие файлы агента - только в папке процесса внутри `docs/tmp/`, не в корне этой папки. Куда класть черновики issues, тела PR, скриншоты и ревью: [docs/rules/tmp-files.md](docs/rules/tmp-files.md).

## Правила проекта

Оглавление: [docs/rules/README.md](docs/rules/README.md). Структура `docs/` - по skill `project-docs`.
