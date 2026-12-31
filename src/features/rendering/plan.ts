import type { Asset } from "@/features/media/schema";
import { getTrack } from "@/features/timeline/operations";
import {
  type Caption,
  getTimelineRange,
  type Timeline,
  type TimelineClip,
} from "@/features/timeline/schema";

/**
 * Works out exactly what goes into each frame of the finished video. This is the only place
 * where the edit's milliseconds become frames.
 */

type RenderSource = Pick<
  Asset,
  "id" | "kind" | "storagePath" | "width" | "height" | "audioPresent" | "metadata"
>;

/** A run of frames showing one caption, or none. */
export type CaptionRun = { captionId: string | null; frames: number };

export type Segment = {
  source: RenderSource;
  /** Where in the source its first frame comes from. */
  sourceStartMs: number;
  playbackRate: number;
  frames: number;
  fit: TimelineClip["transform"]["fit"];
  /** Zero means silence. */
  gain: number;
  captions: CaptionRun[];
};

export type MusicPart = {
  source: RenderSource;
  sourceStartMs: number;
  playbackRate: number;
  startMs: number;
  /** How long it is heard, which stops at the end of the video. */
  lengthMs: number;
  gain: number;
  fadeInMs: number;
  fadeOutMs: number;
};

export type RenderPlan = {
  width: number;
  height: number;
  frameRate: number;
  frames: number;
  segments: Segment[];
  music: MusicPart[];
};

/** The first frame shown at or after this moment, by the same rounding the playhead uses. */
export const getFirstFrame = (ms: number, frameRate: number) =>
  Math.max(0, Math.ceil(((ms - 0.5) * frameRate) / 1000));

/** The captions that will be seen, in order. */
export function getVisibleCaptions(timeline: Timeline): Caption[] {
  const { clips, muted } = getTrack(timeline, "captions");
  if (muted) return [];
  return clips
    .filter((caption) => caption.startMs < timeline.durationMs)
    .toSorted((a, b) => a.startMs - b.startMs);
}

function getCaptionRuns(captions: Caption[], from: number, to: number, frameRate: number) {
  const runs: CaptionRun[] = [];
  let at = from;
  for (const caption of captions) {
    const start = Math.max(at, getFirstFrame(caption.startMs, frameRate));
    const end = Math.min(to, getFirstFrame(caption.endMs, frameRate));
    if (end <= start) continue;
    if (start > at) runs.push({ captionId: null, frames: start - at });
    runs.push({ captionId: caption.id, frames: end - start });
    at = end;
  }
  if (at < to) runs.push({ captionId: null, frames: to - at });
  return runs;
}

/** The preview can't play louder than the original, so neither does the export. */
const getGain = (clip: TimelineClip) => Math.min(1, clip.volume);

export function createRenderPlan(timeline: Timeline, assets: RenderSource[]): RenderPlan {
  const { width, height, frameRate, durationMs } = timeline;
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const getSource = (clip: TimelineClip) => {
    const source = byId.get(clip.assetId);
    if (!source) throw new Error("A clip uses a file that isn’t in the project");
    return source;
  };
  const captions = getVisibleCaptions(timeline);

  const video = getTrack(timeline, "video");
  const segments = video.clips.flatMap((clip): Segment[] => {
    const { startMs, endMs } = getTimelineRange(clip);
    const from = getFirstFrame(startMs, frameRate);
    const to = getFirstFrame(endMs, frameRate);
    if (to <= from) return [];
    const source = getSource(clip);
    const lateMs = Math.max(0, (from * 1000) / frameRate - startMs);
    return [
      {
        source,
        sourceStartMs: clip.sourceInMs + lateMs * clip.playbackRate,
        playbackRate: clip.playbackRate,
        frames: to - from,
        fit: clip.transform.fit,
        gain: video.muted || !source.audioPresent ? 0 : getGain(clip),
        captions: getCaptionRuns(captions, from, to, frameRate),
      },
    ];
  });

  const audio = getTrack(timeline, "audio");
  const music = (audio.muted ? [] : audio.clips).flatMap((clip): MusicPart[] => {
    const { startMs, endMs } = getTimelineRange(clip);
    const lengthMs = Math.min(endMs, durationMs) - startMs;
    const source = getSource(clip);
    if (lengthMs <= 0 || clip.volume === 0 || !source.audioPresent) return [];
    return [
      {
        source,
        sourceStartMs: clip.sourceInMs,
        playbackRate: clip.playbackRate,
        startMs,
        lengthMs,
        gain: getGain(clip),
        fadeInMs: clip.transitionIn?.durationMs ?? 0,
        fadeOutMs: clip.transitionOut?.durationMs ?? 0,
      },
    ];
  });

  const frames = segments.reduce((total, segment) => total + segment.frames, 0);
  return { width, height, frameRate, frames, segments, music };
}
