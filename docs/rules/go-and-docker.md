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

Кратко дублируется в корневом README и AGENTS.md:

```bash
cp .env.example .env
docker compose up --build
```

Остановка: `docker compose down`. С данными БД: `docker compose down -v`.
