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
 * Every change to an edit goes through these functions. They never modify their input, and
 * return the same object when nothing changes.
 *
 * The video track is "magnetic": clips always sit end to end from zero, so trimming or
 * deleting closes the gap and clips can't overlap.
 */

export const MIN_CLIP_MS = 100;
export const DEFAULT_IMAGE_MS = 3_000;
export const MAX_IMAGE_MS = 10 * 60_000;

export type VideoTrack = Extract<Track, { type: "video" }>;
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

export function getVideoTrack(timeline: Timeline): VideoTrack {
  const track = timeline.tracks.find((item) => item.type === "video");
  if (!track) throw new Error("This timeline has no video track");
  return track;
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
  const video = getVideoTrack(timeline);
  const tracks = timeline.tracks.map((track) =>
    track.id === video.id ? { ...video, clips: packed } : track,
  );
  const ends = tracks.flatMap((track) =>
    (track.clips as (TimelineClip | Caption | Overlay)[]).map(
      (item) => getTimelineRange(item).endMs,
    ),
  );
  return { ...timeline, tracks, durationMs: Math.max(0, ...ends) };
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

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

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

/** Cuts the clip under a point in time into two that play exactly as before. */
export function splitClipAt(timeline: Timeline, timeMs: number, newId: string): Timeline {
  const { clips } = getVideoTrack(timeline);
  const index = clips.findIndex((clip) => {
    const { startMs, endMs } = getTimelineRange(clip);
    return timeMs - startMs >= MIN_CLIP_MS && endMs - timeMs >= MIN_CLIP_MS;
  });
  const clip = clips[index];
  if (!clip) return timeline;
  const cutMs = getSourceTime(clip, timeMs);
  const { transitionIn, transitionOut, ...rest } = clip;
  const first: TimelineClip = { ...rest, sourceOutMs: cutMs };
  const second: TimelineClip = { ...rest, id: newId, sourceInMs: cutMs };
  if (transitionIn) first.transitionIn = transitionIn;
  if (transitionOut) second.transitionOut = transitionOut;
  return withVideoClips(timeline, clips.toSpliced(index, 1, first, second));
}

export function updateClip(
  timeline: Timeline,
  clipId: string,
  change: Partial<Pick<TimelineClip, "volume" | "transform">>,
): Timeline {
  const clip = findClip(timeline, clipId);
  return clip ? replaceClip(timeline, { ...clip, ...change }) : timeline;
}

export function updateVideoTrack(
  timeline: Timeline,
  change: Partial<Pick<VideoTrack, "muted" | "locked">>,
): Timeline {
  const video = getVideoTrack(timeline);
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) =>
      track.id === video.id ? { ...video, ...change } : track,
    ),
  };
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
