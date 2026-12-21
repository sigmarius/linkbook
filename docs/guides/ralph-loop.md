# Ralph Loop: как работать

Что это и зачем: [docs/ralph/README.md](../ralph/README.md).

## Предусловия

- Node из [`.nvmrc`](../../.nvmrc) (запуск `.ts` без сборки);
- `git`, `gh` с доступом к репозиторию, CLI `grok`;
- Docker, `.env`, собранные образы - для `make test`;
- чистое рабочее дерево;
- метка фазы на открытых issues, по умолчанию `phase-2`;
- GNU `make` для `make ralph` и для проверок из конфига. Если `make` нет в PATH, скрипт сам выполняет те же шаги, что `make check` и `make test`.

## Команды

```bash
make ralph PHASE=2
node tools/ralph/ralph.ts --phase 2
node tools/ralph/ralph.ts --phase 2 --dry-run
node tools/ralph/ralph.ts --phase 2 --max-iterations 3
node --test tools/ralph/*.test.ts
```

`--dry-run` выбирает задачу и печатает план команд, ветки и агента не трогает.

Конфиг: [`tools/ralph/ralph.config.json`](../../tools/ralph/ralph.config.json) - метка, ветка фазы, лимит итераций, список проверок.

## Кто что делает

Скрипт: выбор issue, ветки, commit, merge, push, комментарии, close, PR фазы.

Агент: TDD и правки файлов по [`tools/ralph/ralph.md`](../../tools/ralph/ralph.md). Запускается так:

```bash
grok --prompt-file prompt.md --sandbox ralph --always-approve --output-format streaming-json
```

На Windows скрипт передает `--sandbox off`: любой другой профиль там выключает always-approve, headless не может подтвердить команду и обрывает ход.

Промпт идет из файла: headless Grok не читает stdin. Отчет скрипт достает из финального ответа и проверяет через `report.ts`: поля `{status, summary, commit_message}`.

Песочница: профиль `ralph` в [`tools/ralph/sandbox.toml`](../../tools/ralph/sandbox.toml) (`workspace` + запрет сети у дочерних процессов, `.git` только чтение). На Linux и macOS это ядерный барьер. На Windows песочница не включается; остаются deny-правила на `gh` и git-запись.

## Итерация

1. Чистое дерево, иначе стоп.
2. Открытые issues с меткой фазы. Берутся номера из раздела "Зависимости". Подходит задача без `blocked`, у которой зависимости закрыты. Из таких - меньший номер.
3. Ветка фазы от актуальной `main` или `origin/<фаза>`, затем `issue-<номер>-<ветка фазы>`. Если ветка задачи уже есть после прошлого стопа, скрипт переключается на нее.
4. Агент меняет файлы и дописывает [progress.md](../ralph/progress.md).
5. Скрипт проверяет, что дерево грязное, и гоняет команды конфига. Лог - `check.log`.
6. `done` и зелено - commit, `merge --no-ff` в фазу, push, галочки только у критериев из `summary`, close issue.
7. `done` и красно - один повтор агента с хвостом `check.log`.
8. `blocked` - метка и комментарий, следующая задача.
9. `failed`, ошибка коммита или вторая красная проверка - комментарий, ветка задачи остается, цикл стоп.
10. Если ветка фазы впереди `main` - PR фазы, даже после стопа или если задачи закрыл прошлый прогон.

## Логи

Каталог `.ralph/runs/<время>/`:

- `run.log` - старт цикла и задачи, каждая команда `gh` / `git` / `grok` / Postman (`start`, затем `exit` и длительность), `stopReason` Grok, статус отчета и проверок;
- `issue-<номер>/prompt.md` - задание агенту;
- `issue-<номер>/events.jsonl` - поток Grok, пишется пока агент работает;
- `issue-<номер>/report.json` - текст, из которого скрипт достает отчет;
- `issue-<номер>/check.log` - полный вывод `make check` / `make test`.

Пока цикл идет, терминал Ralph печатает только короткие шаги (`ralph: run ...`, задача, grok, проверки). Подробности смотри во втором окне из корня репо.

Последний прогон, без смеси старых логов:

```bash
ls -1dt .ralph/runs/*/
tail -f .ralph/runs/<время>/run.log
```

Пока `grok` думает, в `run.log` уже есть строка `... start`, а строка `exit=` появится в конце. Живой ход агента:

```bash
tail -f .ralph/runs/<время>/issue-<номер>/events.jsonl
```

`tail -f .ralph/runs/*/run.log` тоже работает, но склеивает все прошлые запуски. Для текущего цикла бери конкретную папку `<время>`.

После стопа сначала `run.log`, затем `events.jsonl` и `report.json`. Если агент оборвался, в комментарии issue будет `stopReason` или текст ошибки Grok, не только код выхода.

Журнал для следующей итерации - [docs/ralph/progress.md](../ralph/progress.md), он в git.
