# E2E (Playwright)

Сценарии UI Linkbook. Запускать при поднятом стеке (`docker compose up`): frontend `http://localhost:3000`, API `http://localhost:8080`. Сценарий истекшей сессии закрывает `sessions.expires_at` через `docker compose exec` в сервис `db`.

Зависимости ставятся вместе с `web` (`npm install` в `web/`).

## Установка браузеров

```bash
cd web
npx playwright install chrome
npx playwright install ffmpeg
```

## Прогон

```bash
cd web
npm run test:e2e
```

Демо-видео всех тестов (копию потом положи в `docs/tmp/playwright-videos/`):

```bash
PLAYWRIGHT_VIDEO=on npm run test:e2e
```

Артефакты: `e2e/test-results/`, `e2e/playwright-report/` (вне git).
