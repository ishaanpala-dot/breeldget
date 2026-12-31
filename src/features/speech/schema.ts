import { z } from "zod";
import { transcriptSegmentSchema } from "@/features/media/schema";
import { idSchema, timestampSchema } from "@/lib/validation/primitives";

/** What was said in one imported file. Times are within that file, not on the timeline. */
export const transcriptSchema = z.strictObject({
  assetId: idSchema,
  status: z.enum(["pending", "processing", "ready", "failed"]),
  /** Why it failed, in words fit to show. */
  error: z.string().nullable(),
  /** The language heard, such as "en". Null until ready, or if nothing was said. */
  language: z.string().nullable(),
  segments: z.array(transcriptSegmentSchema),
  createdAt: timestampSchema,
});

/** What the API returns: a transcript plus how far along it is, from 0 to 1. */
export const transcriptViewSchema = transcriptSchema.extend({
  progress: z.number().min(0).max(1),
});

export type Transcript = z.infer<typeof transcriptSchema>;
export type TranscriptView = z.infer<typeof transcriptViewSchema>;
