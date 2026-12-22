import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { duplicateSaveNotice } from "./duplicate-save.ts";

const existingId = "550e8400-e29b-41d4-a716-446655440000";
const otherId = "550e8400-e29b-41d4-a716-446655440001";

describe("duplicateSaveNotice", () => {
  it("highlights the existing card when it is on the current page", () => {
    assert.deepEqual(duplicateSaveNotice(existingId, [otherId, existingId]), {
      message: "Эта ссылка уже сохранена",
      highlightId: existingId,
    });
  });

  it("says the link is already in the library when the card is not on screen", () => {
    assert.deepEqual(duplicateSaveNotice(existingId, [otherId]), {
      message: "Эта ссылка уже в библиотеке",
    });
  });

  it("does not highlight when the duplicate response has no card id", () => {
    assert.deepEqual(duplicateSaveNotice(undefined, [existingId]), {
      message: "Эта ссылка уже в библиотеке",
    });
  });
});
