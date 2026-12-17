# UI/UX Pro Max в Linkbook

Скилл агента с локальной базой UI/UX-рекомендаций: стили, палитры, шрифты, UX-правила, иконки, анимации, гайдлайны под стек. Нужен, когда проектируешь или правишь интерфейс - чтобы решения опирались на конкретные паттерны, а не на общие догадки.

Источник: [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill).  
Каноническая копия в репо: [`.agents/skills/ui-ux-pro-max/`](../../.agents/skills/ui-ux-pro-max/).  
Детали для агента: [`.agents/skills/ui-ux-pro-max/SKILL.md`](../../.agents/skills/ui-ux-pro-max/SKILL.md).

## Когда нужен

- Новая страница, лендинг, форма, дашборд или визуальный рефакторинг
- Выбор стиля, цветов, типографики, иконок, анимации
- Ревью UI на доступность, touch-цели, responsive, feedback форм
- Правки "как это выглядит / ощущается / двигается"

Не нужен для чистого бэкенда, API, БД, DevOps и скриптов без UI.

В Linkbook стек фронта - Next.js + React + Tailwind: при поиске по стеку уместны `--stack nextjs` или `--stack react` (и при необходимости `html-tailwind` / `shadcn`).

## Как пользоваться через агента

Агент подхватывает скилл сам на UI-задачах. Можно явно попросить, например:

- "Подбери design system для страницы закладок Linkbook"
- "Проверь форму регистрации по UX: ошибки, фокус, a11y"
- "Найди палитру и шрифты под спокойный productivity-инструмент"
- "Дай рекомендации по анимации для hero на главной"

Обычно агент сначала собирает design system (`--design-system`), потом точечные домены (`ux`, `typography`, `color`, …) и гайдлайны стека.

## Требования

Нужен **Python 3.x** на машине (без pip-зависимостей). В Docker для скилла не поднимаем - поиск вызывается с хоста.

Проверка:

```bash
python --version
```

Если команда не находится или открывается Microsoft Store - поставь Python с [python.org](https://www.python.org/downloads/), включи **Add python.exe to PATH**, перезапусти терминал и Cursor. Опционально в конце установки: **Disable path length limit**.

Если `python --version` в одном терминале ок, а в другом пишет "was not found" / предлагает Store - отключи App execution aliases для `python.exe` и `python3.exe`: Settings → Apps → Advanced app settings → App execution aliases. Иначе в PATH раньше настоящего Python может стоять заглушка WindowsApps.

## Ручной поиск (из корня репо)

```bash
# design system для новой страницы / направления
python .agents/skills/ui-ux-pro-max/scripts/search.py "bookmark manager productivity calm" --design-system -p "Linkbook"

# точечный домен
python .agents/skills/ui-ux-pro-max/scripts/search.py "form error validation focus" --domain ux

# гайдлайны стека
python .agents/skills/ui-ux-pro-max/scripts/search.py "suspense streaming" --stack nextjs
```

Полезные `--domain`: `style`, `product`, `color`, `typography`, `ux`, `landing`, `icons`, `gsap`, `chart`, `react`.

Сохранить design system в проект (только если нужно зафиксировать направление):

```bash
python .agents/skills/ui-ux-pro-max/scripts/search.py "…" --design-system --persist -p "Linkbook" --output-dir .
```

Появится `design-system/linkbook/MASTER.md` (и при необходимости `pages/`). Существующий Master без явного `--force` не перезаписывается.

## Установка и обновление скилла

Уже лежит в `.agents/skills/ui-ux-pro-max/` (symlink для Grok: `.grok/skills/ui-ux-pro-max` → туда же; `.grok/` в git не коммитится).

Обновить из upstream:

```bash
npx skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill --skill ui-ux-pro-max
```

Версия фиксируется в корневом `skills-lock.json`.
