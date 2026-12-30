# Саммари через бесплатные модели OpenRouter

Как завести ключ OpenRouter с лимитом `$0`, прописать `SUMMARY_*` в `.env` и проверить, что саммари Linkbook считается через `openrouter/free`.

Саммари заработает, если в `.env` появятся три переменные worker, а ключ OpenRouter будет с лимитом `$0`. Сам ключ на OpenRouter не помечается как "только бесплатные модели": бесплатность дает связка из лимита ключа и значения `SUMMARY_MODEL=openrouter/free`.

Если этих трех переменных нет или они пустые, генерация выключена. Библиотека и чтение при этом работают.

## Как это устроено в Linkbook

Worker шлет обычный OpenAI-совместимый запрос `POST {SUMMARY_API_BASE_URL}/chat/completions` и кладет в поле `model` значение `SUMMARY_MODEL`. Код провайдера не знает. Поэтому:

- `SUMMARY_API_BASE_URL` - корень API, без `/chat/completions`
- `SUMMARY_API_KEY` - ключ OpenRouter
- `SUMMARY_MODEL` - имя модели, которое уйдет в запрос

`openrouter/free` - это роутер: на каждый запрос OpenRouter сам выбирает одну из текущих бесплатных моделей. Отдельный ключ для free не нужен. Один и тот же ключ умеет и платные модели, поэтому без лимита `$0` опечатка в `SUMMARY_MODEL` может начать тратить кредиты.

Ключ читает только worker. В API, web и git его класть не нужно. Файл `.env` уже в `.gitignore`.

## Шаг 1. Войти в OpenRouter и проверить аккаунт

