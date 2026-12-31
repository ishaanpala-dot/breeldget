"use client";

import { SAFE_AREA } from "@/features/captions/styles";
import { describeCanvas } from "@/features/projects/format";
import type { AssetView } from "@/features/media/schema";
import type { ProjectSettings } from "@/features/projects/schema";
import { useEditor } from "@/stores/editorStore";
import { AudioPlayer } from "./preview/AudioPlayer";
import { CaptionLayer } from "./preview/CaptionLayer";
import { VideoPlayer } from "./preview/VideoPlayer";
import { Transport } from "./Transport";

const SAFE_AREA_INSET = [SAFE_AREA.top, SAFE_AREA.right, SAFE_AREA.bottom, SAFE_AREA.left]
  .map((share) => `${share * 100}%`)
  .join(" ");

export function PreviewPanel({
  settings,
  assets,
  showGuides,
  onToggleGuides,
}: {
  settings: ProjectSettings;
  assets: AssetView[];
  showGuides: boolean;
  onToggleGuides: () => void;
}) {
  const { width, height, frameRate } = settings;
  const empty = useEditor((state) => state.timeline.durationMs === 0);
  return (
    <section aria-label="Preview" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="@container-size m-4 grid min-h-0 flex-1 place-items-center">
        <div
          data-testid="preview-frame"
          className="border-line relative grid place-items-center overflow-hidden border bg-black"
          // The largest frame of this shape that fits the space available.
          style={{
            aspectRatio: `${width} / ${height}`,
            containerType: "size",
            width: `min(100cqw, 100cqh * ${width / height})`,
          }}
        >
          {empty ? (
            <p className="text-ink-faint px-3 text-center">Nothing to preview yet</p>
          ) : (
            <>
              <VideoPlayer assets={assets} />
              <AudioPlayer assets={assets} />
              <CaptionLayer canvas={{ width, height }} />
            </>
          )}
          {showGuides && (
            <div
              data-testid="safe-area"
              aria-hidden
              className="border-accent/70 pointer-events-none absolute border border-dashed"
              style={{ inset: SAFE_AREA_INSET }}
            />
          )}
        </div>
      </div>
      <div className="border-line text-ink-faint flex min-h-10 flex-wrap items-center justify-between gap-x-4 border-t px-4 py-1">
        <Transport frameRate={frameRate} />
        <span className="hidden xl:block">
          {describeCanvas(settings)}, {frameRate} fps
        </span>
        <label className="text-ink-soft flex cursor-pointer items-center gap-2" title="G">
          <input
            type="checkbox"
            checked={showGuides}
            onChange={onToggleGuides}
            className="accent-accent"
          />
          Safe area guide
        </label>
      </div>
    </section>
  );
}
