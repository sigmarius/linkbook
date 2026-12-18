# Postman: скрипты коллекции

Канон скриптов, которых нет в OpenAPI. Спека Linkbook собирается swaggo и скрипты Postman не хранит. После sync или generate коллекции эти файлы нужно снова накатить через Postman CLI.

| Файл | Куда вешать |
|------|-------------|
| [save-login-token.js](save-login-token.js) | Post-response запроса **Login user**: пишет `access_token` в переменную коллекции `bearerToken` |

Процесс синхронизации Spec Hub / Collection: [../rules/api-docs-and-postman.md](../rules/api-docs-and-postman.md).
