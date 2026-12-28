# Ralph progress

Журнал фазы 1 фичи `ai-article-summary`.

Агент дописывает сюда после каждой задачи: что сделал, что узнал, что важно следующей итерации.

## Issue 66. На чтении новой статьи видно саммари

### Что сделал

- Добавил на `links` поля `summary_status`, `summary_text`, `summary_error_code`, `summary_claimed_at`. Default статуса `none`.
- `GET /api/links` и `GET /api/links/{id}` всегда отдают `summary_status`, текст только при `ready`, код ошибки только при `error`. Список по-прежнему без `content_html`.
- Worker после успешного extract ставит саммари в `pending`. Цикл сначала claim'ит извлечение, pending-саммари берет только если извлекать нечего. Старые `ready` со статусом `none` не claim'ятся.
- Генерация в worker: HTML из БД, `TextFromHTML`, lingua-go, лимит 24000 рун, узкий Chat Completions. Нет `SUMMARY_*` - ошибка без HTTP. Пустой ответ модели - `summary_failed`. Пишется машинный код, не фраза провайдера.
- Экран чтения показывает блок после заголовка и перед текстом. Polling продолжается, пока саммари `pending`.
- `.env.example`, compose worker, README и OpenAPI получили три переменные и оговорку про внешние квоты. `make check` зеленый. Postman sync делает скрипт Ralph.

### Что узнал

- Issue 66 уже плана фазы 1: timeout/deadline/reaper саммари, очистка саммари при retry и автогенерация после "Попробовать снова" вынесены из этой задачи.
- Статусы саммари в API: `none` | `pending` | `ready` | `error`. Коды ошибок: `summary_not_configured`, `summary_invalid_key`, `summary_quota`, `summary_failed`.
- Ключ модели читает только worker. API и web переменные `SUMMARY_*` не получают.
- lingua-go v1.4.0: `Language.String()` возвращает английское имя вроде `Russian`.

### Что важно следующей итерации

- Зависшее `pending` само не истекает: timeout, deadline и reaper саммари еще не сделаны. Claim пишет `summary_claimed_at`, отдельного deadline саммари нет.
- Retry извлечения поля саммари не чистит. После успешного retry `Finalize` снова ставит `pending`, если extract завершился `ready`.
- Список пока не показывает саммари и не poll'ит pending-саммари. Кнопки "Сгенерировать саммари" нет.
- MCP `get_link` и `list_links` поля саммари не отдают.
- Если worker упал после claim саммари, карточка останется `pending` с заполненным `summary_claimed_at`, пока не появится reaper.
- Для живой генерации в локальном `.env` нужны непустые `SUMMARY_API_BASE_URL`, `SUMMARY_API_KEY`, `SUMMARY_MODEL`. Пустые значения дают на чтении "Генерация саммари не настроена."

## Issue 66. Повтор внешней проверки

### Что было не так

`make test` упал на `TestPrepareTextTruncatesHeadAndDetectsRussian`: `language = "Bulgarian", want Russian`. Тест собирал длинный текст повтором одной буквы `я`. Для lingua-go это не русский абзац, детектор честно выбрал Bulgarian. Продакшен-код и ADR 0023 тут ни при чем.

### Что исправил

В тесте длинный фрагмент теперь собирается из русского абзаца. Проверки обрезки до 24000 рун, головы текста и языка `Russian` остались. `docker compose run --rm --no-deps worker go test ./internal/summary` зеленый, `make check` зеленый.

## Issue 67. Зависшее саммари уходит в ошибку примерно через 2 минуты

### Что сделал

- Добавил `summary_deadline_at` отдельно от `processing_deadline_at`. После успешного extract pending получает свой срок около 2 минут.
- Worker claim не берет просроченное pending. Timeout генерации пишет `summary_failed` на свежем контексте. Поздняя ready-запись после deadline или reaper не проходит.
- Reaper саммари и expire на GET/list API переводят только `summary_status` в `error`. Статья остается `ready`, HTML на месте.
- Polling чтения уже останавливается на `summary_status=error`. Добавил e2e: pending, затем ошибка timeout, статья читается, повторных GET больше нет.
- Обновил swag, `docs/api` и README. `make check` зеленый. Store-тесты worker с Postgres прошли. `make test` API, Playwright и браузер в этом прогоне не запускались.

