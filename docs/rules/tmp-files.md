# Временные файлы в `docs/tmp/`

`docs/tmp/` вне git. Сюда кладут рабочие файлы агента и локальные артефакты проверки. Постоянные выводы, инструкции и решения переносят в `guides/`, `rules/`, `decisions/`, `research/` или другой раздел под git.

Краткая ссылка для агента: [`.cursor/rules/tmp-files.mdc`](../../.cursor/rules/tmp-files.mdc).

## Правило

В корень `docs/tmp/` файлы не класть. Каждый временный файл, если он нужен, лежит в папке процесса, который его создает.

Имя папки - kebab-case, по процессу: `issues`, `implement`, `pr-review`. Если нужного процесса еще нет, завести новую папку с таким именем, а не писать файл рядом с `notes/` и `plans/`.

## Канонические папки

| Папка | Что класть |
|-------|------------|
| `plans/` | Операционный план текущей задачи |
| `notes/` | Напоминания агента между чатами |
| `tasks/` | Постановки задач для агента |
| `research/<slug>/` | Прототипы research, не отчеты |
| `playwright-videos/` | Демо-видео нового e2e-сценария |
| `pr-screenshots/` | Скриншоты проверки UI, в том числе для PR |
| `issues/` | Тела GitHub Issues и комментарий сдачи implement; `--body-file` для `gh issue create`, `gh issue edit` и `gh issue comment` |
| `implement/` | Тела PR; `--body-file` для `gh pr create` |
| `pr-review/` | Diff, JSON ревью и другие артефакты разбора PR |
| `scratch/` | Разовые вспомогательные скрипты без своего процесса |

`plans/`, `notes/`, `tasks/` и `research/` описаны еще и в skill `project-docs`. Этот документ их не отменяет.

## Примеры

```bash
gh issue create --title "Заголовок" --body-file docs/tmp/issues/issue-21.md
gh issue edit 21 --body-file docs/tmp/issues/issue-21-body.md
gh issue comment 21 --body-file docs/tmp/issues/issue-21-comment.md
gh pr create --body-file docs/tmp/implement/pr-body-issue-21.md
playwright-cli screenshot --filename=docs/tmp/pr-screenshots/login-375.png
```

Diff ревью: `docs/tmp/pr-review/pr-23.diff`. JSON ревью: `docs/tmp/pr-review/pr-23-review.json`.
