import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateSaveLinkUrl } from "./validate.ts";

describe("validateSaveLinkUrl", () => {
  it("rejects empty and whitespace", () => {
    assert.equal(validateSaveLinkUrl(""), "Укажи URL ссылки");
    assert.equal(validateSaveLinkUrl("   "), "Укажи URL ссылки");
  });

  it("accepts a non-empty url", () => {
    assert.equal(validateSaveLinkUrl("https://example.com"), undefined);
  });
});
