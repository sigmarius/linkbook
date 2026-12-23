import type { LinkCard } from "./types";

export type CardActionId = "read" | "open" | "original";

export type CardAction = {
  id: CardActionId;
  label: "Читать статью" | "Открыть" | "Открыть оригинал";
  href: string;
  newTab: boolean;
};

function originalAction(url: string): CardAction {
  return {
    id: "original",
    label: "Открыть оригинал",
    href: url,
    newTab: true,
  };
}

/** Original URL on the reading screen, in every status. */
export function readingOriginalAction(url: string): CardAction {
  return originalAction(url);
}

/** Retry is a button on the list and reading screens, only while the card is in error. */
export function cardCanRetry(status: LinkCard["status"]): boolean {
  return status === "error";
}

/** List-card link actions by status. Retry on error is a separate button. */
export function cardActions(
  card: Pick<LinkCard, "id" | "url" | "status">,
): CardAction[] {
  const readingHref = `/links/${card.id}`;
  const original = originalAction(card.url);

  if (card.status === "ready") {
    return [
      {
        id: "read",
        label: "Читать статью",
        href: readingHref,
        newTab: false,
      },
      original,
    ];
  }

  if (card.status === "processing") {
    return [
      {
        id: "open",
        label: "Открыть",
        href: readingHref,
        newTab: false,
      },
      original,
    ];
  }

  return [original];
}
