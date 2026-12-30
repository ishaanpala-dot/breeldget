import { z } from "zod";
import { idSchema, timestampSchema } from "@/lib/validation/primitives";
import { editVersionSchema } from "@/features/timeline/schema";

export const PLATFORMS = ["instagram-reels", "tiktok", "youtube-shorts", "other"] as const;
export const FRAME_RATES = [24, 25, 30, 60] as const;
export const PROJECT_NAME_MAX = 80;

export const frameRateSchema = z.union(FRAME_RATES.map((rate) => z.literal(rate)));

const dimensionSchema = z
  .number()
  .int()
  .min(240)
  .max(3840)
  // H.264 with standard 4:2:0 colour cannot encode odd dimensions.
  .multipleOf(2, "Must be an even number");

export const projectNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a project name")
  .max(PROJECT_NAME_MAX, `Use ${PROJECT_NAME_MAX} characters or fewer`)
  .regex(/^\P{Cc}*$/u, "Remove line breaks and other hidden characters");

/** Aspect ratio is worked out from width and height, so the two can never disagree. */
export const projectSettingsSchema = z.strictObject({
  platform: z.enum(PLATFORMS),
  width: dimensionSchema,
  height: dimensionSchema,
  frameRate: frameRateSchema,
});

export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = {
  platform: "instagram-reels",
  width: 1080,
  height: 1920,
  frameRate: 30,
};

export const projectSchema = z.strictObject({
  id: idSchema,
  name: projectNameSchema,
  settings: projectSettingsSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  archivedAt: timestampSchema.nullable(),
});

/** A project with everything it owns. The database stores the parts in separate tables. */
export const projectDocumentSchema = projectSchema.extend({
  assetIds: z.array(idSchema),
  editVersions: z.array(editVersionSchema),
});

export const createProjectInputSchema = z.strictObject({
  name: projectNameSchema,
  settings: projectSettingsSchema.partial().optional(),
});

export const updateProjectInputSchema = z
  .strictObject({
    name: projectNameSchema.optional(),
    settings: projectSettingsSchema.partial().optional(),
    archived: z.boolean().optional(),
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    message: "Nothing to change",
  });

export type Platform = (typeof PLATFORMS)[number];
export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type Project = z.infer<typeof projectSchema>;
export type ProjectDocument = z.infer<typeof projectDocumentSchema>;
export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;
