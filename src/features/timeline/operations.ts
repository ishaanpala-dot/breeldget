import type { Asset } from "@/features/media/schema";
import {
  type Caption,
  getTimelineRange,
  type Overlay,
  type Timeline,
  type TimelineClip,
  type Track,
} from "./schema";

/**
 * Every change to an edit goes through these functions and those in `placed.ts`. They never
 * modify their input, and return the same object when nothing changes.
 *
 * The video track is "magnetic": clips always sit end to end from zero, so trimming or
 * deleting closes the gap and clips can't overlap. A caption belongs to the clip it starts
 * on and moves with it. Music stays where it was put.
 */

export const MIN_CLIP_MS = 100;
export const DEFAULT_IMAGE_MS = 3_000;
export const MAX_IMAGE_MS = 10 * 60_000;

type TrackOf<T extends Track["type"]> = Extract<Track, { type: T }>;
export type VideoTrack = TrackOf<"video">;
/** The tracks every edit has. */
export type EditableTrack = "video" | "captions" | "audio";
type ClipSource = Pick<Asset, "id" | "kind" | "durationMs">;

export function createTimeline(
  canvas: Pick<Timeline, "width" | "height" | "frameRate">,
  newId: () => string = () => crypto.randomUUID(),
): Timeline {
  const track = { muted: false, locked: false, clips: [] };
  return {
    ...canvas,
    durationMs: 0,
    tracks: [
      { ...track, id: newId(), type: "video", name: "Video" },
      { ...track, id: newId(), type: "captions", name: "Captions" },
      { ...track, id: newId(), type: "audio", name: "Audio" },
    ],
  };
}

export function getTrack<T extends EditableTrack>(timeline: Timeline, type: T): TrackOf<T> {
  const track = timeline.tracks.find((item): item is TrackOf<T> => item.type === type);
  if (!track) throw new Error(`This timeline has no ${type} track`);
  return track;
}

export const getVideoTrack = (timeline: Timeline): VideoTrack => getTrack(timeline, "video");

const getEnd = (items: (TimelineClip | Caption | Overlay)[]) =>
  Math.max(0, ...items.map((item) => getTimelineRange(item).endMs));

/** Where the last item on any track ends, which music can push past the end of the edit. */
export const getContentEnd = (timeline: Timeline): number =>
  Math.max(...timeline.tracks.map((track) => getEnd(track.clips)));

/** Replaces what is on some tracks, and works out the length of the edit again. */
export function withItems(
  timeline: Timeline,
  items: { video?: TimelineClip[]; captions?: Caption[]; audio?: TimelineClip[] },
): Timeline {
  const tracks = timeline.tracks.map((track): Track => {
    if (track.type === "video" && items.video) return { ...track, clips: items.video };
    if (track.type === "audio" && items.audio) return { ...track, clips: items.audio };
    if (track.type === "captions" && items.captions) return { ...track, clips: items.captions };
    return track;
  });
  const next = { ...timeline, tracks };
  // The video sets the length. Without any, the edit is as long as whatever else it holds.
  return { ...next, durationMs: getEnd(getVideoTrack(next).clips) || getContentEnd(next) };
}

/** The furthest into its source a clip may reach. Stills have no length of their own. */
export function getSourceLimit(source: Pick<Asset, "kind" | "durationMs">): number {
  return source.kind === "image" ? MAX_IMAGE_MS : (source.durationMs ?? 0);
}

function withVideoClips(timeline: Timeline, clips: TimelineClip[]): Timeline {
  let startMs = 0;
  const packed = clips.map((clip) => {
    const placed = clip.timelineStartMs === startMs ? clip : { ...clip, timelineStartMs: startMs };
    startMs = getTimelineRange(placed).endMs;
    return placed;
  });
  const captions = getTrack(timeline, "captions").clips;
  return withItems(timeline, {
    video: packed,
    captions: followClips(getVideoTrack(timeline).clips, packed, captions),
  });
}

/**
 * Keeps each caption on the moment of footage it starts on. If that moment is trimmed away,
 * what is left of the caption stays, and a caption with nothing left goes with the footage.
 */
