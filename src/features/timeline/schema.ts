import { z } from "zod";
import { aiNotesSchema } from "@/features/ai/schema";
import { findOverlap, type TimeRange } from "@/lib/time";
import { idSchema, msSchema, positiveMsSchema, timestampSchema } from "@/lib/validation/primitives";

const endAfterStart = {
  path: ["endMs"],
  message: "End must be after start",
};

export const transformSchema = z.strictObject({
  fit: z.enum(["cover", "contain", "blur-fill"]),
  scale: z.number().min(0.1).max(10),
  /** Offset from centre as a fraction of the canvas: 0.5 moves by half its size. */
  x: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
});

export const transitionSchema = z.strictObject({
  kind: z.enum(["fade"]),
  durationMs: positiveMsSchema,
});

export const timelineClipSchema = z
  .strictObject({
    id: idSchema,
    assetId: idSchema,
    sourceInMs: msSchema,
    sourceOutMs: msSchema,
    timelineStartMs: msSchema,
    playbackRate: z.number().min(0.25).max(4),
    volume: z.number().min(0).max(2),
    transform: transformSchema,
    transitionIn: transitionSchema.optional(),
    transitionOut: transitionSchema.optional(),
  })
  .refine((clip) => clip.sourceOutMs > clip.sourceInMs, {
    path: ["sourceOutMs"],
    message: "Clip must end after it starts",
  });

export const captionStyleSchema = z.strictObject({
  presetId: z.string().min(1),
  position: z.enum(["top", "centre", "bottom"]),
});

export const captionSchema = z
  .strictObject({
    id: idSchema,
    startMs: msSchema,
    endMs: msSchema,
    text: z.string().trim().min(1).max(500),
    style: captionStyleSchema,
    /** Half-open character ranges within `text`. */
    emphasisRanges: z
      .array(z.strictObject({ start: z.number().int().min(0), end: z.number().int().min(1) }))
      .optional(),
    sourceTranscriptSegmentIds: z.array(idSchema),
  })
  .refine((caption) => caption.endMs > caption.startMs, endAfterStart)
  .refine(
    ({ text, emphasisRanges = [] }) =>
      emphasisRanges.every(({ start, end }) => start < end && end <= text.length),
    { path: ["emphasisRanges"], message: "Emphasis must fall inside the caption text" },
  );

export const overlaySchema = z
  .strictObject({
    id: idSchema,
    startMs: msSchema,
    endMs: msSchema,
    kind: z.enum(["text", "image"]),
    /** The text to show, or the asset ID of the image. */
    content: z.string().min(1),
    style: z.record(z.string(), z.union([z.string(), z.number()])),
    position: z.enum(["top", "centre", "bottom"]),
  })
  .refine((overlay) => overlay.endMs > overlay.startMs, endAfterStart);

const trackBase = {
  id: idSchema,
  name: z.string().min(1),
  muted: z.boolean(),
  locked: z.boolean(),
};

export const trackSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...trackBase, type: z.literal("video"), clips: z.array(timelineClipSchema) }),
  z.strictObject({ ...trackBase, type: z.literal("audio"), clips: z.array(timelineClipSchema) }),
  z.strictObject({ ...trackBase, type: z.literal("captions"), clips: z.array(captionSchema) }),
  z.strictObject({ ...trackBase, type: z.literal("graphics"), clips: z.array(overlaySchema) }),
]);

export type TimelineClip = z.infer<typeof timelineClipSchema>;
export type Caption = z.infer<typeof captionSchema>;
export type Overlay = z.infer<typeof overlaySchema>;
export type Track = z.infer<typeof trackSchema>;

/** Where an item sits on the timeline. Playing a clip faster makes it shorter. */
export function getTimelineRange(item: TimelineClip | Caption | Overlay): TimeRange {
  if (!("timelineStartMs" in item)) return { startMs: item.startMs, endMs: item.endMs };
  const durationMs = Math.round((item.sourceOutMs - item.sourceInMs) / item.playbackRate);
  // A very short, very fast clip must still take up time.
  return { startMs: item.timelineStartMs, endMs: item.timelineStartMs + Math.max(1, durationMs) };
}

export const timelineSchema = z
  .strictObject({
    tracks: z.array(trackSchema),
    durationMs: msSchema,
    frameRate: z.number().positive(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .superRefine((timeline, context) => {
    const ids = new Set<string>();
    timeline.tracks.forEach((track, index) => {
      const path = ["tracks", index, "clips"];
      for (const id of [track.id, ...track.clips.map((clip) => clip.id)]) {
        if (ids.has(id)) context.addIssue({ code: "custom", path, message: `Repeated ID ${id}` });
        ids.add(id);
      }
      const ranges = track.clips.map(getTimelineRange);
      if (findOverlap(ranges)) {
        context.addIssue({ code: "custom", path, message: "Items on one track can't overlap" });
      }
      // The video sets the length. Music and captions may run longer and are cut off there.
      if (track.type === "video" && ranges.some(({ endMs }) => endMs > timeline.durationMs)) {
        context.addIssue({
          code: "custom",
          path,
          message: "Item runs past the end of the timeline",
        });
      }
    });
  });

export const editVersionSchema = z.strictObject({
  id: idSchema,
  projectId: idSchema,
  name: z.string().min(1),
  createdAt: timestampSchema,
  brief: z.string(),
  styleProfileId: idSchema.optional(),
  timeline: timelineSchema,
  status: z.enum(["draft", "ready", "archived"]),
  /** Goes up with every save, so two open tabs can't silently overwrite each other. */
  revision: z.number().int().nonnegative(),
  /** When it was last changed. Missing if it never was. */
  updatedAt: timestampSchema.optional(),
  /** Only on edits the AI made. */
  ai: aiNotesSchema.optional(),
});

/** Enough to list an edit without loading its timeline. */
export const editSummarySchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  createdAt: timestampSchema,
  durationMs: msSchema,
  byAi: z.boolean(),
});

export const saveTimelineInputSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  timeline: timelineSchema,
});

export type Timeline = z.infer<typeof timelineSchema>;
export type EditVersion = z.infer<typeof editVersionSchema>;
export type EditSummary = z.infer<typeof editSummarySchema>;
