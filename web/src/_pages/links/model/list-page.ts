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

export type ParsedListUnread = { ok: true; unread: boolean } | { ok: false };

/** Reads `unread` from `/links`. Missing value is off; only `1` turns the filter on. */
export function parseListUnread(raw: string | undefined): ParsedListUnread {
  if (raw === undefined) {
    return { ok: true, unread: false };
  }
  if (raw === "1") {
    return { ok: true, unread: true };
  }
  return { ok: false };
}

/** Unread combines only with the whole library or ready cards. */
export function unreadAllowedForStatus(status?: ListStatusFilter): boolean {
  return status === undefined || status === "ready";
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

/** Query string for the UI list. Page is always present so the client never asks for the full library. */
export function listLinksQuery(
  page: number | string,
  status?: string,
  unread = false,
): string {
  const query = new URLSearchParams({ page: String(page) });
  if (status !== undefined) {
    query.set("status", status);
  }
  if (unread) {
    query.set("unread", "1");
  }
  return query.toString();
}

/** Light poll of the owner's processing cards, independent of the current UI filter. */
export function processingPollQuery(): string {
  return "page=1&status=processing&poll=1";
}

/** Light poll of the owner's pending summaries, independent of the current UI filter. */
export function pendingSummaryPollQuery(): string {
  return "page=1&summary_status=pending&poll=1";
}

const listHrefStorageKey = "linkbook.linksListHref";

/** True for `/links` and `/links?...`, not for a card path like `/links/{id}`. */
export function isLinksListHref(href: string): boolean {
  return href === "/links" || href.startsWith("/links?");
}

/** Remembers the current list address so reading can return to the same page and filter. */
export function rememberLinksListHref(href: string): void {
  if (typeof sessionStorage === "undefined" || !isLinksListHref(href)) {
    return;
  }
  sessionStorage.setItem(listHrefStorageKey, href);
}

/** Last remembered list address, or `/links` when nothing valid is stored. */
export function rememberedLinksListHref(): string {
  if (typeof sessionStorage === "undefined") {
    return "/links";
  }
  const raw = sessionStorage.getItem(listHrefStorageKey);
  if (raw && isLinksListHref(raw)) {
    return raw;
  }
  return "/links";
}

/** First page without a filter stays `/links`; page, status and unread otherwise live in the query. */
export function linksListHref(
  page: number,
  status?: ListStatusFilter,
  unread = false,
): string {
  const query = new URLSearchParams();
  if (status) {
    query.set("status", status);
  }
  if (unread) {
    query.set("unread", "1");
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
