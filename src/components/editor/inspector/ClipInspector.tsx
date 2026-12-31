"use client";

import { ArrowLeft, ArrowRight, Trash2 } from "lucide-react";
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
import { SecondsField } from "./SecondsField";
import { VolumeField } from "./VolumeField";

export function ClipInspector({
  clip,
  asset,
  frameRate,
  reason,
}: {
  clip: TimelineClip;
  asset: AssetView;
  frameRate: number;
  /** Why the AI chose this clip, if it did. */
  reason?: string;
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

      {reason && (
        <section>
          <h3 className="text-ink-soft">Why the AI chose this</h3>
          <p className="mt-1 break-words">{reason}</p>
        </section>
      )}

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
        <VolumeField
          volume={clip.volume}
          disabled={locked}
          onChange={(volume) =>
            edit((timeline) => updateClip(timeline, clip.id, { volume }), {
              mergeKey: `volume ${clip.id}`,
              keepPlaying: true,
            })
          }
        />
      )}

      <Button disabled={locked} onClick={() => edit((timeline) => deleteClip(timeline, clip.id))}>
        <Trash2 size={14} aria-hidden />
        Delete clip
      </Button>
    </div>
  );
}
