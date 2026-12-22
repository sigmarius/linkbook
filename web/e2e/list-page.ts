type ListedCard = {
  status?: string;
};

/** JSON body for a mocked GET /api/links page. */
export function listPageBody(
  links: unknown[],
  page = 1,
  total = links.length,
): string {
  return JSON.stringify({
    links,
    page,
    page_size: 10,
    total,
  });
}

export function listPageFromRequest(
  requestUrl: string,
  links: unknown[],
  total = links.length,
): string {
  const url = new URL(requestUrl);
  const page = Number(url.searchParams.get("page") ?? "1");
  const safePage = Number.isInteger(page) && page > 0 ? page : 1;
  const status = url.searchParams.get("status");
  const filtered = status
    ? (links as ListedCard[]).filter((card) => card.status === status)
    : links;
  const filteredTotal = status ? filtered.length : total;
  return listPageBody(filtered, safePage, filteredTotal);
}