function followClips(
  before: TimelineClip[],
  after: TimelineClip[],
  captions: Caption[],
): Caption[] {
  const oldIds = new Set(before.map((clip) => clip.id));
  const moved = captions.flatMap((caption) => {
    const host = before.find((clip) => {
      const { startMs, endMs } = getTimelineRange(clip);
      return startMs <= caption.startMs && caption.startMs < endMs;
    });
    if (!host) return [caption];
    const sourceMs = getSourceTime(host, caption.startMs);
    const home =
      // Splitting gives the second half of a clip a new ID.
      after.find(
        (clip) =>
          clip.assetId === host.assetId &&
          !oldIds.has(clip.id) &&
          clip.sourceInMs <= sourceMs &&
          sourceMs < clip.sourceOutMs &&
          !after.some((item) => item.id === host.id && sourceMs < item.sourceOutMs),
      ) ?? after.find((clip) => clip.id === host.id);
    if (!home || sourceMs >= home.sourceOutMs) return [];
    const lostMs = Math.max(0, Math.round((home.sourceInMs - sourceMs) / home.playbackRate));
    const startMs =
      home.timelineStartMs +
      Math.max(0, Math.round((sourceMs - home.sourceInMs) / home.playbackRate));
    const endMs = startMs + caption.endMs - caption.startMs - lostMs;
    if (lostMs > 0 && endMs - startMs < MIN_CLIP_MS) return [];
    return [startMs === caption.startMs && lostMs === 0 ? caption : { ...caption, startMs, endMs }];
  });

  // A caption can run on over the next clip, so moving clips can bring two together. The
  // later one wins, but both always keep a moment on screen.
  moved.sort((a, b) => a.startMs - b.startMs);
  for (let i = 1; i < moved.length; i++) {
    const previous = moved[i - 1]!;
    const current = moved[i]!;
    if (current.startMs >= previous.endMs) continue;
    const startMs = Math.max(
      current.startMs,
      Math.min(previous.endMs, previous.startMs + MIN_CLIP_MS),
    );
    moved[i - 1] = { ...previous, endMs: startMs };
    moved[i] = { ...current, startMs, endMs: Math.max(current.endMs, startMs + MIN_CLIP_MS) };
  }
  return moved;
}

function replaceClip(timeline: Timeline, clip: TimelineClip): Timeline {
  const { clips } = getVideoTrack(timeline);
  return withVideoClips(
    timeline,
    clips.map((item) => (item.id === clip.id ? clip : item)),
  );
}

export function findClip(timeline: Timeline, clipId: string): TimelineClip | null {
  return getVideoTrack(timeline).clips.find((clip) => clip.id === clipId) ?? null;
}

export function insertClip(
  timeline: Timeline,
  source: ClipSource,
  index: number,
  id: string,
): Timeline {
  if (source.kind !== "video" && source.kind !== "image") {
    throw new Error("Only footage and images can go on the video track");
  }
  const clip: TimelineClip = {
    id,
    assetId: source.id,
    sourceInMs: 0,
    sourceOutMs: source.kind === "image" ? DEFAULT_IMAGE_MS : getSourceLimit(source),
    timelineStartMs: 0,
    playbackRate: 1,
    volume: 1,
    transform: { fit: "cover", scale: 1, x: 0, y: 0 },
  };
  return withVideoClips(timeline, getVideoTrack(timeline).clips.toSpliced(index, 0, clip));
}

export function deleteClip(timeline: Timeline, clipId: string): Timeline {
  const { clips } = getVideoTrack(timeline);
  const kept = clips.filter((clip) => clip.id !== clipId);
  return kept.length === clips.length ? timeline : withVideoClips(timeline, kept);
}

/** `toIndex` is the clip's position once the move is finished. */
export function moveClip(timeline: Timeline, clipId: string, toIndex: number): Timeline {
  const { clips } = getVideoTrack(timeline);
  const from = clips.findIndex((clip) => clip.id === clipId);
  const to = Math.min(Math.max(toIndex, 0), clips.length - 1);
  if (from === -1 || from === to) return timeline;
  return withVideoClips(timeline, clips.toSpliced(from, 1).toSpliced(to, 0, clips[from]!));
}

export const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);

/** Moves one end of a clip to a point in its source, as far as the source and minimum allow. */
export function trimClip(
  timeline: Timeline,
  clipId: string,
  edge: "start" | "end",
  sourceMs: number,
  source: Pick<Asset, "kind" | "durationMs">,
): Timeline {
  const clip = findClip(timeline, clipId);
  if (!clip) return timeline;
  const limit = getSourceLimit(source);
  const shortest = Math.ceil(MIN_CLIP_MS * clip.playbackRate);
  let { sourceInMs, sourceOutMs } = clip;

  if (source.kind === "image") {
    // Any part of a still looks the same, so either end simply changes how long it shows.
    const asked = edge === "end" ? sourceMs - sourceInMs : sourceOutMs - sourceMs;
    sourceInMs = 0;
    sourceOutMs = clamp(Math.round(asked), shortest, limit);
  } else if (sourceOutMs - sourceInMs <= shortest && limit <= shortest) {
    return timeline;
  } else if (edge === "start") {
    sourceInMs = clamp(Math.round(sourceMs), 0, Math.max(0, sourceOutMs - shortest));
  } else {
    sourceOutMs = clamp(Math.round(sourceMs), Math.min(limit, sourceInMs + shortest), limit);
  }
  if (sourceInMs === clip.sourceInMs && sourceOutMs === clip.sourceOutMs) return timeline;
  return replaceClip(timeline, { ...clip, sourceInMs, sourceOutMs });
}

