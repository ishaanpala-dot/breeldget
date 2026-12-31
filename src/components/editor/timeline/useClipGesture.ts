"use client";

import { type PointerEvent as ReactPointerEvent, useEffect, useState } from "react";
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

type Part = "body" | "start" | "end";
type Gesture = { clipId: string; part: Part; fromX: number; deltaX: number; moved: boolean };

/** Smaller movements are treated as a click. */
const DRAG_THRESHOLD = 4;

/**
 * Dragging a clip or one of its ends. The edit itself changes only on release, so a drag is
 * one undo step and Escape abandons it. Until then `preview` says what to draw.
 */
export function useClipGesture(timeline: Timeline, assets: AssetView[]) {
  const store = useEditorStore();
  const [gesture, setGesture] = useState<Gesture | null>(null);

  useEffect(() => {
    if (!gesture) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setGesture(null);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [gesture]);

  function getTrimmed({ clipId, part, deltaX }: Gesture): Timeline {
    const { zoom, snapping, playheadMs } = store.getState();
    const clip = findClip(timeline, clipId);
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
    return trimClip(timeline, clipId, part, sourceMs, asset);
  }

  function getMoveIndex({ clipId, deltaX }: Gesture): number {
    const clip = findClip(timeline, clipId);
    if (!clip) return 0;
    const { startMs, endMs } = getTimelineRange(clip);
    const middleMs = (startMs + endMs) / 2 + toMs(deltaX, store.getState().zoom);
    return getDropIndex(timeline, middleMs, clipId);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>, clipId: string, part: Part) {
    if (event.button !== 0) return;
    event.stopPropagation();
    store.getState().select({ type: "clip", id: clipId });
    if (getVideoTrack(timeline).locked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setGesture({ clipId, part, fromX: event.clientX, deltaX: 0, moved: false });
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const { clientX } = event;
    setGesture((current) => {
      if (!current) return null;
      const deltaX = clientX - current.fromX;
      return { ...current, deltaX, moved: current.moved || Math.abs(deltaX) >= DRAG_THRESHOLD };
    });
  }

  function onPointerUp() {
    if (gesture?.moved) {
      const { edit } = store.getState();
      if (gesture.part === "body") {
        const index = getMoveIndex(gesture);
        edit((current) => moveClip(current, gesture.clipId, index));
      } else {
        const trimmed = getTrimmed(gesture);
        edit(() => trimmed);
      }
    }
    setGesture(null);
  }

  const active = gesture?.moved ? gesture : null;
  // Trimming the end moves later clips along at once. Trimming the start keeps them still,
  // so the edge stays under the pointer, and closes the gap on release.
  const shown = active?.part === "end" ? getTrimmed(active) : timeline;

  function getPlacement(clip: TimelineClip): { startMs: number; endMs: number; shiftX: number } {
    const range = getTimelineRange(clip);
    if (active?.clipId !== clip.id) return { ...range, shiftX: 0 };
    if (active.part === "body") return { ...range, shiftX: active.deltaX };
    if (active.part === "end") return { ...range, shiftX: 0 };
    const trimmed = findClip(getTrimmed(active), clip.id) ?? clip;
    const { startMs, endMs } = getTimelineRange(trimmed);
    return { startMs: range.endMs - (endMs - startMs), endMs: range.endMs, shiftX: 0 };
  }

  return {
    timeline: shown,
    getPlacement,
    draggingId: active?.part === "body" ? active.clipId : null,
    /** Where the dragged clip would land, among the clips that aren't being dragged. */
    dropIndex: active?.part === "body" ? getMoveIndex(active) : null,
    handlers: (clipId: string, part: Part) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => onPointerDown(event, clipId, part),
      onPointerMove,
      onPointerUp,
      onPointerCancel: () => setGesture(null),
    }),
  };
}
