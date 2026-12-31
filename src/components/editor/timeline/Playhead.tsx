"use client";

import { useEffect, useRef } from "react";
import { formatTimecode } from "@/features/timeline/format";
import { useEditor } from "@/stores/editorStore";
import { HEADER_WIDTH, toPixels } from "./layout";

export function Playhead({ frameRate }: { frameRate: number }) {
  const line = useRef<HTMLDivElement>(null);
  const playheadMs = useEditor((state) => state.playheadMs);
  const durationMs = useEditor((state) => state.timeline.durationMs);
  const playing = useEditor((state) => state.playing);
  const zoom = useEditor((state) => state.zoom);
  const left = toPixels(playheadMs, zoom);

  // While playing, turn the page when the playhead reaches the edge.
  useEffect(() => {
    const scroller = line.current?.closest("[data-timeline-scroller]");
    if (!playing || !scroller) return;
    const visible = scroller.clientWidth - HEADER_WIDTH;
    if (left < scroller.scrollLeft || left > scroller.scrollLeft + visible - 24) {
      scroller.scrollLeft = Math.max(0, left - 48);
    }
  }, [left, playing]);

  return (
    <div
      ref={line}
      role="slider"
      tabIndex={0}
      aria-label="Playhead"
      aria-valuemin={0}
      aria-valuemax={durationMs}
      aria-valuenow={playheadMs}
      aria-valuetext={formatTimecode(playheadMs, frameRate)}
      className="bg-accent pointer-events-none absolute inset-y-0 z-10 w-px"
      style={{ left }}
    >
      <span aria-hidden className="bg-accent absolute top-0 -left-[5px] h-3 w-[11px] rounded-b" />
    </div>
  );
}
