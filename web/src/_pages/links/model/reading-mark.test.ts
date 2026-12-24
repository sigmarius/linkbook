import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardIsRead, formatReadMark } from "./reading-mark.ts";

describe("cardIsRead", () => {
  it("treats only true as read", () => {
    assert.equal(cardIsRead(true), true);
    assert.equal(cardIsRead(false), false);
    assert.equal(cardIsRead(undefined), false);
  });
});

describe("formatReadMark", () => {
  it("shows the mark only for a read card", () => {
    assert.equal(formatReadMark(true), "Прочитано");
    assert.equal(formatReadMark(false), null);
    assert.equal(formatReadMark(undefined), null);
  });
});
