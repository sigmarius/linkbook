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
  const page = Number(new URL(requestUrl).searchParams.get("page") ?? "1");
  const safePage = Number.isInteger(page) && page > 0 ? page : 1;
  return listPageBody(links, safePage, total);
}
