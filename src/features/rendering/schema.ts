import { z } from "zod";
import { managedPathSchema } from "@/features/media/schema";
import { frameRateSchema } from "@/features/projects/schema";
import { idSchema, positiveMsSchema, timestampSchema } from "@/lib/validation/primitives";

export const QUALITIES = ["high", "small"] as const;
export const qualitySchema = z.enum(QUALITIES);

const jobShape = z.strictObject({
  id: idSchema,
  editVersionId: idSchema,
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  quality: qualitySchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  frameRate: frameRateSchema,
  durationMs: positiveMsSchema,
  outputPath: managedPathSchema.nullable(),
  sizeBytes: z.number().int().positive().nullable(),
  /** Why it failed, in words fit to show. */
  error: z.string().min(1).nullable(),
  createdAt: timestampSchema,
  completedAt: timestampSchema.nullable(),
});

/** One export. It keeps its own size and length, because the edit may change afterwards. */
export const renderJobSchema = jobShape
  .refine((job) => job.status !== "succeeded" || (job.outputPath && job.sizeBytes), {
    path: ["outputPath"],
    message: "A finished render needs an output file",
  })
  .refine((job) => job.status !== "failed" || job.error, {
    path: ["error"],
    message: "A failed render needs a reason",
  });

/** What the API returns: an export plus how far along it is, from 0 to 1. */
export const renderJobViewSchema = jobShape.extend({ progress: z.number().min(0).max(1) });

export const startExportInputSchema = z.strictObject({
  editId: idSchema,
  /** The save the user is looking at, so an older or newer edit is never exported by mistake. */
  revision: z.number().int().nonnegative(),
  quality: qualitySchema,
});

export type Quality = z.infer<typeof qualitySchema>;
export type RenderJob = z.infer<typeof renderJobSchema>;
export type RenderJobView = z.infer<typeof renderJobViewSchema>;
export type StartExportInput = z.infer<typeof startExportInputSchema>;

export const isExporting = ({ status }: Pick<RenderJob, "status">) =>
  status === "queued" || status === "running";
