import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { billedTokens, firstResultLine, parseGrokUsage, renderSummary, type StopReason } from "./summary.ts";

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

describe("firstResultLine", () => {
  it("оставляет первый абзац целиком, даже длиннее 240 символов", () => {
    const summary =
      "На широком экране список показывает саммари, подготовку или ошибку внутри карточки при наведении и фокусе клавиатуры; на узком экране блок скрыт. Пока у владельца есть pending-саммари, список опрашивает текущую страницу и легкий запрос summary_status=pending&poll=1 без HTML и без UI-фильтра. OpenAPI обновлен, make check зеленый.\n\n### Закрытые критерии\n\n- hover";
    const line = firstResultLine(summary);
    assert.ok(line.length > 240);
    assert.equal(
      line,
      "На широком экране список показывает саммари, подготовку или ошибку внутри карточки при наведении и фокусе клавиатуры; на узком экране блок скрыт. Пока у владельца есть pending-саммари, список опрашивает текущую страницу и легкий запрос summary_status=pending&poll=1 без HTML и без UI-фильтра. OpenAPI обновлен, make check зеленый.",
    );
    assert.doesNotMatch(line, /Закрытые критерии/);
  });

  it("схлопывает переносы первого абзаца в одну строку", () => {
    assert.equal(firstResultLine("сделал\nstub"), "сделал stub");
  });
});

describe("renderSummary", () => {
  const reasons: StopReason[] = ["задачи кончились", "лимит итераций", "maxMinutes", "maxTokens", "предохранитель", "preflight", "ошибка раннера"];

  it("пишет все причины остановки и пустые списки", () => {
    for (const stopReason of reasons) {
      const text = renderSummary({
        feature: "demo-feature",
        phase: "2",
        phaseTitle: "Фаза 2. Чтение статьи",
        branch: "demo-feature-phase-2",
        startedAt: 0, endedAt: 60_000, usage: { input: 1, cache: 2, output: 3 },
        closed: [], blocked: [], failed: [], leftover: [], blockingLeft: [], closedP1: 0,
        checkReturns: 0, reviewReturns: 0, stopReason,
      });
      assert.match(text, /# Фаза 2. Чтение статьи/);
      assert.match(text, /фича: demo-feature/);
      assert.match(text, /ветка: demo-feature-phase-2/);
      assert.match(text, /токены: вход 1, кэш 2, выход 3/);
      assert.match(text, /## Что сделано\n\n- нет/);
      assert.match(text, /## Закрытые задачи\n\n- нет/);
      assert.match(text, /## Blocked\n\n- нет/);
      assert.match(text, /## ralph-failed\n\n- нет/);
      assert.match(text, /## Прогон\n\n- время:/);
      assert.match(text, new RegExp(`причина остановки: ${stopReason}`));
    }
  });

  it("кладет blocked и ralph-failed с причиной в одну строку", () => {
    const text = renderSummary({
      feature: "demo-feature",
      phase: "2",
      phaseTitle: "Фаза 2",
      branch: "demo-feature-phase-2",
      startedAt: 0, endedAt: 0, usage: { input: 0, cache: 0, output: 0 },
      closed: [{ line: "#11 stub", result: "сделал stub" }],
      blocked: [{ line: "#12 wait", reason: "нужен\nчеловек" }],
      failed: [{ line: "#13 bad", reason: "нет прогресса" }],
      leftover: [{ issue: 11, file: "agent-change.txt", title: "мелочь", priority: 2 }],
      blockingLeft: [{ issue: 13, file: "agent-change.txt", title: "блокер", priority: 1 }],
      closedP1: 2,
      checkReturns: 2, reviewReturns: 1,
      stopReason: "предохранитель", stopDetail: "2 ralph-failed подряд",
    });
    assert.match(text, /## Что сделано\n\n- сделал stub/);
    assert.match(text, /#11 stub - сделал stub/);
    assert.match(text, /#12 wait: нужен человек/);
    assert.match(text, /#13 bad: нет прогресса/);
    assert.match(text, /P0\/P1 к мержу: `#13` `agent-change.txt` - блокер/);
    assert.match(text, /найдено и закрыто P1: 2/);
    assert.match(text, /P2\/P3, можно поправить до мержа: `#11` `agent-change.txt` - мелочь/);
    assert.match(text, /## Прогон[\s\S]*возвраты от проверок: 2/);
    assert.match(text, /возвраты от ревью: 1/);
    assert.doesNotMatch(text, /## ralph-failed\n\n- нет\n- возвраты/);
  });
});
