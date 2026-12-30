import { describe, expect, it } from "vitest";
import { CANVAS_PRESETS, describeCanvas } from "@/features/projects/format";
import {
  createProjectInputSchema,
  DEFAULT_PROJECT_SETTINGS,
  projectNameSchema,
  projectSettingsSchema,
  updateProjectInputSchema,
} from "@/features/projects/schema";

describe("project name", () => {
  it("trims spaces and accepts any script or emoji", () => {
    expect(projectNameSchema.parse("  Été 🎬 夏  ")).toBe("Été 🎬 夏");
  });

  it.each(["", "   ", "a".repeat(81), "two\nlines"])("rejects %j", (name) => {
    expect(projectNameSchema.safeParse(name).success).toBe(false);
  });
});

describe("project settings", () => {
  it("defaults to a valid Reels canvas", () => {
    expect(projectSettingsSchema.parse(DEFAULT_PROJECT_SETTINGS)).toEqual({
      platform: "instagram-reels",
      width: 1080,
      height: 1920,
      frameRate: 30,
    });
  });

  it.each([
    { width: 1081 },
    { width: 0 },
    { height: 9000 },
    { height: 1920.5 },
    { frameRate: 29 },
    { platform: "vhs" },
    { extra: true },
  ])("rejects %o", (change) => {
    const settings = { ...DEFAULT_PROJECT_SETTINGS, ...change };
    expect(projectSettingsSchema.safeParse(settings).success).toBe(false);
  });

  it("offers only valid canvases and describes them", () => {
    for (const canvas of CANVAS_PRESETS) {
      const settings = { ...DEFAULT_PROJECT_SETTINGS, ...canvas };
      expect(projectSettingsSchema.safeParse(settings).success).toBe(true);
    }
    expect(describeCanvas({ width: 1080, height: 1920 })).toBe("9:16 (1080 × 1920)");
    expect(describeCanvas({ width: 1080, height: 1350 })).toBe("4:5 (1080 × 1350)");
  });
});

describe("project input", () => {
  it("refuses fields the caller must not set", () => {
    expect(createProjectInputSchema.safeParse({ name: "A", id: "x" }).success).toBe(false);
    expect(updateProjectInputSchema.safeParse({ createdAt: "2020" }).success).toBe(false);
  });

  it("refuses an update that changes nothing", () => {
    expect(updateProjectInputSchema.safeParse({}).success).toBe(false);
  });
});
