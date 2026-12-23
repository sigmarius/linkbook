import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cardActions,
  cardCanRetry,
  readingOriginalAction,
} from "./card-actions.ts";

const cardId = "550e8400-e29b-41d4-a716-446655440000";
const articleUrl = "https://example.com/article";

describe("cardActions", () => {
  it("gives a ready card read and original actions", () => {
    assert.deepEqual(
      cardActions({ id: cardId, url: articleUrl, status: "ready" }),
      [
        {
          id: "read",
          label: "Читать статью",
          href: `/links/${cardId}`,
          newTab: false,
        },
        {
          id: "original",
          label: "Открыть оригинал",
          href: articleUrl,
          newTab: true,
        },
      ],
    );
  });

  it("gives a processing card open and original actions", () => {
    const actions = cardActions({
      id: cardId,
      url: articleUrl,
      status: "processing",
    });
    assert.deepEqual(actions, [
      {
        id: "open",
        label: "Открыть",
        href: `/links/${cardId}`,
        newTab: false,
      },
      {
        id: "original",
        label: "Открыть оригинал",
        href: articleUrl,
        newTab: true,
      },
    ]);
    assert.equal(
      actions.some((action) => action.label === "Читать статью"),
      false,
    );
  });

  it("gives an error card only the original action", () => {
    const actions = cardActions({
      id: cardId,
      url: articleUrl,
      status: "error",
    });
    assert.deepEqual(actions, [
      {
        id: "original",
        label: "Открыть оригинал",
        href: articleUrl,
        newTab: true,
      },
    ]);
    assert.equal(
      actions.some(
        (action) =>
          action.label === "Читать статью" || action.label === "Открыть",
      ),
      false,
    );
  });
});

describe("cardCanRetry", () => {
  it("allows retry only on an error card", () => {
    assert.equal(cardCanRetry("error"), true);
    assert.equal(cardCanRetry("processing"), false);
    assert.equal(cardCanRetry("ready"), false);
  });
});

describe("readingOriginalAction", () => {
  it("opens the original url in a new tab from reading", () => {
    assert.deepEqual(readingOriginalAction(articleUrl), {
      id: "original",
      label: "Открыть оригинал",
      href: articleUrl,
      newTab: true,
    });
  });
});
