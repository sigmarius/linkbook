export type DuplicateSaveNotice = {
  message: string;
  highlightId?: string;
};

/**
 * Chooses the duplicate-save notice from the existing card id and the cards
 * currently on screen. Highlight only when that id is already visible: the
 * client must not fetch the whole library to find a card on another page.
 */
export function duplicateSaveNotice(
  existingId: string | undefined,
  visibleIds: readonly string[],
): DuplicateSaveNotice {
  if (existingId && visibleIds.includes(existingId)) {
    return {
      message: "Эта ссылка уже сохранена",
      highlightId: existingId,
    };
  }
  return { message: "Эта ссылка уже в библиотеке" };
}
