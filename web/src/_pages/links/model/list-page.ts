import type { LinkStatus } from "./types";

const listPagePattern = /^[1-9][0-9]*$/;

export type ListStatusFilter = LinkStatus;

export type ParsedListStatus =
  { ok: true; status: ListStatusFilter | undefined } | { ok: false };

/** Reads `page` from `/links`. Missing value is the first page; invalid text is rejected. */
export function parseListPage(raw: string | undefined): number | undefined {
  if (raw === undefined) {
    return 1;
  }
  if (raw === "") {
    return undefined;
  }
  if (!listPagePattern.test(raw)) {
    return undefined;
  }
  const page = Number(raw);
  if (!Number.isSafeInteger(page)) {
    return undefined;
  }
  return page;
}

/** Reads `status` from `/links`. Missing value is the whole library; unknown text is rejected. */
export function parseListStatus(raw: string | undefined): ParsedListStatus {
  if (raw === undefined) {
    return { ok: true, status: undefined };
  }
  if (raw === "ready" || raw === "error" || raw === "processing") {
    return { ok: true, status: raw };
  }
  return { ok: false };
}

/** First page without a filter stays `/links`; page and status otherwise live in the query. */
export function linksListHref(page: number, status?: ListStatusFilter): string {
  const query = new URLSearchParams();
  if (status) {
    query.set("status", status);
  }
  if (page > 1) {
    query.set("page", String(page));
  }
  const encoded = query.toString();
  if (encoded === "") {
    return "/links";
  }
  return `/links?${encoded}`;
}
