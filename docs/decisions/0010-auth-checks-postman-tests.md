---
title: "Postman и основные httpapi-тесты на Bearer, cookie-путь отдельными проверками"
slug: "auth-checks-postman-tests"
status: accepted
prd: docs/prd/session-and-password-change.md
created: 2026-12-21
updated: 2026-12-21
---

# Postman и основные httpapi-тесты на Bearer, cookie-путь отдельными проверками

## Контекст

Сейчас один контракт: логин отдает `access_token`, дальше Bearer. Так ходят web, Postman и httpapi-тесты. e2e читает токен из `localStorage`. После выбора cookie для браузера (ADR 0006) и постоянного dual с Bearer (ADR 0011) нужно решить, как проверять вход. Открытый вопрос research: Postman и автотесты.

Отчет: `docs/research/session-and-password-change/report.md`.

## Варианты

### 1. Все клиенты, включая Postman и Go-тесты, переходят на cookie

- Плюсы: один способ входа.
- Минусы: ломается скрипт Postman, swagger и все httpapi-тесты; cookie host-only, коллекция бьет в `:8080`, браузер в `:3000`.

### 2. Браузер и e2e на cookie; Postman и httpapi только на Bearer

- Плюсы: текущие проверки API почти не меняются.
- Минусы: cookie-путь без своих httpapi-тестов легко разъедется.

### 3. Postman и основные httpapi-сценарии на Bearer; cookie-вход, выход, 401 и отзыв отдельными тестами; e2e через UI

- Плюсы: коллекция живет; cookie-контракт покрыт.
- Минусы: чуть больше тестов; OpenAPI описывает оба способа.

## Решение

Выбран **вариант 3**. Пользователь подтвердил рекомендацию research.

Почему не 1: лишняя ломка коллекции и тестов.  
Почему не 2: cookie-путь остался бы без автопроверки.

e2e логинится через UI и больше не читает `localStorage`. Скрипт Postman `docs/postman/save-login-token.js` можно не менять, пока логин отдает `access_token`.

## Последствия

- Появится cookie-хелпер в httpapi-тестах.
- e2e: убрать assert на `localStorage`, добавить сценарии выхода и истекшей сессии.
- На реализации обновить swag/OpenAPI и Postman по правилам репозитория.
- Живой прогон коллекции с cookie jar на `localhost:8080` в research не делали.
