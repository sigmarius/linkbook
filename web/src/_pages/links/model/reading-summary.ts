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
