---
title: "Секрет сессии в браузере хранить в httpOnly cookie"
slug: "browser-session-cookie"
status: accepted
prd: docs/prd/session-and-password-change.md
created: 2026-12-21
updated: 2026-12-21
---

# Секрет сессии в браузере хранить в httpOnly cookie

## Контекст

PRD "Сессия, выход и смена пароля" требует 30 дней без повторного пароля, явный выход и сброс истекшей сессии. Сейчас JWT лежит в `localStorage`, `apiFetch` ставит `Authorization: Bearer`. Открытый вопрос research: как хранить сессию в браузере.

Отчет: `docs/research/session-and-password-change/report.md`.

## Варианты

### 1. Оставить JWT в `localStorage` и заголовок Bearer

- Текущая схема: `web/src/shared/auth/session.ts`, `web/src/shared/api/client.ts`.
- Плюсы: почти не трогает API, Postman и httpapi-тесты; CSRF из-за автоотправки cookie не появляется.
- Минусы: OWASP запрещает JWT в `localStorage`/`sessionStorage`; один XSS читает токен.

### 2. Секрет сессии в cookie `HttpOnly`

- После логина API ставит cookie. JS токен не читает. Same-origin `fetch` на `/api` по умолчанию шлет cookie (`credentials: "same-origin"`).
- Плюсы: XSS не забирает секрет для использования вне вкладки; выход и истечение закрываются `Set-Cookie`.
- Минусы: нужен CSRF; шапка больше не берет email из `localStorage`.

### 3. BFF: cookie на стороне Next, Bearer между Next и Go

- Браузер говорит только с Next. Next хранит сессию и подставляет Bearer к Go.
- Плюсы: Go может остаться на Bearer.
- Минусы: сейчас Next только rewrite; появляется второй контур сессии.

## Решение

Выбран **вариант 2: секрет сессии в `HttpOnly` cookie**. Пользователь подтвердил рекомендацию research.

Почему не 1: OWASP запрещает JWT в `localStorage`, PRD как раз про конец сессии и безопасность аккаунта.  
Почему не 3: first-party логин и same-origin rewrite уже есть; BFF для OAuth здесь лишний слой.

Для шапки логин или отдельный метод текущего пользователя возвращает `id` и `email` без секрета.

## Последствия

- `shared/auth` перестает хранить токен.
- `apiFetch` больше не читает Bearer из JS.
- Нужны CSRF, cookie через rewrite и решение по Bearer для Postman: ADR 0009-0011.
- Старый ключ `linkbook.session` фронт должен удалить.
