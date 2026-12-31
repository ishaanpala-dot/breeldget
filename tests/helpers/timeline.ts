import { randomUUID } from "node:crypto";
import { createTimeline, insertClip } from "@/features/timeline/operations";
import type { Timeline } from "@/features/timeline/schema";

export type Source = {
  id: string;
  kind: "video" | "image" | "audio" | "reference-video";
  durationMs: number | null;
  originalName: string;
};

export const makeSource = (overrides: Partial<Source> = {}): Source => ({
  id: randomUUID(),
  kind: "video",
  durationMs: 4000,
  originalName: "clip.mp4",
  ...overrides,
});

/** A timeline holding each source once, in order. Clip IDs are returned alongside it. */
export function makeTimeline(...sources: Source[]) {
  let timeline: Timeline = createTimeline({ width: 1080, height: 1920, frameRate: 30 });
  const ids = sources.map((source, index) => {
    const id = randomUUID();
    timeline = insertClip(timeline, source, index, id);
    return id;
  });
  return { timeline, ids: ids as [string, ...string[]] };
}
