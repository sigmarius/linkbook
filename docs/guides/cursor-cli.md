# CLI Cursor в Linkbook

Терминальный агент Cursor сейчас называется Grok Build TUI. Команда - `grok`. Это тот же агент, что в редакторе и Agents Window: читает репозиторий, правит файлы, запускает команды, видит правила, скиллы и MCP. Рядом нет окна IDE, зато сессию можно открыть по SSH, вставить в скрипт или отдать Ralph.

Когда агентом управляет программа, а не человек или shell, смотри [cursor-sdk.md](cursor-sdk.md). Как Ralph зовет `grok`: [ralph-loop.md](ralph-loop.md). Где терминал среди других поверхностей Cursor: [cursor-orchestration.md](cursor-orchestration.md).

## Когда брать CLI

Для обычной правки в открытом Linkbook хватает редактора. CLI нужен, когда агента зовут снаружи:

- руками в терминале;
- одной командой в скрипте;
- шагом CI;
- с удаленной машины, где есть только shell;
- из другого приложения по ACP.

Пока хватает команды и флагов, оставайся на CLI. На SDK переходи, когда вокруг агента появляется программа: свой раннер, типизированный resume, отмена хода, свои tools.

## Подписка и вход

CLI тарифицируется из подписки аккаунта, как редактор. Для своей машины API-ключ не нужен: достаточно `grok login` или первого запуска `grok`. Расход идет из пула плана. Сторонние модели вроде Claude или GPT на части планов списываются отдельно с prepaid credit.

Ключ `XAI_API_KEY` - запасной путь для CI и скриптов, где нет сохраненной сессии. Ключ в репозиторий, правила и чат не писать.

Личный ключ из раздела API Keys документация относит к legacy CLI `cursor-agent` и к SDK. Терминальный `grok` входит через `grok login` или `XAI_API_KEY`.

## Установка

CLI ставится отдельно от desktop-приложения. Нужны аккаунт и терминал. На Windows подойдет PowerShell или WSL.

macOS, Linux, WSL:

```bash
curl -fsSL https://x.ai/cli/unified/install.sh | bash
```

Windows, PowerShell:

```powershell
irm https://x.ai/cli/unified/install.ps1 | iex
```

Если команда не находится, открой новое окно терминала.

```bash
grok --version
grok whoami
grok update
```

Старые установщики [cursor.com/install](https://cursor.com/install) относятся к legacy CLI `agent` / `cursor-agent`. Для текущей работы ставь unified CLI командами выше. Имя `agent` на части машин ведет в тот же Grok Build, что и `grok`. Скрипты Linkbook зовут именно `grok`.

## Авторизация

```bash
grok login
grok whoami
grok logout
```

| Где работаешь | Как войти |
| --- | --- |
| Свой компьютер | `grok` или `grok login` |
| SSH, контейнер, удаленный хост | `grok login --device-auth` |
| CI и скрипты без сохраненной сессии | переменная `XAI_API_KEY` |

Device code печатает URL и короткий код. Вход заканчиваешь на любом устройстве с браузером.

## Как пользоваться

### Интерактивно

```bash
cd your-project
grok
grok "Explain this repo."
grok --continue
grok --resume <session-id>
```

`@` указывает файл, `/` открывает команды, `!` запускает shell. `Shift+Tab` крутит режимы Agent, Plan, Ask, Auto и Always-approve. Сессии пишутся на диск сами. `--continue` берет последнюю сессию этой папки.

Правила проекта, `AGENTS.md`, скиллы и MCP CLI находит в той же рабочей копии, что и редактор. Что именно он подхватил: `grok inspect`.

Разрешения решают, можно ли запустить инструмент. Песочница ограничивает, что уже одобренный вызов может прочитать, записать и куда сходить в сеть. `deny` и хуки действуют даже в Always-approve.

### Headless, скрипты и Ralph

```bash
grok -p "Explain this codebase"
grok --prompt-file prompt.md --output-format streaming-json
grok --prompt-file prompt.md --resume <sessionId> --output-format streaming-json
```

`-p` / `--single` запускает один ход и выходит. Headless-ход сохраняется как сессия, поэтому следующий шаг может взять id и продолжить через `--resume`.

Форматы `--output-format`, которые нужны в этом репо:

- `plain` - обычный текст;
- `json` - один объект в конце;
- `streaming-json` - поток событий NDJSON. Так Ralph читает ход агента.

Ralph передает промпт файлом, `--always-approve` и `--output-format streaming-json`. На Linux и macOS исполнитель идет с профилем песочницы `ralph`, ревьюер - с `read-only` и allowlist tools. На Windows скрипт ставит `--sandbox off`: другой профиль там выключает always-approve. Подробности запуска: [ralph-loop.md](ralph-loop.md).

`--always-approve` снимает вопросы, но не снимает `deny` и хуки. Для CI лучше узкий allowlist, чем полный approve в папке с секретами.

### ACP

ACP, Agent Client Protocol, - открытый протокол между клиентом и агентом. Клиент - IDE или своя программа. Сервер - агент Grok Build.

```bash
grok agent stdio
```

Этот режим запускает агента без TUI: процесс читает JSON-RPC из stdin и пишет ответы в stdout. Руками его обычно не открывают, им пользуется клиент. Так JetBrains AI Chat подключает Grok Build: остаешься в IntelliJ или PyCharm, агент читает проект, правит файлы и запускает команды в терминале IDE.

Клиент стартует процесс, вызывает `initialize` и `authenticate`, открывает сессию через `session/new`, отдает задачу через `session/prompt` и читает поток `session/update`. Для скрипта чаще хватает `grok -p`. ACP берут, когда клиент должен управлять разговором как редактор. Расход идет из той же подписки.

## Частые команды и флаги

Полный набор конкретной версии: `grok --help` и `/help` внутри сессии.

| Команда или флаг | Зачем |
| --- | --- |
| `grok` | Интерактивный TUI |
| `grok -p "..."` | Один ход без TUI |
| `--prompt-file` | Промпт из файла |
| `--output-format` | `plain`, `json`, `streaming-json` |
| `--resume` / `--continue` | Продолжить сессию |
| `-m`, `--model` | Модель |
| `--sandbox` | Профиль песочницы или `enabled` / `disabled` |
| `--always-approve` | Не спрашивать подтверждение tools |
| `--allow`, `--deny` | Правила разрешений на этот запуск |
| `--tools`, `--disallowed-tools` | Оставить или убрать встроенные tools |
| `--worktree` | Отдельный git checkout |
| `grok inspect` | Правила, скиллы, MCP этой папки |
| `grok models` | Доступные модели |
| `grok usage` | Лимит плана |

## Что помнить

- Сначала смотри `grok --help` своей версии. Страницы docs короче установленной справки.
- Старые статьи про `agent login` и `CURSOR_API_KEY` описывают legacy CLI.
- Origin CLI - отдельный git-хостинг, к агентному `grok` он не относится.

## Источники

- Обзор TUI: https://docs.grok.com/build/overview
- Установка: https://docs.grok.com/build/agents-window/help/getting-started/install
- CLI reference: https://docs.grok.com/build/cli/reference
- Headless и ACP: https://docs.grok.com/build/cli/headless-scripting
- JetBrains через ACP: https://docs.grok.com/build/agents-window/integrations/jetbrains
