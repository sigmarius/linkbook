/**
 * Label for the card view counter on the list and the reading screen.
 * Missing or invalid counts show as zero: existing cards start without past openings.
 */
export function formatViewCount(count: number | undefined): string {
  const views =
    typeof count === "number" && Number.isFinite(count) && count > 0
      ? Math.floor(count)
      : 0;
  return `Просмотрено: ${views}`;
}

/**
 * Schedules one POST view for a reading visit.
 * Strict Mode remounts cancel the first run before the microtask, so one open
 * does not increment the counter twice. Retry must not call this again.
 */
export function scheduleReadingView(
  record: () => void,
  schedule: (fn: () => void) => void = (fn) => {
    queueMicrotask(fn);
  },
): () => void {
  let active = true;
  schedule(() => {
    if (active) {
      record();
    }
  });
  return () => {
    active = false;
  };
}

/** Keeps the higher view count when GET and POST view finish out of order. */
export function mergeViewCount(
  current: number | undefined,
  incoming: number | undefined,
): number {
  const left =
    typeof current === "number" && Number.isFinite(current) ? current : 0;
  const right =
    typeof incoming === "number" && Number.isFinite(incoming) ? incoming : 0;
  return Math.max(left, right);
}

/**
 * Picks the view count to show after GET or POST view.
 * pending is the POST result that arrived before the card was on screen:
 * the first GET for ready/error can still carry the count from before the visit.
 */
export function resolveViewCount(opts: {
  current?: number;
  incoming?: number;
  pending?: number;
}): number {
  return mergeViewCount(
    mergeViewCount(opts.current, opts.incoming),
    opts.pending,
  );
}
