import { z } from "zod";
import { managedPathSchema } from "@/features/media/schema";
import { idSchema, timestampSchema } from "@/lib/validation/primitives";

export const renderJobSchema = z
  .strictObject({
    id: idSchema,
    editVersionId: idSchema,
    status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
    progress: z.number().min(0).max(1),
    outputPath: managedPathSchema.optional(),
    error: z.string().min(1).optional(),
    createdAt: timestampSchema,
    completedAt: timestampSchema.optional(),
  })
  .refine((job) => job.status !== "succeeded" || job.outputPath !== undefined, {
    path: ["outputPath"],
    message: "A finished render needs an output file",
  })
  .refine((job) => job.status !== "failed" || job.error !== undefined, {
    path: ["error"],
    message: "A failed render needs a reason",
  });

export type RenderJob = z.infer<typeof renderJobSchema>;
