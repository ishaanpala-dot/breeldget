"use client";

import { ArrowLeft, ArrowRight, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { controlClass, Field } from "@/components/shared/Field";
import type { AssetView } from "@/features/media/schema";
import { formatSeconds, formatTimecode } from "@/features/timeline/format";
import {
  deleteClip,
  getVideoTrack,
  moveClip,
  trimClip,
  updateClip,
} from "@/features/timeline/operations";
import { getTimelineRange, type TimelineClip } from "@/features/timeline/schema";
import { useEditor } from "@/stores/editorStore";

/** A time in seconds that applies on Enter or when leaving the field. */
function SecondsField({
  label,
  valueMs,
  disabled,
  onCommit,
}: {
  label: string;
  valueMs: number;
  disabled: boolean;
  onCommit: (ms: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = String(Number((valueMs / 1000).toFixed(3)));

  function commit() {
    const seconds = Number(draft);
    if (draft !== null && draft.trim() !== "" && Number.isFinite(seconds) && draft !== shown) {
      onCommit(Math.round(seconds * 1000));
    }
    setDraft(null);
  }

  return (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          inputMode="decimal"
          disabled={disabled}
          className={`${controlClass} disabled:opacity-50`}
          value={draft ?? shown}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") setDraft(null);
          }}
        />
      )}
    </Field>
  );
}

export function ClipInspector({
  clip,
  asset,
  frameRate,
}: {
  clip: TimelineClip;
  asset: AssetView;
  frameRate: number;
}) {
  const edit = useEditor((state) => state.edit);
  const { clips, locked } = useEditor((state) => getVideoTrack(state.timeline));
  const index = clips.findIndex((item) => item.id === clip.id);
  const { startMs, endMs } = getTimelineRange(clip);
  const isVideo = asset.kind === "video";
  const trim = (edge: "start" | "end") => (ms: number) =>
    edit((timeline) => trimClip(timeline, clip.id, edge, ms, asset));

  return (
    <div className="grid gap-5">
      <div>
        <h2 className="font-semibold break-words">{asset.originalName}</h2>
        <p className="text-ink-soft mt-1">
          Clip {index + 1} of {clips.length}
        </p>
      </div>
      {locked && <p className="text-ink-soft">The video track is locked. Unlock it to edit.</p>}

      <section>
        <h3 className="text-ink-soft">On the timeline</h3>
        <p className="mt-1 font-mono text-xs">
          {formatTimecode(startMs, frameRate)} to {formatTimecode(endMs, frameRate)}
        </p>
        <p className="mt-1">{formatSeconds(endMs - startMs)} long</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button
            disabled={locked || index === 0}
            onClick={() => edit((timeline) => moveClip(timeline, clip.id, index - 1))}
          >
            <ArrowLeft size={14} aria-hidden />
            Earlier
          </Button>
          <Button
            disabled={locked || index === clips.length - 1}
            onClick={() => edit((timeline) => moveClip(timeline, clip.id, index + 1))}
          >
            Later
            <ArrowRight size={14} aria-hidden />
          </Button>
        </div>
      </section>

      {isVideo ? (
        <section>
          <h3 className="text-ink-soft">
            Part of the source used, in seconds
            {asset.durationMs !== null && ` (of ${formatSeconds(asset.durationMs)})`}
          </h3>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <SecondsField
              label="From"
              valueMs={clip.sourceInMs}
              disabled={locked}
              onCommit={trim("start")}
            />
            <SecondsField
              label="To"
              valueMs={clip.sourceOutMs}
              disabled={locked}
              onCommit={trim("end")}
            />
          </div>
        </section>
      ) : (
        <SecondsField
          label="Show for, in seconds"
          valueMs={clip.sourceOutMs - clip.sourceInMs}
          disabled={locked}
          onCommit={(ms) => trim("end")(clip.sourceInMs + ms)}
        />
      )}

      <Field label="Fit in the canvas">
        {(props) => (
          <select
            {...props}
            disabled={locked}
            className={`${controlClass} disabled:opacity-50`}
            value={clip.transform.fit}
            onChange={(event) => {
              const fit = event.target.value as "cover" | "contain";
              edit((timeline) =>
                updateClip(timeline, clip.id, { transform: { ...clip.transform, fit } }),
              );
            }}
          >
            <option value="cover">Fill, cropping the edges</option>
            <option value="contain">Fit, with black bars</option>
          </select>
        )}
      </Field>

      {isVideo && asset.audioPresent && (
        <Field label={`Volume: ${Math.round(clip.volume * 100)}%`}>
          {(props) => (
            <input
              {...props}
              type="range"
              min={0}
              max={100}
              step={5}
              disabled={locked}
              className="accent-accent w-full"
              value={Math.round(clip.volume * 100)}
              onChange={(event) => {
                const volume = Number(event.target.value) / 100;
                edit((timeline) => updateClip(timeline, clip.id, { volume }), {
                  mergeKey: `volume ${clip.id}`,
                  keepPlaying: true,
                });
              }}
            />
          )}
        </Field>
      )}

      <Button disabled={locked} onClick={() => edit((timeline) => deleteClip(timeline, clip.id))}>
        <Trash2 size={14} aria-hidden />
        Delete clip
      </Button>
    </div>
  );
}
