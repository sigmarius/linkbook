---
title: "Очередь обработки ссылок через Postgres SKIP LOCKED"
slug: "link-processing-worker-queue"
status: accepted
prd: docs/prd/link-processing-after-save.md
created: 2026-12-17
updated: 2026-12-17
---

# Очередь обработки ссылок через Postgres SKIP LOCKED

## Контекст

В репозитории уже есть сервис `worker` (заглушка с ticker) и Postgres в docker compose; Redis нет. После сохранения ссылки обработка должна идти в фоне. Открытый вопрос research: как worker подхватывает сохраненные ссылки.

Отчет: `docs/tmp/research/link-processing-after-save/report.md`.

## Варианты

### 1. Очередь в Postgres (`FOR UPDATE SKIP LOCKED` на links / jobs)

- При сохранении ссылки в той же транзакции выставляется статус обработки (и при необходимости строка job).
- Worker claim'ит строку через `SKIP LOCKED`, обрабатывает, пишет результат.
- Плюсы: без нового брокера; атомарность с INSERT ссылки; уже есть `DATABASE_URL` у worker; низкий объем джоб на старте.
- Минусы: lease/reaper/идемпотентность пишем сами; нет готового UI очереди.
- Источники: PostgreSQL `SKIP LOCKED`; gohacks / gorbital про Postgres job queues.

### 2. River на Postgres (`github.com/riverqueue/river`)

- Транзакционный `InsertTx`, `JobTimeout`, retries/rescue из коробки.
- Плюсы: зрелая Go-очередь на уже имеющемся Postgres.
- Минусы: миграции и зависимость River; статус карточки все равно нужно синхронизировать в handler; для v1 без retry из PRD - избыточно.
- Источники: riverqueue.com/docs.

### 3. Asynq + Redis

- Живой Redis-брокер (Asynq v0.26.0).
- Плюсы: удобный tooling, низкая latency enqueue.
- Минусы: новый сервис в compose; dual-write PG+Redis без outbox.
- Источники: pkg.go.dev/hibiken/asynq; разбор dual-write в материалах про Postgres queues.

## Решение

Выбран **вариант 1: Postgres + SKIP LOCKED**. Пользователь подтвердил рекомендацию research.

Почему не 2: для одной джобы и итерации без повторной обработки достаточно тонкого claim; River можно рассмотреть позже.  
Почему не 3: Redis в стеке нет, dual-write не оправдан.

Worker вместо idle ticker'а должен claim'ить pending/processing jobs из БД.

## Последствия

- Схема данных: статус ссылки (и опционально отдельная таблица jobs) в Postgres; enqueue в одной транзакции с созданием карточки.
- Нужна идемпотентность обработки (at-least-once при падении после работы до commit статуса).
- Reaper/deadline - в отдельном ADR `0004`.
- Redis и Asynq сознательно не вводим в этой итерации.
