import type { TranscriptSegment, TranscriptWord } from "@/features/media/schema";
import type { Transcript } from "@/features/speech/schema";
import { isUnsure, joinWords } from "@/features/speech/transcript";
import { getTrack, MIN_CLIP_MS, withItems } from "@/features/timeline/operations";
import {
  type Caption,
  getTimelineRange,
  type Timeline,
  type TimelineClip,
} from "@/features/timeline/schema";

/** Short enough to read at a glance on a phone. */
const MAX_WORDS = 6;
const MAX_CHARACTERS = 32;
/** A caption stays up over a pause shorter than this, so captions don't flicker. */
const BRIDGE_MS = 400;
/** Time a very short caption may borrow from the silence after it. */
const COMFORTABLE_MS = 700;

type SpokenTranscript = Pick<Transcript, "assetId" | "language" | "segments">;

export const isFromSpeech = (caption: Caption) => caption.sourceTranscriptSegmentIds.length > 0;

/** English words that lean on the next one, so a line shouldn't end with them. */
const LEANS_ON_NEXT = new Set(
  "a an the to of in on at for from with and but or so if when my your our their his her its this that is are was i'm it's".split(
    " ",
  ),
);

/** How badly a line would end on this word, from 0. */
function getBreakCost(word: string): number {
  if (/[.,!?;:…、。，]["'”’)]*$/u.test(word)) return 0;
  return LEANS_ON_NEXT.has(word.toLowerCase().replaceAll("’", "'")) ? 0.5 : 0.12;
}

/**
 * Splits a sentence into caption-sized pieces. Tries every way of dividing it and keeps the
 * one with the most even lines and the most natural breaks.
 */
export function splitIntoLines(words: TranscriptWord[], language: string | null) {
  const spaced = joinWords([{ text: "a" }, { text: "a" }], language).length === 3;
  const measure = (from: number, to: number) => joinWords(words.slice(from, to), language).length;
  const characters = measure(0, words.length);
  const count = Math.ceil(
    Math.max(spaced ? words.length / MAX_WORDS : 0, characters / MAX_CHARACTERS),
  );
  const target = characters / Math.max(1, count);

  /** The cheapest way to divide the first `n` words, and where its last line starts. */
  const best = [{ cost: 0, from: 0 }];
  for (let to = 1; to <= words.length; to++) {
    let choice = { cost: Infinity, from: to - 1 };
    for (let from = to - 1; from >= 0; from--) {
      const length = measure(from, to);
      const tooLong = length > MAX_CHARACTERS || (spaced && to - from > MAX_WORDS);
      // One word can be longer than a line, and then there is no better option.
      if (tooLong && to - from > 1) break;
      const shortfall = Math.max(0, 1 - length / target);
      const ending = to === words.length ? 0 : getBreakCost(words[to - 1]!.text);
      const cost = best[from]!.cost + shortfall ** 2 + ending;
      if (cost < choice.cost) choice = { cost, from };
    }
    best.push(choice);
  }

  const lines: TranscriptWord[][] = [];
  for (let to = words.length; to > 0; to = best[to]!.from) {
    lines.unshift(words.slice(best[to]!.from, to));
  }
  return lines;
}

/** Captions for the part of a file's speech that one clip uses. */
function captionClip(
  clip: TimelineClip,
  segment: TranscriptSegment,
  language: string | null,
): Omit<Caption, "id" | "style">[] {
  const { startMs, endMs } = getTimelineRange(clip);
  const toTimeline = (sourceMs: number) =>
    Math.min(
      endMs,
      Math.max(startMs, startMs + Math.round((sourceMs - clip.sourceInMs) / clip.playbackRate)),
    );
  const heard = segment.words.filter((word) => {
    const middle = (word.startMs + word.endMs) / 2;
    return middle >= clip.sourceInMs && middle < clip.sourceOutMs;
  });
  return splitIntoLines(heard, language).map((line) => ({
    startMs: toTimeline(line[0]!.startMs),
    endMs: toTimeline(line.at(-1)!.endMs),
    text: joinWords(line, language),
    sourceTranscriptSegmentIds: [segment.id],
  }));
}

/**
 * Makes captions for the speech heard on the timeline. Replaces captions made this way
 * before, and never touches ones the user typed: new captions fit around those.
 */
export function captionSpeech(
  timeline: Timeline,
  transcripts: SpokenTranscript[],
  options: { includeUnsure: boolean; defaultStyle: Caption["style"]; newId: () => string },
): { timeline: Timeline; added: number; unsure: number } {
  const byAsset = new Map(transcripts.map((item) => [item.assetId, item]));
  const existing = getTrack(timeline, "captions").clips;
  const typed = existing.filter((caption) => !isFromSpeech(caption));
  const style = (existing.find(isFromSpeech) ?? existing[0])?.style ?? options.defaultStyle;
  const unsure = new Set<string>();

  const found = (["video", "audio"] as const)
    .map((type) => getTrack(timeline, type))
    .filter((track) => !track.muted)
    .flatMap((track) => track.clips)
    .filter((clip) => clip.volume > 0)
    .flatMap((clip) => {
      const transcript = byAsset.get(clip.assetId);
      return (transcript?.segments ?? []).flatMap((segment) => {
        const lines = captionClip(clip, segment, transcript!.language);
        if (lines.length === 0 || !isUnsure(segment) || options.includeUnsure) return lines;
        unsure.add(segment.id);
        return [];
      });
    })
    .sort((a, b) => a.startMs - b.startMs);

  const placed = [...typed];
  let added = 0;
  found.forEach((line, index) => {
    const wantedEnd = Math.max(line.endMs, line.startMs + COMFORTABLE_MS);
    const following = found[index + 1]?.startMs ?? Infinity;
    const bridged = following - line.endMs <= BRIDGE_MS ? following : wantedEnd;
    let startMs = line.startMs;
    let endMs = Math.min(bridged, following, timeline.durationMs);
    // Give way to whatever is already there.
    for (const other of placed.toSorted((a, b) => a.startMs - b.startMs)) {
      if (other.endMs <= startMs || other.startMs >= endMs) continue;
      if (other.startMs <= startMs) startMs = other.endMs;
      else endMs = other.startMs;
    }
    if (endMs - startMs < MIN_CLIP_MS) return;
    placed.push({ ...line, id: options.newId(), startMs, endMs, style });
    added++;
  });

  placed.sort((a, b) => a.startMs - b.startMs);
  return { timeline: withItems(timeline, { captions: placed }), added, unsure: unsure.size };
}
