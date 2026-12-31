import type { Asset } from "@/features/media/schema";
import type { TimeRange } from "@/lib/time";
import {
  clamp,
  cutClip,
  findItem,
  getSourceLimit,
  getTrack,
  MIN_CLIP_MS,
  withItems,
} from "./operations";
import { type Caption, getTimelineRange, type Timeline, type TimelineClip } from "./schema";

/**
 * Changes to captions and music. Unlike video clips these sit wherever they are put, with
 * gaps between them, but two on the same track can't overlap.
 */

export const DEFAULT_CAPTION_MS = 2_000;
export const NEW_CAPTION_TEXT = "New caption";

type PlacedTrack = "captions" | "audio";
type Placed = Caption | TimelineClip;

const byStart = (a: Placed, b: Placed) => getTimelineRange(a).startMs - getTimelineRange(b).startMs;

function setItems(timeline: Timeline, type: PlacedTrack, items: Placed[]): Timeline {
  const sorted = items.toSorted(byStart);
  return withItems(
    timeline,
    type === "captions" ? { captions: sorted as Caption[] } : { audio: sorted as TimelineClip[] },
  );
}

/** Looks up a caption or music clip along with everything else on its track. */
function findPlaced(timeline: Timeline, id: string) {
  const found = findItem(timeline, id);
  if (!found || found.type === "video") return null;
  const items: Placed[] = getTrack(timeline, found.type).clips;
  return { type: found.type, item: found.item, others: items.filter((item) => item.id !== id) };
}

/** The empty stretches between items, in order, up to `endMs`. */
function getGaps(items: Placed[], endMs = Infinity): TimeRange[] {
  const gaps: TimeRange[] = [];
  let startMs = 0;
  for (const range of items.toSorted(byStart).map(getTimelineRange)) {
    gaps.push({ startMs, endMs: Math.min(range.startMs, endMs) });
    startMs = range.endMs;
  }
  gaps.push({ startMs, endMs });
  return gaps.filter((gap) => gap.endMs > gap.startMs);
}

/** The free place nearest to `wantedMs`. There is always room after the last item. */
function findFreeStart(others: Placed[], wantedMs: number, lengthMs: number): number {
  const starts = getGaps(others)
    .filter((gap) => gap.endMs - gap.startMs >= lengthMs)
    .map((gap) => clamp(Math.round(wantedMs), gap.startMs, gap.endMs - lengthMs));
  return starts.reduce((best, start) =>
    Math.abs(start - wantedMs) < Math.abs(best - wantedMs) ? start : best,
  );
}

/** Moves a caption or music clip to a time, or to the nearest place it fits. */
export function moveItem(timeline: Timeline, id: string, wantedMs: number): Timeline {
  const found = findPlaced(timeline, id);
  if (!found) return timeline;
  const { type, item, others } = found;
  const { startMs, endMs } = getTimelineRange(item);
  const next = findFreeStart(others, wantedMs, endMs - startMs);
  if (next === startMs) return timeline;
  const moved: Placed =
    "timelineStartMs" in item
      ? { ...item, timelineStartMs: next }
      : { ...item, startMs: next, endMs: next + endMs - startMs };
  return setItems(timeline, type, [...others, moved]);
}

