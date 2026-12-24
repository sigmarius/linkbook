/** Closed set of reading font steps; order is decrease → increase. */
export const READING_FONT_STEPS = ["sm", "md", "lg", "xl"] as const;
/** Closed set of reading column widths; order is narrow → wide. */
export const READING_WIDTH_STEPS = ["narrow", "medium", "wide"] as const;

export const READING_PREFS_FONT_KEY = "linkbook.reading.font";
export const READING_PREFS_WIDTH_KEY = "linkbook.reading.width";

export type ReadingFontStep = (typeof READING_FONT_STEPS)[number];
export type ReadingWidthStep = (typeof READING_WIDTH_STEPS)[number];
export type ReadingPrefs = {
  font: ReadingFontStep;
  width: ReadingWidthStep;
};

export const DEFAULT_READING_PREFS: ReadingPrefs = {
  font: "md",
  width: "medium",
};

type PrefsStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

const FONT_SIZE: Record<ReadingFontStep, string> = {
  sm: "0.9375rem",
  md: "1.0625rem",
  lg: "1.25rem",
  xl: "1.4375rem",
};

const COLUMN_MAX_WIDTH: Record<ReadingWidthStep, string> = {
  narrow: "36rem",
  medium: "48rem",
  wide: "60rem",
};

function isFontStep(value: string | null): value is ReadingFontStep {
  return READING_FONT_STEPS.includes(value as ReadingFontStep);
}

function isWidthStep(value: string | null): value is ReadingWidthStep {
  return READING_WIDTH_STEPS.includes(value as ReadingWidthStep);
}

function stepIndex<T extends string>(steps: readonly T[], value: T): number {
  return steps.indexOf(value);
}

/** CSS font-size for a closed font step. Default `md` matches current article body. */
export function readingFontSize(font: ReadingFontStep): string {
  return FONT_SIZE[font];
}

/** CSS max-width for a closed column step. Default `medium` matches current `max-w-3xl`. */
export function readingColumnMaxWidth(width: ReadingWidthStep): string {
  return COLUMN_MAX_WIDTH[width];
}

export function increaseReadingFont(font: ReadingFontStep): ReadingFontStep {
  const index = stepIndex(READING_FONT_STEPS, font);
  return READING_FONT_STEPS[Math.min(index + 1, READING_FONT_STEPS.length - 1)];
}

export function decreaseReadingFont(font: ReadingFontStep): ReadingFontStep {
  const index = stepIndex(READING_FONT_STEPS, font);
  return READING_FONT_STEPS[Math.max(index - 1, 0)];
}

/** Returns `next` only when it is in the closed width set; otherwise keeps `current`. */
export function setReadingWidth(
  current: ReadingWidthStep,
  next: string,
): ReadingWidthStep {
  return isWidthStep(next) ? next : current;
}

function readStored(
  storage: PrefsStorage | null | undefined,
  key: string,
): string | null {
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Loads font and width from this browser.
 * Missing storage, a thrown read, or a value outside the closed set uses defaults.
 */
export function loadReadingPrefs(storage?: PrefsStorage | null): ReadingPrefs {
  const font = readStored(storage, READING_PREFS_FONT_KEY);
  const width = readStored(storage, READING_PREFS_WIDTH_KEY);
  return {
    font: isFontStep(font) ? font : DEFAULT_READING_PREFS.font,
    width: isWidthStep(width) ? width : DEFAULT_READING_PREFS.width,
  };
}

/**
 * Persists only the reading font and width keys.
 * A failed write is ignored: the current screen can keep the in-memory choice.
 */
export function saveReadingPrefs(
  storage: PrefsStorage | null | undefined,
  prefs: ReadingPrefs,
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(READING_PREFS_FONT_KEY, prefs.font);
    storage.setItem(READING_PREFS_WIDTH_KEY, prefs.width);
  } catch {
    // Private mode or a blocked store must not break reading.
  }
}

/** Origin `localStorage`, or null when the browser blocks it. */
export function browserReadingStorage(): PrefsStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return null;
    }
    window.localStorage.getItem(READING_PREFS_FONT_KEY);
    return window.localStorage;
  } catch {
    return null;
  }
}

const prefsListeners = new Set<() => void>();
let prefsStorageListenReady = false;
/** In-memory choice for this tab when storage is blocked or not yet re-read. */
let memoryPrefs: ReadingPrefs | null = null;
let prefsSnapshot: ReadingPrefs = DEFAULT_READING_PREFS;
let prefsSnapshotKey = `${DEFAULT_READING_PREFS.font}|${DEFAULT_READING_PREFS.width}`;

function prefsKey(prefs: ReadingPrefs): string {
  return `${prefs.font}|${prefs.width}`;
}

function emitReadingPrefs(): void {
  for (const listener of prefsListeners) {
    listener();
  }
}

/** Current reading prefs for this tab: memory first, otherwise this browser's storage. */
export function readingPrefsSnapshot(): ReadingPrefs {
  const next = memoryPrefs ?? loadReadingPrefs(browserReadingStorage());
  const key = prefsKey(next);
  if (key !== prefsSnapshotKey) {
    prefsSnapshot = next;
    prefsSnapshotKey = key;
  }
  return prefsSnapshot;
}

export function readingPrefsServerSnapshot(): ReadingPrefs {
  return DEFAULT_READING_PREFS;
}

export function subscribeReadingPrefs(onStoreChange: () => void): () => void {
  prefsListeners.add(onStoreChange);
  if (typeof window !== "undefined" && !prefsStorageListenReady) {
    prefsStorageListenReady = true;
    window.addEventListener("storage", onReadingPrefsStorage);
  }
  return () => {
    prefsListeners.delete(onStoreChange);
  };
}

function onReadingPrefsStorage(event: StorageEvent): void {
  if (
    event.key !== null &&
    event.key !== READING_PREFS_FONT_KEY &&
    event.key !== READING_PREFS_WIDTH_KEY
  ) {
    return;
  }
  memoryPrefs = null;
  emitReadingPrefs();
}

/** Applies a closed-set choice in this tab and tries to persist it in this browser. */
export function rememberReadingPrefs(next: ReadingPrefs): void {
  memoryPrefs = next;
  saveReadingPrefs(browserReadingStorage(), next);
  emitReadingPrefs();
}
