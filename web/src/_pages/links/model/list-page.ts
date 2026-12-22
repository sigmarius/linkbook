const listPagePattern = /^[1-9][0-9]*$/;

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

/** First page stays `/links`; later pages keep the number in the query. */
export function linksListHref(page: number): string {
  if (page <= 1) {
    return "/links";
  }
  return `/links?page=${page}`;
}
