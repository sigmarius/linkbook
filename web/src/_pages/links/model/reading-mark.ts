/** True only when the API sent an explicit read mark. Missing field is unread. */
export function cardIsRead(read: boolean | undefined): boolean {
  return read === true;
}

/** List and reading label for a marked card. Unread cards show nothing. */
export function formatReadMark(read: boolean | undefined): string | null {
  return cardIsRead(read) ? "Прочитано" : null;
}
