---
title: "Саммари: узкий OpenAI Chat Completions"
slug: "chat-completions-protocol"
status: accepted
prd: docs/prd/ai-article-summary.md
created: 2026-12-28
updated: 2026-12-28
---

# Саммари: узкий OpenAI Chat Completions

## Контекст

Провайдер не должен быть зашит: смена провайдера - смена `.env`. В репозитории Go, HTTP-клиент уже есть у fetch worker. Открытый вопрос research: какой протокол вызова модели считать достаточным.

Отчет: `docs/research/ai-article-summary/report.md` (вопрос 2). Связанный ADR класса API: `0019`.

## Варианты

### 1. Узкий клиент OpenAI Chat Completions: `POST {base}/chat/completions`

- Запрос: `model`, `messages` (`system` + `user`), без streaming. Ответ: `choices[0].message.content`. Ключ - `Authorization: Bearer`. Base URL, ключ и модель из `.env`.
- Плюсы: общий знаменатель проверенных API; для саммари не нужны tools, streaming и stateful conversation.
- Минусы: совместимость "mostly"; пустой `content` у reasoning-модели нужно считать ошибкой генерации.

### 2. OpenAI Responses API как основной протокол

- Плюсы: актуальный API самого OpenAI.
- Минусы: покрытие уже, чем у Chat Completions; Anthropic compatibility layer Responses не принимает; Cloudflare включает Responses не для всех моделей.

### 3. Нативные SDK каждого провайдера или отдельный прокси вроде LiteLLM

- Плюсы: доступ к родным полям провайдера.
- Минусы: смена провайдера перестает быть только `.env`; новый сервис в compose сейчас не нужен.

## Решение

Выбран **вариант 1**: узкий Chat Completions на `net/http`, без официального SDK. Нужны только `model`, `messages`, разбор `choices[0].message.content` и HTTP-статус. Пользователь подтвердил рекомендацию research.

Почему не 2: Anthropic compatibility layer Responses не принимает; Cloudflare включает Responses не для всех моделей.  
Почему не 3: ломает требование сменить провайдера сменой `.env`.

## Последствия

- Клиент не должен слать поля, которые Groq отвергает.
- Base URL в `.env` хранить без хвоста `/chat/completions`, клиент дописывает путь.
- Пустой текст модели - ошибка генерации, не готовое саммари.
- Живой ответ каждого провайдера на один и тот же JSON в research не проверялся.
