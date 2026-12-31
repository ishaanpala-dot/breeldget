import { captionSpeech } from "@/features/captions/fromSpeech";
import { DEFAULT_CAPTION_STYLE } from "@/features/captions/styles";
import type { Asset } from "@/features/media/schema";
import type { Transcript } from "@/features/speech/schema";
import {
  createTimeline,
  getVideoTrack,
  insertClip,
  trimClip,
} from "@/features/timeline/operations";
import { addAudio, updateAudio } from "@/features/timeline/placed";
import type { Timeline } from "@/features/timeline/schema";
import type { Moment } from "./moments";

/** Two chosen moments this close together play on without a cut. */
const JOIN_MS = 400;
/** Quiet enough to hear speech over. */
const MUSIC_VOLUME = 0.15;
const MUSIC_VOLUME_ALONE = 0.8;
const MUSIC_FADE_OUT_MS = 1_500;

export type ClipReason = { clipId: string; reason: string };

type Source = Pick<Asset, "id" | "kind" | "durationMs">;

/**
 * Turns the AI's choices into a real, editable timeline. The AI decides what and in which
 * order. All the timing here is ordinary code, which can be trusted and tested.
 */
export function assembleEdit(options: {
  picks: { moment: number; reason: string }[];
  moments: Moment[];
  sources: Source[];
  transcripts: Pick<Transcript, "assetId" | "language" | "segments">[];
  canvas: Pick<Timeline, "width" | "height" | "frameRate">;
  captions: boolean;
  music: Source | null;
  newId: () => string;
}): { timeline: Timeline; reasons: ClipReason[] } {
  const { picks, moments, sources, transcripts, canvas, captions, music, newId } = options;
  const byNumber = new Map(moments.map((moment) => [moment.number, moment]));
  const byId = new Map(sources.map((source) => [source.id, source]));

  type Cut = { assetId: string; startMs: number; endMs: number; last: number; reasons: string[] };
  const cuts: Cut[] = [];
  for (const { moment: number, reason } of picks) {
    const moment = byNumber.get(number);
    if (!moment) continue;
    const { assetId, startMs, endMs } = moment;
    const previous = cuts.at(-1);
    const runsOn =
      previous?.assetId === assetId &&
      previous.last === number - 1 &&
      startMs - previous.endMs <= JOIN_MS;
    if (runsOn) {
      previous.endMs = endMs;
      previous.last = number;
      previous.reasons.push(reason);
    } else {
      cuts.push({ assetId, startMs, endMs, last: number, reasons: [reason] });
    }
  }

  let timeline = createTimeline(canvas, newId);
  const reasons: ClipReason[] = [];
  for (const cut of cuts) {
    const source = byId.get(cut.assetId);
    if (!source) continue;
    const clipId = newId();
    timeline = insertClip(timeline, source, getVideoTrack(timeline).clips.length, clipId);
    timeline = trimClip(timeline, clipId, "end", cut.endMs, source);
    timeline = trimClip(timeline, clipId, "start", cut.startMs, source);
    reasons.push({ clipId, reason: [...new Set(cut.reasons)].join(" ") });
  }

  if (captions) {
    const options = { includeUnsure: false, defaultStyle: DEFAULT_CAPTION_STYLE, newId };
    // Recognised word times are rough, so a word from the next sentence can seem to be in a clip.
    const chosen = new Set(picks.map(({ moment }) => byNumber.get(moment)?.segmentId));
    const said = transcripts.map((item) => ({
      ...item,
      segments: item.segments.filter((segment) => chosen.has(segment.id)),
    }));
    timeline = captionSpeech(timeline, said, options).timeline;
  }
  if (music && timeline.durationMs > 0) {
    const id = newId();
    const speaks = picks.some(({ moment }) => byNumber.get(moment)?.speech);
    timeline = updateAudio(addAudio(timeline, music, id, 0), id, {
      volume: speaks ? MUSIC_VOLUME : MUSIC_VOLUME_ALONE,
      fadeOutMs: Math.min(MUSIC_FADE_OUT_MS, Math.round(timeline.durationMs / 3)),
    });
  }
  return { timeline, reasons };
}
