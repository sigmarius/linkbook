---
title: "Обработка ссылки после сохранения"
slug: "link-processing-after-save"
status: accepted
prd: docs/prd/link-processing-after-save.md
decisions:
  - docs/decisions/0001-article-content-extraction.md
  - docs/decisions/0002-link-processing-worker-queue.md
  - docs/decisions/0003-link-status-ui-updates.md
  - docs/decisions/0004-link-processing-deadline.md
  - docs/decisions/0005-extraction-quality-bar.md
created: 2026-12-18
updated: 2026-12-18
---

# Обработка ссылки после сохранения: план реализации

## Цель

Закрыть продуктовую ценность read-later из [PRD](../prd/link-processing-after-save.md): вошедший пользователь сохраняет URL, видит карточку в своем списке, в фоне получает заголовок и читает очищенный текст статьи (или статус ошибки), может удалить карточку. Без AI, категорий, retry, "прочитано" и правок текста.

## Архитектура

- **API** (`backend/api`): JWT Bearer middleware (сейчас есть только `IssueAccessToken` в `backend/api/internal/auth/jwt.go`); пакет модели/репозитория ссылок; хендлеры create/list/get/delete в `backend/api/internal/httpapi`; при create - `backend/api/internal/urlnormalize`, уникальность владельца+URL, статус `processing` и `processing_deadline_at` в одной транзакции с INSERT.
- **Worker** (`backend/worker`): вместо idle ticker в `backend/worker/cmd/worker/main.go` - подключение к Postgres, claim `FOR UPDATE SKIP LOCKED`, HTTP fetch + `go-domdistiller`, проверка порога качества, запись `ready`/`error`; периодический reaper по истекшему deadline; timeout ~2 мин на обработку с финализацией статуса не на отмененном ctx.
- **Web** (`web`): страница списка со статусами и полем URL (empty-state), HTTP polling 2–3 с пока есть `processing` через существующий `web/src/shared/api/client.ts` (`apiFetch`); экран чтения HTML; удаление и возврат к списку из чтения.
- **Связь**: API пишет строку `links` → worker claim'ит и обновляет → UI узнает через polling GET списка/карточки. Общий брокер не вводим (ADR 0002).

```mermaid
flowchart LR
  Web -->|Bearer| API
  API -->|INSERT processing| Links[(links)]
  Worker -->|SKIP_LOCKED| Links
  Worker -->|fetch_extract| Page[HTML]
  Web -->|poll| API
```

## Данные

Уже есть: `users` через GORM AutoMigrate в `backend/api/cmd/api/main.go`; отдельных SQL-миграций и таблицы links нет.

Добавляем таблицу **links** (одна таблица очереди и карточки; отдельная jobs не нужна в v1, ADR 0002 допускает claim по links):

- владелец (`user_id` → users), исходный и нормализованный URL;
- статус: `processing` | `ready` | `error`;
- `processing_deadline_at` (~ now + 2 мин при создании);
- поля результата: заголовок, очищенный HTML (и при необходимости домен/абсолютные URL картинок внутри HTML);
- уникальность `(user_id, normalized_url)`;
- timestamps.

Миграция: AutoMigrate модели вместе с users (как сейчас принято в API). Worker использует ту же схему Postgres (`DATABASE_URL` уже в compose).

Сознательно не трогаем: Redis, River, отдельную таблицу River/Asynq jobs, метаданные автора/даты публикации.

## Контракт API

Все ниже - только для аутентифицированного владельца (Bearer). Чужие id - 404/запрет без утечки.

| Метод | Путь | Суть |
|-------|------|------|
| POST | `/api/links` | Тело: URL. Нормализация; невалидный → ошибка валидации, карточки нет; дубликат → сообщение "уже сохранена", существующая карточка, без нового INSERT; успех → карточка `processing`. |
| GET | `/api/links` | Список своих карточек: id, url, статус, заголовок (если есть), домен при наличии, deadline/времена по необходимости для UI. |
| GET | `/api/links/{id}` | Карточка для чтения: при `ready` - заголовок + HTML; при `processing`/`error` - без чистого текста или с пояснением. |
| DELETE | `/api/links/{id}` | Удаление своей карточки в любом статусе. |

Обновить swag + `scripts/generate-api-docs.sh` + Postman Spec/Collection по правилам репо, когда появятся эндпоинты.

Существующие: `/health`, `/api/users/register`, `/api/users/login` - без смены контракта, кроме появления защищенных роутов.

## Фазы

### Фаза 1. Сохранить, обработать, увидеть в списке

- **Срез:** auth middleware; модель/AutoMigrate `links`; POST create + GET list (невалидный URL, дубликат); worker: DB, SKIP LOCKED, fetch, go-domdistiller, порог качества (ADR 0005) + golden HTML-фикстуры в тестах; `processing_deadline_at`, timeout воркера, reaper; web: страница списка после входа, empty-state + поле URL, карточки со статусами, polling пока есть `processing`.
- **Работает после:** вошедший пользователь сохраняет валидный URL → карточка "Обрабатываем..." → заголовок или ошибка; невалидный URL без карточки; повтор нормализованного URL без дубликата; зависшая обработка уходит в ошибку по ~2 мин; пустой список - empty-state.
- **На потом:** экран чтения полного HTML; удаление.
- **Проверка:** руками/браузер на localhost:3000 - сохранить статью (например публичный блог/wiki), дождаться polling; сохранить тот же URL снова; битый URL; убедиться, что после ~2 мин без успеха статус ошибки. Юнит/интеграция: normalize+create, claim worker на фикстуре HTML, reaper по истекшему deadline.

### Фаза 2. Чтение статьи

- **Срез:** GET `/api/links/{id}` с HTML при `ready`; страница чтения с базовым форматированием и изображениями; при `error`/`processing` - без контента или пояснение (как в PRD).
- **Работает после:** из списка открывается чтение готовой карточки с очищенным текстом и картинками.
- **На потом:** удаление.
- **Проверка:** открыть `ready`-карточку - читаемый HTML и картинки; открыть `error` - чистый текст недоступен/пояснение.

### Фаза 3. Удаление

- **Срез:** DELETE `/api/links/{id}`; кнопка/действие в UI списка; из открытого чтения этой статьи - возврат к списку; без корзины и confirm (PRD).
- **Работает после:** критерии готовности PRD 1–6 закрыты для итерации.
- **На потом:** "прочитано", retry, ручное редактирование, AI, поиск, категории, MCP, расширение - вне этой фичи.
- **Проверка:** удалить карточку в каждом статусе; из reader удалить → список без карточки.

## Риски

- SPA/bot-wall/paywall: ожидаемый `error` без headless (ADR 0001, 0005) - не раздувать scope.
- At-least-once claim: нужна идемпотентная запись terminal-статуса при падении worker после extract (ADR 0002).
- Финализация на истекшем ctx: писать `ready`/`error` через свежий короткий ctx (ADR 0004), иначе залипание в `processing`.
- Общий код модели api/worker: сейчас модули разделены (`go.work`); риск рассинхрона схемы - заложить общий пакет или единый контракт таблицы при реализации, не меняя ADR.
- Качество извлечения на живых сайтах плавает; опора на порог + фикстуры, не на live-CI к внешним URL.
