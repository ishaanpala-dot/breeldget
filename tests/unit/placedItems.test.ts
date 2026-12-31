import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CAPTION_PRESETS,
  DEFAULT_CAPTION_STYLE,
  getCaptionPreset,
} from "@/features/captions/styles";
import {
  deleteClip,
  findItem,
  getContentEnd,
  getTrack,
  insertClip,
  moveClip,
  splitClipAt,
  trimClip,
} from "@/features/timeline/operations";
import {
  addAudio,
  addCaption,
  deleteItem,
  findCaptionAt,
  findCaptionPlace,
  getGainAt,
  moveItem,
  splitAudioAt,
  styleAllCaptions,
  trimItem,
  updateAudio,
  updateCaption,
} from "@/features/timeline/placed";
import { getTimelineRange, type Timeline, timelineSchema } from "@/features/timeline/schema";
import { findTimelineProblem } from "@/features/timeline/validate";
import { makeSource, makeTimeline } from "../helpers/timeline";

const a = makeSource({ durationMs: 4000 });
const b = makeSource({ durationMs: 2000 });
const photo = makeSource({ kind: "image", durationMs: null });
const music = makeSource({ kind: "audio", durationMs: 10_000, originalName: "music.mp3" });

const ranges = (timeline: Timeline, type: "captions" | "audio") =>
  getTrack(timeline, type).clips.map((item) => {
    const { startMs, endMs } = getTimelineRange(item);
    return [startMs, endMs];
  });
const captions = (timeline: Timeline) => ranges(timeline, "captions");

/** Adds a caption covering an exact range. */
function caption(timeline: Timeline, startMs: number, endMs: number, id: string = randomUUID()) {
  let next = addCaption(timeline, startMs, id, DEFAULT_CAPTION_STYLE);
  next = trimItem(next, id, "end", endMs);
  next = moveItem(next, id, startMs);
  return { timeline: trimItem(next, id, "end", endMs), id };
}

describe("captions", () => {
  it("go at the playhead, or in the nearest gap", () => {
    const { timeline } = makeTimeline(a);
    const one = addCaption(timeline, 500, "one", DEFAULT_CAPTION_STYLE);
    expect(captions(one)).toEqual([[500, 2500]]);
    const two = addCaption(one, 2400, "two", DEFAULT_CAPTION_STYLE);
    expect(captions(two)).toEqual([
      [500, 2500],
      [2500, 4000],
    ]);
    const full = addCaption(two, 4000, "three", DEFAULT_CAPTION_STYLE);
    expect(captions(full)[0]).toEqual([0, 500]);
    expect(findCaptionPlace(full, 0)).toBeNull();
    expect(addCaption(full, 100, "four", DEFAULT_CAPTION_STYLE)).toBe(full);
    expect(findCaptionPlace(makeTimeline().timeline, 0)).toBeNull();
  });

  it("near the end still land inside the video", () => {
    const { timeline } = makeTimeline(a);
    expect(captions(addCaption(timeline, 4000, "x", DEFAULT_CAPTION_STYLE))).toEqual([
      [2000, 4000],
    ]);
  });

  it("copy the style of the one before", () => {
    const style = { presetId: "boxed", position: "top" as const };
    let { timeline } = makeTimeline(a);
    timeline = addCaption(timeline, 0, "one", DEFAULT_CAPTION_STYLE);
    timeline = updateCaption(timeline, "one", { style });
    timeline = addCaption(timeline, 2000, "two", DEFAULT_CAPTION_STYLE);
    expect(findItem(timeline, "two")!.item).toMatchObject({ style });
    const all = styleAllCaptions(timeline, DEFAULT_CAPTION_STYLE);
    expect(getTrack(all, "captions").clips.map((item) => item.style)).toEqual([
      DEFAULT_CAPTION_STYLE,
      DEFAULT_CAPTION_STYLE,
    ]);
  });

  it("drop emphasis when the words change", () => {
    let { timeline } = makeTimeline(a);
    timeline = addCaption(timeline, 0, "one", DEFAULT_CAPTION_STYLE);
    const track = getTrack(timeline, "captions");
    track.clips[0]!.emphasisRanges = [{ start: 0, end: 11 }];
    const [changed] = getTrack(updateCaption(timeline, "one", { text: "Hi" }), "captions").clips;
    expect(changed).toMatchObject({ text: "Hi" });
    expect(changed).not.toHaveProperty("emphasisRanges");
  });

  it("show for a half-open range, and stay up on the very last frame", () => {
    const { timeline, id } = caption(makeTimeline(a).timeline, 1000, 4000);
    expect(findCaptionAt(timeline, 999)).toBeNull();
    expect(findCaptionAt(timeline, 1000)?.id).toBe(id);
    expect(findCaptionAt(timeline, 4000)?.id).toBe(id);
  });

  it("fall back to a known look for an unknown preset", () => {
    expect(getCaptionPreset("no such preset")).toBe(CAPTION_PRESETS[0]);
  });
});

