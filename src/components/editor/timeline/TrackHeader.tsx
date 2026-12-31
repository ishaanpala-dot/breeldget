"use client";

import { Eye, EyeOff, Lock, LockOpen, Volume2, VolumeX } from "lucide-react";
import { type EditableTrack, getTrack, updateTrack } from "@/features/timeline/operations";
import { useEditor } from "@/stores/editorStore";
import { HEADER_WIDTH } from "./layout";

export const headerClass =
  "border-line bg-panel text-ink-soft sticky left-0 z-20 flex shrink-0 items-center border-r px-3";
const iconButton = "grid size-6 place-items-center rounded hover:bg-hover hover:text-ink";

export function TrackHeader({ type }: { type: EditableTrack }) {
  const { name, muted, locked } = useEditor((state) => getTrack(state.timeline, type));
  const edit = useEditor((state) => state.edit);
  const captions = type === "captions";
  const [On, Off] = captions ? [Eye, EyeOff] : [Volume2, VolumeX];
  const mute = captions ? "Hide" : "Mute";
  const unmute = captions ? "Show" : "Unmute";
  const label = captions ? "captions" : `${type} track`;
  return (
    <div className={`${headerClass} justify-between`} style={{ width: HEADER_WIDTH }}>
      {name}
      <span className="-mr-1.5 flex">
        <button
          type="button"
          className={iconButton}
          aria-pressed={muted}
          aria-label={`${mute} ${label}`}
          title={muted ? unmute : mute}
          onClick={() =>
            edit((timeline) => updateTrack(timeline, type, { muted: !muted }), {
              evenIfLocked: true,
              keepPlaying: true,
            })
          }
        >
          {muted ? <Off size={14} aria-hidden /> : <On size={14} aria-hidden />}
        </button>
        <button
          type="button"
          className={iconButton}
          aria-pressed={locked}
          aria-label={`Lock ${label}`}
          title={locked ? "Unlock" : "Lock"}
          onClick={() =>
            edit((timeline) => updateTrack(timeline, type, { locked: !locked }), {
              evenIfLocked: true,
              keepPlaying: true,
            })
          }
        >
          {locked ? <Lock size={14} aria-hidden /> : <LockOpen size={14} aria-hidden />}
        </button>
      </span>
    </div>
  );
}