### Что узнал

- Для саммари нужен тот же двойной контур, что у извлечения: deadline на карточке, timeout worker, reaper и expire на чтении API. Иначе UI после F5 снова увидит вечное "готовится", если worker умер.
- Запись ready после истекшего `summary_deadline_at` надо отвергать, даже если reaper еще не успел. Error-запись timeout после deadline можно принять, пока статус еще pending.
- Pending без deadline (карточки issue 66) claim'ится и получает срок на claim; reaper для NULL смотрит `summary_claimed_at` или `updated_at`.

### Что важно следующей итерации

- Retry извлечения поля саммари и `summary_deadline_at` пока не чистит. Это вне issue 67.
- Ручной POST summary в фазе 2 должен ставить новый `summary_deadline_at`, иначе кнопка сразу упрется в старый срок или в отсутствие срока.
- Список пока не poll'ит pending-саммари. После timeout hover может застыть, пока фаза 2 не продлит polling списка.
- MCP поля саммари не отдает.
- Для живой проверки timeout без ключа можно оставить pending и подождать expire на GET: статья читается, на чтении "Не удалось сгенерировать саммари. Попробуй позже."

## Issue 68. После повторной обработки саммари считается снова

### Что сделал

- `POST /api/links/{id}/retry` вместе с заголовком, HTML и доменом очищает `summary_status` в `none`, текст, код ошибки, `summary_claimed_at` и `summary_deadline_at`. Контракт retry не менялся: снова только своя карточка в `error`.
- После нового успешного extract worker по-прежнему ставит `pending` и новый deadline саммари. Поздняя запись старой попытки не проходит: во время повторного `processing` статус уже не `ready`, после нового extract не совпадает deadline.
- На чтении retry по-прежнему сбрасывает локальную карточку без старого HTML и саммари. После нового `ready` polling продолжается, пока саммари `pending`. Добавил e2e: ошибка извлечения, "Попробовать снова", снова "Саммари готовится...", затем абзац.
- Обновил swag retry, `docs/api` и README. `make check` зеленый. `make test`, Playwright и браузер в этом прогоне не запускались. Postman sync делает скрипт Ralph.

### Что узнал

- Retry извлечения доступен только из `error`, поэтому в обычном сценарии саммари на error-карточке чаще `none`. Очистку все равно нужно делать явно: иначе leftover `ready`/`pending` мог бы пережить повтор и показаться к новому тексту.
- Защита поздней записи саммари уже смотрит `ready` + `pending` + deadline. После retry этого достаточно, если retry обнуляет claim и deadline, а новый extract ставит новый срок.
- Экран чтения показывает блок саммари только при `status=ready`. Пока карточка снова `processing`, старый абзац не виден даже если поля еще не успели обновиться на клиенте. Источник правды после retry - очищенная строка в БД.

### Что важно следующей итерации

- Фаза 1 по плану закрыта этой задачей: автосаммари на чтении, timeout и retry. Дальше фаза 2: список, hover, узкий экран, кнопка "Сгенерировать саммари".
- Ручной POST summary должен ставить новый `summary_deadline_at`. После ошибки генерации retry извлечения не нужен: кнопка фазы 2 запускает саммари на уже `ready` карточке.
- Список пока не poll'ит pending-саммари. MCP поля саммари не отдает.
- Гость retry получает 401, чужая карточка - 404. Повтор на `ready` по-прежнему 409 `retry_not_allowed`.
- Для живой проверки: довести карточку до ошибки извлечения, нажать "Попробовать снова", дождаться `ready` и снова увидеть "Саммари готовится...", затем абзац или ошибку генерации.
