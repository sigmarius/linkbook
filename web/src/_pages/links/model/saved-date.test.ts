import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatSavedExact, formatSavedRelative } from "./saved-date.ts";

describe("formatSavedRelative", () => {
  const now = new Date(2026, 11, 22, 15, 0, 0);

  it("says today for a save on the current local day", () => {
    const saved = new Date(2026, 11, 22, 8, 10, 0).toISOString();
    assert.equal(formatSavedRelative(saved, now), "сегодня");
  });

  it("says yesterday for a save on the previous local day", () => {
    const saved = new Date(2026, 11, 21, 23, 50, 0).toISOString();
    assert.equal(formatSavedRelative(saved, now), "вчера");
  });

  it("counts calendar days with Russian plural forms", () => {
    assert.equal(
      formatSavedRelative(new Date(2026, 11, 20, 12, 0, 0).toISOString(), now),
      "2 дня назад",
    );
    assert.equal(
      formatSavedRelative(new Date(2026, 11, 19, 12, 0, 0).toISOString(), now),
      "3 дня назад",
    );
    assert.equal(
      formatSavedRelative(new Date(2026, 11, 17, 12, 0, 0).toISOString(), now),
      "5 дней назад",
    );
    assert.equal(
      formatSavedRelative(new Date(2026, 11, 1, 12, 0, 0).toISOString(), now),
      "21 день назад",
    );
  });
});

describe("formatSavedExact", () => {
  it("formats the local date and time for the hover hint", () => {
    const saved = new Date(2026, 11, 19, 10, 30, 0).toISOString();
    assert.equal(formatSavedExact(saved), "19.12.2026, 10:30");
  });
});
