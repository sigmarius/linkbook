# Go и Docker

## Toolchain

На Windows в PATH часто нет `go`. Не предполагай локальный toolchain - по умолчанию собирай и гоняй тесты через Docker Compose (образ API: `golang:1.27-alpine`).

`gofmt` в контейнере ожидает LF. В корне [`.gitattributes`](../../.gitattributes) для `*.go` / `*.sh` задан `eol=lf`, чтобы pre-commit gofmt не конфликтовал с `core.autocrlf` - см. [guides/lefthook.md](../guides/lefthook.md).

## Compose vs `docker run`

Если вызываешь `docker run` с `-v`/`-w` из Git Bash, пути ломаются (`MSYS` path conversion). Предпочитай `docker compose run` из корня репозитория.

Образы `api` / `worker` должны быть собраны хотя бы раз:

```bash
docker compose build api
# или
docker compose up --build
```

## Запуск стека

Кратко дублируется в корневом README и [AGENTS.md](../../AGENTS.md):

```bash
cp .env.example .env
docker compose up --build
```

Остановка: `docker compose down`. С данными БД: `docker compose down -v`.

Hot reload в Compose на Windows: Docker Desktop часто не доставляет события файлов в контейнер. У `web` стоит `WATCHPACK_POLLING=true`, `next.config.ts` по этой переменной включает `watchOptions.pollIntervalMs`. У `api` и `worker` в `.air.toml` включены `poll = true` и `poll_interval = 500`. Без опроса `next dev` и Air продолжают работать на старой сборке до рестарта контейнера.

Кэш `next dev` лежит в томе `web_next` и переживает `docker compose down` и пересоздание контейнера. После мержа, checkout или рестарта Next 16 может поднять прошлую компиляцию CSS: разметка уже новая, стили старые. Поэтому контейнер `web` при старте очищает `/app/.next/dev` и `/app/.next/cache`, а в `next.config.ts` выключен `experimental.turbopackFileSystemCacheForDev`. Первый заход на страницу после старта компилируется заново.
