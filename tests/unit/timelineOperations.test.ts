import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  countUses,
  deleteClip,
  findClip,
  findClipAt,
  getDropIndex,
  getSourceTime,
  getVideoTrack,
  insertClip,
  MIN_CLIP_MS,
  moveClip,
  snap,
  splitClipAt,
  trimClip,
} from "@/features/timeline/operations";
import { getTimelineRange, type Timeline, timelineSchema } from "@/features/timeline/schema";
import { findTimelineProblem } from "@/features/timeline/validate";
import { makeSource, makeTimeline } from "../helpers/timeline";

const a = makeSource({ durationMs: 4000 });
const b = makeSource({ durationMs: 2000 });
const photo = makeSource({ kind: "image", durationMs: null, originalName: "photo.png" });

const layout = (timeline: Timeline) =>
  getVideoTrack(timeline).clips.map((clip) => {
    const { startMs, endMs } = getTimelineRange(clip);
    return [clip.sourceInMs, clip.sourceOutMs, startMs, endMs];
  });
const order = (timeline: Timeline) => getVideoTrack(timeline).clips.map((clip) => clip.id);

describe("adding, moving and deleting", () => {
  it("places clips end to end", () => {
    const { timeline } = makeTimeline(a, b, photo);
    expect(layout(timeline)).toEqual([
      [0, 4000, 0, 4000],
      [0, 2000, 4000, 6000],
      [0, 3000, 6000, 9000],
    ]);
    expect(timeline.durationMs).toBe(9000);
  });

  it("closes the gap after a delete, down to an empty timeline", () => {
    const { timeline, ids } = makeTimeline(a, b);
    const shorter = deleteClip(timeline, ids[0]);
    expect(layout(shorter)).toEqual([[0, 2000, 0, 2000]]);
    expect(deleteClip(shorter, ids[1]!).durationMs).toBe(0);
    expect(deleteClip(shorter, "unknown")).toBe(shorter);
  });

  it("reorders, and stops at the ends", () => {
    const { timeline, ids } = makeTimeline(a, b, photo);
    const [one, two, three] = ids;
    expect(order(moveClip(timeline, one, 1))).toEqual([two, one, three]);
    expect(order(moveClip(timeline, one, 99))).toEqual([two, three, one]);
    expect(moveClip(timeline, one, -5)).toBe(timeline);
  });

  it("never changes the timeline it was given", () => {
    const { timeline, ids } = makeTimeline(a, b);
    const before = structuredClone(timeline);
    moveClip(timeline, ids[0], 1);
    splitClipAt(timeline, 1000, randomUUID());
    trimClip(timeline, ids[0], "end", 1000, a);
    deleteClip(timeline, ids[0]);
    expect(timeline).toEqual(before);
  });

  it("refuses references and audio on the video track", () => {
    const { timeline } = makeTimeline();
    for (const kind of ["reference-video", "audio"] as const) {
      expect(() => insertClip(timeline, makeSource({ kind }), 0, randomUUID())).toThrow();
    }
  });
});

describe("trimming", () => {
  it("moves either end and pulls later clips along", () => {
    const { timeline, ids } = makeTimeline(a, b);
    const start = trimClip(timeline, ids[0], "start", 1000, a);
    const both = trimClip(start, ids[0], "end", 2500, a);
    expect(layout(both)).toEqual([
      [1000, 2500, 0, 1500],
      [0, 2000, 1500, 3500],
    ]);
  });

  it("stops at the source's ends and at the shortest clip", () => {
    const { timeline, ids } = makeTimeline(a);
    expect(trimClip(timeline, ids[0], "end", 99_999, a)).toBe(timeline);
    expect(trimClip(timeline, ids[0], "start", -500, a)).toBe(timeline);
    expect(layout(trimClip(timeline, ids[0], "start", 99_999, a))[0]!.slice(0, 2)).toEqual([
      4000 - MIN_CLIP_MS,
      4000,
    ]);
    expect(layout(trimClip(timeline, ids[0], "end", -5, a))[0]).toEqual([0, 100, 0, 100]);
  });

  it("changes how long a still shows from either end", () => {
    const { timeline, ids } = makeTimeline(photo);
    expect(layout(trimClip(timeline, ids[0], "end", 8000, photo))[0]).toEqual([0, 8000, 0, 8000]);
    expect(layout(trimClip(timeline, ids[0], "start", -2000, photo))[0]![1]).toBe(5000);
  });
});

