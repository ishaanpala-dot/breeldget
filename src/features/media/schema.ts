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

export const assetMetadataSchema = z.strictObject({
  container: z.string(),
  audioCodec: z.string().nullable(),
  rotation: z.number(),
  variableFrameRate: z.boolean(),
  hdr: z.boolean(),
});

/** Where an import goes. References only guide style; they are never editable footage. */
export const assetRoleSchema = z.enum(["source", "reference"]);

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
  /** Why processing failed, in words fit to show. */
  error: z.string().nullable(),
  sizeBytes: z.number().int().positive(),
  metadata: assetMetadataSchema,
  createdAt: timestampSchema,
});

/** What the API returns: an asset plus how far its processing has got, from 0 to 1. */
export const assetViewSchema = assetSchema.extend({ progress: z.number().min(0).max(1) });

export const transcriptWordSchema = z.strictObject({
  startMs: msSchema,
  endMs: msSchema,
  text: z.string().min(1),
});

/** One sentence, as heard. Never edited: corrections are made to captions instead. */
export const transcriptSegmentSchema = z
  .strictObject({
    id: idSchema,
    assetId: idSchema,
    startMs: msSchema,
    endMs: msSchema,
    text: z.string().min(1),
    /** The share of words a second recogniser also heard. */
    confidence: confidenceSchema,
    words: z.array(transcriptWordSchema),
    speakerId: z.string().min(1).optional(),
  })
  .refine((segment) => segment.endMs > segment.startMs, {
    path: ["endMs"],
    message: "End must be after start",
  });

export type AssetRole = z.infer<typeof assetRoleSchema>;
export type AssetView = z.infer<typeof assetViewSchema>;
export type Asset = z.infer<typeof assetSchema>;
export type TranscriptWord = z.infer<typeof transcriptWordSchema>;
export type TranscriptSegment = z.infer<typeof transcriptSegmentSchema>;
