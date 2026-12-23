# Проверка фронтенда после изменений

Обязательный порядок после правок UI (страницы, компоненты, стили, клиентские сценарии) при ручной сдаче. Краткая шпаргалка: [`web/AGENTS.md`](../../web/AGENTS.md) (указатель на frontend в корневом [AGENTS.md](../../AGENTS.md)).

В Ralph Loop шаги 1, 2 и 4 не блокируют закрытие задачи: цикл не открывает headed-браузер и не ждет человека. Агент добавляет или обновляет e2e в `web/e2e/`. Подробности: [guides/ralph-loop.md](../guides/ralph-loop.md).

## 1. Верстка на нескольких разрешениях

Минимум viewport: 375, 768, 1440. Через Playwright CLI (`resize`) и headed Chrome проверить затронутые страницы: переполнение, обрезанный текст, сломанные отступы, недоступные кнопки. Скриншоты проверки, если их сохраняешь, клади в `docs/tmp/pr-screenshots/`.

Гайд CLI: [../guides/playwright-cli.md](../guides/playwright-cli.md).

## 2. UX (UI/UX Pro Max)

Прогнать skill `.agents/skills/ui-ux-pro-max/` по измененному UI: иерархия, состояния ошибок, фокус, a11y, согласованность с гайдом.

Гайд: [../guides/ui-ux-pro-max.md](../guides/ui-ux-pro-max.md).

## 3. Playwright e2e

Тесты лежат в [`web/e2e/`](../../web/e2e/) (отдельно от unit в `web/src`). Написать или обновить сценарии под измененный функционал и прогнать при поднятом стеке (`http://localhost:3000`).

```bash
cd web
npm run test:e2e
```

## 4. Видео нового сценария

Для нового пользовательского сценария (например регистрация) дополнительно записать видео прогона e2e и сохранить в `docs/tmp/playwright-videos/` (папка вне git через `docs/tmp/`).

Обычные прогоны: `video: retain-on-failure` в конфиге. Демо-запись: `PLAYWRIGHT_VIDEO=on npm run test:e2e`.
