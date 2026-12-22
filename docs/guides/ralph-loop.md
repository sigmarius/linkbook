# Ralph Loop: как работать

Что это и зачем: [docs/ralph/README.md](../ralph/README.md). Чем Ralph отличается от Goal Cursor: [ralph-and-goal.md](ralph-and-goal.md).

## Предусловия

- Node из [`.nvmrc`](../../.nvmrc) (запуск `.ts` без сборки);
- `git`, `gh` с доступом к репозиторию, CLI `grok`;
- Docker, `.env`, собранные образы - для `make test`;
- чистое рабочее дерево;
- метка фазы на открытых issues: для `--phase N` это `phase-N`. Скилл [`issues`](../../.agents/skills/issues/SKILL.md) ставит ее при создании задач;
- GNU `make` для `make ralph` и для проверок из конфига. Если `make` нет в PATH, скрипт сам выполняет те же шаги, что `make check` и `make test`.

## Команды

```bash
make ralph PHASE=2
make ralph PHASE=3
node tools/ralph/ralph.ts --phase 2
node tools/ralph/ralph.ts --phase 3 --dry-run
node tools/ralph/ralph.ts --phase 2 --max-iterations 3
node tools/ralph/ralph.ts --phase 2 --skip-preflight
node --test tools/ralph/*.test.ts
```

Номер фазы задается только запуском. Конфиг и `Makefile` перед следующей фазой править не нужно: `--phase 3` берет issues с меткой `phase-3` и ветку `phase-3`. В `Makefile` по умолчанию `PHASE=2`, поэтому голый `make ralph` запускает фазу 2.

`--dry-run` выбирает задачу и печатает план команд, включая preflight, первый запуск Grok, `--resume` и команду ревьюера, ветки и агента не трогает.

`--skip-preflight` пропускает проверку окружения. Нужен для отладки, не для ночного прогона.

`--max-iterations` - целое положительное число без ведущих нулей. Иначе цикл останавливается с ошибкой.

Конфиг: [`tools/ralph/ralph.config.json`](../../tools/ralph/ralph.config.json) - общие для всех фаз `maxIterations`, `maxFixAttempts`, `maxConsecutiveFailures` (по умолчанию 2), необязательные `maxMinutes` и `maxTokens`, список `checks` и блок `review` (`enabled`, `blockingPriorities`). Метка issues и ветка фазы собираются из номера: `phase-{phase}`. Нет блока `review` или `enabled: false` - ревью выключено, после зеленых проверок сразу commit. Новые числовые поля - только целые положительные. Номер фазы - целое положительное без ведущих нулей.

## Кто что делает

Скрипт: выбор issue, ветки, commit, merge, push, комментарии, close, PR фазы, preflight и `summary.md`.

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

Промпт идет из файла: headless Grok не читает stdin. Отчет скрипт достает из финального ответа и проверяет через `report.ts`: поля `{status, summary, commit_message}`. Шаблон возврата после красной проверки и после ревью - [`tools/ralph/ralph-fix.md`](../../tools/ralph/ralph-fix.md). Usage одного вызова берется из `end.usage` (если `end` нет - из последнего события `usage`). Промежуточные нулевые `usage` не суммируются: иначе Windows-логи дали бы двойной счет.

Ревьюер - отдельный процесс, каждый раунд новая сессия, промпт [`tools/ralph/ralph-review.md`](../../tools/ralph/ralph-review.md):

```bash
grok --prompt-file review-prompt-1.md --sandbox read-only --always-approve --tools read_file,grep,list_dir --output-format streaming-json
```

На Windows команда та же, но `--sandbox off`: любой другой профиль снимает always-approve. Read-only там держат allowlist tools и `--deny` на Bash/Edit/Write. `--json-schema` в argv не ставим: схема действует на каждое сообщение хода и на ревью с чтением файлов часто дает пустой ответ без инструментов. Контракт отчета - [`tools/ralph/review.schema.json`](../../tools/ralph/review.schema.json), скрипт сам проверяет JSON.

