"use client";

import { Lock, LockOpen, Magnet, Scissors, Trash2, Volume2, VolumeX } from "lucide-react";
import { type DragEvent, type PointerEvent, useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import type { AssetView } from "@/features/media/schema";
import { formatSeconds } from "@/features/timeline/format";
import {
  getDropIndex,
  getVideoTrack,
  snap,
  updateVideoTrack,
} from "@/features/timeline/operations";
import { getTimelineRange } from "@/features/timeline/schema";
import { assetFileUrl } from "@/lib/api/assetsClient";
import { useEditor, useEditorStore, ZOOM } from "@/stores/editorStore";
import {
  ASSET_DRAG_TYPE,
  getRulerStepMs,
  HEADER_WIDTH,
  SNAP_PIXELS,
  TAIL_WIDTH,
  toMs,
  toPixels,
} from "./layout";
import { Playhead } from "./Playhead";
import { Ruler } from "./Ruler";
import { useClipGesture } from "./useClipGesture";

const headerClass =
  "border-line bg-panel text-ink-soft sticky left-0 z-20 flex shrink-0 items-center border-r px-3";
const iconButton = "grid size-6 place-items-center rounded hover:bg-hover hover:text-ink";

export function TimelinePanel({
  assets,
  frameRate,
  onSplit,
  onDelete,
  onInsertAsset,
}: {
  assets: AssetView[];
  frameRate: number;
  onSplit: () => void;
  onDelete: () => void;
  onInsertAsset: (assetId: string, index: number) => void;
}) {
  const store = useEditorStore();
  const saved = useEditor((state) => state.timeline);
  const zoom = useEditor((state) => state.zoom);
  const snapping = useEditor((state) => state.snapping);
  const selection = useEditor((state) => state.selection);
  const { edit, seek, select, setZoom, toggleSnapping } = store.getState();
  const gesture = useClipGesture(saved, assets);
  const scroller = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const [assetDropIndex, setAssetDropIndex] = useState<number | null>(null);

  const { timeline } = gesture;
  const video = getVideoTrack(timeline);
  const { clips, muted, locked } = video;
  const empty = clips.length === 0;
  const width = toPixels(timeline.durationMs, zoom) + TAIL_WIDTH;
  const selectedClip = selection?.type === "clip" ? selection.id : null;

  const getTime = (clientX: number) =>
    toMs(clientX - (lane.current?.getBoundingClientRect().left ?? 0), zoom);

  function seekTo(event: PointerEvent) {
    const timeMs = getTime(event.clientX);
    const step = getRulerStepMs(zoom);
    const edges = clips.map((clip) => getTimelineRange(clip).endMs);
    const targets = [0, ...edges, Math.round(timeMs / step) * step];
    seek(snapping ? snap(timeMs, targets, toMs(SNAP_PIXELS, zoom)) : timeMs);
  }

  const scrub = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      store.getState().setPlaying(false);
      seekTo(event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) seekTo(event);
    },
  };

  const drop = {
    onDragOver: (event: DragEvent) => {
      if (locked || !event.dataTransfer.types.includes(ASSET_DRAG_TYPE)) return;
      event.preventDefault();
      setAssetDropIndex(getDropIndex(timeline, getTime(event.clientX)));
    },
    onDragLeave: () => setAssetDropIndex(null),
    onDrop: (event: DragEvent) => {
      const assetId = event.dataTransfer.getData(ASSET_DRAG_TYPE);
      setAssetDropIndex(null);
      if (assetId && !locked)
        onInsertAsset(assetId, getDropIndex(timeline, getTime(event.clientX)));
    },
  };

  const dropIndex = gesture.dropIndex ?? assetDropIndex;
  const others = clips.filter((clip) => clip.id !== gesture.draggingId);
  const dropAfter = dropIndex ? others[dropIndex - 1] : undefined;
  const dropLineMs = dropAfter ? getTimelineRange(dropAfter).endMs : 0;

  function zoomToFit() {
    const visible = (scroller.current?.clientWidth ?? 0) - HEADER_WIDTH - 32;
    if (timeline.durationMs > 0) setZoom(visible / (timeline.durationMs / 1000));
  }

  return (
    <section aria-label="Timeline" className="border-line bg-panel relative z-10 shrink-0 border-t">
      <div className="border-line flex min-h-10 flex-wrap items-center gap-1 border-b px-2 py-1">
        <Button
          variant="ghost"
          disabled={empty || locked}
          title="Split at playhead (S)"
          onClick={onSplit}
        >
          <Scissors size={15} aria-hidden />
          Split
        </Button>
        <Button
          variant="ghost"
          disabled={!selectedClip || locked}
          title="Delete clip (Delete)"
          onClick={onDelete}
        >
          <Trash2 size={15} aria-hidden />
          Delete
        </Button>
        <Button
          variant="ghost"
          aria-pressed={snapping}
          title="Snap to the playhead, cuts and ruler (N)"
          onClick={toggleSnapping}
          className={snapping ? "text-accent!" : ""}
        >
          <Magnet size={15} aria-hidden />
          Snap
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <label className="text-ink-soft flex items-center gap-2">
            Zoom
            <input
              type="range"
              // Equal steps on a log scale feel even, from a whole edit down to frames.
              min={Math.log(ZOOM.min)}
              max={Math.log(ZOOM.max)}
              step={0.01}
              value={Math.log(zoom)}
              onChange={(event) => setZoom(Math.exp(Number(event.target.value)))}
              className="accent-accent w-28"
            />
          </label>
          <Button variant="ghost" disabled={empty} onClick={zoomToFit}>
            Fit
          </Button>
        </div>
      </div>

      <div
        ref={scroller}
        data-timeline-scroller
        role="group"
        aria-label="Timeline tracks"
        tabIndex={-1}
        className="overflow-x-auto"
      >
        <div className="relative min-w-full" style={{ width: HEADER_WIDTH + width }}>
          <div className="border-line flex h-6 border-b">
            <div className={headerClass} style={{ width: HEADER_WIDTH }} />
            <div
              data-testid="ruler"
              className="text-ink-faint relative flex-1 cursor-pointer touch-none overflow-hidden font-mono text-[11px] select-none"
              {...scrub}
            >
              {/* Long enough to cover the widest window even when the edit is short. */}
              <Ruler lengthMs={Math.max(toMs(width, zoom), toMs(4000, zoom))} zoom={zoom} />
            </div>
          </div>

          <div className="border-line flex h-16 border-b">
            <div className={`${headerClass} justify-between`} style={{ width: HEADER_WIDTH }}>
              Video
              <span className="-mr-1.5 flex">
                <button
                  type="button"
                  className={iconButton}
                  aria-pressed={muted}
                  aria-label="Mute video track"
                  title={muted ? "Unmute" : "Mute"}
                  onClick={() =>
                    edit((current) => updateVideoTrack(current, { muted: !muted }), {
                      evenIfLocked: true,
                      keepPlaying: true,
                    })
                  }
                >
                  {muted ? <VolumeX size={14} aria-hidden /> : <Volume2 size={14} aria-hidden />}
                </button>
                <button
                  type="button"
                  className={iconButton}
                  aria-pressed={locked}
                  aria-label="Lock video track"
                  title={locked ? "Unlock" : "Lock"}
                  onClick={() =>
                    edit((current) => updateVideoTrack(current, { locked: !locked }), {
                      evenIfLocked: true,
                    })
                  }
                >
                  {locked ? <Lock size={14} aria-hidden /> : <LockOpen size={14} aria-hidden />}
                </button>
              </span>
            </div>
            <div
              ref={lane}
              data-testid="video-lane"
              className="bg-canvas relative flex-1"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                select(null);
                seekTo(event);
              }}
              {...drop}
            >
              {empty && assetDropIndex === null && (
                <p className="text-ink-soft pointer-events-none sticky left-28 inline-block px-3 leading-[4rem]">
                  Drag footage here, or use its + button.
                </p>
              )}
              {clips.map((clip) => {
                const asset = assets.find((item) => item.id === clip.assetId);
                const { startMs, endMs, shiftX } = gesture.getPlacement(clip);
                const selected = clip.id === selectedClip;
                const dragging = clip.id === gesture.draggingId;
                const name = asset?.originalName ?? "Missing file";
                return (
                  <div
                    key={clip.id}
                    data-testid="clip"
                    className={`absolute inset-y-1 ${dragging ? "z-10 opacity-70" : ""} ${locked ? "opacity-60" : ""}`}
                    style={{
                      left: toPixels(startMs, zoom),
                      width: Math.max(2, toPixels(endMs - startMs, zoom)),
                      transform: shiftX ? `translateX(${shiftX}px)` : undefined,
                    }}
                  >
                    <button
                      type="button"
                      data-space-plays
                      aria-pressed={selected}
                      aria-label={`${name}, ${formatSeconds(endMs - startMs)}, starts at ${formatSeconds(startMs)}`}
                      onClick={() => select({ type: "clip", id: clip.id })}
                      className={`bg-raised absolute inset-0 flex touch-none items-start overflow-hidden rounded border bg-[length:auto_100%] bg-repeat-x text-left ${selected ? "border-accent ring-accent ring-1" : "border-line-strong"}`}
                      style={
                        asset?.thumbnailPath
                          ? { backgroundImage: `url("${assetFileUrl(asset, "thumbnail")}")` }
                          : undefined
                      }
                      {...gesture.handlers(clip.id, "body")}
                    >
                      <span className="max-w-full truncate bg-black/75 px-1.5 text-[11px] leading-5">
                        {name}
                      </span>
                    </button>
                    {selected &&
                      !locked &&
                      (["start", "end"] as const).map((edge) => (
                        <div
                          key={edge}
                          data-testid={`trim-${edge}`}
                          aria-hidden
                          className={`bg-accent absolute inset-y-0 z-10 w-2 cursor-ew-resize touch-none ${edge === "start" ? "left-0 rounded-l" : "right-0 rounded-r"}`}
                          {...gesture.handlers(clip.id, edge)}
                        />
                      ))}
                  </div>
                );
              })}
              {dropIndex !== null && (
                <div
                  aria-hidden
                  className="bg-ink pointer-events-none absolute inset-y-0 z-20 w-0.5"
                  style={{ left: toPixels(dropLineMs, zoom) }}
                />
              )}
            </div>
          </div>

          {["Captions", "Audio"].map((name) => (
            <div key={name} className="border-line flex h-9 border-b last:border-b-0">
              <div className={headerClass} style={{ width: HEADER_WIDTH }}>
                {name}
              </div>
              <div className="bg-canvas text-ink-faint flex-1 px-3 leading-9">
                <span className="sticky left-28">Coming soon</span>
              </div>
            </div>
          ))}

          <div
            className="pointer-events-none absolute inset-y-0 right-0"
            style={{ left: HEADER_WIDTH }}
          >
            <Playhead frameRate={frameRate} />
          </div>
        </div>
      </div>
    </section>
  );
}
