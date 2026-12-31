import type { Asset, TranscriptSegment } from "@/features/media/schema";
import type { Transcript } from "@/features/speech/schema";
import { isUnsure } from "@/features/speech/transcript";
import type { TimeRange } from "@/lib/time";

/**
 * Raw footage divided into numbered moments. The AI only ever chooses numbers from this
 * list, so it can't invent footage, words or times.
 */
export type Moment = TimeRange & {
  number: number;
  assetId: string;
  fileName: string;
  /** The exact words spoken, or null if nobody speaks. */
  speech: string | null;
  /** The sentence in the transcript, if somebody speaks. */
  segmentId: string | null;
  /** What the AI saw in the middle of it, or null if it didn't look. */
  picture: string | null;
};

type Footage = Pick<Asset, "id" | "kind" | "originalName" | "durationMs">;
type Spoken = Pick<Transcript, "assetId" | "segments">;

/** Footage without speech is offered in pieces about this long. */
const PIECE_MS = 3_000;
/** Looking at a piece takes seconds, so long footage is sampled instead of covered. */
export const MAX_PIECES = 24;
const STILL_MS = 2_500;

/** How far from where a word was heard its real edge may be. Recognised times are rough. */
const REACH_MS = 600;
/** Breathing room kept before the first word and after the last. */
const LEAD_MS = 100;
const TAIL_MS = 180;

/**
 * Moves the edges of a sentence into the pauses around it, so a cut never clips a word and
 * dead air is left out.
 */
export function snapToPauses(
  segment: Pick<TranscriptSegment, "startMs" | "endMs" | "words">,
  pauses: TimeRange[],
  durationMs: number,
): TimeRange {
  const near = (from: number, to: number) => Math.abs(from - to) <= REACH_MS;
  const before = pauses
    .filter((pause) => near(pause.endMs, segment.startMs))
    .toSorted(
      (a, b) => Math.abs(a.endMs - segment.startMs) - Math.abs(b.endMs - segment.startMs),
    )[0];
  const startMs = before ? Math.max(before.startMs, before.endMs - LEAD_MS) : segment.startMs;

  // The last word is said to last until the next one starts, so its real end is the first
  // pause after it begins.
  const lastWordMs = segment.words.at(-1)?.startMs ?? segment.startMs;
  const after = pauses.find(
    (pause) => pause.startMs > lastWordMs + 50 && pause.startMs <= segment.endMs + REACH_MS,
  );
  const endMs = after ? Math.min(after.endMs, after.startMs + TAIL_MS) : segment.endMs;
  return endMs - startMs >= 200
    ? { startMs, endMs: Math.min(durationMs, endMs) }
    : { startMs: segment.startMs, endMs: Math.min(durationMs, segment.endMs) };
}

/** Lists everything the AI may choose from, file by file. */
export function listMoments(
  footage: Footage[],
  transcripts: Spoken[],
  pauses: Map<string, TimeRange[]>,
): Moment[] {
  const byAsset = new Map(
    // Guesses made from noise would mislead the AI and put wrong words on screen.
    transcripts.map((item) => [item.assetId, item.segments.filter((said) => !isUnsure(said))]),
  );
  const isSilent = ({ id, kind }: Footage) => kind === "video" && !byAsset.get(id)?.length;
  const silentMs = footage
    .filter(isSilent)
    .reduce((total, { durationMs }) => total + (durationMs ?? 0), 0);
  const spacingMs = Math.max(PIECE_MS, silentMs / MAX_PIECES);

  const moments: Omit<Moment, "number">[] = [];
  for (const file of footage) {
    const { id, kind, originalName, durationMs } = file;
    const base = {
      assetId: id,
      fileName: originalName,
      speech: null,
      segmentId: null,
      picture: null,
    };
    if (kind === "image") {
      moments.push({ ...base, startMs: 0, endMs: STILL_MS });
      continue;
    }
    if (!durationMs) continue;
    if (isSilent(file)) {
      const count = Math.max(1, Math.round(durationMs / spacingMs));
      const spanMs = durationMs / count;
      for (let i = 0; i < count; i++) {
        // Around the middle, which is where the AI looks.
        const middle = spanMs * (i + 0.5);
        const half = Math.min(spanMs, PIECE_MS * 1.5) / 2;
        const range = { startMs: Math.round(middle - half), endMs: Math.round(middle + half) };
        if (range.endMs - range.startMs >= 200) moments.push({ ...base, ...range });
      }
      continue;
    }
    let lastEnd = 0;
    for (const segment of byAsset.get(id)!) {
      const range = snapToPauses(segment, pauses.get(id) ?? [], durationMs);
      const startMs = Math.max(lastEnd, range.startMs);
      if (range.endMs - startMs < 200) continue;
      lastEnd = range.endMs;
      const said = { speech: segment.text, segmentId: segment.id };
      moments.push({ ...base, startMs, endMs: range.endMs, ...said });
    }
  }
  return moments.map((moment, index) => ({ ...moment, number: index + 1 }));
}
