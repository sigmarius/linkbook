# Cursor SDK в Linkbook

SDK нужен, когда агента вызывает программа: раннер, бот в CI, внутренний инструмент. Агент тот же, что у CLI: читает репозиторий, правит файлы, запускает команды. Разница в управлении: не флаги и разбор JSON, а типизированный API, resume по id, отмена хода и свои tools.

Пока хватает команды и флагов, оставайся на CLI: [cursor-cli.md](cursor-cli.md). Ralph в этом репозитории уже гоняет локального агента через `grok` и сам читает `streaming-json`. Cursor SDK сюда пока не подключен.

Продуктовые сводки статей в Linkbook - обычный вызов модели в воркере, не Cursor SDK. Продукт живет в `backend/` и `web/`. Инструменты вокруг него живут в `tools/`.

## Когда брать SDK

CLI бери, когда агента зовут снаружи: руками в терминале, одной командой в скрипте, шагом CI.

SDK бери, когда программа решает, кого запускать, хранит сессию, читает поток событий, отменяет ход, ходит в local и cloud одним API.

"Командной строки уже не хватает" здесь значит управление из кода, а не сила модели. Новые умения агента SDK сам по себе не добавляет.

| | CLI в скрипте | Cursor SDK |
| --- | --- | --- |
| Настройки | строка флагов | объект с типами |
| Результат | разбор потока JSON | типизированные события и итог прогона |
| Продолжение | `--resume` и session id | `Agent.resume(agentId)` |
| Отмена | убить процесс | `run.cancel()` или `AbortSignal` |
| Облако | отдельная поверхность | тот же `Agent.create({ cloud })` |
| Когда | скрипт на десяток строк | программа вокруг агента |

## Пакеты

TypeScript: `@cursor/sdk`. Пакет без `@` на npm нет. Нужен Node.js 22.13 или новее.

Python: `cursor-sdk`. Нужен Python 3.10 или новее.

Другие языки: SDK Bridge `cursor-sdk-bridge` или Cloud Agents REST API `/v1/agents`.

Весь Ralph в этом репозитории на TypeScript. Если когда-нибудь переписывать его на SDK, естественный выбор - `@cursor/sdk`. Отдельно ставить CLI `grok` для TypeScript SDK не обязательно: пакет сам несет локальный runtime.

## Вход и оплата

В отличие от CLI, SDK не подхватывает логин подписки из установленного приложения. Нужен API-ключ: переменная `CURSOR_API_KEY` или поле `apiKey` / `api_key`.

- Пользовательский ключ: Dashboard, API Keys.
- Ключ сервисного аккаунта команды: Team settings, Service accounts.
- Для интерактивного хоста есть `Cursor.auth.login()`: браузер, выпуск ключа, сохранение локально.

Ключ в репозиторий, правила и чат не писать. Для CI ключ кладут в секреты и передают явно.

Прогоны SDK идут по тем же правилам биллинга, что редактор и Cloud Agents. В usage dashboard они помечены тегом SDK.

## Установка

```bash
npm i @cursor/sdk
```

```bash
pip install cursor-sdk
```

Для локального store по умолчанию TypeScript SDK ждет `node:sqlite`. Если sqlite нет, задай `JsonlLocalAgentStore` или другой store.

## Первый запуск

Одноразовый сценарий: один промпт, один ответ.

```ts
import { Agent } from "@cursor/sdk";

const result = await Agent.prompt("Кратко: как устроен linkbook?", {
  apiKey: process.env.CURSOR_API_KEY!,
  model: { id: "composer-2.5" },
  local: { cwd: process.cwd() },
});
console.log(result.status, result.result);
```

`Agent.prompt` создает агента, шлет один промпт, ждет конец и сам делает dispose. Второго хода у этого контракта нет.

Долгий сценарий, где нужны стрим и follow-up:

```ts
import { Agent } from "@cursor/sdk";

await using agent = await Agent.create({
  apiKey: process.env.CURSOR_API_KEY!,
  model: { id: "composer-2.5" },
  local: { cwd: process.cwd() },
});

const run = await agent.send("Кратко: как устроен linkbook?");
for await (const event of run.stream()) {
  console.log(event.type);
}
const result = await run.wait();
console.log(result.result);
```

