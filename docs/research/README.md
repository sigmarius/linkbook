# Research (отчеты по открытым вопросам PRD)

## Что здесь

Подробные отчеты исследования: варианты, сравнение, источники, результаты прототипов (текстом) и - после явного выбора пользователя - принятое решение по каждому вопросу.

Документ отвечает на **как можно решить** открытый вопрос PRD. Короткий канон выбора для плана реализации остается в [`docs/decisions/`](../decisions/) (ADR). Прототипы и их код в этот раздел не кладем - они во временном `docs/tmp/research/` (вне git).

## Зачем нужен

- Сохранить анализ под git: через полгода видно не только выбранный вариант, но и сравнение и источники.
- Не смешивать постоянный отчет с одноразовым прототипом.
- Дать feature-plan фон, не подменяя ADR.

## Как устроено в репо

| Что | Где |
|-----|-----|
| PRD фич | [`docs/prd/`](../prd/) (под git) |
| Отчет research | этот каталог `docs/research/<feature-slug>/` (под git) |
| Прототип research | `docs/tmp/research/<feature-slug>/` (вне git, на время фичи) |
| Принятые решения (ADR) | [`docs/decisions/`](../decisions/) (под git, навсегда) |
| План реализации фичи | [`docs/plans/`](../plans/) (под git, скилл feature-plan) |
| Задачи одной фазы | GitHub Issues, скилл [`issues`](../../.agents/skills/issues/) |
| Реализация задачи | ветка `issue/<номер>-<slug>`, Pull Request, комментарий сдачи и close при полной сдаче, скилл [`implement`](../../.agents/skills/implement/) |
| Операционный план задачи | `docs/tmp/plans/` (вне git, режим Plan Cursor) |

Пишется скиллом [`.agents/skills/research/`](../../.agents/skills/research/) только по явному запросу. План по фазам - скилл [`.agents/skills/feature-plan/`](../../.agents/skills/feature-plan/). Нарезка фазы на GitHub Issues - скилл [`.agents/skills/issues/`](../../.agents/skills/issues/). Реализация issue - скилл [`.agents/skills/implement/`](../../.agents/skills/implement/). Цепочка этапов: [docs/guides/feature-delivery.md](../guides/feature-delivery.md).

Шаблон отчета: [`.agents/skills/research/references/reference.md`](../../.agents/skills/research/references/reference.md).

## Именование и статусы

- Папка: `<kebab-slug>` (обычно тот же slug, что у PRD).
- Файл: `report.md` или отдельные файлы по вопросам.
- `status` в frontmatter: `proposed` ("Предложено") → `accepted` ("Принято") после явного выбора пользователя.
- Молчание пользователя выбором не считается.
- Пока статус "Предложено", ADR в `docs/decisions/` не пишем.
- Если отчет и ADR расходятся по сути решения - остановиться и не выбирать сторону.

Готовые отчеты:

- [link-processing-after-save/report.md](link-processing-after-save/report.md)
- [session-and-password-change/report.md](session-and-password-change/report.md)
- [articles-library-and-reading/report.md](articles-library-and-reading/report.md)
- [ai-article-summary/report.md](ai-article-summary/report.md)
