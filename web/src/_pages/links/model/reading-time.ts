/**
 * Reading-time label for a library card or the reading screen.
 * Processing and error have no estimate. A ready estimate below 1 or equal to 1 is "1 мин".
 */
export function formatReadingTime(
  status: string,
  minutes?: number,
): string | null {
  if (status !== "ready" || minutes == null || Number.isNaN(minutes)) {
    return null;
  }
  const shown = minutes < 1 ? 1 : minutes;
  return `${shown} мин`;
}