describe("splitting", () => {
  it("makes two clips that play the same moments", () => {
    const { timeline, ids } = makeTimeline(b, a);
    const newId = randomUUID();
    const split = splitClipAt(timeline, 3500, newId);
    expect(order(split)).toEqual([ids[0], ids[1], newId]);
    expect(layout(split).slice(1)).toEqual([
      [0, 1500, 2000, 3500],
      [1500, 4000, 3500, 6000],
    ]);
    expect(split.durationMs).toBe(timeline.durationMs);
  });

  it("does nothing at a cut or too close to one", () => {
    const { timeline } = makeTimeline(b, a);
    for (const time of [0, 50, 1950, 2000, 2050, 6000, 9999]) {
      expect(splitClipAt(timeline, time, randomUUID())).toBe(timeline);
    }
  });

  it("allows for playback speed", () => {
    const { timeline, ids } = makeTimeline(a);
    const track = getVideoTrack(timeline);
    const fast: Timeline = {
      ...timeline,
      durationMs: 2000,
      tracks: [{ ...track, clips: [{ ...track.clips[0]!, playbackRate: 2 }] }],
    };
    expect(getSourceTime(findClip(fast, ids[0])!, 500)).toBe(1000);
    expect(layout(splitClipAt(fast, 500, randomUUID()))).toEqual([
      [0, 1000, 0, 500],
      [1000, 4000, 500, 2000],
    ]);
  });
});

describe("finding things", () => {
  it("shows the later clip at a cut, and the last frame at the end", () => {
    const { timeline, ids } = makeTimeline(a, b);
    expect(findClipAt(timeline, 3999)?.id).toBe(ids[0]);
    expect(findClipAt(timeline, 4000)?.id).toBe(ids[1]);
    expect(findClipAt(timeline, 6000)?.id).toBe(ids[1]);
    expect(findClipAt(makeTimeline().timeline, 0)).toBeNull();
  });

  it("works out where a dragged clip lands", () => {
    const { timeline, ids } = makeTimeline(a, b, photo);
    expect(getDropIndex(timeline, 0)).toBe(0);
    expect(getDropIndex(timeline, 99_999)).toBe(3);
    expect(getDropIndex(timeline, 5500, ids[0])).toBe(1);
    expect(getDropIndex(timeline, 2000, ids[0])).toBe(0);
  });

  it("snaps to the nearest target within reach", () => {
    expect(snap(105, [100, 108], 10)).toBe(108);
    expect(snap(150, [100, 200], 10)).toBe(150);
  });
});

describe("checking against real media", () => {
  it("accepts a good edit and explains each kind of bad one", () => {
    const { timeline, ids } = makeTimeline(a, photo);
    expect(findTimelineProblem(timeline, [a, photo])).toBeNull();
    expect(findTimelineProblem(timeline, [photo])).toMatch(/isn’t in this project/);
    const reference = { ...a, kind: "reference-video" as const };
    expect(findTimelineProblem(timeline, [reference, photo])).toMatch(/is a reference/);
    expect(findTimelineProblem(timeline, [{ ...a, durationMs: 3999 }, photo])).toMatch(/past/);
    expect(findTimelineProblem(timeline, [{ ...a, kind: "audio" }, photo])).toMatch(/can’t go/);
    expect(countUses(splitClipAt(timeline, 1000, ids[0] + "x"), a.id)).toBe(2);
  });
});

it("stays valid through thousands of random edits", () => {
  // A fixed seed, so a failure can be repeated.
  let seed = 12345;
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed % max;
  };
  const tiny = makeSource({ durationMs: 40 });
  const sources = [a, b, photo, tiny];
  let { timeline } = makeTimeline(a, b, photo, tiny);
  for (let step = 0; step < 3000; step++) {
    const { clips } = getVideoTrack(timeline);
    const clip = clips[random(Math.max(1, clips.length))];
    const source = sources.find((item) => item.id === clip?.assetId) ?? a;
    const id = clip?.id ?? "none";
    const time = random(12_000) - 1000;
    timeline = [
      () => (clips.length < 20 ? insertClip(timeline, source, random(5), randomUUID()) : timeline),
      () => deleteClip(timeline, id),
      () => moveClip(timeline, id, random(12) - 2),
      () => trimClip(timeline, id, "start", time, source),
      () => trimClip(timeline, id, "end", time, source),
      () => splitClipAt(timeline, time, randomUUID()),
    ][random(6)]!();
    const result = timelineSchema.safeParse(timeline);
    if (!result.success) throw new Error(`Step ${step}: ${result.error.message}`);
    expect(findTimelineProblem(timeline, sources)).toBeNull();
    const ends = layout(timeline);
    ends.forEach(([, , start], index) => expect(start).toBe(ends[index - 1]?.[3] ?? 0));
  }
});
