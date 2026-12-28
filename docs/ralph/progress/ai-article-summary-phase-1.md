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
