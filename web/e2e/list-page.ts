type ListedCard = {
  status?: string;
};

const uiPageSize = 10;
const pollPageSize = 100;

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
    links,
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
  const filtered = status
    ? listed.filter((card) => card.status === status)
    : listed;
  const filteredTotal = status ? filtered.length : total;
  const start = (safePage - 1) * uiPageSize;
  return listPageBody(
    filtered.slice(start, start + uiPageSize),
    safePage,
    filteredTotal,
  );
}
