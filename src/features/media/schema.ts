import { z } from "zod";
import {
  confidenceSchema,
  idSchema,
  msSchema,
  positiveMsSchema,
  timestampSchema,
} from "@/lib/validation/primitives";

/** `reference-video` is never valid footage: it guides style and must not reach a timeline. */
export const ASSET_KINDS = ["video", "audio", "image", "reference-video"] as const;

/** Always relative to the managed data folder, with forward slashes. */
export const managedPathSchema = z
  .string()
  .min(1)
  .refine(
    (value) =>
      !/^([a-z]:|\/)/i.test(value) && !value.includes("\\") && !value.split("/").includes(".."),
    "Must be a path inside the data folder",
  );

export const assetSchema = z.strictObject({
  id: idSchema,
  projectId: idSchema,
  kind: z.enum(ASSET_KINDS),
  originalName: z.string().min(1).max(255),
  storagePath: managedPathSchema,
  durationMs: positiveMsSchema.nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  fps: z.number().positive().nullable(),
  codec: z.string().nullable(),
  audioPresent: z.boolean(),
  status: z.enum(["pending", "processing", "ready", "failed"]),
  thumbnailPath: managedPathSchema.nullable(),
  proxyPath: managedPathSchema.nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: timestampSchema,
});

export const transcriptSegmentSchema = z
  .strictObject({
    id: idSchema,
    assetId: idSchema,
    startMs: msSchema,
    endMs: msSchema,
    text: z.string().min(1),
    confidence: confidenceSchema,
    speakerId: z.string().min(1).optional(),
  })
  .refine((segment) => segment.endMs > segment.startMs, {
    path: ["endMs"],
    message: "End must be after start",
  });

export type Asset = z.infer<typeof assetSchema>;
export type TranscriptSegment = z.infer<typeof transcriptSegmentSchema>;
