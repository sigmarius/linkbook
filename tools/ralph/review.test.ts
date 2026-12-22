import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseReviewConfig, parseReviewReport, renderReviewComment, reviewArgs, reviewSandboxProfile, verdict } from "./review.ts";
import { renderReviewFix, renderReviewPrompt } from "./review-prompt.ts";

const here = dirname(fileURLToPath(import.meta.url));

const empty = { summary: "ok", criteria: [], findings: [] };
const p1 = { priority: 1 as const, title: "баг", body: "ломает", file: "a.go", line: 4 };
const p2 = { priority: 2 as const, title: "имя", body: "стиль", file: "b.go", line: 2 };

describe("verdict", () => {
  it("находка P1 блокирует", () => {
    const got = verdict({ ...empty, findings: [p1] }, [0, 1]);
    assert.equal(got.outcome, "changes");
    assert.equal(got.blocking.length, 1);
  });

  it("только P2-P3 дает approve с неблокирующими", () => {
    const got = verdict({ ...empty, findings: [p2] }, [0, 1]);
    assert.equal(got.outcome, "approve");
    assert.equal(got.nonBlocking.length, 1);
    assert.equal(got.blocking.length, 0);
  });

  it("критерий met: false блокирует даже без находок", () => {
    const got = verdict({
      summary: "нет",
      criteria: [{ criterion: "сделать stub", met: false, evidence: "нет теста" }],
      findings: [],
    }, [0, 1]);
    assert.equal(got.outcome, "changes");
    assert.equal(got.unmet.length, 1);
  });

  it("пустой отчет дает approve", () => {
    const got = verdict(empty, [0, 1]);
    assert.equal(got.outcome, "approve");
    assert.deepEqual(got.blocking, []);
    assert.deepEqual(got.nonBlocking, []);
  });

  it("blockingPriorities из конфига учитываются", () => {
    const report = { ...empty, findings: [p2] };
    assert.equal(verdict(report, [0, 1]).outcome, "approve");
    assert.equal(verdict(report, [2]).outcome, "changes");
  });
});

describe("parseReviewReport", () => {
  it("принимает корректный отчет", () => {
    const report = parseReviewReport(JSON.stringify({
      summary: "чисто",
      criteria: [{ criterion: "сделать stub", met: true, evidence: "тест есть" }],
      findings: [p2],
    }));
    assert.equal(report.summary, "чисто");
    assert.equal(report.findings[0].priority, 2);
  });

  it("отвергает невалидный JSON, лишнее поле и priority вне 0-3", () => {
    assert.throws(() => parseReviewReport("не json"));
    assert.throws(() => parseReviewReport(JSON.stringify({ ...empty, extra: 1 })));
    assert.throws(() => parseReviewReport(JSON.stringify({
      ...empty,
      findings: [{ ...p1, priority: 4 }],
    })));
  });
});

describe("reviewArgs", () => {
  it("собирает read-only запуск без add-dir и resume", () => {
    const args = reviewArgs({ promptPath: "review-prompt-1.md", cwd: "/repo" });
    assert.deepEqual(args.slice(0, 4), ["--prompt-file", "review-prompt-1.md", "--sandbox", reviewSandboxProfile()]);
    assert.equal(args.includes("--add-dir"), false);
    assert.equal(args.includes("--resume"), false);
    assert.equal(args[args.indexOf("--tools") + 1], "read_file,grep,list_dir");
    assert.ok(args.includes("--always-approve"));
    assert.equal(reviewSandboxProfile(), process.platform === "win32" ? "off" : "read-only");
  });
});

