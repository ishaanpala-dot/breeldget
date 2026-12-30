import type { Platform, ProjectSettings } from "./schema";

export const PLATFORM_LABELS: Record<Platform, string> = {
  "instagram-reels": "Instagram Reels",
  tiktok: "TikTok",
  "youtube-shorts": "YouTube Shorts",
  other: "Other",
};

export const CANVAS_PRESETS = [
  { width: 1080, height: 1920 },
  { width: 720, height: 1280 },
  { width: 1080, height: 1350 },
  { width: 1080, height: 1080 },
  { width: 1920, height: 1080 },
] as const;

type Canvas = Pick<ProjectSettings, "width" | "height">;

const greatestCommonDivisor = (a: number, b: number): number =>
  b === 0 ? a : greatestCommonDivisor(b, a % b);

export function getAspectRatio({ width, height }: Canvas): string {
  const divisor = greatestCommonDivisor(width, height);
  return `${width / divisor}:${height / divisor}`;
}

export function describeCanvas(canvas: Canvas): string {
  return `${getAspectRatio(canvas)} (${canvas.width} × ${canvas.height})`;
}
