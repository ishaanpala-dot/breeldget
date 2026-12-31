import { msToFrame } from "@/lib/time";

const pad = (value: number) => String(value).padStart(2, "0");

/** Minutes, seconds and frames: 0:07:12. */
export function formatTimecode(ms: number, frameRate: number): string {
  const frames = msToFrame(ms, frameRate);
  const seconds = Math.floor(frames / frameRate);
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}:${pad(frames % frameRate)}`;
}

/** Seconds with up to two decimals: 7.25 s. */
export const formatSeconds = (ms: number) => `${Number((ms / 1000).toFixed(2))} s`;
