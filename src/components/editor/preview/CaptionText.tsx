import type { CSSProperties } from "react";
import { CAPTION_SIDE_MARGIN, getCaptionPreset, SAFE_AREA } from "@/features/captions/styles";
import type { Caption } from "@/features/timeline/schema";

const percent = (share: number) => `${share * 100}%`;

const PLACES: Record<Caption["style"]["position"], CSSProperties> = {
  top: { top: percent(SAFE_AREA.top) },
  centre: { top: "50%", transform: "translateY(-50%)" },
  bottom: { bottom: percent(SAFE_AREA.bottom) },
};

/**
 * One caption, at the finished video's real size. The preview shows this scaled down and the
 * export photographs it, so both break lines in the same places. It uses only inline styles,
 * because the page's stylesheet doesn't reach the export. Its parent must be the canvas.
 */
export function CaptionText({
  caption,
  canvas,
}: {
  caption: Pick<Caption, "text" | "style">;
  canvas: { width: number; height: number };
}) {
  const preset = getCaptionPreset(caption.style.presetId);
  const onCanvas = (share: number) => `${share * Math.min(canvas.width, canvas.height)}px`;
  return (
    <div
      data-testid="caption-preview"
      style={{
        ...PLACES[caption.style.position],
        position: "absolute",
        left: percent(CAPTION_SIDE_MARGIN),
        right: percent(CAPTION_SIDE_MARGIN),
        textAlign: "center",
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
