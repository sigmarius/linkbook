import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sameProgress } from "./git-park.ts";
import { fuseTripped, nextConsecutive, oneLine } from "./loop-fail.ts";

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

describe("oneLine", () => {
  it("оставляет причину blocked/ralph-failed целиком, даже длиннее 240 символов", () => {
    const reason =
      "Нельзя выбрать поведение: в PRD нет правила, что делать со старой ready-карточкой без саммари, если владелец уже нажал генерацию, а worker еще не успел взять задачу. Нужен ответ человека, какой статус показывать в списке и на чтении, и можно ли повторно запускать генерацию после такого тупика.";
    const line = oneLine(reason);
    assert.ok(line.length > 240);
    assert.equal(line, reason);
  });

  it("схлопывает переносы причины в одну строку", () => {
    assert.equal(oneLine("нужен\nчеловек"), "нужен человек");
  });
});

describe("нет прогресса", () => {
  it("одинаковый хеш стопает, разный продолжает", () => {
    assert.equal(sameProgress(null, "aaa"), false);
    assert.equal(sameProgress("aaa", "aaa"), true);
    assert.equal(sameProgress("aaa", "bbb"), false);
  });
});
