const ALLOWED_TAGS = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "caption",
  "code",
  "div",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]);

const VOID_TAGS = new Set(["br", "hr", "img"]);

const DROP_WITH_CONTENT = new Set([
  "button",
  "embed",
  "form",
  "iframe",
  "input",
  "math",
  "noscript",
  "object",
  "script",
  "select",
  "style",
  "svg",
  "template",
  "textarea",
]);

const SAFE_URL = /^(https?:)?\/\//i;
const HASH_HREF = /^#/;

/**
 * Keeps article markup from saved HTML and drops scripts, event handlers and
 * unsafe URLs before the reading screen injects the result into the page.
 * Relative href values are resolved against baseUrl when the saved card still
 * has original-site paths from older extracts.
 */
export function sanitizeArticleHTML(html: string, baseUrl?: string): string {
  let i = 0;
  let out = "";

  while (i < html.length) {
    const start = html.indexOf("<", i);
    if (start === -1) {
      out += html.slice(i);
      break;
    }

    out += html.slice(i, start);

    if (html.startsWith("<!--", start)) {
      const end = html.indexOf("-->", start + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }

    const tag = readTag(html, start);
    if (!tag) {
      out += "&lt;";
      i = start + 1;
      continue;
    }

    i = tag.end;

    if (DROP_WITH_CONTENT.has(tag.name)) {
      if (!tag.closing && !tag.selfClosing) {
        i = skipUntilClose(html, i, tag.name);
      }
      continue;
    }

    if (!ALLOWED_TAGS.has(tag.name)) {
      continue;
    }

    if (tag.closing) {
      if (!VOID_TAGS.has(tag.name)) {
        out += `</${tag.name}>`;
      }
      continue;
    }

    const attrs = sanitizeAttrs(tag.name, tag.attrs, baseUrl);
    if (tag.name === "img" && !attrs.includes("src=")) {
      continue;
    }
    if (tag.name === "a" && !attrs.includes("href=")) {
      out += `<a${attrs}>`;
      continue;
    }

    const selfClosing = VOID_TAGS.has(tag.name) || tag.selfClosing;
    out += selfClosing ? `<${tag.name}${attrs}>` : `<${tag.name}${attrs}>`;
  }

  return out;
}

type ParsedTag = {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: Array<{ name: string; value: string }>;
  end: number;
};

function readTag(html: string, start: number): ParsedTag | null {
  if (html[start] !== "<") {
    return null;
  }

  let i = start + 1;
  let closing = false;
  if (html[i] === "/") {
    closing = true;
    i += 1;
  }

  const nameStart = i;
  while (i < html.length && /[A-Za-z0-9]/.test(html[i] ?? "")) {
    i += 1;
  }
  if (i === nameStart) {
    return null;
  }

  const name = html.slice(nameStart, i).toLowerCase();
  const attrs: Array<{ name: string; value: string }> = [];

  while (i < html.length) {
    while (i < html.length && /\s/.test(html[i] ?? "")) {
      i += 1;
    }
    if (html[i] === ">") {
      return { name, closing, selfClosing: false, attrs, end: i + 1 };
    }
    if (html[i] === "/" && html[i + 1] === ">") {
      return { name, closing, selfClosing: true, attrs, end: i + 2 };
    }
    if (i >= html.length) {
      return null;
    }

    const attrStart = i;
    while (i < html.length && /[^\s=/>]/.test(html[i] ?? "")) {
      i += 1;
    }
    if (i === attrStart) {
      i += 1;
      continue;
    }
    const attrName = html.slice(attrStart, i).toLowerCase();
    while (i < html.length && /\s/.test(html[i] ?? "")) {
      i += 1;
    }

    let value = "";
    if (html[i] === "=") {
      i += 1;
      while (i < html.length && /\s/.test(html[i] ?? "")) {
        i += 1;
      }
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        i += 1;
        const valueStart = i;
        while (i < html.length && html[i] !== quote) {
          i += 1;
        }
        value = html.slice(valueStart, i);
        if (html[i] === quote) {
          i += 1;
        }
      } else {
        const valueStart = i;
        while (i < html.length && /[^\s>]/.test(html[i] ?? "")) {
          i += 1;
        }
        value = html.slice(valueStart, i);
      }
    }

    attrs.push({ name: attrName, value });
  }

  return null;
}

function skipUntilClose(html: string, from: number, name: string): number {
  const lower = html.toLowerCase();
  const needle = `</${name}`;
  const idx = lower.indexOf(needle, from);
  if (idx === -1) {
    return html.length;
  }
  const end = html.indexOf(">", idx + needle.length);
  return end === -1 ? html.length : end + 1;
}

function sanitizeAttrs(
  tag: string,
  attrs: Array<{ name: string; value: string }>,
  baseUrl?: string,
): string {
  const kept: string[] = [];
  const seen = new Set<string>();

  for (const attr of attrs) {
    if (seen.has(attr.name) || attr.name.startsWith("on")) {
      continue;
    }

    if (tag === "a" && attr.name === "href") {
      const href = safeHref(attr.value, baseUrl);
      if (!href) {
        continue;
      }
      seen.add(attr.name);
      kept.push(` href="${escapeAttr(href)}"`, ' rel="noopener noreferrer"');
      continue;
    }

    if (tag === "img" && attr.name === "src") {
      const src = safeImgSrc(attr.value);
      if (!src) {
        continue;
      }
      seen.add(attr.name);
      kept.push(` src="${escapeAttr(src)}"`);
      continue;
    }

    if (
      (tag === "a" && attr.name === "title") ||
      (tag === "img" &&
        (attr.name === "alt" ||
          attr.name === "title" ||
          attr.name === "width" ||
          attr.name === "height"))
    ) {
      seen.add(attr.name);
      kept.push(` ${attr.name}="${escapeAttr(attr.value)}"`);
    }
  }

  return kept.join("");
}

function safeHref(value: string, baseUrl?: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  if (HASH_HREF.test(trimmed)) {
    return trimmed;
  }

  let candidate = trimmed;
  if (!SAFE_URL.test(candidate)) {
    if (!baseUrl) {
      return undefined;
    }
    try {
      candidate = new URL(trimmed, baseUrl).href;
    } catch {
      return undefined;
    }
  }

  if (/^https?:\/\//i.test(candidate) || candidate.startsWith("//")) {
    return candidate;
  }
  return undefined;
}

function safeImgSrc(value: string): string | undefined {
  const trimmed = value.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
