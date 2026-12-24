# Product Requirements (PRD)

## Что такое PRD

PRD (Product Requirements Document) - продуктовое описание фичи: проблема, кто и как пользуется, ожидаемое поведение, границы и критерии готовности.

Документ фиксирует **что** нужно сделать и **зачем**, без решений **как** реализовать (стек, схема БД, контракты API - это research, feature-plan и ADR).

## Зачем нужен

- Общий контракт до research и плана реализации: меньше выдуманных требований и расползания скоупа.
- История "что и зачем делали" остается в репозитории после релиза фичи.
- Вход для следующих шагов: research → feature-plan → issues → implement. Цепочка: [docs/guides/feature-delivery.md](../guides/feature-delivery.md).

## Как устроено в репо

| Что | Где |
|-----|-----|
| PRD фич | этот каталог `docs/prd/` (под git, навсегда) |
| План реализации фичи | [`docs/plans/`](../plans/) (под git, скилл feature-plan) |
| Задачи одной фазы | GitHub Issues, скилл [`issues`](../../.agents/skills/issues/) |
| Реализация задачи | ветка `issue/<номер>-<slug>`, Pull Request, комментарий сдачи и close при полной сдаче, скилл [`implement`](../../.agents/skills/implement/) |
| Операционный план задачи | `docs/tmp/plans/` (вне git, режим Plan Cursor) |
| Отчеты research | [`docs/research/`](../research/) (под git, скилл research) |
| Технические решения | [`docs/decisions/`](../decisions/) (ADR, скилл research) |

Пишется скиллом [`.agents/skills/prd/`](../../.agents/skills/prd/) через интервью с пользователем. Скилл запускается только по явному запросу, не на любую правку. Research по "Открытым вопросам" - скилл [`.agents/skills/research/`](../../.agents/skills/research/). План реализации по фазам - скилл [`.agents/skills/feature-plan/`](../../.agents/skills/feature-plan/) (только явный вызов; не режим Plan Cursor). Нарезка одной фазы на GitHub Issues - скилл [`.agents/skills/issues/`](../../.agents/skills/issues/) (только явный вызов). Реализация issue - скилл [`.agents/skills/implement/`](../../.agents/skills/implement/) (только явный вызов). Цепочка этапов: [docs/guides/feature-delivery.md](../guides/feature-delivery.md).

Шаблон разделов: [`.agents/skills/prd/references/template.md`](../../.agents/skills/prd/references/template.md).

## Именование и статусы

- Файл: `<kebab-slug>.md` (без даты в имени).
- `status` в frontmatter: `draft` → `accepted` → `done`.