describe("captions follow their footage", () => {
  const { timeline: two, ids } = makeTimeline(a, b);
  const [first, second] = ids as [string, string];

  it("when clips are reordered, inserted or deleted", () => {
    const { timeline } = caption(two, 4500, 5500);
    expect(captions(moveClip(timeline, second, 0))).toEqual([[500, 1500]]);
    expect(captions(insertClip(timeline, photo, 0, randomUUID()))).toEqual([[7500, 8500]]);
    expect(captions(deleteClip(timeline, first))).toEqual([[500, 1500]]);
    expect(captions(deleteClip(timeline, second))).toEqual([]);
  });

  it("when the start of a clip is trimmed", () => {
    const { timeline } = caption(two, 1000, 2000);
    expect(captions(trimClip(timeline, first, "start", 600, a))).toEqual([[400, 1400]]);
    // Half of the caption's footage is gone, so half of the caption is left.
    expect(captions(trimClip(timeline, first, "start", 1500, a))).toEqual([[0, 500]]);
    expect(captions(trimClip(timeline, first, "start", 1950, a))).toEqual([]);
  });

  it("when the end of a clip is trimmed", () => {
    const { timeline } = caption(two, 1000, 2000);
    expect(captions(trimClip(timeline, first, "end", 1500, a))).toEqual([[1000, 2000]]);
    expect(captions(trimClip(timeline, first, "end", 1000, a))).toEqual([]);
  });

  it("into the right half of a split clip", () => {
    const { timeline } = caption(caption(two, 500, 900).timeline, 3000, 3800);
    const split = splitClipAt(timeline, 2000, "new");
    expect(captions(split)).toEqual(captions(timeline));
    expect(captions(moveClip(split, "new", 0))).toEqual([
      [1000, 1800],
      [2500, 2900],
    ]);
  });

  it("without overlapping when two are brought together", () => {
    // The first runs on over the second clip, then the second clip moves away.
    const { timeline } = caption(caption(two, 3500, 4600).timeline, 4600, 5600);
    const third = insertClip(timeline, photo, 2, randomUUID());
    const moved = captions(moveClip(third, first, 1));
    expect(moved).toEqual([
      [600, 1600],
      [5500, 6600],
    ]);
    const back = caption(insertClip(third, b, 3, "last"), 9000, 9900).timeline;
    expect(captions(deleteClip(moveClip(back, "last", 1), second))).toEqual([
      [3500, 4000],
      [4000, 4900],
    ]);
  });
});

describe("music", () => {
  const { timeline: video } = makeTimeline(a);
  const one = addAudio(video, music, "one");

  it("doesn't make the edit longer than its video", () => {
    expect(ranges(one, "audio")).toEqual([[0, 10_000]]);
    expect(one.durationMs).toBe(4000);
    expect(getContentEnd(one)).toBe(10_000);
    const valid = addAudio(video, music, randomUUID());
    expect(timelineSchema.safeParse(valid).success).toBe(true);
    expect(findTimelineProblem(one, [a, music])).toBeNull();
    // With nothing else, the music can still be played.
    expect(addAudio(makeTimeline().timeline, music, "x").durationMs).toBe(10_000);
  });

  it("stays put when the video changes", () => {
    const later = moveItem(one, "one", 1500);
    const moved = insertClip(later, photo, 0, randomUUID());
    expect(ranges(moved, "audio")).toEqual([[1500, 11_500]]);
  });

  it("goes after the last one, or in the nearest free place", () => {
    const two = addAudio(one, music, "two");
    expect(ranges(two, "audio")[1]).toEqual([10_000, 20_000]);
    expect(ranges(addAudio(one, music, "two", 3000), "audio")[1]).toEqual([10_000, 20_000]);
    const gap = moveItem(two, "two", 14_000);
    expect(ranges(moveItem(gap, "two", 9000), "audio")[1]).toEqual([10_000, 20_000]);
    expect(moveItem(one, "one", -500)).toBe(one);
  });

  it("trims within the file and its neighbours", () => {
    const start = trimItem(one, "one", "start", 3000, music);
    expect(getTrack(start, "audio").clips[0]).toMatchObject({
      timelineStartMs: 3000,
      sourceInMs: 3000,
    });
    expect(ranges(trimItem(start, "one", "start", -900, music), "audio")).toEqual([[0, 10_000]]);
    expect(trimItem(one, "one", "end", 99_999, music)).toBe(one);
    expect(ranges(trimItem(one, "one", "end", 0, music), "audio")).toEqual([[0, 100]]);
    const two = addAudio(trimItem(one, "one", "end", 5000, music), music, "two");
    expect(trimItem(two, "one", "end", 8000, music)).toBe(two);
  });

  it("splits, keeping each fade on its own end", () => {
    const faded = updateAudio(one, "one", { fadeInMs: 500, fadeOutMs: 700 });
    const [left, right] = getTrack(splitAudioAt(faded, "one", 4000, "two"), "audio").clips;
    expect(left).toMatchObject({ sourceOutMs: 4000, transitionIn: { durationMs: 500 } });
    expect(left).not.toHaveProperty("transitionOut");
    expect(right).toMatchObject({ timelineStartMs: 4000, transitionOut: { durationMs: 700 } });
    expect(splitAudioAt(faded, "one", 50, "two")).toBe(faded);
    const cleared = updateAudio(faded, "one", { fadeInMs: 0 });
    expect(getTrack(cleared, "audio").clips[0]).not.toHaveProperty("transitionIn");
  });

  it("fades in, and fades out by the end of the video", () => {
    const faded = updateAudio(one, "one", { volume: 0.5, fadeInMs: 1000, fadeOutMs: 1000 });
    const clip = getTrack(faded, "audio").clips[0]!;
    const gain = (timeMs: number, end = faded.durationMs) => getGainAt(clip, timeMs, end);
    expect(gain(0)).toBe(0);
    expect(gain(500)).toBe(0.25);
    expect(gain(2000)).toBe(0.5);
    expect(gain(3500)).toBe(0.25);
    expect(gain(4000)).toBe(0);
    expect(gain(9500, 60_000)).toBe(0.25);
  });

  it("is the only thing allowed on its track", () => {
    expect(() => addAudio(video, a, "x")).toThrow();
    expect(findTimelineProblem(one, [a, { ...music, kind: "image" }])).toMatch(/can’t go/);
  });
});

