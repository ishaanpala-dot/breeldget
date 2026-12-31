import type { Asset } from "@/features/media/schema";
import { getSourceLimit } from "./operations";
import type { Timeline } from "./schema";

const ALLOWED = { video: ["video", "image"], audio: ["audio", "video"] } as const;

/**
 * Checks a timeline against the project's real media, which its shape alone can't show.
 * Returns the problem in words fit to show, or null. Edits made by AI must pass this too.
 */
export function findTimelineProblem(
  timeline: Timeline,
  assets: Pick<Asset, "id" | "kind" | "durationMs" | "originalName">[],
): string | null {
  for (const type of ["video", "captions", "audio"]) {
    if (timeline.tracks.filter((track) => track.type === type).length !== 1) {
      return `An edit needs exactly one ${type} track.`;
    }
  }
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  for (const track of timeline.tracks) {
    if (track.type !== "video" && track.type !== "audio") continue;
    for (const clip of track.clips) {
      const asset = byId.get(clip.assetId);
      if (!asset) return "A clip uses a file that isn’t in this project any more.";
      const { originalName: name, kind } = asset;
      if (kind === "reference-video") {
        return `“${name}” is a reference, so it can’t go on the timeline.`;
      }
      if (!(ALLOWED[track.type] as readonly string[]).includes(kind)) {
        return `“${name}” can’t go on the ${track.name} track.`;
      }
      if (clip.sourceOutMs > getSourceLimit(asset)) return `A clip runs past the end of “${name}”.`;
    }
  }
  return null;
}
