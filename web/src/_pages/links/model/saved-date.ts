const dayMs = 24 * 60 * 60 * 1000;

function parseSavedAt(savedAt: string): Date | undefined {
  const parsed = new Date(savedAt);
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }
  return parsed;
}

function startOfLocalDay(value: Date): number {
  return new Date(
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
  ).getTime();
}

function daysAgoLabel(days: number): string {
  const mod10 = days % 10;
  const mod100 = days % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return `${days} день назад`;
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${days} дня назад`;
  }
  return `${days} дней назад`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Relative save date from the current local day: сегодня, вчера, 3 дня назад. */
export function formatSavedRelative(
  savedAt: string,
  now: Date = new Date(),
): string {
  const saved = parseSavedAt(savedAt);
  if (!saved) {
    return "";
  }
  const days = Math.round(
    (startOfLocalDay(now) - startOfLocalDay(saved)) / dayMs,
  );
  if (days <= 0) {
    return "сегодня";
  }
  if (days === 1) {
    return "вчера";
  }
  return daysAgoLabel(days);
}

/** Exact local save date for the hover hint on the list card and reading screen. */
export function formatSavedExact(savedAt: string): string {
  const saved = parseSavedAt(savedAt);
  if (!saved) {
    return "";
  }
  return `${pad2(saved.getDate())}.${pad2(saved.getMonth() + 1)}.${saved.getFullYear()}, ${pad2(saved.getHours())}:${pad2(saved.getMinutes())}`;
}
