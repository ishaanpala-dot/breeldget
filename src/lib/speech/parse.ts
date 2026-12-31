import type { TranscriptWord } from "@/features/media/schema";
import type { TimeRange } from "@/lib/time";

/** Whisper is given this much at a time, which allows progress and limits memory. */
const PART_MS = 120_000;

/**
 * Reads FFmpeg's whisper output: one object per line, each a single word. It isn't quite
 * JSON, because quotes inside the text aren't escaped.
 */
export function parseWords(
  text: string,
  part: TimeRange,
): { words: TranscriptWord[]; language: string | null } {
  const line = /^\{"start":(\d+),"end":(\d+),"text":"(.*?)"(?:,"language":"([a-z]+)")?\}\s*$/gm;
  const words: TranscriptWord[] = [];
  let language: string | null = null;
  let lastEnd = part.startMs;
  for (const [, start, end, said, heard] of text.matchAll(line)) {
    language ??= heard ?? null;
    // A character split between two entries can't be shown.
    const word = said!.replaceAll("\uFFFD", "").trim();
    if (word === "") continue;
    const startMs = Math.max(lastEnd, part.startMs + Number(start));
    const endMs = Math.min(part.endMs, part.startMs + Number(end));
    // Whisper sometimes gives a word no time at all, or places it after the end.
    if (startMs >= part.endMs) continue;
    lastEnd = Math.max(startMs + 1, endMs);
    words.push({ startMs, endMs: lastEnd, text: word });
  }
  return { words, language };
}

export function parseSilences(text: string): TimeRange[] {
  const read = (name: string) =>
    [...text.matchAll(new RegExp(`silence_${name}=(-?[\\d.]+)`, "g"))].map((match) =>
      Math.max(0, Math.round(Number(match[1]) * 1000)),
    );
  const ends = read("end");
  return read("start").map((startMs, index) => ({ startMs, endMs: ends[index] ?? startMs }));
}

/** Divides a long file into parts, cutting in the longest nearby silence, not mid-word. */
export async function chooseParts(
  durationMs: number,
  findSilences: () => Promise<TimeRange[]>,
): Promise<TimeRange[]> {
  if (durationMs <= PART_MS) return [{ startMs: 0, endMs: durationMs }];
  const silences = await findSilences();
  const parts: TimeRange[] = [];
  let startMs = 0;
  while (durationMs - startMs > PART_MS) {
    const latest = startMs + PART_MS;
    const best = silences
      .filter((gap) => gap.startMs > startMs + PART_MS / 2 && gap.endMs < latest)
      .reduce<TimeRange | null>(
        (longest, gap) =>
          longest && longest.endMs - longest.startMs >= gap.endMs - gap.startMs ? longest : gap,
        null,
      );
    const endMs = best ? Math.round((best.startMs + best.endMs) / 2) : latest;
    parts.push({ startMs, endMs });
    startMs = endMs;
  }
  parts.push({ startMs, endMs: durationMs });
  return parts;
}
