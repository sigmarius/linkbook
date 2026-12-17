---
title: "Извлечение контента статьи через go-domdistiller"
slug: "article-content-extraction"
status: accepted
prd: docs/prd/link-processing-after-save.md
created: 2026-12-17
updated: 2026-12-17
---

# Извлечение контента статьи через go-domdistiller

## Контекст

PRD "Обработка ссылки после сохранения" требует после фоновой обработки показывать заголовок и читать очищенный текст с базовым форматированием и изображениями статьи. Нужно выбрать Go-библиотеку извлечения основного контента из HTML без headless-браузера в первой итерации. Открытый вопрос research: как извлекать основной контент и изображения.

Отчет: `docs/tmp/research/link-processing-after-save/report.md`.

## Варианты

### 1. go-domdistiller (`github.com/markusmobius/go-domdistiller`)

- Порт Chromium DOM Distiller; релиз v1.0.0; HTML-узел статьи и явный список `ContentImages`.
- Fetch отделен от extract (вызов на уже скачанном HTML).
- Плюсы: сильная сторона пакета - картинки и news; подходит под требование PRD про изображения; нативный Go.
- Минусы: большой код; upstream Chromium DOM Distiller archived (порт поддерживается отдельно); без render-level CSS эвристик.
- Источники: pkg.go.dev/go-domdistiller; README сравнения extractors; прототип research (Wikipedia: 6 content images).

### 2. go-readability/v2 (`codeberg.org/readeck/go-readability/v2`)

- Порт Mozilla Readability.js v0.6; актуальный форк вместо deprecated go-shiori.
- Плюсы: поведение как Reader Mode; живой форк; простой API (`RenderHTML`).
- Минусы: в прототипе на Wikipedia не нашел `<img>` (0); на той же странице отдал очень большой HTML (риск шума).
- Источники: pkg.go.dev/readeck/go-readability/v2; прототип research.

### 3. go-trafilatura/v2 (`github.com/markusmobius/go-trafilatura/v2`)

- Порт Python Trafilatura; релиз v2.2.6 (2026-09); лидер по F1 текста в открытых бенчмарках.
- Плюсы: лучшее качество текста/метаданных; fetch отдельно от extract.
- Минусы: картинки слабее / experimental относительно PRD; чуть медленнее readability/domdistiller.
- Источники: pkg.go.dev/go-trafilatura/v2; content-extractor-benchmark; ScrapingHub article-extraction-benchmark (обновленные скоры).

## Решение

Выбран **вариант 1: go-domdistiller**. Пользователь подтвердил рекомендацию research ("все как рекомендуешь").

Почему не 2: слабее по изображениям в проверке на Wikipedia и выше риск шума в HTML.  
Почему не 3: лучше текст, но для v1 приоритетнее HTML + картинки статьи из PRD; trafilatura остается запасным путем, если качество текста на корпусе окажется недостаточным.

Скачивание страницы - отдельно (`http.Client` с timeout и User-Agent), не через хелперы "fetch+extract в одном", чтобы контролировать лимиты и ошибки сети.

## Последствия

- Зависимость worker (или общего пакета извлечения) на `go-domdistiller`.
- Нужно резолвить относительные URL картинок в абсолютные при сохранении.
- SPA без SSR, bot-wall и полноценный обход paywall этим решением не закрываются - см. ADR про порог качества.
- План реализации опирается на HTML + title + список/встроенные изображения из результата distiller.
