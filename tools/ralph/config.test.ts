import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { budgetStop, parseMaxConsecutiveFailures, parseMaxFixAttempts, parseOptionalPositiveInt } from "./config.ts";

describe("config numbers", () => {
  it("maxFixAttempts принимает только целое положительное число", () => {
    assert.equal(parseMaxFixAttempts(3), 3);
    assert.throws(() => parseMaxFixAttempts(0), /maxFixAttempts/);
    assert.throws(() => parseMaxFixAttempts(1.5), /maxFixAttempts/);
    assert.throws(() => parseMaxFixAttempts("3"), /maxFixAttempts/);
  });

  it("новые поля могут отсутствовать", () => {
    assert.equal(parseMaxConsecutiveFailures(undefined), 2);
    assert.equal(parseOptionalPositiveInt("maxMinutes", undefined), undefined);
    assert.equal(parseOptionalPositiveInt("maxTokens", null), undefined);
  });

  it("0 и дробь отвергаются", () => {
    assert.throws(() => parseMaxConsecutiveFailures(0), /maxConsecutiveFailures/);
    assert.throws(() => parseMaxConsecutiveFailures(1.2), /maxConsecutiveFailures/);
    assert.throws(() => parseOptionalPositiveInt("maxMinutes", 0), /maxMinutes/);
    assert.throws(() => parseOptionalPositiveInt("maxTokens", 2.5), /maxTokens/);
  });
});

describe("budgetStop", () => {
  it("без лимитов не останавливает", () => {
    assert.equal(budgetStop({ startedAt: 0, now: 10_000, billedTokens: 99 }), null);
  });

  it("срабатывает по времени и по токенам", () => {
    assert.equal(budgetStop({ startedAt: 0, now: 120_000, billedTokens: 0, maxMinutes: 2 }), "maxMinutes");
    assert.equal(budgetStop({ startedAt: 0, now: 1, billedTokens: 50, maxTokens: 50 }), "maxTokens");
  });
});