1. Открой [https://openrouter.ai](https://openrouter.ai) и войди в свой аккаунт.
2. Если попадешь на список workspace, открой **Default**.
3. Проверь баланс на странице Credits. Для free-моделей кредиты покупать не нужно. Важно другое: **отрицательный** баланс блокирует даже бесплатные модели.
4. Открой **Settings → Privacy**. Там отдельно настраивается маршрутизация на провайдеров, которые могут учиться на промптах, и отдельно для paid и free. Саммари отправит текст статьи внешнему провайдеру. Если обучение на free-моделях тебе не нужно, выключи этот переключатель.

Не используй **Management Keys**. Для генерации нужен обычный inference-ключ.

## Шаг 2. Создать ключ с лимитом `$0`

Страница: [https://openrouter.ai/settings/keys](https://openrouter.ai/settings/keys)  
Либо: workspace **Default** → в боковом меню **API Keys**.

Нажми **Create** / **+ New Key** и заполни так:

| Поле | Что поставить | Зачем |
|---|---|---|
| Name | `linkbook-summary-free` | Потом в Activity будет видно трафик саммари |
| Owner | **Me** | Личный локальный ключ |
| Expiration | по желанию, например 90 дней или без срока | Если срок выйдет, саммари начнет отвечать "Ключ генерации саммари не работает." |
| Credit limit | Custom amount, **`0`** | Ключ не сможет потратить кредиты. OpenRouter API явно разрешает лимит `0` |
| Reset limit | **N/A** | Для лимита `0` сброс не нужен |
| Include BYOK spend | можно оставить выкл. | Linkbook BYOK не использует |

Нажми **Create**. Ключ покажут один раз. Он начинается с `sk-or-v1-`. Сразу скопируй его в менеджер паролей. Позже полный ключ уже не открыть: если потеряешь, удали старый и создай новый.

Лимит `$0` - это потолок трат, а не покупка. Бесплатные запросы к `:free` и к `openrouter/free` бюджетные проверки пропускают, пока запрос не может уйти на платную модель и не включает платные плагины. Linkbook как раз шлет простой Chat Completions без плагинов и без запасных моделей.

Если поле лимита на твоем экране называется чуть иначе, ищи **Credit limit** / **Key limit** и введи `0`. Не оставляй unlimited: тогда ключ сможет вызывать и платные модели, если на аккаунте есть кредиты.

## Шаг 3. По желанию: guardrail

Это дополнительный замок, не обязательный для запуска.

1. Workspace **Default** → **Guardrails** → **New Guardrail**.
2. Budget limit: `0`.
3. Model allowlist для `openrouter/free` лучше не включать. Набор free-моделей плавает, а allowlist легко отрежет сам роутер или модель, которую он выберет.
4. Сохрани guardrail и назначь его на ключ `linkbook-summary-free`.

Для личного запуска достаточно ключа с лимитом `$0` и модели `openrouter/free` в `.env`.

## Шаг 4. Прописать значения в `.env`

Открой `.env` в корне репозитория и добавь в конец, если этих строк еще нет:

```env
SUMMARY_API_BASE_URL=https://openrouter.ai/api/v1
SUMMARY_API_KEY=sk-or-v1-сюда_вставь_свой_ключ
SUMMARY_MODEL=openrouter/free
```

Что важно:

- В `SUMMARY_API_BASE_URL` не добавляй `/chat/completions`. Worker допишет этот путь сам. Сейчас он как раз склеит `https://openrouter.ai/api/v1/chat/completions`.
- В `SUMMARY_API_KEY` только сам ключ, без кавычек, без `Bearer`, без пробелов по краям.
- В `SUMMARY_MODEL` именно `openrouter/free`, без `:free` на конце. Суффикс `:free` нужен конкретной модели, например `google/gemma-4-26b-a4b-it:free`.
- `.env.example` не трогай и ключ туда не копируй.

## Шаг 5. Перезапустить worker

Worker читает эти переменные при старте процесса. После правки `.env` контейнер нужно пересоздать, иначе он продолжит работать со старыми пустыми значениями.

Из корня репозитория. Команды `docker compose` одинаковые в bash и в PowerShell:

```bash
docker compose up -d --force-recreate worker
```

Если стек еще не запущен:

```bash
docker compose up --build
```

Проверь, что переменные дошли до контейнера. Ключ в выводе не печатай целиком. Команда `sh -c` выполняется внутри контейнера worker:

```bash
docker compose exec worker printenv SUMMARY_API_BASE_URL
docker compose exec worker printenv SUMMARY_MODEL
docker compose exec worker sh -c 'echo key_len=${#SUMMARY_API_KEY}'
```

В PowerShell одинарные кавычки для `sh -c` не подходят, там нужны двойные:

```powershell
docker compose exec worker sh -c "echo key_len=${#SUMMARY_API_KEY}"
```

Ожидаемо:

- `https://openrouter.ai/api/v1`
- `openrouter/free`
- длина ключа около 73 символов, не `0`

## Шаг 6. Проверить ключ и роутер до UI

Подставь свой ключ только в текущую сессию. Сначала bash:

```bash
export OPENROUTER_API_KEY="sk-or-v1-..."

curl https://openrouter.ai/api/v1/key \
  -H "Authorization: Bearer $OPENROUTER_API_KEY"
```

В PowerShell:

```powershell
$env:OPENROUTER_API_KEY = "sk-or-v1-..."

curl.exe https://openrouter.ai/api/v1/key `
  -H "Authorization: Bearer $env:OPENROUTER_API_KEY"
```

Этот запрос модель не вызывает и дневной free-лимит не тратит. В ответе полезно увидеть:

- `limit`: `0`
- `limit_remaining`: `0`
- `free_model_daily_requests.remaining`: сколько бесплатных запросов еще осталось сегодня

Потом один живой вызов саммари-формата. JSON не экранируй вручную внутри `-d`: в bash тело можно передать одной строкой в одинарных кавычках, в PowerShell - из временного файла.

В bash:

```bash
curl https://openrouter.ai/api/v1/chat/completions \
  -H "Authorization: Bearer $OPENROUTER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"openrouter/free","messages":[{"role":"user","content":"Reply with one short sentence: what is a bookmark?"}]}'
```

В PowerShell:

```powershell
$bodyPath = Join-Path $env:TEMP "linkbook-openrouter-summary.json"
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText(
  $bodyPath,
  '{"model":"openrouter/free","messages":[{"role":"user","content":"Reply with one short sentence: what is a bookmark?"}]}',
  $utf8
)

curl.exe https://openrouter.ai/api/v1/chat/completions `
  -H "Authorization: Bearer $env:OPENROUTER_API_KEY" `
  -H "Content-Type: application/json" `
  --data-binary "@$bodyPath"

Remove-Item $bodyPath
```

Успех - JSON с `choices[0].message.content` и полем `model`, где будет уже конкретная модель, не `openrouter/free`. В [Activity](https://openrouter.ai/activity) стоимость этого запроса должна быть `$0`.

После проверки убери ключ из сессии. В bash:

```bash
unset OPENROUTER_API_KEY
```

В PowerShell:

```powershell
Remove-Item Env:OPENROUTER_API_KEY
```

## Шаг 7. Проверить саммари в Linkbook

1. Открой [http://localhost:3000](http://localhost:3000) и войди.
2. Сохрани новую статью. После извлечения текста чтение откроется сразу, а саммари пойдет отдельно: сначала "Саммари готовится...", потом короткий абзац.
3. Уже сохраненные готовые статьи без саммари сами не догоняются. Открой такую карточку и нажми **Сгенерировать саммари**.
4. Если снова видишь "Генерация саммари не настроена.", worker не подхватил `.env`: проверь шаг 5.

Готовое саммари само не пересчитывается. Чтобы прогнать еще раз, нужна новая ссылка или карточка с ошибкой генерации.

## Лимиты и типичные ошибки

Пока на аккаунте куплено меньше `$10` кредитов, free-запросы ограничены **20 в минуту** и **50 в сутки**. Неудачные попытки тоже считаются. Сутки считаются по UTC. После покупки хотя бы `$10` дневной потолок поднимается до 1000, минутный остается 20.

На экране будут такие тексты:

| Что увидишь | Что обычно случилось |
|---|---|
| Генерация саммари не настроена. | В `.env` пусто или worker не перезапущен |
| Ключ генерации саммари не работает. | Ключ неверный, удален, истек, либо запрос уперся в лимит ключа/`403` |
| Кончились токены или квота генерации саммари. | `402`, отрицательный баланс, либо `429` с признаками quota/credits |
| Не удалось сгенерировать саммари. Попробуй позже. | Сеть, пустой ответ, неизвестная модель, обычный rate limit, таймаут |

Таймаут HTTP у worker - 60 секунд, pending саммари живет до 2 минут. Если free-модель долго "думает", генерация может упасть в общую ошибку.

В логах OpenRouter смотри [Activity](https://openrouter.ai/activity) и фильтр по ключу `linkbook-summary-free`. Стоимость должна оставаться нулевой.

## Что учесть именно у `openrouter/free`

`openrouter/free` правда выбирает модель динамически и только из бесплатных. Для учебы и редких саммари это удобно: не нужно следить, какая free-модель сегодня жива.

Для стабильного саммари это слабее фиксированного id. Каждый запрос может уйти в другую модель, качество абзаца будет плавать. OpenRouter пишет, что роутер фильтрует free-модели под возможности запроса и выбирает случайную из отфильтрованного набора, но конкретную модель ты не выбираешь. Это же отмечено в [отчете research](../research/ai-article-summary/report.md): для стабильного саммари фиксированный id лучше роутера.

Если `openrouter/free` начнет давать пустые или странные ответы, оставь тот же ключ и base URL, а модель смени на конкретную бесплатную chat-модель. На сегодня живой вариант с текстовым ответом:

```env
SUMMARY_MODEL=google/gemma-4-26b-a4b-it:free
```

Список free смотри на [https://openrouter.ai/collections/free-models](https://openrouter.ai/collections/free-models) и копируй id со страницы модели, вместе с `:free`.
