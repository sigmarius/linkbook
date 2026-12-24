# Plans (планы реализации фич)

## Что здесь

Планы реализации фич **по фазам**: архитектура, данные, контракт API, вертикальные срезы и проверки.

Документ фиксирует **как** будем внедрять уже согласованную фичу (после PRD и ADR), без кода и без пересмотра принятых решений.

Пишется **только** скиллом [`.agents/skills/feature-plan/`](../../.agents/skills/feature-plan/) по **явному** запросу пользователя (`feature-plan`, "план фичи", "план реализации по PRD", "сохрани план фичи"). Скилл не подменяет режим Plan в Cursor и не запускается сам на обычное планирование задачи.

Голое "сохрани план" сюда **не** относится - это операционный план в `docs/tmp/plans/` (User Rules / skill `project-docs`).

Запись файлов в эту папку - из **Agent mode** (после утверждения каркаса). В Ask / Plan mode агент оставляет полный текст в чате и путь, без записи на диск.

## Чем отличается от `docs/tmp/plans/`

| | `docs/plans/` (эта папка) | `docs/tmp/plans/` |
|--|---------------------------|-------------------|
| Назначение | План реализации фичи по фазам из PRD + ADR | Операционный план текущей задачи в чате (режим Plan Cursor, Build, "сохрани план") |
| Кто пишет | Скилл `feature-plan` | Агент по User Rules / skill `project-docs` |
| Git | Под git, остается в репозитории | Вне git (`docs/tmp/` в `.gitignore`) |
| Режим записи | Agent mode | Plan mode (принятие) / Ask mode по просьбе "сохрани план" |
| Срок жизни | Пока фича и история внедрения нужны команде | На время задачи; можно удалить после |
| Вход | PRD + `docs/decisions/` + код встройки; отчет `docs/research/` - фон | Произвольная задача чата |

Не клади сюда снимки режима Plan и не пиши feature-plan в `docs/tmp/plans/`.

## Как устроено в репо

| Что | Где |
|-----|-----|
| PRD фич | [`docs/prd/`](../prd/) |
| Отчеты research | [`docs/research/`](../research/) |
| Технические решения | [`docs/decisions/`](../decisions/) |
| План реализации фичи | этот каталог `docs/plans/` |
| Операционный план задачи | `docs/tmp/plans/` (вне git) |
| Задачи одной фазы | GitHub Issues, скилл [`issues`](../../.agents/skills/issues/) |
| Реализация задачи | ветка `issue/<номер>-<slug>`, Pull Request, комментарий сдачи и close при полной сдаче, скилл [`implement`](../../.agents/skills/implement/) |

Шаблон разделов: [`.agents/skills/feature-plan/references/template.md`](../../.agents/skills/feature-plan/references/template.md).

После принятого плана одну фазу режет на GitHub Issues скилл [`.agents/skills/issues/`](../../.agents/skills/issues/) - только по явному запросу. Скилл можно вызвать отдельно по пути к плану. Реализация issue - скилл [`.agents/skills/implement/`](../../.agents/skills/implement/) (только явный вызов). Цепочка этапов: [docs/guides/feature-delivery.md](../guides/feature-delivery.md).

## Именование и статусы

- Файл: `<kebab-slug>.md` (обычно тот же slug, что у PRD; без даты в имени).
- `status` в frontmatter: `draft` → `accepted` → `done`.
