type ListedCard = {
  status?: string;
  created_at?: string;
  view_count?: number;
  read?: boolean;
  summary_status?: string;
};

const uiPageSize = 10;
const pollPageSize = 100;
const defaultCreatedAt = "2026-12-22T12:00:00.000Z";

function withSavedAt(card: unknown): unknown {
  if (!card || typeof card !== "object") {
    return card;
  }
  const listed = card as ListedCard;
  const withDate = listed.created_at
    ? listed
    : { ...listed, created_at: defaultCreatedAt };
  const withViews =
    typeof withDate.view_count === "number"
      ? withDate
      : { ...withDate, view_count: 0 };
  if (typeof (withViews as { read?: unknown }).read === "boolean") {
    return withViews;
  }
  return { ...withViews, read: false };
}

/** Playwright glob for GET/POST /api/links, including `?page=` and other query strings. */
export const listLinksRoute = "**/api/links*";

/** JSON body for a mocked GET /api/links page. */
export function listPageBody(
  links: unknown[],
  page = 1,
  total = links.length,
  pageSize = uiPageSize,
): string {
  return JSON.stringify({
    links: links.map(withSavedAt),
    page,
    page_size: pageSize,
    total,
  });
}

export function listPageFromRequest(
  requestUrl: string,
  links: unknown[],
  total = links.length,
): string {
  const url = new URL(requestUrl);
  const listed = links as ListedCard[];
  if (url.searchParams.get("poll") === "1") {
    if (url.searchParams.get("summary_status") === "pending") {
      const pending = listed.filter(
        (card) => card.summary_status === "pending",
      );
      return listPageBody(
        pending.slice(0, pollPageSize),
        1,
        pending.length,
        pollPageSize,
      );
    }
    const processing = listed.filter((card) => card.status === "processing");
    return listPageBody(
      processing.slice(0, pollPageSize),
      1,
      processing.length,
      pollPageSize,
    );
  }
  const page = Number(url.searchParams.get("page") ?? "1");
  const safePage = Number.isInteger(page) && page > 0 ? page : 1;
  const status = url.searchParams.get("status");
  const unread = url.searchParams.get("unread") === "1";
  const byStatus = status
    ? listed.filter((card) => card.status === status)
    : listed;
  const filtered = unread
    ? byStatus.filter((card) => card.read !== true)
    : byStatus;
  const filteredTotal = status || unread ? filtered.length : total;
  const start = (safePage - 1) * uiPageSize;
  return listPageBody(
    filtered.slice(start, start + uiPageSize),
    safePage,
    filteredTotal,
  );
}
