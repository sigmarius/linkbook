# HTTP API

Источник правды - OpenAPI/Swagger-спека, сгенерированная **swaggo** из аннотаций в Go:

| Файл | Назначение |
|------|------------|
| [swagger.yaml](swagger.yaml) | Спека (OpenAPI 3.1) |
| [swagger.json](swagger.json) | Та же спека в JSON |
| [index.html](index.html) | HTML-документация ReDoc (коммитится в репо) |

Базовый URL локально: `http://localhost:8080`.

ReDoc в браузере (когда поднят `docker compose up`): [http://localhost:8080/docs/](http://localhost:8080/docs/). MCP в этой спеке не описан: проверка и подключение клиента лежат в [docs/guides/linkbook-mcp.md](../guides/linkbook-mcp.md).

Исходники спеки также лежат в этой папке. Кратко:

| Метод | Путь | Описание |
|-------|------|----------|
| `GET` | `/health` | Живость API и доступность БД |
| `POST` | `/api/users/register` | Регистрация (без сессии/токена) |
| `POST` | `/api/users/login` | Вход: cookie `linkbook_session` и `access_token` той же серверной сессии на 30 дней |
| `GET` | `/api/users/me` | Текущий пользователь (`id`, `email`) по cookie или Bearer |
| `POST` | `/api/users/logout` | Выход: удаляет текущую сессию и очищает cookie; другие сессии пользователя живут |
| `POST` | `/api/users/password` | Смена пароля: проверяет текущий, пишет новый хэш и закрывает все сессии пользователя |
| `GET` | `/api/mcp-tokens` | Активные MCP-токены текущего пользователя без секрета: `id`, `prefix`, даты создания и окончания, `last_used_at` (cookie или Bearer сессии) |
| `POST` | `/api/mcp-tokens` | Создать личный MCP-токен. Ответ 201 один раз содержит полный `token` вида `lb_...`. Срок 90 дней. CSRF для cookie |
| `DELETE` | `/api/mcp-tokens/{id}` | Отозвать свой MCP-токен. Чужой или неизвестный id - 404 `not_found`. CSRF для cookie |
| `POST` | `/api/links` | Сохранить ссылку (cookie или Bearer). Повтор того же нормализованного URL - 409 `link_already_saved` с id существующей карточки, дубликата нет |
| `GET` | `/api/links` | Страница карточек текущего пользователя: `page`, фильтр `status` (`ready` / `error` / `processing`), фильтр `unread=1` вместе со статусом "все" или `ready` (иначе 400 `invalid_unread`), `total` после фильтра. Карточка списка без HTML, с датой сохранения `created_at`, счетчиком просмотров `view_count` и признаком `read`. У готовой статьи есть `reading_minutes`. На всех статусах есть `summary_status`; `summary_text` только при `ready`, `summary_error_code` только при `error`. Зависшее `pending` саммари примерно через 2 минуты становится `error`, статус извлечения не меняется. Легкий опрос обработки: `status=processing&poll=1`, без HTML, без фильтра непрочитанных, потолок 100. Легкий опрос готовящегося саммари: `summary_status=pending&poll=1`, без HTML, без UI-фильтра `status` и `unread`, тот же потолок 100. Обычный фильтр `processing` без `poll` остается страницей из 10 (cookie или Bearer) |
| `GET` | `/api/links/{id}` | Карточка для чтения: при `ready` заголовок, очищенный HTML и `reading_minutes`; на всех статусах дата сохранения `created_at`, счетчик просмотров `view_count`, признак `read` и `summary_status`. `summary_text` только при готовом саммари, `summary_error_code` только при ошибке генерации. Зависшее `pending` саммари примерно через 2 минуты становится `error`, статья остается `ready`. Этот GET счетчик, пометку и генерацию не пишет (cookie или Bearer) |
| `POST` | `/api/links/{id}/view` | Один заход владельца на экран чтения увеличивает `view_count` на 1 (cookie или Bearer, CSRF для cookie). Повторный заход снова +1. Чужая карточка - 404 `not_found` |
| `POST` | `/api/links/{id}/read` | Ставит или снимает пометку "прочитано" на своей карточке (cookie или Bearer, CSRF для cookie). Тело: `read` true или false. Пустой момент прочтения значит `read` false. Чужая карточка - 404 `not_found` |
| `POST` | `/api/links/{id}/retry` | Снова ставит свою error-карточку в `processing` (cookie или Bearer, CSRF для cookie). Вместе с заголовком и HTML очищает текст, код и статус саммари. После нового успешного извлечения саммари снова считается автоматически. Повтор на уже `processing` после успешного retry не сдвигает deadline. Чужая карточка - 404 `not_found` |
| `POST` | `/api/links/{id}/summary` | Ручной запуск саммари своей `ready`-карточки без готового саммари (cookie или Bearer, CSRF для cookie). Ставит `pending` и новый deadline саммари, модель не вызывает. Повтор на уже `pending` возвращает текущую карточку. Готовое саммари и карточка не в `ready` - 409 `summary_not_allowed`. Чужая карточка - 404 `not_found` |

Ошибки API:

```json
{
  "error": {
    "code": "invalid_email",
    "message": "email is invalid"
  }
}
```

Схема БД на старте API - GORM `AutoMigrate` (отдельных SQL-миграций пока нет).

## Перегенерация

После изменения эндпоинтов, DTO или swag-аннотаций:

```bash
# из корня репозитория
docker compose run --rm --no-deps api sh -c \
  'go install github.com/swaggo/swag/v2/cmd/swag@v2.0.0-rc6 && swag init -g main.go -d ./cmd/api,./internal/httpapi -o ./docs --outputTypes yaml,json --v3.1'

mkdir -p docs/api
cp -f backend/api/docs/swagger.yaml docs/api/swagger.yaml
cp -f backend/api/docs/swagger.json docs/api/swagger.json
rm -rf backend/api/docs

npx --yes @redocly/cli@1.25.0 lint docs/api/swagger.yaml --config docs/api/redocly.yaml
npx --yes @redocly/cli@1.25.0 build-docs docs/api/swagger.yaml -o docs/api/index.html
```

Или одной командой: `bash scripts/generate-api-docs.sh`.


`swagger.yaml`, `swagger.json` и `index.html` руками не редактируй - только через аннотации и эту перегенерацию.

Аннотации: `backend/api/cmd/api/main.go` (meta), `backend/api/internal/httpapi/*.go` (роуты и модели в `dto.go`).
