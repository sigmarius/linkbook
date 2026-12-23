# Playwright CLI в Linkbook

Инструмент для управления браузером из терминала и из чата с агентом: открыть страницу, сделать snapshot, кликнуть, заполнить форму, снять скриншот. Удобен для проверки UI frontend и ручной отладки сценариев без написания полноценного e2e-теста.

Frontend: `http://localhost:3000`  
API health: `http://localhost:8080/health`  
API docs (ReDoc): `http://localhost:8080/docs/`

Конфиг проекта: [`.playwright/cli.config.json`](../../.playwright/cli.config.json).  
Skill агента (команды и детали): [`.agents/skills/playwright-cli/SKILL.md`](../../.agents/skills/playwright-cli/SKILL.md).  
Правило агента про видимое окно: [`.cursor/rules/playwright-cli.mdc`](../../.cursor/rules/playwright-cli.mdc).

## Установка

Нужны Node.js и npm.

```bash
npm install -g @playwright/cli@latest
playwright-cli --version
```

Если глобальной команды нет, локальный вариант (Playwright 1.59+):

```bash
npx --no-install playwright --version
# дальше вместо playwright-cli:
npx playwright cli open http://localhost:3000 --headed
```

Браузеры Playwright (если CLI попросит):

```bash
npx playwright install chrome
```

## Конфиг репозитория

Файл `.playwright/cli.config.json` задает канал Chrome, viewport и таймауты для сессий из корня репо. Менять его имеет смысл при смене устройства/viewport или политики таймаутов для всей команды.

По умолчанию `open` без флагов может идти в **headless** - страница есть у агента, но окна на экране нет. Для совместной работы с человеком всегда добавляй `--headed`.

## Базовое использование

Из корня репозитория, при поднятом стеке (`docker compose up`):

```bash
# видимое окно Chrome с главной
playwright-cli open http://localhost:3000 --headed --browser=chrome

# снимок accessibility-дерева (refs для кликов)
playwright-cli snapshot

# клик / ввод по ref из snapshot
playwright-cli click e15
playwright-cli fill e5 "text"

# скриншот проверки UI
playwright-cli screenshot --filename=docs/tmp/pr-screenshots/page.png

# закрыть сессию
playwright-cli close
```

Несколько сессий - флаг `-s=имя`. Список: `playwright-cli list` / `playwright-cli list --all`.

## Headed vs headless

| Режим | Как | Что видит человек |
|-------|-----|-------------------|
| Headless | `open` без `--headed` | Ничего; агент все равно получает snapshot/URL |
| Headed | `open … --headed` | Отдельное окно Chrome (не обязательно вкладка в уже открытом профиле) |
| Attach | `attach --extension=…` или remote debugging | Вкладки в **твоем** уже запущенном браузере |

Для агента в Linkbook: если нужно показать страницу человеку - только headed (или явный attach).

## Подключение своего Chrome

### Через Playwright Extension

1. Установи [Playwright Extension](https://chromewebstore.google.com/detail/playwright-extension/mmlmfjhmonkocbjadbfplnigmagldckm) **в том профиле**, которым пользуешься.
2. Проверь профили: `playwright-cli list --all`.
3. Подключись:

```bash
# Default-профиль Chrome
playwright-cli attach --extension=chrome --session=linkbook --session-color=blue

# Другой профиль (имя каталога из list --all)
playwright-cli attach --cdp="extension://chrome/Profile 2" --session=linkbook --session-color=blue
```

4. После attach открывай URL через `goto`, не через `open`:

```bash
playwright-cli -s=linkbook goto http://localhost:3000
```

5. Отсоединиться: `playwright-cli -s=linkbook detach` (вкладки оставить) или `detach --close-tabs`.

Если extension в профиле не установлен, attach вернет ошибку со ссылкой на установку.

### Через remote debugging

1. В Chrome открой `chrome://inspect/#remote-debugging`.
2. Включи "Allow remote debugging for this browser instance".
3. Подключись:

```bash
playwright-cli attach --cdp=remote-debugging://chrome --session=linkbook
playwright-cli -s=linkbook goto http://localhost:3000
```

## Типичные сбои

- "Открыл, а вкладки нет" - почти всегда headless или отдельное headed-окно, а смотришь в другой профиль/окно. Проверь панель задач и `playwright-cli list --all` (`headed: true/false`).
- Attach "успешен", но вкладки нет - другой профиль Chrome или `open` после attach перезаписал сессию. Используй `goto` и тот же `-s=…`.
- Extension not found - поставь extension именно в активный профиль или включи remote debugging.

## Что не заменяет

Playwright CLI не заменяет unit/интеграционные тесты API и не обязан быть единственным e2e-слоем. Для Go-тестов см. [docs/rules/testing.md](../rules/testing.md).
