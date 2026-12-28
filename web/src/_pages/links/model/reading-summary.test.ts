import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  readingSummaryBlock,
  shouldContinueReadingPoll,
  summaryErrorText,
} from "./reading-summary.ts";

describe("shouldContinueReadingPoll", () => {
  it("keeps polling while extraction is processing", () => {
    assert.equal(
      shouldContinueReadingPoll({
        status: "processing",
        summary_status: "none",
      }),
      true,
    );
  });

  it("keeps polling a ready card while summary is pending", () => {
    assert.equal(
      shouldContinueReadingPoll({ status: "ready", summary_status: "pending" }),
      true,
    );
  });

  it("stops after summary is ready or failed", () => {
    assert.equal(
      shouldContinueReadingPoll({ status: "ready", summary_status: "ready" }),
      false,
    );
    assert.equal(
      shouldContinueReadingPoll({ status: "ready", summary_status: "error" }),
      false,
    );
    assert.equal(
      shouldContinueReadingPoll({ status: "ready", summary_status: "none" }),
      false,
    );
  });
});

describe("readingSummaryBlock", () => {
  it("hides the block when summary status is none", () => {
    assert.equal(readingSummaryBlock({ summary_status: "none" }), null);
  });

  it("shows preparing, ready text or a mapped error", () => {
    assert.deepEqual(readingSummaryBlock({ summary_status: "pending" }), {
      kind: "pending",
      text: "Саммари готовится...",
    });
    assert.deepEqual(
      readingSummaryBlock({
        summary_status: "ready",
        summary_text: "Короткий абзац.",
      }),
      { kind: "ready", text: "Короткий абзац." },
    );
    assert.deepEqual(
      readingSummaryBlock({
        summary_status: "error",
        summary_error_code: "summary_not_configured",
      }),
      { kind: "error", text: "Генерация саммари не настроена." },
    );
  });
});

describe("summaryErrorText", () => {
  it("maps machine codes to the four fixed phrases", () => {
    assert.equal(
      summaryErrorText("summary_not_configured"),
      "Генерация саммари не настроена.",
    );
    assert.equal(
      summaryErrorText("summary_invalid_key"),
      "Ключ генерации саммари не работает.",
    );
    assert.equal(
      summaryErrorText("summary_quota"),
      "Кончились токены или квота генерации саммари.",
    );
    assert.equal(
      summaryErrorText("summary_failed"),
      "Не удалось сгенерировать саммари. Попробуй позже.",
    );
    assert.equal(
      summaryErrorText("unknown"),
      "Не удалось сгенерировать саммари. Попробуй позже.",
    );
  });
});
