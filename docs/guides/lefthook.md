# Lefthook: git hooks

Lefthook запускает проверки на `git commit` и `git push`: lint, format, typecheck, тесты. Ошибки ловятся локально, до remote и CI.

Официально: [evilmartians/lefthook](https://github.com/evilmartians/lefthook).  
Конфиг в этом репо: [`lefthook.yml`](../../lefthook.yml) в корне.

## Git hooks: Lefthook и Husky

Lefthook - не "плагин языка", а менеджер **git hooks**. Его можно поставить в **любой** git-репозиторий (JS, Go, Python, монорепо): при `commit` / `push` он запускает команды из конфига. Без git цепляться не к чему.

Та же роль у **[Husky](https://github.com/typicode/husky)**: тоже ставит скрипты в `.git/hooks`, чтобы гонять проверки локально. Часто живет рядом с npm и [lint-staged](https://github.com/lint-staged/lint-staged) (проверки только по staged-файлам). Это не "вместо git", а другой способ настроить те же git hooks.

| | Lefthook | Husky |
|--|----------|--------|
| Роль | git hooks | git hooks |
| Конфиг | YAML (`lefthook.yml`) | скрипты в `.husky/` + npm |
| Без Node на машине | да (binary, Homebrew, `go install`) | по сути нет - экосистема npm |
| Параллельные jobs, glob в одном файле | из коробки | чаще shell + lint-staged |
| Типичный выбор | любой стек / монорепо с не-JS частями | чистый JS/TS-проект на npm |

**Когда Husky:** команда уже на npm, один `package.json`, привычный связка Husky + lint-staged.  
**Когда Lefthook:** несколько языков (как web + Go), хочется один YAML и опционально установку без Node.  
В Linkbook выбран Lefthook: hooks в корне монорепо, Go-проверки через Docker, без привязки только к `web/package.json`.

Два менеджера hooks в одном репо не ставь - будут мешать друг другу. Выбери один.

## Нужен ли тебе

**Да**, если:

- в проекте несколько человек и нужен общий минимум качества до push;
- уже есть скрипты lint / format / typecheck / test и хочется не забывать их гонять;
- CI есть или планируется, а локальные hooks - быстрый первый фильтр.

**Нет**, если:

- работаешь один и проверки уже полностью закрыты CI (и устраивает ждать pipeline);
- команда сознательно не хочет локальные блокирующие hooks;
- репозиторий без автотестов и линтеров - сначала появятся скрипты, потом hooks.

Lefthook не заменяет CI: на чужой машине hooks можно обойти. Это договоренность команды плюс удобство, не единственный контроль качества.

## Установка CLI

CLI можно поставить **глобально** (один раз на машину) или **локально** в проекте (devDependency). Глобальный Lefthook **не** включает hooks во всех репозиториях сам: в каждом нужном проекте должны быть `lefthook.yml` и разовый `lefthook install`.

### Способ 1: глобально (как в Linkbook)

Удобно, если hooks нужны в разных репозиториях без корневого `package.json` только ради Lefthook.

```bash
# npm (на Windows с Node в PATH)
npm install -g lefthook
# если postinstall не скачал бинарник:
npm install -g --allow-scripts=lefthook lefthook

# или Homebrew / пакет дистрибутива
brew install lefthook

# или Go
go install github.com/evilmartians/lefthook@latest
```

Проверка:

```bash
lefthook version
```

В проекте с `lefthook.yml`:

```bash
lefthook install
```

### Способ 2: локально в проекте (npm)

Вариант для команды: версия зафиксирована в репо, после клона hooks встают через `prepare`. Цена - корневые `package.json` / `package-lock.json`, даже если остальной стек не на npm в корне.

Из корня целевого проекта:

```bash
npm install -D lefthook
```

В `package.json`:

```json
{
  "scripts": {
    "prepare": "lefthook install"
  }
}
```

После `npm install` хуки ставятся сами. Если `prepare` еще не сработал:

```bash
npx lefthook install
```

## Минимальный lefthook.yml

Положи файл в **корень** репозитория (рядом с `.git`). Подставь свои команды вместо примеров.

```yaml
pre-commit:
  parallel: true
  jobs:
    - name: lint
      root: web/          # каталог с package.json; убери, если скрипты в корне
      glob: "*.{js,ts,tsx}"
      run: npm run lint

    - name: format
      root: web/
      glob: "*.{js,ts,tsx,json,css,md}"
      run: npm run format:check

    - name: typecheck
      root: web/
      glob: "*.{ts,tsx}"
      run: npm run typecheck

pre-push:
  parallel: true
  jobs:
    - name: unit-tests
      root: web/
      run: npm test
    # e2e / браузерные тесты обычно не кладут в pre-push:
    # они дольше и часто требуют поднятый стек или браузеры.
```

Для Go-модуля без локального `go` в PATH удобно звать проверки через Docker Compose (как в Linkbook) или требовать локальный toolchain в README.

После правок конфига переустановка hooks обычно не нужна; для ручного прогона:

```bash
lefthook run pre-commit --all-files
lefthook run pre-push --force
```

`--all-files` / `--force` нужны вне реального `git commit` / `git push`: иначе Lefthook может пропустить jobs из-за пустого списка файлов. При локальном npm вместо `lefthook` можно писать `npx lefthook`.

## Практика

### format:check vs auto-format

- **check** (`prettier --check`, `gofmt -l`) - hook только падает, дерево не трогает. Предсказуемее для review и агентов.
- **auto-fix** (`prettier --write` + `stage_fixed: true` в Lefthook) - правит файлы и докидывает в index. Удобно, но сюрпризы в diff; в Linkbook выбран check.

### Glob'ы

Команда с `glob` запускается, только если в коммите есть файлы под маску. Так pre-commit не гоняет фронт при правках только backend и наоборот.

Узкий glob - это дыра в gate: например только `*.ts` пропустит правку одного `tsconfig.json`, только `*.go` - коммит с `go.mod` / `Dockerfile`. Включай в маску и конфиги, от которых зависит проверка, либо убирай glob у критичных jobs.

### Параллельность

`parallel: true` ускоряет независимые jobs. Зависимые шаги (сначала codegen, потом lint) лучше сделать последовательными или одним `run`.

### Пропуск hooks

Только осознанно (hotfix, сломанный Docker, отладка самого hook):

```bash
LEFTHOOK=0 git commit -m "..."
LEFTHOOK=0 git push
```

Снять hooks с этого репо: `lefthook uninstall`. Вернуть: `lefthook install`.

## В Linkbook

CLI ставится **глобально** на машину разработчика (не в корне репо). В git - [`lefthook.yml`](../../lefthook.yml), [`.gitattributes`](../../.gitattributes) и скрипты проверок. Корневого `package.json` ради Lefthook нет.

**Без `lefthook install` hooks не активны:** commit и push проходят без lint/тестов и без ошибки. Это нужно сделать в каждом клоне.

После клона (порядок важен):

```bash
cp .env.example .env          # JWT_SECRET и др. - без этого Compose/api падает на Go-jobs
npm install -g lefthook       # один раз на машину, если еще нет
lefthook install              # обязательно в корне этого репо
cd web && npm install
docker compose build          # или up --build; нужны образы api/worker
```

Проверка, что hooks встали:

```bash
# в файлах должны быть вызовы lefthook (не дефолтные sample hooks)
head -n 5 .git/hooks/pre-commit .git/hooks/pre-push
lefthook run pre-commit --all-files
```

Для Go-проверок и pre-push нужны Docker, `.env` и собранные образы. Локальный `go` и `bash` на хосте **не** обязательны: gofmt/vet зовутся через `docker compose`, `sh` выполняется **внутри** контейнера ([`backend/api/scripts/check-gofmt.sh`](../../backend/api/scripts/check-gofmt.sh)). Обёртка с хоста: [`scripts/check-gofmt.sh`](../../scripts/check-gofmt.sh).

### LF для Go и shell

[`.gitattributes`](../../.gitattributes) задает `eol=lf` для `*.go` и `*.sh`. Иначе при `core.autocrlf=true` `gofmt` в Linux-контейнере видит CRLF как "нужно переформатировать" и pre-commit начинает врать или шуметь. После смены attributes при странных EOL: `git add --renormalize '*.go' '*.sh'`.

| Hook | Что запускается |
|------|-----------------|
| pre-commit | `web`: lint, format:check, typecheck (в т.ч. при правках `tsconfig` / `package.json`); `backend/api` и `backend/worker`: gofmt / go vet при `.go`, `go.mod` / `go.sum`, `Dockerfile` |
| pre-push | `web` unit (`npm test`) только если в пуше есть исходники или конфиги `web/`; `api` и `worker` `go test ./...` только если менялся backend, `docker-compose.yml`, `go.work` или `docker/postgres/`. Оба Go-набора идут по очереди и поднимают Postgres: они делят базу `linkbook_test`. Пуш одной документации тесты не запускает |

Поправить формат Go вручную (из корня):

```bash
docker compose run --rm --no-deps -T api gofmt -w .
docker compose run --rm --no-deps -T worker gofmt -w .
```

Не в hooks: Playwright e2e (`npm run test:e2e` в `web/`). Их гоняют перед сдачей UI по [frontend-verification](../rules/frontend-verification.md).

Формат фронта вручную:

```bash
cd web
npm run format        # записать
npm run format:check  # только проверить
npm run typecheck
npm run lint
```

Если pre-push падает из-за недоступного Docker, отсутствующего `.env` или неподнятого `db` - почини окружение или временно `LEFTHOOK=0 git push`, но не оставляй это нормой для обычных пушей.