/** Moves one end, as far as the neighbours, the shortest length and the source allow. */
export function trimItem(
  timeline: Timeline,
  id: string,
  edge: "start" | "end",
  timeMs: number,
  source?: Pick<Asset, "kind" | "durationMs">,
): Timeline {
  const found = findPlaced(timeline, id);
  if (!found) return timeline;
  const { type, item, others } = found;
  const { startMs, endMs } = getTimelineRange(item);
  const ranges = others.map(getTimelineRange);
  let low = Math.max(0, ...ranges.filter((range) => range.endMs <= startMs).map((r) => r.endMs));
  let high = Math.min(...ranges.filter((range) => range.startMs >= endMs).map((r) => r.startMs));

  if ("timelineStartMs" in item) {
    if (!source) return timeline;
    const { sourceInMs, playbackRate } = item;
    low = Math.max(low, startMs - Math.floor(sourceInMs / playbackRate));
    const leftMs = Math.floor((getSourceLimit(source) - sourceInMs) / playbackRate);
    high = Math.min(high, startMs + leftMs);
  }
  if (edge === "start") high = Math.max(startMs, endMs - MIN_CLIP_MS);
  else low = Math.min(endMs, startMs + MIN_CLIP_MS);
  const next = clamp(Math.round(timeMs), low, high);
  if (next === (edge === "start" ? startMs : endMs)) return timeline;

  let trimmed: Placed;
  if (!("timelineStartMs" in item)) {
    trimmed = edge === "start" ? { ...item, startMs: next } : { ...item, endMs: next };
  } else if (edge === "start") {
    const sourceInMs = Math.round(item.sourceInMs + (next - startMs) * item.playbackRate);
    trimmed = { ...item, timelineStartMs: next, sourceInMs };
  } else {
    const sourceOutMs = Math.round(item.sourceInMs + (next - startMs) * item.playbackRate);
    trimmed = { ...item, sourceOutMs };
  }
  return setItems(timeline, type, [...others, trimmed]);
}

export function deleteItem(timeline: Timeline, id: string): Timeline {
  const found = findPlaced(timeline, id);
  return found ? setItems(timeline, found.type, found.others) : timeline;
}

/* Music */

/** Adds a whole audio file at a time, or after the last one if no time is given. */
export function addAudio(
  timeline: Timeline,
  source: Pick<Asset, "id" | "kind" | "durationMs">,
  id: string,
  wantedMs?: number,
): Timeline {
  if (source.kind !== "audio") throw new Error("Only audio can go on the audio track");
  const { clips } = getTrack(timeline, "audio");
  const lengthMs = getSourceLimit(source);
  if (lengthMs === 0) return timeline;
  const lastEnd = Math.max(0, ...clips.map((clip) => getTimelineRange(clip).endMs));
  const clip: TimelineClip = {
    id,
    assetId: source.id,
    sourceInMs: 0,
    sourceOutMs: lengthMs,
    timelineStartMs: findFreeStart(clips, wantedMs ?? lastEnd, lengthMs),
    playbackRate: 1,
    volume: 1,
    transform: { fit: "cover", scale: 1, x: 0, y: 0 },
  };
  return setItems(timeline, "audio", [...clips, clip]);
}

export function splitAudioAt(
  timeline: Timeline,
  id: string,
  timeMs: number,
  newId: string,
): Timeline {
  const { clips } = getTrack(timeline, "audio");
  const clip = clips.find((item) => item.id === id);
  const parts = clip && cutClip(clip, timeMs, newId);
  if (!parts) return timeline;
  return setItems(timeline, "audio", [...clips.filter((item) => item.id !== id), ...parts]);
}

export function updateAudio(
  timeline: Timeline,
  id: string,
  change: { volume?: number; fadeInMs?: number; fadeOutMs?: number },
): Timeline {
  const { clips } = getTrack(timeline, "audio");
  const clip = clips.find((item) => item.id === id);
  if (!clip) return timeline;
  const { transitionIn, transitionOut, ...rest } = clip;
  const { startMs, endMs } = getTimelineRange(clip);
  const fade = (askedMs: number | undefined, current: TimelineClip["transitionIn"]) => {
    if (askedMs === undefined) return current;
    const durationMs = clamp(Math.round(askedMs), 0, endMs - startMs);
    return durationMs > 0 ? { kind: "fade" as const, durationMs } : undefined;
  };
  const fadeIn = fade(change.fadeInMs, transitionIn);
  const fadeOut = fade(change.fadeOutMs, transitionOut);
  const next: TimelineClip = {
    ...rest,
    volume: change.volume ?? clip.volume,
    ...(fadeIn && { transitionIn: fadeIn }),
    ...(fadeOut && { transitionOut: fadeOut }),
  };
  return setItems(
    timeline,
    "audio",
    clips.map((item) => (item.id === id ? next : item)),
  );
}

