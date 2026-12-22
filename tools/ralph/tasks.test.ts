import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatIssueComment, formatPhasePrBody, parseDependencies, pickNext, tickReadyCriteria, type Issue } from "./tasks.ts";

function issue(partial: Partial<Issue> & { number: number }): Issue {
  return {
    title: partial.title || `t${partial.number}`,
    body: partial.body || "## Зависимости\n\nнет\n",
    labels: partial.labels || [],
    number: partial.number,
  };
}

describe("parseDependencies", () => {
  it("читает markdown-ссылки и несколько номеров только из раздела", () => {
    const body = [
      "## Что сделать",
      "см #1",
      "## Зависимости",
      "Задача зависит от [#12](https://example.test/12)",
      "Задача зависит от #15",
      "## Вне задачи",
      "#99",
    ].join("\n");
    assert.deepEqual(parseDependencies(body), { ok: true, deps: [12, 15] });
  });

  it("слово нет значит зависимостей нет", () => {
    assert.deepEqual(parseDependencies("## Зависимости\n\nнет\n\n## Вне задачи\nнет"), { ok: true, deps: [] });
  });

  it("пустой раздел без нет не подходит", () => {
    assert.equal(parseDependencies("## Зависимости\n\n\n## Вне задачи\nx").ok, false);
  });
});

describe("pickNext", () => {
  it("пропускает blocked и открытые зависимости, берет меньший номер", () => {
    const issues = [
      issue({ number: 4, labels: [{ name: "blocked" }] }),
      issue({ number: 5, body: "## Зависимости\n\nЗадача зависит от #3\n" }),
      issue({ number: 8 }),
      issue({ number: 6 }),
    ];
    const picked = pickNext(issues, { 3: "OPEN" });
    assert.equal(picked?.number, 6);
  });

  it("пропускает ralph-failed так же, как blocked", () => {
    const issues = [
      issue({ number: 4, labels: [{ name: "ralph-failed" }] }),
      issue({ number: 7, labels: [{ name: "blocked" }] }),
      issue({ number: 9 }),
    ];
    assert.equal(pickNext(issues, {})?.number, 9);
  });

  it("возвращает null если подходящих нет", () => {
    const picked = pickNext([issue({ number: 2, labels: [{ name: "blocked" }] })], {});
    assert.equal(picked, null);
  });
});

describe("tickReadyCriteria", () => {
  it("ставит галочки только в критериях готовности", () => {
    const body = [
      "## Что сделать",
      "- [ ] не критерий",
      "## Критерии готовности",
      "- [ ] первый",
      "- [x] уже готов",
      "## Проверка",
      "- [ ] тоже не критерий",
    ].join("\n");
    const next = tickReadyCriteria(body, "закрыл: первый");
    assert.match(next, /## Что сделать\n- \[ \] не критерий/);
    assert.match(next, /- \[x\] первый/);
    assert.match(next, /- \[x\] уже готов/);
    assert.match(next, /## Проверка\n- \[ \] тоже не критерий/);
  });

  it("не отмечает критерий, которого нет в summary", () => {
    const body = "## Критерии готовности\n- [ ] первый\n- [ ] второй\n";
    const next = tickReadyCriteria(body, "закрыл: первый");
    assert.match(next, /- \[x\] первый/);
    assert.match(next, /- \[ \] второй/);
  });
});

describe("formatIssueComment", () => {
  it("раскладывает summary в абзац и список критериев", () => {
    const text = formatIssueComment(
      "Добавлен GET /api/links/{id}. Без Bearer ответ 401. Закрытые критерии: Без Bearer запрос карточки отклоняется; Из списка открывается чтение ready-карточки.",
    );
    assert.equal(
      text,
      [
        "## Ralph",
        "",
        "> [!NOTE]",
        "> Задача закрыта, критерии ниже.",
        "",
        "Добавлен GET /api/links/{id}. Без Bearer ответ 401.",
        "",
        "### Закрытые критерии",
        "",
        "- Без Bearer запрос карточки отклоняется",
        "- Из списка открывается чтение ready-карточки",
        "",
      ].join("\n"),
    );
  });

  it("режет критерии по точке с запятой даже если рядом заметка ревью", () => {
    const text = formatIssueComment(
      "Сделал сессию. Закрытые критерии: После входа остается в аккаунте; Шапка показывает email\n\nзамечания ревью - выше",
    );
    assert.match(text, /- После входа остается в аккаунте\n- Шапка показывает email\n/);
    assert.match(text, /\nзамечания ревью - выше\n/);
    assert.doesNotMatch(text, /email замечания ревью/);
    assert.doesNotMatch(text, /- замечания ревью/);
  });

  it("не режет критерий, если точка с запятой внутри пункта чеклиста", () => {
    const issueBody = [
      "## Критерии готовности",
      "- [ ] Логин отдает access_token; Postman проходит",
      "- [ ] Шапка показывает email",
      "## Зависимости",
      "нет",
    ].join("\n");
    const text = formatIssueComment(
      "Сделал сессию. Закрытые критерии: Логин отдает access_token; Postman проходит; Шапка показывает email\n\nзамечания ревью - выше",
      issueBody,
    );
    assert.match(text, /- Логин отдает access_token; Postman проходит\n- Шапка показывает email\n/);
    assert.doesNotMatch(text, /^- Postman проходит$/m);
    assert.match(text, /\nзамечания ревью - выше\n/);
    assert.doesNotMatch(text, /email замечания ревью/);
  });

  it("сохраняет причину стопа без списка критериев", () => {
    assert.equal(formatIssueComment("проверка красная после повтора\nагент не закрыл сценарий"), "## Ralph\n\nпроверка красная после повтора\nагент не закрыл сценарий\n");
  });
});

describe("formatPhasePrBody", () => {
  it("пишет закрытые задачи списком и не дублирует номер", () => {
    const text = formatPhasePrBody(
      ["#17 Из списка открывается чтение готовой статьи", "#17 Из списка открывается чтение готовой статьи", "#18 При ошибке и обработке чистый текст статьи недоступен"],
      "demo-feature-phase-2",
    );
    assert.equal(
      text,
      [
        "## Закрытые задачи",
        "",
        "- #17 Из списка открывается чтение готовой статьи",
        "- #18 При ошибке и обработке чистый текст статьи недоступен",
        "",
        "Ветка фазы: `demo-feature-phase-2`",
        "",
      ].join("\n"),
    );
  });
});
