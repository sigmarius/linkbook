# Decisions (ADR)

## Что здесь

Архитектурные и технические решения (ADR): **что выбрали и почему**, плюс отвергнутые варианты.

Документ фиксирует итог research по одному открытому вопросу PRD. Подробный отчет, сравнение и источники кладем в [`docs/research/`](../research/) (под git). Прототипы - во временном `docs/tmp/research/` (вне git). Сюда, в `docs/decisions/`, - только короткий канон выбора.

## Зачем нужен

- Память проекта: через полгода видно, почему взяли X, а не Y.
- Вход для плана реализации: скилл feature-plan опирается на принятые решения, а не на догадки.

## Как устроено в репо

| Что | Где |
|-----|-----|
| PRD фич | [`docs/prd/`](../prd/) (под git) |
| Отчет research | [`docs/research/`](../research/) (под git) |
| Прототипы research | `docs/tmp/research/` (вне git, на время фичи) |
| Принятые решения | этот каталог `docs/decisions/` (под git, навсегда) |
| План реализации фичи | [`docs/plans/`](../plans/) (под git, скилл feature-plan) |
| Задачи одной фазы | GitHub Issues, скилл [`issues`](../../.agents/skills/issues/) |
| Реализация задачи | ветка `issue/<номер>-<slug>`, Pull Request, комментарий сдачи и close при полной сдаче, скилл [`implement`](../../.agents/skills/implement/) |
| Операционный план задачи | `docs/tmp/plans/` (вне git, режим Plan Cursor) |

Пишется скиллом [`.agents/skills/research/`](../../.agents/skills/research/) после явного выбора пользователя. Скилл запускается только по явному запросу. План по фазам - скилл [`.agents/skills/feature-plan/`](../../.agents/skills/feature-plan/) (только явный вызов; не режим Plan Cursor). Нарезка фазы на GitHub Issues - скилл [`.agents/skills/issues/`](../../.agents/skills/issues/) (только явный вызов). Реализация issue - скилл [`.agents/skills/implement/`](../../.agents/skills/implement/) (только явный вызов). Цепочка этапов: [docs/guides/feature-delivery.md](../guides/feature-delivery.md).

Шаблон отчета research: [`.agents/skills/research/references/reference.md`](../../.agents/skills/research/references/reference.md). ADR повторяет сжато те же разделы: контекст, варианты, решение, последствия.

## Именование и статусы

- Файл: `NNNN-short-slug.md` (сквозная нумерация, например `0001-text-extraction.md`).
- **Один открытый вопрос PRD - один файл решения.**
- `status` в frontmatter: `proposed` → `accepted`; при смене решения - новый файл, у старого `superseded by NNNN`.
- Принятый ADR не переписывать по месту.
- Пока пользователь не выбрал вариант, ADR не создавать.
