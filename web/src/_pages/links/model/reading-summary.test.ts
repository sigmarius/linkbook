import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cardCanGenerateSummary,
  listCardAfterSummaryStart,
  readingCardAfterSummaryStart,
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

describe("cardCanGenerateSummary", () => {
  it("shows the button on a ready card without a finished summary", () => {
    assert.equal(
      cardCanGenerateSummary({ status: "ready", summary_status: "none" }),
      true,
    );
    assert.equal(
      cardCanGenerateSummary({ status: "ready", summary_status: "error" }),
      true,
    );
  });

  it("hides the button while summary is pending or already ready", () => {
    assert.equal(
      cardCanGenerateSummary({ status: "ready", summary_status: "pending" }),
      false,
    );
    assert.equal(
      cardCanGenerateSummary({ status: "ready", summary_status: "ready" }),
      false,
    );
  });

  it("hides the button when extraction is not ready", () => {
    assert.equal(
      cardCanGenerateSummary({ status: "processing", summary_status: "none" }),
      false,
    );
    assert.equal(
      cardCanGenerateSummary({ status: "error", summary_status: "none" }),
      false,
    );
  });
});

describe("listCardAfterSummaryStart", () => {
  it("marks the list card pending and keeps saved fields", () => {
    const next = listCardAfterSummaryStart(
      {
        id: "card-1",
        url: "https://example.com/article",
        status: "ready",
        title: "Article",
        domain: "example.com",
        created_at: "2026-12-28T12:00:00.000Z",
        view_count: 2,
        read: false,
        summary_status: "error",
        summary_error_code: "summary_failed",
      },
      {
        id: "card-1",
        url: "https://example.com/article",
        status: "ready",
        created_at: "",
        view_count: 2,
        summary_status: "pending",
      },
    );
    assert.equal(next.created_at, "2026-12-28T12:00:00.000Z");
    assert.equal(next.title, "Article");
    assert.equal(next.summary_status, "pending");
    assert.equal(next.summary_error_code, undefined);
    assert.equal(cardCanGenerateSummary(next), false);
  });
});

describe("readingCardAfterSummaryStart", () => {
  it("keeps the article html and marks summary pending", () => {
    const next = readingCardAfterSummaryStart(
      {
        id: "card-1",
        url: "https://example.com/article",
        status: "ready",
        title: "Article",
        content_html: "<p>Readable body.</p>",
        created_at: "2026-12-28T12:00:00.000Z",
        view_count: 2,
        summary_status: "error",
        summary_error_code: "summary_failed",
      },
      {
        id: "card-1",
        url: "https://example.com/article",
        status: "ready",
        created_at: "2026-12-28T12:00:00.000Z",
        view_count: 2,
        summary_status: "pending",
      },
    );
    assert.equal(next.content_html, "<p>Readable body.</p>");
    assert.equal(next.summary_status, "pending");
    assert.equal(next.summary_error_code, undefined);
    assert.equal(shouldContinueReadingPoll(next), true);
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
