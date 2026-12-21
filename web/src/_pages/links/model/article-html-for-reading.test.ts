import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { articleHTMLForReading } from "./article-html-for-reading.ts";

const cleanedHTML = "<p>Readable paragraph.</p>";

describe("articleHTMLForReading", () => {
  it("returns html for a ready card", () => {
    const got = articleHTMLForReading({
      status: "ready",
      content_html: cleanedHTML,
    });
    assert.match(got, /<p>Readable paragraph\.<\/p>/);
  });

  it("hides cleaned html while the card is processing", () => {
    const got = articleHTMLForReading({
      status: "processing",
      content_html: cleanedHTML,
    });
    assert.equal(got, "");
  });

  it("hides cleaned html when processing failed", () => {
    const got = articleHTMLForReading({
      status: "error",
      content_html: cleanedHTML,
    });
    assert.equal(got, "");
  });
});
