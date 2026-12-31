import { describe, expect, it } from "vitest";
import { DEFAULT_CAPTION_STYLE } from "@/features/captions/styles";
import type { Asset } from "@/features/media/schema";
import { createRenderPlan, getFirstFrame } from "@/features/rendering/plan";
import { trimClip, updateClip, updateTrack } from "@/features/timeline/operations";
import { addAudio, addCaption, trimItem, updateAudio } from "@/features/timeline/placed";
import {
  captionList,
  getPictureSize,
  joinArgs,
  parseFrame,
  segmentArgs,
} from "@/lib/ffmpeg/renderCommands";
import { frameToMs } from "@/lib/time";
import { makeSource, makeTimeline, type Source } from "../helpers/timeline";

const toAsset = (source: Source, overrides: Partial<Asset> = {}) =>
  ({
    ...source,
    storagePath: `projects/x/source/${source.id}`,
    width: 1920,
    height: 1080,
    audioPresent: source.kind !== "image",
    metadata: {
      container: "",
      audioCodec: null,
      rotation: 0,
      variableFrameRate: false,
      hdr: false,
    },
    ...overrides,
  }) as Asset;

const a = makeSource({ durationMs: 10_000 });
const b = makeSource({ kind: "image", durationMs: null });
const song = makeSource({ kind: "audio", durationMs: 60_000 });
const assets = [toAsset(a), toAsset(b), toAsset(song)];

describe("the render plan", () => {
  it.each([24, 25, 30, 60])("puts a moment on the frame the playhead shows, at %i fps", (fps) => {
    for (let frame = 0; frame < 500; frame++) {
      expect(getFirstFrame(frameToMs(frame, fps), fps)).toBe(frame);
    }
  });

  it("gives every frame to exactly one clip, whatever the cuts", () => {
    const made = makeTimeline(a, a, a, b);
    const { ids } = made;
    let timeline = trimClip(made.timeline, ids[1]!, "end", 14_321, a);
    timeline = trimClip(timeline, ids[0], "end", 3_333, a);
    for (const frameRate of [24, 25, 30, 60]) {
      const plan = createRenderPlan({ ...timeline, frameRate }, assets);
      expect(plan.frames).toBe(getFirstFrame(timeline.durationMs, frameRate));
      expect(plan.segments).toHaveLength(4);
      // The first frame of a clip comes from just after its cut, by less than one frame.
      const late = plan.segments[1]!.sourceStartMs;
      expect(late).toBeGreaterThanOrEqual(0);
      expect(late).toBeLessThan(1000 / frameRate);
    }
  });

  it("carries a caption across a cut", () => {
    const { timeline } = makeTimeline(a, b);
    let edit = addCaption(timeline, 9_000, "c", DEFAULT_CAPTION_STYLE);
    edit = trimItem(edit, "c", "end", 11_000);
    const { segments } = createRenderPlan(edit, assets);
    expect(segments.map((segment) => segment.captions)).toEqual([
      [
        { captionId: null, frames: 270 },
        { captionId: "c", frames: 30 },
      ],
      [
        { captionId: "c", frames: 30 },
        { captionId: null, frames: 60 },
      ],
    ]);
    const hidden = createRenderPlan(updateTrack(edit, "captions", { muted: true }), assets);
    expect(hidden.segments[0]!.captions).toEqual([{ captionId: null, frames: 300 }]);
  });

  it("silences what can't be heard, and stops music with the video", () => {
    const { timeline, ids } = makeTimeline(a, b);
    let edit = updateClip(timeline, ids[0], { volume: 0.5 });
    edit = addAudio(edit, song, "song", 2_000);
    edit = updateAudio(edit, "song", { volume: 0.25 });
    const plan = createRenderPlan(edit, assets);
    expect(plan.segments.map(({ gain }) => gain)).toEqual([0.5, 0]);
    expect(plan.music).toMatchObject([{ startMs: 2_000, lengthMs: 11_000, gain: 0.25 }]);
    const muted = updateTrack(updateTrack(edit, "video", { muted: true }), "audio", {
      muted: true,
    });
    const quiet = createRenderPlan(muted, assets);
    expect(quiet.segments[0]!.gain).toBe(0);
    expect(quiet.music).toEqual([]);
  });
});

describe("render commands", () => {
  const { timeline } = makeTimeline(a, b);
  const plan = createRenderPlan(addAudio(timeline, song, "song", 0), assets);

  it("fills or fits the canvas without gaps or odd sizes", () => {
    const canvas = { width: 1080, height: 1920 };
    const wide = { width: 1920, height: 1080 };
    expect(getPictureSize(wide, canvas, "cover")).toEqual({ width: 3414, height: 1920 });
    expect(getPictureSize(wide, canvas, "contain")).toEqual({ width: 1080, height: 608 });
    for (const width of [1079, 1081, 1083]) {
      const size = getPictureSize({ width, height: 1919 }, canvas, "cover");
      expect(size.width).toBeGreaterThanOrEqual(1080);
      expect(size.height).toBeGreaterThanOrEqual(1920);
    }
  });

  it("keeps file names out of filters, and playlists out of the user's media", () => {
    const awkward = "C:/a b/$(calc);[x]'.mp4";
    const files = { input: awkward, captions: "c.txt", video: "v", sound: "s" };
    const args = segmentArgs({
      plan,
      segment: plan.segments[0]!,
      quality: "high",
      colourUnknown: false,
      ...files,
    });
    expect(args.filter((arg) => arg.includes("calc"))).toEqual([awkward]);
    const allowed = args[args.indexOf(awkward) - 2]!;
    expect(allowed).not.toContain("concat");
    const lists = { videoList: "v.txt", soundList: "s.txt", output: "o" };
    const join = joinArgs({ plan, ...lists, resolve: () => awkward });
    expect(join.filter((arg) => arg.includes("calc"))).toEqual([awkward]);
    expect(join[join.indexOf(awkward) - 2]).not.toContain("concat");
  });

  it("lists captions by frame, and reads progress", () => {
    const runs = [
      { captionId: null, frames: 15 },
      { captionId: "x", frames: 1 },
    ];
    const list = captionList(runs, 30, (id) => (id ? "caption0.png" : "blank.png"));
    expect(list).toContain("file blank.png\noption framerate 30\nduration 0.500000\n");
    expect(list).toContain("file caption0.png\noption framerate 30\nduration 0.033333\n");
    expect(parseFrame("frame=12\nfps=1\nframe=  48\n")).toBe(48);
    expect(parseFrame("fps=1")).toBeNull();
  });
});
