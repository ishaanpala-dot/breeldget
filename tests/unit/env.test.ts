import { describe, expect, it } from "vitest";
import aiDefaults from "@/lib/config/aiDefaults.json";
import { parseEnv } from "@/lib/config/envSchema";

describe("parseEnv", () => {
  it("uses defaults when settings are missing or blank", () => {
    const defaults = {
      BREELDGET_DATA_DIR: "./data",
      MAX_UPLOAD_MB: 2048,
      MAX_MEDIA_DURATION_SECONDS: 3600,
      FFMPEG_PATH: "ffmpeg",
      FFPROBE_PATH: "ffprobe",
      AI_MODEL: aiDefaults.model,
    };
    expect(parseEnv({})).toEqual(defaults);
    expect(parseEnv({ BREELDGET_DATA_DIR: "", MAX_UPLOAD_MB: "  " })).toEqual(defaults);
  });

  it("reads numbers from text", () => {
    expect(parseEnv({ MAX_UPLOAD_MB: "500" }).MAX_UPLOAD_MB).toBe(500);
  });

  it.each(["abc", "-1", "0", "1.5"])("rejects an upload limit of %s and names it", (value) => {
    expect(() => parseEnv({ MAX_UPLOAD_MB: value })).toThrow(/MAX_UPLOAD_MB/);
  });
});
