# Правила и соглашения Linkbook

Соглашения проекта для людей и агентов. Правила, которые действуют всегда, - в корневом [AGENTS.md](../../AGENTS.md), backend - в [backend/AGENTS.md](../../backend/AGENTS.md), frontend - в [web/AGENTS.md](../../web/AGENTS.md); детали и процессы - здесь.

Always-on правила Cursor (только этот репо):

- [`.cursor/rules/api-docs-postman-sync.mdc`](../../.cursor/rules/api-docs-postman-sync.mdc) - после изменений HTTP API обновлять swag/docs и Postman
- [`.cursor/rules/playwright-cli.mdc`](../../.cursor/rules/playwright-cli.mdc) - открывать Playwright CLI в headed-режиме, когда пользователь должен видеть браузер
- [`.cursor/rules/tmp-files.mdc`](../../.cursor/rules/tmp-files.mdc) - временные файлы агента класть только в папку процесса внутри `docs/tmp/`

| Документ | О чем |
|----------|-------|
| [go-and-docker.md](go-and-docker.md) | Toolchain Go, Compose vs `docker run`, MSYS |
| [testing.md](testing.md) | Unit и интеграционные тесты api/worker |
| [frontend-verification.md](frontend-verification.md) | После правок UI: верстка, UX Pro Max, e2e в `web/e2e/`, видео сценария |
| [api-docs-and-postman.md](api-docs-and-postman.md) | swaggo/ReDoc и синхронизация со Spec Hub / Collection в Postman |
| [pr-review.md](pr-review.md) | Когда пользователь просит PR: ревью, правки, комментарии и уборка веток |
| [tmp-files.md](tmp-files.md) | Куда класть временные файлы в `docs/tmp/`: только папка процесса |
| [../guides/playwright-cli.md](../guides/playwright-cli.md) | Playwright CLI: установка и использование в проекте |
