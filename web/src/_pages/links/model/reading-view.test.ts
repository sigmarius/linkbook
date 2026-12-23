import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatViewCount,
  mergeViewCount,
  resolveViewCount,
  scheduleReadingView,
} from "./reading-view.ts";

describe("formatViewCount", () => {
  it("shows the opening count on the card", () => {
    assert.equal(formatViewCount(0), "Просмотрено: 0");
    assert.equal(formatViewCount(3), "Просмотрено: 3");
  });

  it("starts missing counts at zero", () => {
    assert.equal(formatViewCount(undefined), "Просмотрено: 0");
  });
});

describe("scheduleReadingView", () => {
  it("records one visit after the effect stays mounted", async () => {
    let calls = 0;
    scheduleReadingView(() => {
      calls += 1;
    });
    await Promise.resolve();
    assert.equal(calls, 1);
  });

  it("does not record a visit that Strict Mode cancelled before the microtask", async () => {
    let calls = 0;
    const cancel = scheduleReadingView(() => {
      calls += 1;
    });
    cancel();
    scheduleReadingView(() => {
      calls += 1;
    });
    await Promise.resolve();
    assert.equal(calls, 1);
  });
});

describe("mergeViewCount", () => {
  it("keeps the incremented count if a slower GET returns the old value", () => {
    assert.equal(mergeViewCount(1, 0), 1);
    assert.equal(mergeViewCount(0, 1), 1);
  });
});

describe("resolveViewCount", () => {
  it("keeps the POST count when GET returns the old value before the card is on screen", () => {
    assert.equal(
      resolveViewCount({
        incoming: 2,
        pending: 3,
      }),
      3,
    );
  });

  it("keeps the POST count already shown if a slower GET returns the old value", () => {
    assert.equal(
      resolveViewCount({
        current: 3,
        incoming: 2,
        pending: 3,
      }),
      3,
    );
  });
});
