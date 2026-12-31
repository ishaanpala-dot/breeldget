"use client";

import type { CSSProperties } from "react";
import { CAPTION_SIDE_MARGIN, getCaptionPreset, SAFE_AREA } from "@/features/captions/styles";
import { getTrack } from "@/features/timeline/operations";
import { findCaptionAt } from "@/features/timeline/placed";
import type { Caption } from "@/features/timeline/schema";
import { useEditor } from "@/stores/editorStore";

const percent = (share: number) => `${share * 100}%`;
/** Sizes are shares of the canvas's shorter side, which `cqmin` measures on the frame. */
const onCanvas = (share: number) => `${share * 100}cqmin`;

const PLACES: Record<Caption["style"]["position"], CSSProperties> = {
  top: { top: percent(SAFE_AREA.top) },
  centre: { top: "50%", transform: "translateY(-50%)" },
  bottom: { bottom: percent(SAFE_AREA.bottom) },
};

/** The caption at the playhead. Its parent must be a size container shaped like the canvas. */
export function CaptionLayer() {
  const caption = useEditor((state) =>
    getTrack(state.timeline, "captions").muted
      ? null
      : findCaptionAt(state.timeline, state.playheadMs),
  );
  if (!caption) return null;
  const preset = getCaptionPreset(caption.style.presetId);
  return (
    <div
      data-testid="caption-preview"
      className="pointer-events-none absolute text-center"
      style={{
        ...PLACES[caption.style.position],
        left: percent(CAPTION_SIDE_MARGIN),
        right: percent(CAPTION_SIDE_MARGIN),
        fontFamily: `"${preset.fontFamily}", Arial, sans-serif`,
        fontWeight: preset.fontWeight,
        fontSize: onCanvas(preset.size),
        lineHeight: 1.25,
        color: preset.colour,
        textTransform: preset.uppercase ? "uppercase" : "none",
        textWrap: "balance",
        whiteSpace: "pre-line",
        overflowWrap: "anywhere",
        // Half of a stroke falls inside the letters, where the fill covers it.
        WebkitTextStroke: preset.outline
          ? `${onCanvas(preset.outline.width * 2)} ${preset.outline.colour}`
          : undefined,
        paintOrder: "stroke fill",
      }}
    >
      <span
        style={
          preset.background
            ? {
                backgroundColor: preset.background,
                boxDecorationBreak: "clone",
                WebkitBoxDecorationBreak: "clone",
                padding: "0.1em 0.35em",
              }
            : undefined
        }
      >
        {caption.text}
      </span>
    </div>
  );
}
