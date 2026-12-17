# Decisions (ADR)

## Что здесь

Архитектурные и технические решения (ADR): **что выбрали и почему**, плюс отвергнутые варианты.

Документ фиксирует итог research по одному открытому вопросу PRD. Подробный отчет, прототипы и сырые заметки сюда не кладем - они во временном `docs/tmp/research/` (вне git).

## Зачем нужен

- Память проекта: через полгода видно, почему взяли X, а не Y.
- Вход для плана реализации: скилл feature-plan опирается на принятые решения, а не на догадки.

## Как устроено в репо

| Что | Где |
|-----|-----|
| PRD фич | [`docs/prd/`](../prd/) (под git) |
| Отчет и прототипы research | `docs/tmp/research/` (вне git, на время фичи) |
| Принятые решения | этот каталог `docs/decisions/` (под git, навсегда) |
| План реализации фичи | [`docs/plans/`](../plans/) (под git, скилл feature-plan) |
| Операционный план задачи | `docs/tmp/plans/` (вне git, режим Plan Cursor) |

Пишется скиллом [`.agents/skills/research/`](../../.agents/skills/research/) после явного выбора пользователя. Скилл запускается только по явному запросу. План по фазам - скилл [`.agents/skills/feature-plan/`](../../.agents/skills/feature-plan/) (только явный вызов; не режим Plan Cursor).

Шаблон: [`.agents/skills/research/references/decision.md`](../../.agents/skills/research/references/decision.md).

## Именование и статусы

- Файл: `NNNN-short-slug.md` (сквозная нумерация, например `0001-text-extraction.md`).
- **Один открытый вопрос PRD - один файл решения.**
- `status` в frontmatter: `proposed` → `accepted`; при смене решения - новый файл, у старого `superseded by NNNN`.
- Принятый ADR не переписывать по месту.
