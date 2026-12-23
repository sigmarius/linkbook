import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardCanRetry } from "./card-actions.ts";
import { readingCardAfterRetry } from "./reading-retry.ts";

const cardId = "550e8400-e29b-41d4-a716-446655440000";
const articleUrl = "https://example.com/article";

describe("readingCardAfterRetry", () => {
  it("replaces an error reading card with processing and drops stale html", () => {
    const got = readingCardAfterRetry(
      {
        id: cardId,
        url: articleUrl,
        status: "error",
        title: "Old title",
        domain: "example.com",
        content_html: "<p>Stale html</p>",
        created_at: "2026-12-19T10:30:00.000Z",
      },
      {
        id: cardId,
        url: articleUrl,
        status: "processing",
        created_at: "2026-12-19T10:30:00.000Z",
      },
    );

    assert.equal(got.status, "processing");
    assert.equal(got.content_html, undefined);
    assert.equal(got.title, undefined);
    assert.equal(got.domain, undefined);
    assert.equal(got.created_at, "2026-12-19T10:30:00.000Z");
    assert.equal(cardCanRetry(got.status), false);
  });

  it("keeps the save date when retry omits created_at", () => {
    const got = readingCardAfterRetry(
      {
        id: cardId,
        url: articleUrl,
        status: "error",
        created_at: "2026-12-19T10:30:00.000Z",
      },
      {
        id: cardId,
        url: articleUrl,
        status: "processing",
      },
    );

    assert.equal(got.created_at, "2026-12-19T10:30:00.000Z");
  });

  it("keeps retry hidden after the card becomes ready", () => {
    assert.equal(cardCanRetry("ready"), false);
    assert.equal(cardCanRetry("processing"), false);
    assert.equal(cardCanRetry("error"), true);
  });
});
