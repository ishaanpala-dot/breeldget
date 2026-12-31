import { z } from "zod";
import { confidenceSchema, idSchema, positiveMsSchema } from "@/lib/validation/primitives";

/** Observable editing techniques in reference videos. Never a person's identity or brand. */
export const styleProfileSchema = z.strictObject({
  id: idSchema,
  sourceAssetIds: z.array(idSchema).min(1),
  attributes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  examples: z.array(z.string()),
  confidence: confidenceSchema,
  notes: z.string(),
});

export const TARGET_SECONDS = [15, 30, 45, 60, 90] as const;

/** What the user asks for. */
export const draftInputSchema = z.strictObject({
  brief: z
    .string()
    .trim()
    .min(1, "Say what the video should be about")
    .max(2000, "Keep the description under 2,000 characters"),
  targetMs: positiveMsSchema.max(180_000),
  /** The footage the AI may use. */
  assetIds: z.array(idSchema).min(1, "Choose at least one file to use").max(200),
  captions: z.boolean(),
  musicId: idSchema.nullable(),
});

/**
 * What the AI answers: numbers from the list of moments it was given, in playing order. It
 * never writes times, file names or captions, so it has no way to make those up.
 */
export const editPlanSchema = z.object({
  picks: z.array(
    z.object({
      moment: z.number().int(),
      reason: z.string(),
      /** Details are left out first if the edit is too long. */
      role: z.enum(["opening", "main point", "detail", "ending"]),
    }),
  ),
});

/** Kept with an edit the AI made, so the user can see why and what to check. */
export const aiNotesSchema = z.strictObject({
  model: z.string(),
  targetMs: positiveMsSchema,
  reasons: z.array(z.strictObject({ clipId: idSchema, reason: z.string() })),
  /** Measured facts worth checking, not the AI's opinion of its own work. */
  warnings: z.array(z.string()),
});

/** An AI edit being made. */
export const draftViewSchema = z.strictObject({
  id: idSchema,
  status: z.enum(["listening", "looking", "choosing", "ready", "failed"]),
  /** How much of the listening or looking is done, from 0 to 1. */
  progress: z.number().min(0).max(1),
  error: z.string().nullable(),
  /** The finished edit. */
  editId: idSchema.nullable(),
});

export type StyleProfile = z.infer<typeof styleProfileSchema>;
export type DraftInput = z.infer<typeof draftInputSchema>;
export type EditPlan = z.infer<typeof editPlanSchema>;
export type AiNotes = z.infer<typeof aiNotesSchema>;
export type DraftView = z.infer<typeof draftViewSchema>;

export const isDrafting = ({ status }: Pick<DraftView, "status">) =>
  status === "listening" || status === "looking" || status === "choosing";
