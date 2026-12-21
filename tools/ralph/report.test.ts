import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseReport } from "./report.ts";

describe("parseReport", () => {
  it("принимает корректный отчет", () => {
    const report = parseReport('{"status":"done","summary":"готово","commit_message":"feat: добавляет поле"}');
    assert.equal(report.status, "done");
    assert.equal(report.summary, "готово");
  });

  it("достает JSON из markdown-ограждения", () => {
    const report = parseReport("```json\n{\"status\":\"blocked\",\"summary\":\"нет adr\",\"commit_message\":\"chore: стоп\"}\n```");
    assert.equal(report.status, "blocked");
  });

  it("отвергает лишнее поле, плохой status и пустой summary", () => {
    assert.throws(() => parseReport('{"status":"done","summary":"ok","commit_message":"feat: x","extra":1}'));
    assert.throws(() => parseReport('{"status":"ready","summary":"ok","commit_message":"feat: x"}'));
    assert.throws(() => parseReport('{"status":"done","summary":"","commit_message":"feat: x"}'));
  });
});
