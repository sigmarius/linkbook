import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sameProgress } from "./git-park.ts";
import { fuseTripped, nextConsecutive } from "./loop-fail.ts";

describe("предохранитель", () => {
  it("неудача, успех, неудача не срабатывает", () => {
    let count = 0;
    count = nextConsecutive(count, "failed");
    count = nextConsecutive(count, "ok");
    count = nextConsecutive(count, "failed");
    assert.equal(count, 1);
    assert.equal(fuseTripped(count, 2), false);
  });

  it("две неудачи подряд срабатывают", () => {
    let count = nextConsecutive(0, "failed");
    count = nextConsecutive(count, "failed");
    assert.equal(fuseTripped(count, 2), true);
  });

  it("blocked не считается неудачей", () => {
    let count = nextConsecutive(0, "failed");
    count = nextConsecutive(count, "blocked");
    assert.equal(count, 1);
    assert.equal(fuseTripped(count, 2), false);
  });
});

describe("нет прогресса", () => {
  it("одинаковый хеш стопает, разный продолжает", () => {
    assert.equal(sameProgress(null, "aaa"), false);
    assert.equal(sameProgress("aaa", "aaa"), true);
    assert.equal(sameProgress("aaa", "bbb"), false);
  });
});