/**
 * How loud a music clip is at a time, from 0 to its volume. If the edit ends before the
 * music does, the fade out finishes with the edit. Preview and export must both use this.
 */
export function getGainAt(clip: TimelineClip, timeMs: number, timelineEndMs: number): number {
  const { startMs, endMs } = getTimelineRange(clip);
  const heardUntilMs = Math.min(endMs, timelineEndMs);
  if (timeMs < startMs || timeMs >= heardUntilMs) return 0;
  const fadeIn = clip.transitionIn ? (timeMs - startMs) / clip.transitionIn.durationMs : 1;
  const fadeOut = clip.transitionOut ? (heardUntilMs - timeMs) / clip.transitionOut.durationMs : 1;
  return clip.volume * Math.min(1, fadeIn) * Math.min(1, fadeOut);
}

/* Captions */

/** Where a new caption for this moment would go: here, or in the nearest gap. */
export function findCaptionPlace(timeline: Timeline, timeMs: number): TimeRange | null {
  const places = getGaps(getTrack(timeline, "captions").clips, timeline.durationMs)
    .filter((gap) => gap.endMs - gap.startMs >= MIN_CLIP_MS)
    .map((gap) => {
      const lengthMs = Math.min(DEFAULT_CAPTION_MS, gap.endMs - gap.startMs);
      const startMs = clamp(Math.round(timeMs), gap.startMs, gap.endMs - lengthMs);
      return { startMs, endMs: startMs + lengthMs };
    });
  const away = (place: TimeRange) => Math.abs(place.startMs - timeMs);
  return places.toSorted((a, b) => away(a) - away(b))[0] ?? null;
}

/** Adds a caption at a time, in the style of the one before it. Does nothing without room. */
export function addCaption(
  timeline: Timeline,
  timeMs: number,
  id: string,
  defaultStyle: Caption["style"],
): Timeline {
  const { clips } = getTrack(timeline, "captions");
  const place = findCaptionPlace(timeline, timeMs);
  if (!place) return timeline;
  const previous = clips.findLast((caption) => caption.startMs < place.startMs) ?? clips[0];
  const caption: Caption = {
    id,
    ...place,
    text: NEW_CAPTION_TEXT,
    style: previous?.style ?? defaultStyle,
    sourceTranscriptSegmentIds: [],
  };
  return setItems(timeline, "captions", [...clips, caption]);
}

export function updateCaption(
  timeline: Timeline,
  id: string,
  change: Partial<Pick<Caption, "text" | "style">>,
): Timeline {
  const { clips } = getTrack(timeline, "captions");
  return setItems(
    timeline,
    "captions",
    clips.map((caption) => {
      if (caption.id !== id) return caption;
      const next = { ...caption, ...change };
      // Emphasis marks positions in the old words, so it can't survive new ones.
      if (change.text !== undefined) delete next.emphasisRanges;
      return next;
    }),
  );
}

export function styleAllCaptions(timeline: Timeline, style: Caption["style"]): Timeline {
  const { clips } = getTrack(timeline, "captions");
  return setItems(
    timeline,
    "captions",
    clips.map((caption) => ({ ...caption, style })),
  );
}

/** The caption on screen at a time. At the very end the last frame's caption stays up. */
export function findCaptionAt(timeline: Timeline, timeMs: number): Caption | null {
  const shownMs = Math.min(timeMs, timeline.durationMs - 1);
  return (
    getTrack(timeline, "captions").clips.find(
      ({ startMs, endMs }) => startMs <= shownMs && shownMs < endMs,
    ) ?? null
  );
}
