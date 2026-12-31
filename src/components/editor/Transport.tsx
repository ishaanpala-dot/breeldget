"use client";

import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { formatTimecode } from "@/features/timeline/format";
import { useEditor } from "@/stores/editorStore";

const buttonClass =
  "grid size-8 place-items-center rounded text-ink-soft hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-50";

function Timecode({ frameRate }: { frameRate: number }) {
  const playheadMs = useEditor((state) => state.playheadMs);
  const durationMs = useEditor((state) => state.timeline.durationMs);
  return (
    <p
      className="text-ink-faint font-mono text-xs whitespace-nowrap"
      title="Minutes:seconds:frames"
    >
      <span data-testid="timecode" className="text-ink">
        {formatTimecode(playheadMs, frameRate)}
      </span>{" "}
      / {formatTimecode(durationMs, frameRate)}
    </p>
  );
}

export function Transport({ frameRate }: { frameRate: number }) {
  const playing = useEditor((state) => state.playing);
  const durationMs = useEditor((state) => state.timeline.durationMs);
  const setPlaying = useEditor((state) => state.setPlaying);
  const seek = useEditor((state) => state.seek);
  const empty = durationMs === 0;
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={buttonClass}
        disabled={empty}
        aria-label="Go to start"
        title="Go to start (Home)"
        onClick={() => seek(0)}
      >
        <SkipBack size={16} aria-hidden />
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={empty}
        aria-label={playing ? "Pause" : "Play"}
        title={playing ? "Pause (Space)" : "Play (Space)"}
        onClick={() => setPlaying(!playing)}
      >
        {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={empty}
        aria-label="Go to end"
        title="Go to end (End)"
        onClick={() => seek(durationMs)}
      >
        <SkipForward size={16} aria-hidden />
      </button>
      <Timecode frameRate={frameRate} />
    </div>
  );
}
