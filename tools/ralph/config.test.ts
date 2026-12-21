import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  budgetStop,
  loadConfig,
  parseChecks,
  parseMaxConsecutiveFailures,
  parseMaxFixAttempts,
  parseMaxIterationsFlag,
  parseOptionalPositiveInt,
  parsePhase,
  phaseNames,
} from "./config.ts";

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

describe("phase", () => {
  it("принимает номер любой фазы", () => {
    assert.equal(parsePhase("2"), "2");
    assert.equal(parsePhase("3"), "3");
    assert.deepEqual(phaseNames("3"), { label: "phase-3", branch: "phase-3" });
  });

  it("отклоняет пустой и опасный для git номер", () => {
    assert.throws(() => parsePhase(""), /фаза/);
    assert.throws(() => parsePhase("0"), /фаза/);
    assert.throws(() => parsePhase("02"), /фаза/);
    assert.throws(() => parsePhase("phase-2"), /фаза/);
    assert.throws(() => parsePhase("../x"), /фаза/);
    assert.throws(() => parsePhase("2/evil"), /фаза/);
  });

  it("max-iterations принимает только целое положительное число", () => {
    assert.equal(parseMaxIterationsFlag("3"), 3);
    assert.throws(() => parseMaxIterationsFlag("abc"), /max-iterations/);
    assert.throws(() => parseMaxIterationsFlag("0"), /max-iterations/);
    assert.throws(() => parseMaxIterationsFlag("02"), /max-iterations/);
    assert.throws(() => parseMaxIterationsFlag("1.5"), /max-iterations/);
  });
});

describe("loadConfig", () => {
  it("фаза 3 берет метку и ветку из номера, без записи в конфиге", () => {
    const cfg = loadConfig("3");
    assert.equal(cfg.label, "phase-3");
    assert.equal(cfg.branch, "phase-3");
    assert.equal(cfg.maxIterations, 10);
    assert.deepEqual(cfg.checks, ["make check", "make test"]);
  });

  it("checks обязателен и должен быть массивом строк", () => {
    assert.throws(() => parseChecks(undefined), /checks/);
    assert.throws(() => parseChecks([]), /checks/);
    assert.throws(() => parseChecks(["make check", 1]), /checks/);
    const dir = mkdtempSync(join(tmpdir(), "ralph-cfg-"));
    const path = join(dir, "ralph.config.json");
    writeFileSync(path, JSON.stringify({
      maxIterations: 10,
      maxFixAttempts: 3,
      checks: ["make check"],
    }));
    const prev = process.env.RALPH_CONFIG;
    process.env.RALPH_CONFIG = path;
    try {
      const cfg = loadConfig("4");
      assert.equal(cfg.branch, "phase-4");
      assert.deepEqual(cfg.checks, ["make check"]);
    } finally {
      if (prev === undefined) delete process.env.RALPH_CONFIG;
      else process.env.RALPH_CONFIG = prev;
    }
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
