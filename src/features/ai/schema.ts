import { z } from "zod";
import { confidenceSchema, idSchema } from "@/lib/validation/primitives";

/** Observable editing techniques in reference videos. Never a person's identity or brand. */
export const styleProfileSchema = z.strictObject({
  id: idSchema,
  sourceAssetIds: z.array(idSchema).min(1),
  attributes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  examples: z.array(z.string()),
  confidence: confidenceSchema,
  notes: z.string(),
});

export type StyleProfile = z.infer<typeof styleProfileSchema>;