Всегда указывай `local` или `cloud` явно. Если оба поля пустые, SDK молча выбирает local.

Модель для локального агента в TypeScript нужна до первого `send()`. Список моделей: `Cursor.models.list()`. Для большинства интеграций в документации стоит `composer-2.5`. `{ id: "auto" }` отдает выбор серверу.

## Agent и Run

Агент - это сессия. Run - один ход после `agent.send`.

`agentId` появляется сразу после `Agent.create()`. Локальный id выглядит как `agent-<uuid>`, облачный - как `bc-<uuid>`. Сохрани id после create, иначе следующий процесс не к чему привязаться. Новый `Agent.create()` всегда начинает нового агента. Продолжить старый разговор можно только через сохраненный `agentId` и `Agent.resume`.

Что забрать из прогона:

| Что нужно | Где |
| --- | --- |
| Итоговый текст | `result.result` |
| Что агент делал | `run.stream()` или `run.conversation()` |
| Токены | `result.usage` |
| Статус | `finished`, `error`, `cancelled` |
| Облачный git | `result.git.branches[]` |

Два сбоя нельзя смешивать. Брошенный `CursorAgentError` значит, что прогон даже не стартовал: ключ, конфиг, сеть. `result.status === "error"` значит, что прогон шел и упал.

`wait()` вызывай почти всегда: иначе нет терминального статуса. Стрим можно не читать, если лог по ходу не нужен. Отмена: `run.cancel()` или `signal` в `send()`. На локальном агенте отмена прогона сама по себе не гасит уже запущенные фоновые команды. Их гасит `agent.close()` / dispose.

## Local и cloud

- Local: цикл на машине вызывающего, файлы с диска, можно трогать незакоммиченные правки. Подходит для CI, где checkout уже есть.
- Cloud: VM Cursor, свежий clone, прогон переживает обрыв клиента, можно открыть PR через `autoCreatePR`.

Один и тот же код `create` / `send` / `stream` / `wait` работает в обоих режимах. Часть опций только local: custom tools, `outputSchema`, `summarize()`, `tools`, `systemPrompt`.

Продолжение:

```ts
await using agent = await Agent.resume(savedAgentId, {
  apiKey: process.env.CURSOR_API_KEY!,
  model: { id: "composer-2.5" },
  local: { cwd: repo },
});
const run = await agent.send("Тесты упали, вот лог: ...");
await run.wait();
```

Runtime определяется по префиксу id: `bc-` - облако, иначе local. Локальное продолжение требует тот же `cwd` и то же хранилище. На resume заново передают `model`, inline `mcpServers`, `tools` и `systemPrompt`.

## Что легко забыть

- По умолчанию локальный SDK-агент песочницу не включает. Shell, edit и write в headless идут без вопроса человеку. Ограничить можно песочницей, Auto-review, хуками `.cursor/hooks.json` или allowlist `tools` / `disallowedTools`.
- `settingSources` по умолчанию пустой: грузятся только inline-опции. `"project"` подключает `.cursor/` репозитория. Из CLI это легко не заметить: там правила проекта подхватываются сами.
- Dispose обязателен. В TypeScript удобнее `await using`. Незакрытый локальный агент оставляет процессы, store и фоновые команды.
- `outputSchema` на `send()` есть в пакете 1.7.0, работает на локальном агенте и не на всех моделях. Перед внедрением сверь страницу docs и установленную версию.

## Ralph

Локальный headless-сценарий Ralph уже закрыт CLI: `grok`, `--prompt-file`, `--resume`, `streaming-json`. SDK имеет смысл смотреть, если хочется убрать ручной разбор стрима и получить типизированный resume и dispose. Переписывать цикл стоит только после отдельного решения.

## Источники

- TypeScript SDK: https://cursor.com/docs/sdk/typescript
- Python SDK: https://cursor.com/docs/sdk/python
- SDK Bridge: https://cursor.com/docs/sdk/bridge
- Changelog: https://cursor.com/docs/release-notes/sdk
