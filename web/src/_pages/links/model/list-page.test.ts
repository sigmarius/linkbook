import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linksListHref, parseListPage } from "./list-page.ts";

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

describe("linksListHref", () => {
  it("keeps the first page on /links and later pages in the query", () => {
    assert.equal(linksListHref(1), "/links");
    assert.equal(linksListHref(2), "/links?page=2");
  });
});
