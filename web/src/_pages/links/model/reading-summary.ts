import type { LinkCard, LinkRead } from "./types";

export type ReadingSummaryBlock = {
  kind: "pending" | "ready" | "error";
  text: string;
};

const summaryErrorPhrases: Record<string, string> = {
  summary_not_configured: "Генерация саммари не настроена.",
  summary_invalid_key: "Ключ генерации саммари не работает.",
  summary_quota: "Кончились токены или квота генерации саммари.",
  summary_failed: "Не удалось сгенерировать саммари. Попробуй позже.",
};

/** Maps a machine summary error code to the fixed Russian phrase from ADR 0026. */
export function summaryErrorText(code: string | undefined): string {
  if (code && summaryErrorPhrases[code]) {
    return summaryErrorPhrases[code];
  }
  return summaryErrorPhrases.summary_failed;
}

/**
 * Summary block for the reading screen.
 * none and missing status hide the block so old ready cards stay unchanged.
 */
export function readingSummaryBlock(card: {
  summary_status?: string;
  summary_text?: string;
  summary_error_code?: string;
}): ReadingSummaryBlock | null {
  switch (card.summary_status) {
    case "pending":
      return { kind: "pending", text: "Саммари готовится..." };
    case "ready": {
      const text = card.summary_text?.trim() ?? "";
      if (!text) {
        return null;
      }
      return { kind: "ready", text };
    }
    case "error":
      return { kind: "error", text: summaryErrorText(card.summary_error_code) };
    default:
      return null;
  }
}

/**
 * Generate summary is a list and reading button.
 * It is shown only on a ready card without a finished summary and while generation is idle.
 */
export function cardCanGenerateSummary(card: {
  status?: string;
  summary_status?: string;
}): boolean {
  if (card.status !== "ready") {
    return false;
  }
  return card.summary_status !== "pending" && card.summary_status !== "ready";
}

/**
 * Applies a successful manual summary start to a list card.
 * The POST returns the list payload; saved date stays if the response omitted it.
 */
export function listCardAfterSummaryStart(
  current: LinkCard,
  started: LinkCard,
): LinkCard {
  return {
    ...current,
    ...started,
    created_at: started.created_at || current.created_at,
    summary_status: started.summary_status ?? "pending",
    summary_text: started.summary_text,
    summary_error_code: started.summary_error_code,
  };
}

/**
 * Applies a successful manual summary start to the open reading card.
 * The POST returns the list payload without HTML, so the article body must stay.
 */
export function readingCardAfterSummaryStart(
  current: LinkRead,
  started: Pick<
    LinkCard,
    "id" | "summary_status" | "summary_text" | "summary_error_code"
  >,
): LinkRead {
  return {
    ...current,
    summary_status: started.summary_status ?? "pending",
    summary_text: started.summary_text,
    summary_error_code: started.summary_error_code,
  };
}

/**
 * Reading poll continues while extraction is processing or a ready card
 * still has a pending summary. Ready text or a generation error stops it.
 */
export function shouldContinueReadingPoll(card: {
  status?: string;
  summary_status?: string;
}): boolean {
  if (card.status === "processing") {
    return true;
  }
  return card.status === "ready" && card.summary_status === "pending";
}