/** Cuts a clip in two at a timeline time, or returns null if either part would be too short. */
export function cutClip(
  clip: TimelineClip,
  timeMs: number,
  newId: string,
): [TimelineClip, TimelineClip] | null {
  const { startMs, endMs } = getTimelineRange(clip);
  if (timeMs - startMs < MIN_CLIP_MS || endMs - timeMs < MIN_CLIP_MS) return null;
  const cutMs = getSourceTime(clip, timeMs);
  const { transitionIn, transitionOut, ...rest } = clip;
  const first: TimelineClip = { ...rest, sourceOutMs: cutMs };
  const second: TimelineClip = {
    ...rest,
    id: newId,
    sourceInMs: cutMs,
    timelineStartMs: getTimelineRange(first).endMs,
  };
  if (transitionIn) first.transitionIn = transitionIn;
  if (transitionOut) second.transitionOut = transitionOut;
  return [first, second];
}

/** Cuts the clip under a point in time into two that play exactly as before. */
export function splitClipAt(timeline: Timeline, timeMs: number, newId: string): Timeline {
  const { clips } = getVideoTrack(timeline);
  for (const [index, clip] of clips.entries()) {
    const parts = cutClip(clip, timeMs, newId);
    if (parts) return withVideoClips(timeline, clips.toSpliced(index, 1, ...parts));
  }
  return timeline;
}

export function updateClip(
  timeline: Timeline,
  clipId: string,
  change: Partial<Pick<TimelineClip, "volume" | "transform">>,
): Timeline {
  const clip = findClip(timeline, clipId);
  return clip ? replaceClip(timeline, { ...clip, ...change }) : timeline;
}

export function updateTrack(
  timeline: Timeline,
  type: EditableTrack,
  change: { muted?: boolean; locked?: boolean },
): Timeline {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => (track.type === type ? { ...track, ...change } : track)),
  };
}

export type FoundItem =
  { type: "video" | "audio"; item: TimelineClip } | { type: "captions"; item: Caption };

/** Finds anything that can be selected, and which track it is on. */
export function findItem(timeline: Timeline, id: string): FoundItem | null {
  for (const type of ["video", "audio"] as const) {
    const item = getTrack(timeline, type).clips.find((clip) => clip.id === id);
    if (item) return { type, item };
  }
  const item = getTrack(timeline, "captions").clips.find((caption) => caption.id === id);
  return item ? { type: "captions", item } : null;
}

/** The clip showing at a time. At the very end this is the last clip, so its frame stays up. */
export function findClipAt(timeline: Timeline, timeMs: number): TimelineClip | null {
  const { clips } = getVideoTrack(timeline);
  return clips.find((clip) => timeMs < getTimelineRange(clip).endMs) ?? clips.at(-1) ?? null;
}

/** Which moment of a clip's source is showing at a timeline time. */
export function getSourceTime(clip: TimelineClip, timeMs: number): number {
  const sourceMs = clip.sourceInMs + (timeMs - clip.timelineStartMs) * clip.playbackRate;
  return clamp(Math.round(sourceMs), clip.sourceInMs, clip.sourceOutMs);
}

/** Where a clip lands if dropped with its middle at `middleMs`, ignoring its current place. */
export function getDropIndex(timeline: Timeline, middleMs: number, movingId?: string): number {
  return getVideoTrack(timeline).clips.filter((clip) => {
    const { startMs, endMs } = getTimelineRange(clip);
    return clip.id !== movingId && (startMs + endMs) / 2 < middleMs;
  }).length;
}

/** The nearest candidate within reach, or the value itself. */
export function snap(valueMs: number, candidates: number[], reachMs: number): number {
  let best = valueMs;
  let distance = reachMs;
  for (const candidate of candidates) {
    const away = Math.abs(candidate - valueMs);
    if (away <= distance) [best, distance] = [candidate, away];
  }
  return best;
}

export function countUses(timeline: Timeline, assetId: string): number {
  return timeline.tracks
    .flatMap((track) => (track.type === "video" || track.type === "audio" ? track.clips : []))
    .filter((clip) => clip.assetId === assetId).length;
}
