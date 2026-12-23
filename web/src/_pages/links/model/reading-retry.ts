import type { LinkCard, LinkRead } from "./types";

/**
 * Applies a successful retry response to the open reading card.
 * Retry returns the list payload without HTML, so stale cleaned markup must not stay on screen.
 */
export function readingCardAfterRetry(
  current: LinkRead,
  retried: Pick<LinkCard, "id" | "url" | "status" | "title" | "domain"> & {
    created_at?: string;
  },
): LinkRead {
  return {
    id: retried.id || current.id,
    url: retried.url || current.url,
    status: retried.status,
    title: retried.title,
    domain: retried.domain,
    created_at: retried.created_at || current.created_at,
  };
}