describe("review templates", () => {
  it("подставляет поля в ralph-review.md", () => {
    const text = renderReviewPrompt({
      number: 11,
      title: "stub task",
      body: "тело задачи",
      diff: "review-1.diff",
      previous: "P1: старое",
    });
    assert.match(text, /ревьюер задачи #11: stub task/);
    assert.match(text, /тело задачи/);
    assert.match(text, /review-1.diff/);
    assert.match(text, /P1: старое/);
    assert.doesNotMatch(text, /\{\{/);
  });

  it("подставляет раздел ревью в ralph-fix.md", () => {
    const text = renderReviewFix(11, "критерий X\nP1 a.go:4 баг", "docs/ralph/progress/demo-feature-phase-2.md");
    assert.match(text, /Ревью задачи #11/);
    assert.match(text, /критерий X/);
    assert.match(text, /P1 a.go:4 баг/);
    assert.match(text, /docs\/ralph\/progress\/demo-feature-phase-2.md/);
    assert.match(text, /Не читай и не правь docs\/ralph\/progress\.md/);
    assert.doesNotMatch(text, /Внешняя проверка/);
    assert.doesNotMatch(text, /\{\{/);
  });
});

describe("parseReviewConfig", () => {
  it("без блока review ревью выключено", () => {
    assert.deepEqual(parseReviewConfig(undefined), { enabled: false, blockingPriorities: [0, 1] });
  });

  it("неверные приоритеты дают ошибку", () => {
    assert.throws(() => parseReviewConfig({ enabled: true, blockingPriorities: [0, 9] }), /blockingPriorities/);
    assert.throws(() => parseReviewConfig({ enabled: true, blockingPriorities: ["1"] }), /blockingPriorities/);
  });
});

describe("renderReviewComment", () => {
  it("approve без находок", () => {
    const report = { summary: "чисто", criteria: [{ criterion: "сделать stub", met: true, evidence: "тест есть" }], findings: [] };
    const text = renderReviewComment(report, 1, verdict(report, [0, 1]));
    assert.match(text, /Ревью, раунд 1/);
    assert.match(text, /\[!TIP\]/);
    assert.match(text, /\*\*approve\*\* - принято, вливается в ветку фазы/);
    assert.match(text, /✅ сделать stub\n {2}тест есть/);
    assert.doesNotMatch(text, /возвращено исполнителю/);
  });

  it("changes с невыполненным критерием и P1", () => {
    const report = {
      summary: "есть блокер",
      criteria: [{ criterion: "сделать stub", met: false, evidence: "нет теста" }],
      findings: [p1],
    };
    const text = renderReviewComment(report, 2, verdict(report, [0, 1]));
    assert.match(text, /Ревью, раунд 2/);
    assert.match(text, /\[!WARNING\]/);
    assert.match(text, /\*\*changes\*\* - возвращено исполнителю/);
    assert.match(text, /❌ сделать stub\n {2}нет теста/);
    assert.match(text, /`a.go:4` - баг/);
  });

  it("прошлые замечания исправлены частично", () => {
    const previous = verdict({
      summary: "было",
      criteria: [{ criterion: "сделать stub", met: false, evidence: "нет" }],
      findings: [p1, p2],
    }, [0, 1]);
    const report = {
      summary: "частично",
      criteria: [{ criterion: "сделать stub", met: true, evidence: "тест есть" }],
      findings: [p2],
    };
    const text = renderReviewComment(report, 2, verdict(report, [0, 1]), previous);
    assert.match(text, /исправлены:.*критерий сделать stub/);
    assert.match(text, /исправлены:.*a.go:4 баг/);
    assert.match(text, /не исправлены:.*b.go:2 имя/);
  });
});

describe("review.schema.json", () => {
  it("держит required и additionalProperties: false на всех уровнях", () => {
    const schema = JSON.parse(readFileSync(join(here, "review.schema.json"), "utf8")) as {
      additionalProperties: boolean;
      required: string[];
      properties: { criteria: { items: { additionalProperties: boolean; required: string[] } }; findings: { items: { additionalProperties: boolean; required: string[] } } };
    };
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, ["summary", "criteria", "findings"]);
    assert.equal(schema.properties.criteria.items.additionalProperties, false);
    assert.equal(schema.properties.findings.items.additionalProperties, false);
  });
});
