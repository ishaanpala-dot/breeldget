import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assetSchema, managedPathSchema, transcriptSegmentSchema } from "@/features/media/schema";
import { renderJobSchema } from "@/features/rendering/schema";
import {
  type Caption,
  captionSchema,
  getTimelineRange,
  type TimelineClip,
  timelineClipSchema,
  timelineSchema,
  type Track,
} from "@/features/timeline/schema";

const makeClip = (overrides: Partial<TimelineClip> = {}): TimelineClip => ({
  id: randomUUID(),
  assetId: randomUUID(),
  sourceInMs: 0,
  sourceOutMs: 1000,
  timelineStartMs: 0,
  playbackRate: 1,
  volume: 1,
  transform: { fit: "cover", scale: 1, x: 0, y: 0 },
  ...overrides,
});

const makeCaption = (overrides: Partial<Caption> = {}): Caption => ({
  id: randomUUID(),
  startMs: 0,
  endMs: 1000,
  text: "Hello there",
  style: { presetId: "plain", position: "bottom" },
  sourceTranscriptSegmentIds: [],
  ...overrides,
});

const makeTimeline = (clips: TimelineClip[], durationMs = 5000) => {
  const track: Track = {
    id: randomUUID(),
    type: "video",
    name: "Video",
    muted: false,
    locked: false,
    clips,
  };
  return { tracks: [track], durationMs, frameRate: 30, width: 1080, height: 1920 };
};

const isValid = (clips: TimelineClip[], durationMs?: number) =>
  timelineSchema.safeParse(makeTimeline(clips, durationMs)).success;

describe("timeline clips", () => {
  it.each([
    { sourceInMs: 1000, sourceOutMs: 1000 },
    { sourceInMs: 1000, sourceOutMs: 500 },
    { sourceInMs: -1 },
    { sourceOutMs: 10.5 },
    { playbackRate: 0 },
    { assetId: "not-an-id" },
  ])("rejects %o", (change) => {
    expect(timelineClipSchema.safeParse(makeClip(change)).success).toBe(false);
  });

  it("takes playback speed into account", () => {
    expect(getTimelineRange(makeClip({ timelineStartMs: 200, playbackRate: 2 }))).toEqual({
      startMs: 200,
      endMs: 700,
    });
    const tiny = getTimelineRange(makeClip({ sourceOutMs: 1, playbackRate: 4 }));
    expect(tiny.endMs).toBeGreaterThan(tiny.startMs);
  });
});

describe("timeline", () => {
  it("allows an empty timeline and clips that touch", () => {
    expect(isValid([], 0)).toBe(true);
    expect(isValid([makeClip(), makeClip({ timelineStartMs: 1000 })])).toBe(true);
  });

  it("rejects clips that overlap on one track", () => {
    expect(isValid([makeClip(), makeClip({ timelineStartMs: 999 })])).toBe(false);
  });

  it("rejects clips past the end, and repeated IDs", () => {
    expect(isValid([makeClip()], 999)).toBe(false);
    const clip = makeClip();
    expect(isValid([clip, { ...clip, timelineStartMs: 2000 }])).toBe(false);
  });

  it("lets music and captions run past the end of the video", () => {
    const timeline = makeTimeline([makeClip()], 1000);
    const track = { ...timeline.tracks[0]!, id: randomUUID() };
    const clips = [makeClip({ sourceOutMs: 9000 })];
    const audio = { ...track, type: "audio" as const, name: "Audio", clips };
    const tracks = [...timeline.tracks, audio];
    expect(timelineSchema.safeParse({ ...timeline, tracks }).success).toBe(true);
  });

  it("rejects a caption placed on a video track", () => {
    const timeline = makeTimeline([makeCaption() as unknown as TimelineClip]);
    expect(timelineSchema.safeParse(timeline).success).toBe(false);
  });
});

describe("captions", () => {
  it("accepts emphasis inside the text only", () => {
    const withEmphasis = (start: number, end: number) =>
      captionSchema.safeParse(makeCaption({ emphasisRanges: [{ start, end }] })).success;
    expect(withEmphasis(0, 5)).toBe(true);
    expect(withEmphasis(0, 99)).toBe(false);
    expect(withEmphasis(5, 5)).toBe(false);
  });

  it.each(["", "   ", "x".repeat(501)])("rejects the text %j", (text) => {
    expect(captionSchema.safeParse(makeCaption({ text })).success).toBe(false);
  });

  it("rejects a caption that ends before it starts", () => {
    expect(captionSchema.safeParse(makeCaption({ startMs: 1000 })).success).toBe(false);
  });
});

describe("media and render records", () => {
  it.each(["C:/Users/me/a.mp4", "/etc/passwd", "projects/../../a.mp4", "a\\b.mp4", ""])(
    "rejects the stored path %j",
    (value) => {
      expect(managedPathSchema.safeParse(value).success).toBe(false);
    },
  );

  it("accepts a complete asset", () => {
    const asset = {
      id: randomUUID(),
      projectId: randomUUID(),
      kind: "reference-video",
      originalName: "clip.mp4",
      storagePath: "projects/x/references/clip.mp4",
      durationMs: 1000,
      width: 1080,
      height: 1920,
      fps: 29.97,
      codec: "h264",
      audioPresent: true,
      status: "ready",
      thumbnailPath: null,
      proxyPath: null,
      error: null,
      sizeBytes: 1234,
      metadata: {
        container: "mp4",
        audioCodec: "aac",
        rotation: 0,
        variableFrameRate: false,
        hdr: false,
      },
      createdAt: new Date().toISOString(),
    };
    expect(assetSchema.safeParse(asset).success).toBe(true);
  });

  it("rejects an empty transcript segment", () => {
    const segment = {
      id: randomUUID(),
      assetId: randomUUID(),
      startMs: 5,
      endMs: 5,
      text: "Hi",
      confidence: 0.9,
      words: [],
    };
    expect(transcriptSegmentSchema.safeParse(segment).success).toBe(false);
    expect(transcriptSegmentSchema.safeParse({ ...segment, endMs: 6 }).success).toBe(true);
  });

  it("doesn't let a render claim success without a file, or fail without a reason", () => {
    const job = {
      id: randomUUID(),
      editVersionId: randomUUID(),
      quality: "high",
      width: 1080,
      height: 1920,
      frameRate: 30,
      durationMs: 1000,
      outputPath: null,
      sizeBytes: null,
      error: null,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    expect(renderJobSchema.safeParse({ ...job, status: "succeeded" }).success).toBe(false);
    expect(renderJobSchema.safeParse({ ...job, status: "failed" }).success).toBe(false);
    expect(renderJobSchema.safeParse({ ...job, status: "running" }).success).toBe(true);
  });
});
