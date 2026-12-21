import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { billedTokens, parseGrokUsage, renderSummary, type StopReason } from "./summary.ts";

const usage = (input: number, output: number, cacheRead = 0, cacheCreate = 0) =>
  JSON.stringify({ type: "usage", usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheCreate } });

describe("parseGrokUsage", () => {
  it("берет end.usage и не суммирует промежуточные usage", () => {
    const jsonl = [
      usage(0, 0),
      usage(10, 4, 3, 1),
      JSON.stringify({ type: "end", usage: { input_tokens: 10, output_tokens: 4, cache_read_input_tokens: 3, cache_creation_input_tokens: 1 } }),
    ].join("\n");
    assert.deepEqual(parseGrokUsage(jsonl), { input: 10, cache: 4, output: 4 });
    assert.equal(billedTokens(parseGrokUsage(jsonl)), 14);
  });

  it("без событий возвращает нули", () => {
    assert.deepEqual(parseGrokUsage(""), { input: 0, cache: 0, output: 0 });
  });

  it("битую строку пропускает и берет последний usage без end", () => {
    const jsonl = ["not-json", usage(7, 2, 5), "{oops"].join("\n");
    assert.deepEqual(parseGrokUsage(jsonl), { input: 7, cache: 5, output: 2 });
  });
});

describe("renderSummary", () => {
  const reasons: StopReason[] = ["задачи кончились", "лимит итераций", "maxMinutes", "maxTokens", "предохранитель", "preflight", "ошибка раннера"];

  it("пишет все причины остановки и пустые списки", () => {
    for (const stopReason of reasons) {
      const text = renderSummary({
        phase: "2", startedAt: 0, endedAt: 60_000, usage: { input: 1, cache: 2, output: 3 },
        closed: [], blocked: [], failed: [], checkReturns: 0, reviewReturns: 0, stopReason,
      });
      assert.match(text, /фаза: 2/);
      assert.match(text, /токены: вход 1, кэш 2, выход 3/);
      assert.match(text, /## Закрытые\n\n- нет/);
      assert.match(text, /## Blocked\n\n- нет/);
      assert.match(text, /## ralph-failed\n\n- нет/);
      assert.match(text, new RegExp(`причина остановки: ${stopReason}`));
    }
  });

  it("кладет blocked и ralph-failed с причиной в одну строку", () => {
    const text = renderSummary({
      phase: "2", startedAt: 0, endedAt: 0, usage: { input: 0, cache: 0, output: 0 },
      closed: ["#11 stub"], blocked: [{ line: "#12 wait", reason: "нужен\nчеловек" }],
      failed: [{ line: "#13 bad", reason: "нет прогресса" }], checkReturns: 2, reviewReturns: 1,
      stopReason: "предохранитель", stopDetail: "2 ralph-failed подряд",
    });
    assert.match(text, /#12 wait: нужен человек/);
    assert.match(text, /#13 bad: нет прогресса/);
    assert.match(text, /возвраты от проверок: 2/);
    assert.match(text, /возвраты от ревью: 1/);
  });
});
