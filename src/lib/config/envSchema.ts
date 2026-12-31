import { z } from "zod";
import aiDefaults from "./aiDefaults.json";

/** A key left blank in `.env.local` means "use the default", not "empty string". */
const optionalSetting = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    schema,
  );

export const envSchema = z.object({
  BREELDGET_DATA_DIR: optionalSetting(z.string().default("./data")),
  MAX_UPLOAD_MB: optionalSetting(z.coerce.number().int().positive().default(2048)),
  MAX_MEDIA_DURATION_SECONDS: optionalSetting(z.coerce.number().int().positive().default(3600)),
  FFMPEG_PATH: optionalSetting(z.string().default("ffmpeg")),
  FFPROBE_PATH: optionalSetting(z.string().default("ffprobe")),
  SPEECH_MODELS_DIR: optionalSetting(z.string().optional()),
  // Footage is described to the AI, so it may only ever run on this computer.
  OLLAMA_URL: optionalSetting(
    z
      .url({ protocol: /^http$/, hostname: /^(127\.0\.0\.1|localhost|\[::1\])$/ })
      .transform((url) => url.replace(/\/+$/, ""))
      .optional(),
  ),
  OLLAMA_PATH: optionalSetting(z.string().optional()),
  AI_MODEL: optionalSetting(z.string().default(aiDefaults.model)),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(
      `Invalid settings in .env.local. Fix these, then restart Breeldget:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}
