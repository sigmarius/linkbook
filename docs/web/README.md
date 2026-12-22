# Frontend (web)

Next.js App Router + TypeScript + Tailwind. Структура кода - Feature-Sliced Design (FSD) v2.1.

## Слои

| Путь | Назначение |
|------|------------|
| `web/app/` | Только роутинг Next: thin re-export страниц и layout |
| `web/src/_app/` | FSD app: layout, глобальные стили |
| `web/src/_pages/` | FSD pages: экраны (`home`, `register`, ...) |
| `web/src/shared/` | Инфраструктура без бизнес-логики: `api`, `auth`, `ui`, `lib` |

Слои `features/` и `entities/` появляются только когда код реально переиспользуется между страницами.

Импорты идут через алиас `@/*` → `web/src/*` (например `@/_pages/register`, `@/shared/api`).

## API с фронта

Браузер ходит на same-origin `/api/...`. Next проксирует запросы на Go API через rewrite в `next.config.ts` (в Go CORS не настроен).

| Переменная | Где | Зачем |
|------------|-----|--------|
| `API_URL` | сервер Next | destination rewrite (`http://api:8080` в Compose, `http://localhost:8080` локально) |
| `NEXT_PUBLIC_API_URL` | браузер | внешние ссылки на health/docs, не для форм auth |

В Compose у `web` включен `WATCHPACK_POLLING=true`: Next в Docker Desktop на Windows опрашивает исходники раз в секунду, потому что bind mount часто не присылает события изменения файлов. Turbopack сам эту переменную не читает, интервал задан в `next.config.ts`.

`API_URL` и rewrite в `next.config.ts` читаются при старте Next. После изменения `API_URL`, rewrite или структуры `app/` пересоздай контейнер web, иначе можно поймать старый бандл:

```bash
docker compose up -d web --force-recreate
```

После успешного входа API ставит HttpOnly cookie `linkbook_session`. `shared/auth` не хранит секрет: шапка берет email из `GET /api/users/me`. `apiFetch` ходит same-origin без Bearer, cookie уходит сама. Старый ключ `linkbook.session` из `localStorage` удаляется. Вошедший на главной, списке и чтении видит "Выйти": `POST /api/users/logout` закрывает сессию этого браузерного профиля, человек попадает на гостевую главную без сообщения "Вы вышли". Другие вкладки того же профиля становятся гостями через событие `storage`. Если закрытый экран, сохранение, удаление или polling получают 401, браузер сбрасывает in-memory пользователя: `session_expired` ведет на `/login` с текстом "Сессия истекла, войди снова", `unauthorized` - на `/login` без этого текста. На главной любой 401 `/me` оставляет гостевой вид без редиректа.

## Страницы

- `/` - главная
- `/register` - регистрация (`POST /api/users/register`)
- `/login` - вход (`POST /api/users/login`), cookie сессии, редирект на `/links`. После `session_expired` на закрытом экране показывает "Сессия истекла, войди снова"
- `/links` - список ссылок текущего пользователя (`GET /api/links`, `POST /api/links`). Без действующей сессии редирект на `/login`: гость без текста про истечение, мертвая сессия - с текстом "Сессия истекла, войди снова". После явного выхода гость тоже попадает на `/login` без этого текста. Карточка в любом статусе открывает `/links/[id]`
- `/links/[id]` - экран карточки (`GET /api/links/{id}`). Без действующей сессии редирект на `/login` по тому же правилу кодов. При `ready` показывает заголовок, очищенный HTML и изображения; относительные ссылки статьи открываются на исходном сайте. При `processing` показывает статус и URL и повторно запрашивает карточку, пока статус не станет `ready` или `error`. При `error` показывает пояснение без HTML. С экрана можно вернуться к списку

## UI/UX

Для дизайна и ревью интерфейса - скилл UI/UX Pro Max. Гайд: [../guides/ui-ux-pro-max.md](../guides/ui-ux-pro-max.md).

После правок UI - чеклист в [`web/AGENTS.md`](../../web/AGENTS.md) и [../rules/frontend-verification.md](../rules/frontend-verification.md). E2e: [`web/e2e/`](../../web/e2e/) (`npm run test:e2e` из `web/`).
