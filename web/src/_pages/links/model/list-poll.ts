type ListPollCard = {
  status?: string;
  summary_status?: string;
};

/**
 * List polling continues while extraction is processing or a summary is pending.
 * Owner flags come from the light polls, so a hidden or off-page card still counts.
 */
export function shouldContinueListPoll(input: {
  ownerHasProcessing: boolean;
  ownerHasPendingSummary: boolean;
  visibleCards: ListPollCard[];
}): boolean {
  if (input.ownerHasProcessing || input.ownerHasPendingSummary) {
    return true;
  }
  return input.visibleCards.some(
    (card) =>
      card.status === "processing" ||
      (card.status === "ready" && card.summary_status === "pending"),
  );
}