Песочница: профиль `ralph` в [`tools/ralph/sandbox.toml`](../../tools/ralph/sandbox.toml) (`workspace` + запрет сети у дочерних процессов, `.git` только чтение). На Linux и macOS это ядерный барьер. На Windows песочница не включается; остаются deny-правила на `gh` и git-запись. Preflight, stash, `gh` и проверки идут с хоста и на Windows, и на Mac.

## Итерация

1. Чистое дерево, иначе стоп.
2. Ветка фазы от актуальной `main` или `origin/<фаза>`. На чистой ветке preflight гоняет все `checks` конфига в `preflight.log`. Красное - стоп, агент не запускается.
3. Открытые issues с меткой фазы. Список берется через REST `GET /repos/{owner}/{repo}/issues`, не через `gh issue list`: поиск GitHub после close может еще вернуть закрытую задачу. Перед стартом скрипт перечитывает `state` через `gh issue view` и пропускает все, что уже не `OPEN`. Номера, которые этот прогон уже закрыл, пометил `blocked` или `ralph-failed`, повторно не берутся. Дальше берутся номера из раздела "Зависимости". Подходит задача без `blocked` и без `ralph-failed`, у которой зависимости закрыты. Из таких - меньший номер.
4. Перед новой задачей проверяются `maxMinutes` и `maxTokens`, если они заданы. Текущую задачу лимит не обрывает.
5. Ветка `issue-<номер>-<ветка фазы>`. Если ветка задачи уже есть после прошлого стопа, скрипт переключается на нее.
6. Агент меняет файлы и дописывает [progress.md](../ralph/progress.md).
7. Скрипт проверяет, что дерево грязное, и гоняет команды конфига. Лог попытки - `check-N.log`. Падение проверки - красная проверка.
8. Если ревью включено и проверки зеленые, скрипт делает `git add -A`, пишет `review-N.diff` и запускает ревьюера. После раунда скрипт публикует комментарий в issue. Падение публикации пишется в `run.log` и задачу не валит. Approve - commit. Падение хука на коммите - красная проверка. Блокирующие находки или `met: false` - возврат исполнителю. `met` - ответ ревьюера по одному критерию готовности: `true`, если критерий выполнен и это видно по evidence; `false`, если нет. Вердикт `approve` / `changes` считает скрипт, не заголовок комментария. Комментарий ревью начинается с цветного итога: `approve` - блок TIP, `changes` - WARNING. Критерий и evidence стоят на разных строках.
9. `done`, зелено, ревью approve (или выключено) и успешный commit - `merge --no-ff` в фазу, push, галочки только у критериев из `summary`, close issue. В закрывающем комментарии строка "замечания ревью - выше". Критерии в этом комментарии идут списком. Скрипт сверяет их с чеклистом issue, поэтому внутри пункта может быть `;`.
10. `done` и красно или блокирующее ревью - перед возвратом считается хеш `git diff HEAD` вместе с неотслеживаемыми файлами. Тот же хеш, что перед прошлым возвратом - "нет прогресса". Иначе возврат в ту же сессию Grok через `--resume` с [`ralph-fix.md`](../../tools/ralph/ralph-fix.md). Не больше `maxFixAttempts` возвратов суммарно. `blocked` и `failed` после resume обрабатываются так же, как после первого запуска.
11. Если `sessionId` нет или resume упал - один холодный старт, причина пишется в `run.log`.
12. `blocked` - stash `ralph blocked #<номер>`, метка и комментарий, следующая задача. В счетчик неудач не входит.
13. `failed`, красная проверка или блокирующее ревью после исчерпанных возвратов, ревьюер упал после одного повтора, либо нет прогресса - stash `ralph failed #<номер>`, метка `ralph-failed`, комментарий с причиной и `git stash apply <sha>`, ветка задачи остается, следующая задача. Без валидного approve merge в фазу нет.
14. Две `ralph-failed` подряд - стоп прогона. Успешная задача обнуляет счетчик.
15. В конце, при любой остановке, пишется `summary.md`. Если ветка фазы впереди `main` - PR фазы с этим текстом или комментарий к уже открытому PR. Путь к `summary.md` - последняя строка в консоли.

