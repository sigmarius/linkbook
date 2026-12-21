---
title: "Cookie через текущий rewrite, CSRF через SameSite и Fetch Metadata/Origin"
slug: "cookie-csrf-and-rewrite"
status: accepted
prd: docs/prd/session-and-password-change.md
created: 2026-12-21
updated: 2026-12-21
---

# Cookie через текущий rewrite, CSRF через SameSite и Fetch Metadata/Origin

## Контекст

Браузер ходит same-origin на `/api/...`, Next rewrite проксирует на Go. После выбора cookie (ADR 0006) браузер начнет прикладывать сессию автоматически. Открытый вопрос research: как защититься от CSRF и провести cookie через текущий прокси.

Отчет: `docs/research/session-and-password-change/report.md`. Прототип rewrite на Next.js 16.5.1 показал, что `Set-Cookie` и `Cookie` проходят, а `Host` на upstream становится host назначения, не origin веба.

## Варианты

### 1. Только `SameSite=Lax` или `Strict`

- Плюсы: почти нет клиентского кода.
- Минусы: OWASP считает SameSite defense in depth, не полной защитой.

### 2. SameSite плюс серверная проверка Fetch Metadata / Origin

- На POST/PUT/PATCH/DELETE отвергать cross-site по `Sec-Fetch-Site`, иначе по `Origin`/`Referer`.
- Плюсы: почти не трогает фронт; в Go 1.25+ есть `http.CrossOriginProtection`.
- Минусы: голый `CrossOriginProtection` сравнивает Origin с Host; после rewrite Host - `api:8080`, Origin - origin веба.

### 3. CSRF-токен

- Synchronizer или signed double-submit, токен в заголовке JS.
- Плюсы: не зависит от `Sec-Fetch-Site`.
- Минусы: новый контур на фронте, Postman и тестах.

### 4. Cookie ставит Next, rewrite убрать

- Плюсы: Set-Cookie сразу на origin веба.
- Минусы: ломает текущий прокси; CSRF на cookie Next все равно нужен.

## Решение

Выбран **вариант 2**. Пользователь подтвердил рекомендацию research.

Оставляем текущий rewrite. Cookie: `HttpOnly; Secure; SameSite=Lax; Path=/`, без `Domain`. CSRF: SameSite плюс проверка Fetch Metadata/Origin на изменяющих методах. Голый `CrossOriginProtection` без учета rewrite не включать: опираться на проброшенный `Sec-Fetch-Site` и/или `AddTrustedOrigin` origin веба, не сравнивать Origin с `Host: api:8080`. CSRF-токен - запасной путь, если проверки заголовков на проде не хватит.

Почему не 1: SameSite недостаточен сам по себе.  
Почему не 3 сразу: для first-party same-origin SPA проверка заголовков дешевле.  
Почему не 4: rewrite уже проводит cookie.

Запросы без Origin и `Sec-Fetch-Site` (Postman, curl) не должны получать ложный CSRF-отказ.

## Последствия

- Middleware CSRF на закрытых cookie-запросах с изменяющим методом.
- Для CSRF нельзя слепо верить Host после rewrite.
- `__Host-` имеет смысл после HTTPS; на текущем HTTP localhost отдельно не проверяли.
- Если прод поставит еще один прокси, проброс `Sec-Fetch-*` и `Origin` надо перепроверить.
