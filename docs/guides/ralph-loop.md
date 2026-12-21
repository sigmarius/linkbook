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

`--dry-run` выбирает задачу и печатает план команд, включая первый запуск Grok и `--resume`, ветки и агента не трогает.

Конфиг: [`tools/ralph/ralph.config.json`](../../tools/ralph/ralph.config.json) - `maxFixAttempts`, метка, ветка фазы, лимит итераций, список проверок.

## Кто что делает

Скрипт: выбор issue, ветки, commit, merge, push, комментарии, close, PR фазы.

Агент: TDD и правки файлов по [`tools/ralph/ralph.md`](../../tools/ralph/ralph.md). Запускается так:

```bash
grok --prompt-file prompt-1.md --sandbox ralph --always-approve --output-format streaming-json
```

После красной проверки скрипт продолжает ту же сессию:

```bash
grok --prompt-file prompt-2.md --resume <sessionId> --sandbox ralph --always-approve --output-format streaming-json
```

`sessionId` берется из события `end` в `events-N.jsonl`. `--session-id` создает новую сессию, `--continue` цепляет последнюю сессию каталога - для возврата после проверки они не подходят.

На Windows скрипт передает `--sandbox off` и на старте, и на resume: любой другой профиль там выключает always-approve, headless не может подтвердить команду и обрывает ход. Resume повторяет те же deny-правила и `--add-dir` для GOCACHE.

Промпт идет из файла: headless Grok не читает stdin. Отчет скрипт достает из финального ответа и проверяет через `report.ts`: поля `{status, summary, commit_message}`. Шаблон возврата после красной проверки - [`tools/ralph/ralph-fix.md`](../../tools/ralph/ralph-fix.md).

Песочница: профиль `ralph` в [`tools/ralph/sandbox.toml`](../../tools/ralph/sandbox.toml) (`workspace` + запрет сети у дочерних процессов, `.git` только чтение). На Linux и macOS это ядерный барьер. На Windows песочница не включается; остаются deny-правила на `gh` и git-запись.

## Итерация

1. Чистое дерево, иначе стоп.
2. Открытые issues с меткой фазы. Берутся номера из раздела "Зависимости". Подходит задача без `blocked`, у которой зависимости закрыты. Из таких - меньший номер.
3. Ветка фазы от актуальной `main` или `origin/<фаза>`, затем `issue-<номер>-<ветка фазы>`. Если ветка задачи уже есть после прошлого стопа, скрипт переключается на нее.
4. Агент меняет файлы и дописывает [progress.md](../ralph/progress.md).
5. Скрипт проверяет, что дерево грязное, гоняет команды конфига и делает commit. Лог попытки - `check-N.log`. Падение проверки или хука на коммите - красная проверка.
6. `done`, зелено и успешный commit - `merge --no-ff` в фазу, push, галочки только у критериев из `summary`, close issue.
7. `done` и красно - возврат в ту же сессию Grok через `--resume` с [`ralph-fix.md`](../../tools/ralph/ralph-fix.md) и хвостом лога. Не больше `maxFixAttempts` возвратов. `blocked` и `failed` после resume обрабатываются так же, как после первого запуска.
8. Если `sessionId` нет или resume упал - один холодный старт с логом проверки, причина пишется в `run.log`.
9. `blocked` - метка и комментарий, следующая задача.
10. `failed` или красная проверка после исчерпанных возвратов - комментарий, ветка задачи остается, цикл стоп.
11. Если ветка фазы впереди `main` - PR фазы, даже после стопа или если задачи закрыл прошлый прогон.

## Логи

Каталог `.ralph/runs/<время>/`:

- `run.log` - старт цикла и задачи, каждая команда `gh` / `git` / `grok` / Postman (`start`, затем `exit` и длительность), `stopReason` Grok, статус отчета и проверок;
- `issue-<номер>/prompt-N.md` - задание агенту на попытке N;
- `issue-<номер>/events-N.jsonl` - поток Grok, пишется пока агент работает;
- `issue-<номер>/report-N.json` - текст, из которого скрипт достает отчет;
- `issue-<номер>/agent-N.log` - stdout и stderr Grok этой попытки;
- `issue-<номер>/check-N.log` - полный вывод проверок и коммита.

Пока цикл идет, терминал Ralph печатает только короткие шаги (`ralph: run ...`, задача, grok, проверки). Подробности смотри во втором окне из корня репо.

Последний прогон, без смеси старых логов:

```bash
ls -1dt .ralph/runs/*/
tail -f .ralph/runs/<время>/run.log
```

Пока `grok` думает, в `run.log` уже есть строка `... start`, а строка `exit=` появится в конце. Живой ход агента:

```bash
tail -f .ralph/runs/<время>/issue-<номер>/events-1.jsonl
```

`tail -f .ralph/runs/*/run.log` тоже работает, но склеивает все прошлые запуски. Для текущего цикла бери конкретную папку `<время>`.

После стопа сначала `run.log`, затем `events-N.jsonl` и `report-N.json`. Если агент оборвался, в комментарии issue будет `stopReason` или текст ошибки Grok, не только код выхода.

Журнал для следующей итерации - [docs/ralph/progress.md](../ralph/progress.md), он в git.
