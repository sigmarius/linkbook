import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatReadingTime } from "./reading-time.ts";

describe("formatReadingTime", () => {
  it("shows reading time only for a ready card", () => {
    assert.equal(formatReadingTime("ready", 4), "4 мин");
    assert.equal(formatReadingTime("processing", 4), null);
    assert.equal(formatReadingTime("error", 4), null);
  });

  it('shows "1 мин" when the estimate is below one minute or equal to 1', () => {
    assert.equal(formatReadingTime("ready", 0), "1 мин");
    assert.equal(formatReadingTime("ready", 1), "1 мин");
  });

  it("hides the estimate when a ready card has no minutes yet", () => {
    assert.equal(formatReadingTime("ready", undefined), null);
  });
});
