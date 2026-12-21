import type { LinkRead } from "./types";

/**
 * Returns article HTML only when the card is ready to read.
 * Processing and error cards must not expose cleaned markup even if the payload still has it.
 */
export function articleHTMLForReading(
  card: Pick<LinkRead, "status" | "content_html">,
): string {
  if (card.status !== "ready") {
    return "";
  }
  return card.content_html ?? "";
}
