# Agent notes (web)

Шпаргалка по фронтенду Linkbook. Корневой [AGENTS.md](../AGENTS.md) - правила, которые действуют всегда, и запуск стека. Детали проверки UI: [docs/rules/frontend-verification.md](../docs/rules/frontend-verification.md). Визуальный язык и правила токенов: [DESIGN.md](../DESIGN.md). Значения - в [`src/_app/styles/globals.css`](src/_app/styles/globals.css).

## Проверка фронтенда

После изменений UI (страницы, компоненты, стили, клиентские сценарии) в ручной сдаче - в этом порядке:

1. Визуально на нескольких разрешениях (минимум 375, 768, 1440): Playwright CLI `resize` + headed Chrome, затронутые страницы - нет ли поломок верстки. Скриншоты проверки - в `docs/tmp/pr-screenshots/`.
2. UX через skill UI/UX Pro Max (`.agents/skills/ui-ux-pro-max/`).
3. Написать или обновить Playwright e2e в [`e2e/`](e2e/) под измененный функционал и прогнать перед сдачей (`npm run test:e2e` из `web/`).
4. Для нового пользовательского сценария - дополнительно записать видео прогона тестов и сохранить в `docs/tmp/playwright-videos/` (вне git).

В Ralph Loop headed-проверка, UX Pro Max и видео не обязательны и не блокируют сдачу. Агент пишет или обновляет e2e; визуальную приемку цикл не требует. См. [docs/guides/ralph-loop.md](../docs/guides/ralph-loop.md).

Детали: [docs/rules/frontend-verification.md](../docs/rules/frontend-verification.md).

## Playwright CLI

Проверка UI из терминала/чата. Если пользователь должен видеть окно - всегда `--headed`:

```bash
playwright-cli open http://localhost:3000 --headed --browser=chrome
```

Гайд: [docs/guides/playwright-cli.md](../docs/guides/playwright-cli.md). Правило: [`.cursor/rules/playwright-cli.mdc`](../.cursor/rules/playwright-cli.mdc).

## UI/UX Pro Max

При дизайне, ревью или правках UI - skill `.agents/skills/ui-ux-pro-max/` (`search.py`, нужен Python 3 на хосте). Гайд: [docs/guides/ui-ux-pro-max.md](../docs/guides/ui-ux-pro-max.md). После правок UI - шаг 2 в чеклисте выше.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
