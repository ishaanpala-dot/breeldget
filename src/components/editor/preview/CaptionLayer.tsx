"use client";

import { useEffect, useRef, useState } from "react";
import { getTrack } from "@/features/timeline/operations";
import { findCaptionAt } from "@/features/timeline/placed";
import { useEditor } from "@/stores/editorStore";
import { CaptionText } from "./CaptionText";

/** The caption at the playhead. Its parent must be shaped like the canvas. */
export function CaptionLayer({ canvas }: { canvas: { width: number; height: number } }) {
  const caption = useEditor((state) =>
    getTrack(state.timeline, "captions").muted
      ? null
      : findCaptionAt(state.timeline, state.playheadMs),
  );
  const layer = useRef<HTMLDivElement>(null);
  const [shownWidth, setShownWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setShownWidth(entry!.contentRect.width));
    observer.observe(layer.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden">
      {caption && shownWidth > 0 && (
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{ ...canvas, transform: `scale(${shownWidth / canvas.width})` }}
        >
          <CaptionText caption={caption} canvas={canvas} />
        </div>
      )}
    </div>
  );
}
