import type { TranscriptSegment, TranscriptWord } from "@/features/media/schema";

/**
 * Turns recognised words into sentences, with an honest measure of doubt.
 *
 * Speech recognisers invent words when they hear only noise, and don't admit it. Two
 * different models rarely invent the same thing, so each sentence's confidence is the share
 * of its words that a second model also heard.
 */

/** Below this, a sentence is marked for checking and left out of captions by default. */
const UNSURE_BELOW = 0.5;
export const isUnsure = (segment: Pick<TranscriptSegment, "confidence">) =>
  segment.confidence < UNSURE_BELOW;

const LONGEST_SENTENCE_MS = 12_000;
const PAUSE_MS = 1_200;
/** Written without spaces between words. */
const UNSPACED = new Set(["zh", "yue", "ja", "th", "lo", "my", "km"]);

export const joinWords = (words: Pick<TranscriptWord, "text">[], language: string | null) =>
  words.map((word) => word.text).join(UNSPACED.has(language ?? "") ? "" : " ");

/** Removes notes such as "[Music]", "(soft music)" and "♪", which aren't speech. */
export function removeSoundNotes(words: TranscriptWord[]): TranscriptWord[] {
  const kept: TranscriptWord[] = [];
  for (let i = 0; i < words.length; i++) {
    const { text } = words[i]!;
    if (/^[♪♫♬*\s]*$/u.test(text)) continue;
    if (/^[[(]/.test(text)) {
      const length = words.slice(i, i + 8).findIndex((word) => /[\])][.,!?]*$/.test(word.text));
      if (length !== -1) {
        i += length;
        continue;
      }
    }
    kept.push(words[i]!);
  }
  return kept;
}

const simplify = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Marks the words that appear, in the same order, in both lists. */
export function findAgreement(words: TranscriptWord[], check: TranscriptWord[]): boolean[] {
  const a = words.map((word) => simplify(word.text));
  const b = check.map((word) => simplify(word.text));
  // The longest common sequence. `best[i][j]` is its length from a[i] and b[j] onwards.
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      best[i]![j] =
        a[i] !== "" && a[i] === b[j]
          ? best[i + 1]![j + 1]! + 1
          : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
    }
  }
  const agreed = a.map(() => false);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] !== "" && a[i] === b[j]) {
      agreed[i] = true;
      i++;
      j++;
    } else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  return agreed;
}

export function buildSegments(
  assetId: string,
  words: TranscriptWord[],
  check: TranscriptWord[],
  language: string | null,
  newId: () => string,
): TranscriptSegment[] {
  const agreed = findAgreement(words, check);
  const segments: TranscriptSegment[] = [];
  let from = 0;
  words.forEach((word, index) => {
    const next = words[index + 1];
    const ends =
      !next ||
      /[.?!…。？！]["'”’)]*$/u.test(word.text) ||
      next.startMs - word.endMs >= PAUSE_MS ||
      next.endMs - words[from]!.startMs > LONGEST_SENTENCE_MS;
    if (!ends) return;
    const own = words.slice(from, index + 1);
    segments.push({
      id: newId(),
      assetId,
      startMs: own[0]!.startMs,
      endMs: word.endMs,
      text: joinWords(own, language),
      confidence: agreed.slice(from, index + 1).filter(Boolean).length / own.length,
      words: own,
    });
    from = index + 1;
  });
  return segments;
}
