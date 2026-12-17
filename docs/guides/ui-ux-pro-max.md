# UI/UX Pro Max

Скилл агента с локальной базой UI/UX-рекомендаций: стили, палитры, шрифты, UX-правила, иконки, анимации, гайдлайны под стек. Нужен, когда проектируешь или правишь интерфейс - чтобы решения опирались на конкретные паттерны, а не на общие догадки.

Источник: [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill).  
Для агента после установки смотри `SKILL.md` внутри папки скилла (в этом репо: [`.agents/skills/ui-ux-pro-max/SKILL.md`](../../.agents/skills/ui-ux-pro-max/SKILL.md)).

## Нужен ли тебе

**Да**, если:

- новая страница, лендинг, форма, дашборд или визуальный рефакторинг;
- выбор стиля, цветов, типографики, иконок, анимации;
- ревью UI на доступность, touch-цели, responsive, feedback форм;
- правки "как это выглядит / ощущается / двигается".

**Нет**, если задача только про бэкенд, API, БД, DevOps или скрипты без UI.

## Установка в новом проекте

Нужны Node.js/npm (для установки) и **Python 3.x** на машине (для `search.py`, без pip-зависимостей).

### Способ 1: skills CLI (рекомендуется)

Из корня целевого проекта:

```bash
npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max
```

CLI спросит, для каких агентов ставить (Cursor, Claude Code, …) и local vs global. Для Cursor в проекте обычно появляется папка вроде `.agents/skills/ui-ux-pro-max/` или `.cursor/skills/…` - смотри вывод установщика.

С флагом агента (пример для Cursor):

```bash
npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max -a cursor
```

### Способ 2: uipro CLI

```bash
npm install -g ui-ux-pro-max-cli
cd /path/to/your/project
uipro init --ai cursor
```

Другие агенты: `--ai claude`, `windsurf`, `copilot`, `opencode`, `universal`, `all` и т.д. Для всех проектов на машине добавь `--global`. Пакет на npm - `ui-ux-pro-max-cli` (команда `uipro`); старый `uipro-cli` не использовать.

### Другие варианты

Claude Code Marketplace, `gh skill install`, ручное копирование папки скилла - в [README upstream](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill). Для большинства случаев достаточно способа 1 или 2.

### Проверка после установки

В папке скилла должны быть как минимум `SKILL.md` и `scripts/search.py`. Затем:

```bash
python --version
# если не находится:
python3 --version
# Windows:
py -3 --version
```

## Требования Python (Windows и не только)

Поиск вызывается с хоста. В Docker для скилла обычно не поднимают.

Если `python` / `python3` не находится или на Windows открывается Microsoft Store - поставь Python с [python.org](https://www.python.org/downloads/), включи **Add python.exe to PATH**, перезапусти терминал и редактор. Опционально в конце установки: **Disable path length limit**.

Если в одном терминале `python --version` ок, а в другом "was not found" / предлагает Store - отключи App execution aliases для `python.exe` и `python3.exe`: Settings → Apps → Advanced app settings → App execution aliases. Иначе в PATH раньше настоящего Python может стоять заглушка WindowsApps.

## Как пользоваться через агента

В Cursor / Claude Code и похожих клиентах скилл обычно подхватывается сам на UI-задачах. Можно явно попросить, например:

- "Подбери design system для страницы закладок"
- "Проверь форму регистрации по UX: ошибки, фокус, a11y"
- "Найди палитру и шрифты под спокойный productivity-инструмент"
- "Дай рекомендации по анимации для hero на главной"

Обычно агент сначала собирает design system (`--design-system`), потом точечные домены (`ux`, `typography`, `color`, …) и гайдлайны стека.

## Ручной поиск

Запускай `search.py` из папки установленного скилла или передай абсолютный путь к скрипту. Примеры ниже - для типичного пути `.agents/skills/ui-ux-pro-max/` в корне проекта; подставь свой путь, если установщик положил скилл иначе.

```bash
# design system для новой страницы / направления
python .agents/skills/ui-ux-pro-max/scripts/search.py "bookmark manager productivity calm" --design-system -p "MyApp"

# точечный домен
python .agents/skills/ui-ux-pro-max/scripts/search.py "form error validation focus" --domain ux

# гайдлайны стека (подставь свой: nextjs, react, vue, …)
python .agents/skills/ui-ux-pro-max/scripts/search.py "suspense streaming" --stack nextjs
```

Полезные `--domain`: `style`, `product`, `color`, `typography`, `ux`, `landing`, `icons`, `gsap`, `chart`, `react`.

Сохранить design system в проект (только если нужно зафиксировать направление):

```bash
python .agents/skills/ui-ux-pro-max/scripts/search.py "…" --design-system --persist -p "MyApp" --output-dir .
```

Появится `design-system/<slug>/MASTER.md` (и при необходимости `pages/`). Существующий Master без явного `--force` не перезаписывается.

Детали контракта запросов и приоритетов правил - в `SKILL.md` скилла.

## Обновление

```bash
# через skills CLI (тот же add обновляет)
npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max

# или через uipro, если ставил им
uipro update
uipro update --global
```

Если в корне репо есть `skills-lock.json`, версия/хеш скилла могут фиксироваться там - после обновления имеет смысл закоммитить и lock, и файлы скилла (если они в git).

## В этом репозитории (Linkbook)

Каноническая копия: [`.agents/skills/ui-ux-pro-max/`](../../.agents/skills/ui-ux-pro-max/).  
Symlink для Grok: `.grok/skills/ui-ux-pro-max` → туда же (`.grok/` в git не коммитится).  
Версия в корневом [`skills-lock.json`](../../skills-lock.json).

Стек фронта - Next.js + React + Tailwind: при поиске по стеку уместны `--stack nextjs` или `--stack react` (и при необходимости `html-tailwind` / `shadcn`).

Примеры из корня репо:

```bash
python .agents/skills/ui-ux-pro-max/scripts/search.py "bookmark manager productivity calm" --design-system -p "Linkbook"
python .agents/skills/ui-ux-pro-max/scripts/search.py "form error validation focus" --domain ux
python .agents/skills/ui-ux-pro-max/scripts/search.py "suspense streaming" --stack nextjs
```

После правок UI - шаг UX в чеклисте [frontend-verification.md](../rules/frontend-verification.md) и [`web/AGENTS.md`](../../web/AGENTS.md).
