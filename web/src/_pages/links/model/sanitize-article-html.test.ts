import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeArticleHTML } from "./sanitize-article-html.ts";

describe("sanitizeArticleHTML", () => {
  it("keeps basic article formatting and images", () => {
    const html = [
      "<h2>Section</h2>",
      "<p>Readable paragraph.</p>",
      "<ul><li>Item</li></ul>",
      "<blockquote>Quote</blockquote>",
      "<pre><code>fmt.Println</code></pre>",
      '<p><a href="https://example.com/src">Source</a></p>',
      '<figure><img src="https://example.com/img/library.jpg" alt="Desk"><figcaption>Caption</figcaption></figure>',
    ].join("");

    const got = sanitizeArticleHTML(html);
    assert.match(got, /<h2>Section<\/h2>/);
    assert.match(got, /<p>Readable paragraph\.<\/p>/);
    assert.match(got, /<ul><li>Item<\/li><\/ul>/);
    assert.match(got, /<blockquote>Quote<\/blockquote>/);
    assert.match(got, /<pre><code>fmt\.Println<\/code><\/pre>/);
    assert.match(got, /href="https:\/\/example.com\/src"/);
    assert.match(got, /src="https:\/\/example.com\/img\/library.jpg"/);
    assert.match(got, /alt="Desk"/);
    assert.match(got, /<figcaption>Caption<\/figcaption>/);
  });

  it("strips scripts and unsafe urls", () => {
    const html = [
      "<p>Safe</p><script>alert(1)</script>",
      '<img src="https://example.com/ok.jpg" alt="Ok" onerror="alert(1)">',
      '<a href="javascript:alert(1)">Bad</a>',
      '<img src="javascript:alert(1)" alt="Xss">',
    ].join("");

    const got = sanitizeArticleHTML(html);
    assert.equal(got.includes("<script"), false);
    assert.equal(got.includes("alert(1)"), false);
    assert.equal(got.includes("onerror"), false);
    assert.equal(got.includes("javascript:"), false);
    assert.match(got, /<p>Safe<\/p>/);
    assert.match(got, /src="https:\/\/example.com\/ok.jpg"/);
  });

  it("resolves relative article links against the saved page url", () => {
    const html = [
      '<p><a href="next.html">Next chapter</a></p>',
      '<p><a href="/posts/abs">Root path</a></p>',
      '<p><a href="https://example.com/full">Absolute</a></p>',
    ].join("");

    const got = sanitizeArticleHTML(
      html,
      "https://news.example.com/articles/story",
    );
    assert.match(got, /href="https:\/\/news.example.com\/articles\/next.html"/);
    assert.match(got, /href="https:\/\/news.example.com\/posts\/abs"/);
    assert.match(got, /href="https:\/\/example.com\/full"/);
    assert.equal(got.includes('href="next.html"'), false);
    assert.equal(got.includes('href="/posts/abs"'), false);
  });

  it("drops relative article links when the page url is missing", () => {
    const got = sanitizeArticleHTML(
      '<p><a href="/posts/abs">Root path</a></p>',
    );
    assert.equal(got.includes("href="), false);
    assert.match(got, /<a>Root path<\/a>/);
  });
});
