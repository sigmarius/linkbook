# Документация API и Postman

## Источник правды

1. **Код** - swag-аннотации в `backend/api` (`cmd/api/main.go`, хендлеры и DTO в `internal/httpapi`).
2. **Репозиторий** - после перегенерации: `docs/api/swagger.yaml`, `swagger.json`, `index.html` (коммитятся).
3. **Postman** - Spec Hub и Collection обновляются вручную (или агентом) из `docs/api/swagger.yaml`; сами по себе не синхронизируются с git.

Руками `swagger.yaml` / `index.html` не править - только через аннотации и `bash scripts/generate-api-docs.sh`.

## Теги = папки в Collection

Папки в Postman/ReDoc берутся из OpenAPI tags.

Язык аннотаций:

- на русском все **описания**: API (`@description`), папок (`@tag.description`) и методов (`@Description`);
- имена папок (`@tag.name`) - английский, с большой буквы (`Users`, `System`);
- имена методов (`@Summary`) и остальное (`@Param`, `@Success`, `@Failure`, `@title`) - на английском.

```go
// @tag.name        Users
// @tag.description Регистрация и управление аккаунтами пользователей
// @Summary         Register user
// @Description     Создает аккаунт по email и паролю. ...
```

После смены тегов нужна перегенерация спеки и обновление Collection (sync из Spec или generate).

## Когда обновлять

После задачи, где менялись эндпоинты, валидация, формат ответа или коды ошибок:

1. Обновить swag-аннотации рядом с хендлером / DTO / tags.
2. `bash scripts/generate-api-docs.sh` (lint + ReDoc).
3. Через Postman CLI залить `docs/api/swagger.yaml` в Spec Hub и обновить Collection.
4. Накатить post-response скрипт логина из [docs/postman/save-login-token.js](../postman/save-login-token.js) на запрос **Login user**.

Для агента это же закреплено always-on правилом [`.cursor/rules/api-docs-postman-sync.mdc`](../../.cursor/rules/api-docs-postman-sync.mdc) - синхронизацию не ждать по напоминанию пользователя.

В Ralph Loop агент обновляет swag и перегенерирует спеку. Postman CLI sync делает скрипт после зеленой проверки. Если Postman недоступен, цикл пишет это в лог и задачу не валит.

Postman MCP для этой синхронизации не использовать.

## Postman CLI

Нужен установленный `postman` в `PATH`. Проверка аккаунта:

```bash
postman whoami
```

Если CLI не залогинен:

```bash
postman login --with-api-key "$POSTMAN_API_KEY"
```

Ключ хранится в переменной окружения пользователя Windows `POSTMAN_API_KEY`, не в репозитории. Значение ключа в документацию, git, правила и чат не писать. После `postman login` CLI помнит сессию; агенту достаточно, что `postman whoami` показывает аккаунт.

Workspace Postman (Team Workspace):

- URL: https://solar-rocket-9074012.postman.co/workspace/8d856386-7322-4b25-865c-3df92b344025
- ID: `8d856386-7322-4b25-865c-3df92b344025`

Имена артефактов HTTP API: Spec и Collection - **Linkbook API**. MCP живет отдельно: коллекция **Linkbook MCP**.

| Артефакт | ID |
|----------|----|
| Spec Linkbook API | `79a88d26-d1ce-4920-953f-ffbef8f604ab` |
| Файл спеки в Spec Hub | `index.yaml` |
| Collection Linkbook API | `60905167-da19560d-60ae-43e4-9cf9-c2aa1b9d6da1` |
| Request Login user | `60905167-9ba01880-a3e5-4a53-8339-e4ac8cefed96` |
| Collection Linkbook MCP | `6b2d17ff21f903980d1dd2fe` |
| Request Linkbook MCP | `6b2d17ff24a3dc62d19bd25f` |

Если id перестали совпадать с workspace, сначала найти актуальные:

```bash
postman spec list -w 8d856386-7322-4b25-865c-3df92b344025 --json
postman collection list --workspace 8d856386-7322-4b25-865c-3df92b344025 --json
```

Обновить спеку и коллекцию из корня репозитория:

```bash
postman spec file update 79a88d26-d1ce-4920-953f-ffbef8f604ab index.yaml < docs/api/swagger.yaml
postman spec sync collection 79a88d26-d1ce-4920-953f-ffbef8f604ab --collection-id 60905167-da19560d-60ae-43e4-9cf9-c2aa1b9d6da1
```

Если sync не проходит, сгенерировать коллекцию из спеки. Папки коллекции должны совпадать с OpenAPI tags:

```bash
postman spec generate collection 79a88d26-d1ce-4920-953f-ffbef8f604ab -n "Linkbook API" -w 8d856386-7322-4b25-865c-3df92b344025 --folder-strategy Tags
```

В облаке `generate` может создать вторую коллекцию с тем же именем. Старую **Linkbook API** не удалять без отдельного подтверждения. После generate проверить `postman collection list` и при дубликате явно написать об этом.

После sync или generate накатить скрипт логина. Он сохраняет JWT в `bearerToken`, запросы Links уже подставляют эту переменную в Bearer. Скрипт в OpenAPI не хранится: канон - файл в репозитории.

```bash
postman collection request update 60905167-9ba01880-a3e5-4a53-8339-e4ac8cefed96 \
  --collection 60905167-da19560d-60ae-43e4-9cf9-c2aa1b9d6da1 \
  -w 8d856386-7322-4b25-865c-3df92b344025 \
  --scripts "test:@docs/postman/save-login-token.js"
```

Если id запроса **Login user** сменился, взять актуальный из `postman collection get 60905167-da19560d-60ae-43e4-9cf9-c2aa1b9d6da1 --json`. В CLI событие `test` - это post-response скрипт Postman.

Если CLI нет, нет логина или команда завершилась ошибкой - локальные swagger/ReDoc все равно обновить и явно написать, что Spec/Collection в Postman не обновлены и почему.

## Коллекция Linkbook MCP

Это не Spec Hub и не sync из swagger. `/mcp` в **Linkbook API** не добавлять.

Коллекция **Linkbook MCP** - multi-protocol, request типа MCP, URL `http://localhost:8080/mcp`. Ручная проверка через Postman и MCP Inspector: [docs/guides/linkbook-mcp.md](../guides/linkbook-mcp.md).

`postman collection new --workspace` создает HTTP-коллекцию. В нее MCP request не кладется: CLI отвечает, что тип не поддерживается, а `workspace push` в HTTP-коллекцию тоже отказывается. Рабочий путь:

1. Локальная v3-коллекция с `$kind: mcp-request`.
2. `postman workspace push --push-strategy default` в Team Workspace.

Локальные файлы этой коллекции в git не кладем: канон облачный, как у **Linkbook API**. После пересоздания коллекции обновить id в таблице выше.

## ReDoc локально

При поднятом Compose: http://localhost:8080/docs/ (`docs/api` смонтирован в API как `/docs-api`).
