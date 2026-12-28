import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isLinksListHref,
  linksListHref,
  listLinksQuery,
  parseListPage,
  parseListStatus,
  parseListUnread,
  pendingSummaryPollQuery,
  processingPollQuery,
} from "./list-page.ts";

describe("parseListPage", () => {
  it("treats a missing page as the first page", () => {
    assert.equal(parseListPage(undefined), 1);
  });

  it("reads a positive integer page", () => {
    assert.equal(parseListPage("1"), 1);
    assert.equal(parseListPage("2"), 2);
  });

  it("rejects a page that is not a positive integer", () => {
    assert.equal(parseListPage(""), undefined);
    assert.equal(parseListPage("0"), undefined);
    assert.equal(parseListPage("-1"), undefined);
    assert.equal(parseListPage("abc"), undefined);
    assert.equal(parseListPage("1.5"), undefined);
    assert.equal(parseListPage("01"), undefined);
  });
});

describe("parseListStatus", () => {
  it("treats a missing status as all cards", () => {
    assert.deepEqual(parseListStatus(undefined), {
      ok: true,
      status: undefined,
    });
  });

  it("reads ready, error and processing", () => {
    assert.deepEqual(parseListStatus("ready"), { ok: true, status: "ready" });
    assert.deepEqual(parseListStatus("error"), { ok: true, status: "error" });
    assert.deepEqual(parseListStatus("processing"), {
      ok: true,
      status: "processing",
    });
  });

  it("rejects an unknown status", () => {
    assert.deepEqual(parseListStatus(""), { ok: false });
    assert.deepEqual(parseListStatus("all"), { ok: false });
    assert.deepEqual(parseListStatus("Ready"), { ok: false });
    assert.deepEqual(parseListStatus("foo"), { ok: false });
  });
});

describe("linksListHref", () => {
  it("keeps the first page on /links and later pages in the query", () => {
    assert.equal(linksListHref(1), "/links");
    assert.equal(linksListHref(2), "/links?page=2");
  });

  it("keeps the status filter in the address with the page number", () => {
    assert.equal(linksListHref(1, "error"), "/links?status=error");
    assert.equal(linksListHref(2, "error"), "/links?status=error&page=2");
    assert.equal(linksListHref(1, "ready"), "/links?status=ready");
    assert.equal(
      linksListHref(2, "processing"),
      "/links?status=processing&page=2",
    );
  });

  it("resets to the first page when the filter changes", () => {
    assert.equal(linksListHref(1, "ready"), "/links?status=ready");
    assert.equal(linksListHref(1), "/links");
  });

  it("keeps the unread filter in the address with status and page", () => {
    assert.equal(linksListHref(1, undefined, true), "/links?unread=1");
    assert.equal(
      linksListHref(1, "ready", true),
      "/links?status=ready&unread=1",
    );
    assert.equal(
      linksListHref(2, "ready", true),
      "/links?status=ready&unread=1&page=2",
    );
  });
});

describe("listLinksQuery", () => {
  it("always sends the page and keeps the UI status filter", () => {
    assert.equal(listLinksQuery(1), "page=1");
    assert.equal(listLinksQuery(2, "error"), "page=2&status=error");
    assert.equal(listLinksQuery("3", "processing"), "page=3&status=processing");
  });

  it("sends unread=1 with the same page and status as the UI", () => {
    assert.equal(listLinksQuery(1, undefined, true), "page=1&unread=1");
    assert.equal(
      listLinksQuery(2, "ready", true),
      "page=2&status=ready&unread=1",
    );
  });
});

describe("processingPollQuery", () => {
  it("asks for owner processing cards with poll=1 and a page param", () => {
    assert.equal(processingPollQuery(), "page=1&status=processing&poll=1");
  });
});

describe("pendingSummaryPollQuery", () => {
  it("asks for owner pending summaries with poll=1 and without a UI filter", () => {
    assert.equal(
      pendingSummaryPollQuery(),
      "page=1&summary_status=pending&poll=1",
    );
  });
});

describe("parseListUnread", () => {
  it("treats a missing unread as the whole current status set", () => {
    assert.deepEqual(parseListUnread(undefined), { ok: true, unread: false });
  });

  it("reads unread=1", () => {
    assert.deepEqual(parseListUnread("1"), { ok: true, unread: true });
  });

  it("rejects an unread value that is not 1", () => {
    assert.deepEqual(parseListUnread(""), { ok: false });
    assert.deepEqual(parseListUnread("0"), { ok: false });
    assert.deepEqual(parseListUnread("true"), { ok: false });
  });
});

describe("isLinksListHref", () => {
  it("accepts the list path with optional query and rejects a card path", () => {
    assert.equal(isLinksListHref("/links"), true);
    assert.equal(isLinksListHref("/links?page=2"), true);
    assert.equal(isLinksListHref("/links?status=error"), true);
    assert.equal(
      isLinksListHref("/links/550e8400-e29b-41d4-a716-446655440000"),
      false,
    );
    assert.equal(isLinksListHref("/login"), false);
  });
});
