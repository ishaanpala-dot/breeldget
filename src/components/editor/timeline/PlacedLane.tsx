"use client";

import { AudioLines } from "lucide-react";
import { type DragEvent, type PointerEvent, useRef, useState } from "react";
import type { AssetView } from "@/features/media/schema";
import { formatSeconds } from "@/features/timeline/format";
import { findItem, getTrack, getVideoTrack, snap } from "@/features/timeline/operations";
import { moveItem, trimItem } from "@/features/timeline/placed";
import { getTimelineRange, type Timeline } from "@/features/timeline/schema";
import { useEditor, useEditorStore } from "@/stores/editorStore";
import { AUDIO_DRAG_TYPE, getRulerStepMs, SNAP_PIXELS, toMs, toPixels } from "./layout";
import { TrackHeader } from "./TrackHeader";
import { TrimHandles } from "./TrimHandles";
import { type Drag, useDragGesture } from "./useDragGesture";

/** A track whose items sit wherever they are put: captions or audio. */
export function PlacedLane({
  type,
  assets,
  hint,
  onBackgroundPress,
  onInsertAudio,
}: {
  type: "captions" | "audio";
  assets: AssetView[];
  /** Shown while the track is empty. */
  hint: string;
  onBackgroundPress: (event: PointerEvent) => void;
  onInsertAudio: (assetId: string, timeMs: number) => void;
}) {
  const store = useEditorStore();
  const saved = useEditor((state) => state.timeline);
  const zoom = useEditor((state) => state.zoom);
  const selection = useEditor((state) => state.selection);
  const lane = useRef<HTMLDivElement>(null);
  const [dropMs, setDropMs] = useState<number | null>(null);
  const { locked, muted } = getTrack(saved, type);

  /** The edit as it would be if the drag ended now, so what is drawn is what you get. */
  function applyDrag(timeline: Timeline, { id, part, deltaX }: Drag): Timeline {
    const found = findItem(timeline, id);
    if (!found) return timeline;
    const { startMs, endMs } = getTimelineRange(found.item);
    const { snapping, playheadMs } = store.getState();
    const cuts = getVideoTrack(timeline).clips.map((clip) => getTimelineRange(clip).endMs);
    const step = getRulerStepMs(zoom);
    const snapped = (ms: number) =>
      snapping
        ? snap(ms, [0, playheadMs, ...cuts, Math.round(ms / step) * step], toMs(SNAP_PIXELS, zoom))
        : ms;
    const shift = toMs(deltaX, zoom);
    if (part === "body") {
      // Either end can catch on something. The start wins if both do.
      const byStart = snapped(startMs + shift) - (startMs + shift);
      const byEnd = snapped(endMs + shift) - (endMs + shift);
      return moveItem(timeline, id, startMs + shift + (byStart || byEnd));
    }
    const asset =
      found.type === "captions" ? undefined : assets.find((item) => item.id === found.item.assetId);
    return trimItem(
      timeline,
      id,
      part,
      snapped((part === "start" ? startMs : endMs) + shift),
      asset,
    );
  }

  const gesture = useDragGesture({
    onPress(id) {
      store.getState().select({ type: "clip", id });
      return !locked;
    },
    onDrop: (drag) =>
      store.getState().edit((timeline) => applyDrag(timeline, drag), { track: type }),
  });
  const shown = gesture.active ? applyDrag(saved, gesture.active) : saved;
  const { clips } = getTrack(shown, type);
  const editEnd = toPixels(shown.durationMs, zoom);

  const getTime = (event: DragEvent) =>
    Math.max(0, toMs(event.clientX - (lane.current?.getBoundingClientRect().left ?? 0), zoom));
  const drop = {
    onDragOver: (event: DragEvent) => {
      if (type !== "audio" || locked || !event.dataTransfer.types.includes(AUDIO_DRAG_TYPE)) return;
      event.preventDefault();
      setDropMs(getTime(event));
    },
    onDragLeave: () => setDropMs(null),
    onDrop: (event: DragEvent) => {
      setDropMs(null);
      const assetId = event.dataTransfer.getData(AUDIO_DRAG_TYPE);
      if (type === "audio" && assetId) onInsertAudio(assetId, getTime(event));
    },
  };

  return (
    <div className="border-line flex h-10 border-b last:border-b-0">
      <TrackHeader type={type} />
      <div
        ref={lane}
        data-testid={`${type}-lane`}
        className="bg-canvas relative flex-1 overflow-hidden"
        onPointerDown={onBackgroundPress}
        {...drop}
      >
        {clips.length === 0 && dropMs === null && (
          <p className="text-ink-soft pointer-events-none px-3 leading-10">{hint}</p>
        )}
        {clips.map((item) => {
          const { startMs, endMs } = getTimelineRange(item);
          const selected = selection?.type === "clip" && selection.id === item.id;
          const name =
            "text" in item
              ? item.text
              : (assets.find((asset) => asset.id === item.assetId)?.originalName ?? "Missing file");
          return (
            <div
              key={item.id}
              data-testid={type === "captions" ? "caption" : "audio-clip"}
              className={`absolute inset-y-1 ${locked || muted ? "opacity-60" : ""}`}
              style={{
                left: toPixels(startMs, zoom),
                width: Math.max(2, toPixels(endMs - startMs, zoom)),
              }}
            >
              <button
                type="button"
                data-space-plays
                aria-pressed={selected}
                aria-label={`${name}, ${formatSeconds(endMs - startMs)}, starts at ${formatSeconds(startMs)}`}
                onClick={() => store.getState().select({ type: "clip", id: item.id })}
                className={`bg-hover absolute inset-0 flex touch-none items-center gap-1.5 overflow-hidden rounded border px-2 text-left text-xs ${selected ? "border-accent ring-accent ring-1" : "border-line-strong"}`}
                {...gesture.handlers(item.id, "body")}
              >
                {type === "audio" && <AudioLines size={13} aria-hidden className="shrink-0" />}
                <span className="truncate">{name}</span>
              </button>
              {selected && !locked && <TrimHandles id={item.id} handlers={gesture.handlers} />}
            </div>
          );
        })}
        {shown.durationMs > 0 &&
          clips.some((i) => getTimelineRange(i).endMs > shown.durationMs) && (
            <div
              aria-hidden
              title="After the end of your video"
              className="border-ink-faint bg-canvas/75 pointer-events-none absolute inset-y-0 right-0 z-10 border-l border-dashed"
              style={{ left: editEnd }}
            />
          )}
        {dropMs !== null && (
          <div
            aria-hidden
            className="bg-ink pointer-events-none absolute inset-y-0 z-20 w-0.5"
            style={{ left: toPixels(dropMs, zoom) }}
          />
        )}
      </div>
    </div>
  );
}