it("stays valid through thousands of random edits on every track", { timeout: 20_000 }, () => {
  // A fixed seed, so a failure can be repeated.
  let seed = 12345;
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return Math.floor((seed / 2 ** 31) * max);
  };
  const tiny = makeSource({ durationMs: 40 });
  const sources = [a, b, photo, tiny, music];
  let { timeline } = makeTimeline(a, b, photo, tiny);
  let captionsSeen = 0;
  for (let step = 0; step < 4000; step++) {
    const pick = (type: "video" | "captions" | "audio") => {
      const { clips } = getTrack(timeline, type);
      return clips[random(clips.length)]?.id ?? "none";
    };
    const { clips } = getTrack(timeline, "video");
    const clip = clips[random(clips.length)];
    const source = sources.find((item) => item.id === clip?.assetId) ?? a;
    const id = clip?.id ?? "none";
    const time = random(14_000) - 1000;
    const edge = random(2) ? "start" : "end";
    const songs = getTrack(timeline, "audio").clips.length;
    timeline = [
      () => (clips.length < 12 ? insertClip(timeline, source, random(5), randomUUID()) : timeline),
      () => (random(3) ? timeline : deleteClip(timeline, id)),
      () => moveClip(timeline, id, random(12) - 2),
      () => trimClip(timeline, id, edge, time, source),
      () => splitClipAt(timeline, time, randomUUID()),
      () => addCaption(timeline, time, randomUUID(), DEFAULT_CAPTION_STYLE),
      () => moveItem(timeline, pick("captions"), time),
      () => trimItem(timeline, pick("captions"), edge, time),
      () => (random(3) ? timeline : deleteItem(timeline, pick("captions"))),
      () => (songs < 5 ? addAudio(timeline, music, randomUUID(), time) : timeline),
      () => moveItem(timeline, pick("audio"), time),
      () => trimItem(timeline, pick("audio"), edge, time, music),
      () => (songs < 8 ? splitAudioAt(timeline, pick("audio"), time, randomUUID()) : timeline),
      () => (random(2) ? timeline : deleteItem(timeline, pick("audio"))),
    ][random(14)]!();
    captionsSeen = Math.max(captionsSeen, getTrack(timeline, "captions").clips.length);
    const result = timelineSchema.safeParse(timeline);
    if (!result.success) throw new Error(`Step ${step}: ${result.error.message}`);
    // Plain checks, because `expect` is slow when called this often.
    const problem = findTimelineProblem(timeline, sources);
    if (problem) throw new Error(`Step ${step}: ${problem}`);
    let end = 0;
    for (const item of getTrack(timeline, "video").clips) {
      const range = getTimelineRange(item);
      if (range.startMs !== end) throw new Error(`Step ${step}: gap at ${end}`);
      end = range.endMs;
    }
  }
  // Otherwise the run proved nothing about captions.
  expect(captionsSeen).toBeGreaterThan(3);
});
