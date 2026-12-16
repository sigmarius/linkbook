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

После смены тегов нужна перегенерация спеки и обновление Collection (из Spec или recreate).

## Когда обновлять

После задачи, где менялись эндпоинты, валидация, формат ответа или коды ошибок:

1. Обновить swag-аннотации рядом с хендлером / DTO / tags.
2. `bash scripts/generate-api-docs.sh` (lint + ReDoc).
3. Залить `docs/api/swagger.yaml` в Spec Hub workspace и обновить Collection (generate или sync).

Для агента это же закреплено always-on правилом [`.cursor/rules/api-docs-postman-sync.mdc`](../../.cursor/rules/api-docs-postman-sync.mdc) - синхронизацию не ждать по напоминанию пользователя.

Workspace Postman (Team Workspace):

- URL: https://solar-rocket-9074012.postman.co/workspace/8d856386-7322-4b25-865c-3df92b344025
- ID: `8d856386-7322-4b25-865c-3df92b344025`

Имена артефактов: Spec и Collection - **Linkbook API**.

## ReDoc локально

При поднятом Compose: http://localhost:8080/docs/ (`docs/api` смонтирован в API как `/docs-api`).
