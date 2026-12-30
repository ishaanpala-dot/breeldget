/**
 * Time in Breeldget is whole milliseconds, and ranges are half-open: `[startMs, endMs)`
 * includes startMs and excludes endMs, so clips that touch don't overlap. Convert to
 * frames only when rendering.
 */
export type TimeRange = { startMs: number; endMs: number };

export function msToFrame(ms: number, frameRate: number): number {
  return Math.round((ms * frameRate) / 1000);
}

export function frameToMs(frame: number, frameRate: number): number {
  return Math.round((frame * 1000) / frameRate);
}

export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

/** Finds two ranges that overlap, or null. */
export function findOverlap<T extends TimeRange>(ranges: readonly T[]): [T, T] | null {
  const sorted = [...ranges].sort((a, b) => a.startMs - b.startMs);
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1]!;
    const current = sorted[i]!;
    if (rangesOverlap(previous, current)) return [previous, current];
  }
  return null;
}
