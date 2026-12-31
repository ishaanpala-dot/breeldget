"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/shared/Button";
import type { AssetView } from "@/features/media/schema";
import { formatSeconds, formatTimecode } from "@/features/timeline/format";
import { getTrack } from "@/features/timeline/operations";
import { deleteItem, moveItem, trimItem, updateAudio } from "@/features/timeline/placed";
import { getTimelineRange, type Timeline, type TimelineClip } from "@/features/timeline/schema";
import { useEditor } from "@/stores/editorStore";
import { SecondsField } from "./SecondsField";
import { VolumeField } from "./VolumeField";

export function AudioInspector({
  clip,
  asset,
  frameRate,
}: {
  clip: TimelineClip;
  asset: AssetView;
  frameRate: number;
}) {
  const store = useEditor((state) => state.edit);
  const locked = useEditor((state) => getTrack(state.timeline, "audio").locked);
  const editEndMs = useEditor((state) => state.timeline.durationMs);
  const { startMs, endMs } = getTimelineRange(clip);
  const edit = (change: (timeline: Timeline) => Timeline) => store(change, { track: "audio" });
  /** Takes a time in the file and moves that end of the clip to it. */
  const trim = (edge: "start" | "end") => (sourceMs: number) =>
    edit((timeline) =>
      trimItem(timeline, clip.id, edge, startMs + sourceMs - clip.sourceInMs, asset),
    );

  return (
    <div className="grid gap-5">
      <div>
        <h2 className="font-semibold break-words">{asset.originalName}</h2>
        <p className="mt-1 font-mono text-xs">
          {formatTimecode(startMs, frameRate)} to {formatTimecode(endMs, frameRate)}
        </p>
      </div>
      {locked && <p className="text-ink-soft">The audio track is locked. Unlock it to edit.</p>}
      {endMs > editEndMs && (
        <p className="text-ink-soft">
          {startMs >= editEndMs
            ? "This starts after your video ends, so it won’t be heard."
            : `Your video ends at ${formatTimecode(editEndMs, frameRate)}, and this stops with it.`}
        </p>
      )}
      <SecondsField
        label="Starts on the timeline at, in seconds"
        valueMs={startMs}
        disabled={locked}
        onCommit={(ms) => edit((timeline) => moveItem(timeline, clip.id, ms))}
      />
      <section>
        <h3 className="text-ink-soft">
          Part of the file used, in seconds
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
      <VolumeField
        volume={clip.volume}
        disabled={locked}
        onChange={(volume) =>
          store((timeline) => updateAudio(timeline, clip.id, { volume }), {
            track: "audio",
            mergeKey: `volume ${clip.id}`,
            keepPlaying: true,
          })
        }
      />
      <section>
        <h3 className="text-ink-soft">Fades, in seconds</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <SecondsField
            label="Fade in"
            valueMs={clip.transitionIn?.durationMs ?? 0}
            disabled={locked}
            onCommit={(fadeInMs) =>
              edit((timeline) => updateAudio(timeline, clip.id, { fadeInMs }))
            }
          />
          <SecondsField
            label="Fade out"
            valueMs={clip.transitionOut?.durationMs ?? 0}
            disabled={locked}
            onCommit={(fadeOutMs) =>
              edit((timeline) => updateAudio(timeline, clip.id, { fadeOutMs }))
            }
          />
        </div>
      </section>
      <Button disabled={locked} onClick={() => edit((timeline) => deleteItem(timeline, clip.id))}>
        <Trash2 size={14} aria-hidden />
        Delete clip
      </Button>
    </div>
  );
}