Ветки `issue-<номер>-phase-N` после merge в фазу не удалять: они нужны для `blocked`, `ralph-failed`, повторного запуска и разбора PR фазы. После мержа PR фазы в `main` удалить ветку фазы и все ветки `issue-*-phase-N` этой фазы локально и на remote, если пользователь отдельно не попросил оставить ветку для разбора. Правило для любого PR: [pr-review.md](../rules/pr-review.md).

## Уведомление Windows

Toast приходит, когда остановился весь прогон Ralph, не после каждой issue. Пока цикл берет следующую задачу, уведомления нет.

Штатные остановки: задачи фазы кончились, сработал `--max-iterations`, `maxMinutes` или `maxTokens`.

Нештатные остановки: красный preflight, две `ralph-failed` подряд, ошибка раннера.

Одна `ralph-failed` или `blocked` цикл не останавливает: Ralph берет следующую задачу, toast не показывает.

В уведомлении фаза, причина остановки и путь к `summary.md`. `RALPH_NOTIFY=0` выключает toast. На других ОС уведомления нет. `--dry-run` toast не показывает. Если процесс убили так, что скрипт не успел записать `summary.md`, уведомления тоже не будет. Ошибка toast пишется в `run.log` и прогон не валит.

## Логи

Каталог `.ralph/runs/<время>/`:

- `run.log` - старт цикла и задачи, каждая команда `gh` / `git` / `grok` / Postman (`start`, затем `exit` и длительность), `stopReason` Grok, статус отчета и проверок, строка раунда ревью: номер, число находок по приоритетам, невыполненные критерии, итог `approve` / `changes`;
- `preflight.log` - вывод проверок окружения до первой задачи;
- `summary.md` - фаза, время, токены, закрытые, blocked и ralph-failed, число возвратов, причина остановки;
- `issue-<номер>/prompt-N.md` - задание агенту на попытке N;
- `issue-<номер>/events-N.jsonl` - поток Grok, пишется пока агент работает;
- `issue-<номер>/report-N.json` - текст, из которого скрипт достает отчет;
- `issue-<номер>/agent-N.log` - stdout и stderr Grok этой попытки;
- `issue-<номер>/check-N.log` - полный вывод проверок и коммита;
- `issue-<номер>/review-N.diff` - staged diff раунда ревью;
- `issue-<номер>/review-prompt-N.md` - промпт ревьюера;
- `issue-<номер>/review-N.jsonl` - поток Grok ревьюера;
- `issue-<номер>/review-N.json` - разобранный отчет ревьюера.

Пока цикл идет, терминал Ralph печатает только короткие шаги (`ralph: run ...`, задача, grok, проверки, ревью). Подробности смотри во втором окне из корня репо.

Последний прогон, без смеси старых логов:

```bash
ls -1dt .ralph/runs/*/
tail -f .ralph/runs/<время>/run.log
```

Расшифровка `ls -1dt .ralph/runs/*/`:

- `-1` - по одному имени в строке
- `-d` - сами каталоги, без содержимого внутри
- `-t` - сортировка по времени изменения, новые сверху
- `.ralph/runs/*/` - все подпапки в `.ralph/runs/`

На Windows те же команды работают в Git Bash. `summary.md` смотри в той же папке прогона.

Пока `grok` думает, в `run.log` уже есть строка `... start`, а строка `exit=` появится в конце. Живой ход агента:

```bash
tail -f .ralph/runs/<время>/issue-<номер>/events-1.jsonl
```

`tail -f .ralph/runs/*/run.log` тоже работает, но склеивает все прошлые запуски. Для текущего цикла бери конкретную папку `<время>`.

После стопа сначала `summary.md` и `run.log`, затем `events-N.jsonl`, `report-N.json` и файлы `review-N.*`. Если агент оборвался, в комментарии issue будет `stopReason` или текст ошибки Grok, не только код выхода.

Журнал для следующей итерации - [docs/ralph/progress.md](../ralph/progress.md), он в git.
