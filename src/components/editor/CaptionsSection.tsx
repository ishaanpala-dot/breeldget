"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/shared/Button";
import { formatTimecode } from "@/features/timeline/format";
import { getTrack } from "@/features/timeline/operations";
import { findCaptionPlace } from "@/features/timeline/placed";
import type { AssetView } from "@/features/media/schema";
import { useEditor } from "@/stores/editorStore";
import { SpeechCaptions } from "./SpeechCaptions";
import type { Speech } from "./useSpeech";

export function CaptionsSection({
  assets,
  speech,
  frameRate,
  onAdd,
}: {
  assets: AssetView[];
  speech: Speech;
  frameRate: number;
  onAdd: () => void;
}) {
  const { clips, locked } = useEditor((state) => getTrack(state.timeline, "captions"));
  const empty = useEditor((state) => state.timeline.durationMs === 0);
  const full = useEditor((state) => findCaptionPlace(state.timeline, 0) === null);
  const selection = useEditor((state) => state.selection);
  const select = useEditor((state) => state.select);
  const seek = useEditor((state) => state.seek);
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Captions</h2>
        <Button disabled={full || locked} title="Add a caption at the playhead (C)" onClick={onAdd}>
          <Plus size={14} aria-hidden />
          Add
        </Button>
      </div>
      {!empty && (
        <div className="border-line mt-3 border-b pb-4">
          <SpeechCaptions assets={assets} speech={speech} />
        </div>
      )}
      {clips.length > 0 ? (
        <ul aria-label="Captions" className="-mx-1.5 mt-3 grid gap-1">
          {clips.map((caption) => {
            const selected = selection?.type === "clip" && selection.id === caption.id;
            return (
              <li key={caption.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    select({ type: "clip", id: caption.id });
                    seek(caption.startMs);
                  }}
                  className={`block w-full rounded p-1.5 text-left ${selected ? "bg-hover" : "hover:bg-raised"}`}
                >
                  <span className="text-ink-faint block font-mono text-xs">
                    {formatTimecode(caption.startMs, frameRate)}
                    {speech.needsChecking(caption) && <span className="text-accent"> Unclear</span>}
                  </span>
                  <span className="line-clamp-2 break-words">{caption.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-ink-soft mt-4">
          {empty
            ? "Add footage to the timeline first, then caption it here."
            : "No captions yet. To type one, move the playhead to where it should start, then press Add."}
        </p>
      )}
      {full && !empty && (
        <p className="text-ink-soft mt-4">
          Captions fill the whole edit. Shorten or delete one to make room for another.
        </p>
      )}
      <p className="text-ink-faint mt-4">
        A caption moves with the clip it starts on, and is deleted with it.
      </p>
    </>
  );
}
