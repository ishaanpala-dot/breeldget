"use client";

import type { AssetView } from "@/features/media/schema";
import {
  findClip,
  getDropIndex,
  getVideoTrack,
  moveClip,
  snap,
  trimClip,
} from "@/features/timeline/operations";
import { getTimelineRange, type Timeline, type TimelineClip } from "@/features/timeline/schema";
import { useEditorStore } from "@/stores/editorStore";
import { getRulerStepMs, SNAP_PIXELS, toMs } from "./layout";
import { type Drag, useDragGesture } from "./useDragGesture";

/** Dragging video clips to reorder them, or their ends to trim them. */
export function useClipGesture(timeline: Timeline, assets: AssetView[]) {
  const store = useEditorStore();
  const { active, handlers } = useDragGesture({
    onPress(id) {
      store.getState().select({ type: "clip", id });
      return !getVideoTrack(timeline).locked;
    },
    onDrop(drag) {
      const { edit } = store.getState();
      if (drag.part === "body") {
        const index = getMoveIndex(drag);
        edit((current) => moveClip(current, drag.id, index));
      } else {
        const trimmed = getTrimmed(drag);
        edit(() => trimmed);
      }
    },
  });

  function getTrimmed({ id, part, deltaX }: Drag): Timeline {
    const { zoom, snapping, playheadMs } = store.getState();
    const clip = findClip(timeline, id);
    const asset = assets.find((item) => item.id === clip?.assetId);
    if (!clip || !asset || part === "body") return timeline;
    const { startMs, endMs } = getTimelineRange(clip);
    let edgeMs = (part === "start" ? startMs : endMs) + toMs(deltaX, zoom);
    if (snapping) {
      const step = getRulerStepMs(zoom);
      const targets = [playheadMs, Math.round(edgeMs / step) * step];
      edgeMs = snap(edgeMs, targets, toMs(SNAP_PIXELS, zoom));
    }
    const from = part === "start" ? clip.sourceInMs : clip.sourceOutMs;
    const fromEdge = part === "start" ? startMs : endMs;
    const sourceMs = from + (edgeMs - fromEdge) * clip.playbackRate;
    return trimClip(timeline, id, part, sourceMs, asset);
  }

  function getMoveIndex({ id, deltaX }: Drag): number {
    const clip = findClip(timeline, id);
    if (!clip) return 0;
    const { startMs, endMs } = getTimelineRange(clip);
    const middleMs = (startMs + endMs) / 2 + toMs(deltaX, store.getState().zoom);
    return getDropIndex(timeline, middleMs, id);
  }

  // Trimming the end moves later clips along at once. Trimming the start keeps them still,
  // so the edge stays under the pointer, and closes the gap on release.
  const shown = active?.part === "end" ? getTrimmed(active) : timeline;

  function getPlacement(clip: TimelineClip): { startMs: number; endMs: number; shiftX: number } {
    const range = getTimelineRange(clip);
    if (active?.id !== clip.id) return { ...range, shiftX: 0 };
    if (active.part === "body") return { ...range, shiftX: active.deltaX };
    if (active.part === "end") return { ...range, shiftX: 0 };
    const trimmed = findClip(getTrimmed(active), clip.id) ?? clip;
    const { startMs, endMs } = getTimelineRange(trimmed);
    return { startMs: range.endMs - (endMs - startMs), endMs: range.endMs, shiftX: 0 };
  }

  return {
    timeline: shown,
    getPlacement,
    draggingId: active?.part === "body" ? active.id : null,
    /** Where the dragged clip would land, among the clips that aren't being dragged. */
    dropIndex: active?.part === "body" ? getMoveIndex(active) : null,
    handlers,
  };
}
