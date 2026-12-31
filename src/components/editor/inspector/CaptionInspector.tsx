"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { controlClass, Field } from "@/components/shared/Field";
import { CAPTION_POSITIONS, CAPTION_PRESETS, getCaptionPreset } from "@/features/captions/styles";
import { formatTimecode } from "@/features/timeline/format";
import { getTrack } from "@/features/timeline/operations";
import { deleteItem, styleAllCaptions, trimItem, updateCaption } from "@/features/timeline/placed";
import type { Caption, Timeline } from "@/features/timeline/schema";
import { useEditor } from "@/stores/editorStore";
import { SecondsField } from "./SecondsField";

const selectClass = `${controlClass} disabled:opacity-50`;

export function CaptionInspector({
  caption,
  frameRate,
  needsChecking,
  isNew,
  onTextFocus,
}: {
  caption: Caption;
  frameRate: number;
  /** The words came from speech that was hard to make out. */
  needsChecking: boolean;
  /** A caption that was just added: its text is ready to be typed over. */
  isNew: boolean;
  onTextFocus: () => void;
}) {
  const store = useEditor((state) => state.edit);
  const { clips, locked } = useEditor((state) => getTrack(state.timeline, "captions"));
  // Holds text that can't be saved, which is only ever empty text.
  const [blank, setBlank] = useState<string | null>(null);
  const { style } = caption;
  const edit = (change: (timeline: Timeline) => Timeline) => store(change, { track: "captions" });
  const setStyle = (change: Partial<Caption["style"]>) =>
    edit((timeline) => updateCaption(timeline, caption.id, { style: { ...style, ...change } }));
  const allMatch = clips.every(
    (item) => item.style.presetId === style.presetId && item.style.position === style.position,
  );

  return (
    <div className="grid gap-5">
      <div>
        <h2 className="font-semibold">Caption</h2>
        <p className="mt-1 font-mono text-xs">
          {formatTimecode(caption.startMs, frameRate)} to {formatTimecode(caption.endMs, frameRate)}
        </p>
      </div>
      {locked && <p className="text-ink-soft">The captions are locked. Unlock them to edit.</p>}
      {needsChecking && (
        <p className="text-accent">
          This speech was unclear, so these words may be wrong. Play it and check.
        </p>
      )}
      <Field
        label="Text"
        error={blank === null ? null : "A caption needs some text. To remove it, use Delete."}
      >
        {(props) => (
          <textarea
            {...props}
            rows={3}
            maxLength={500}
            disabled={locked}
            className={`${controlClass} h-auto resize-y py-1.5 disabled:opacity-50`}
            value={blank ?? caption.text}
            autoFocus={isNew}
            onFocus={(event) => {
              if (isNew) event.target.select();
              onTextFocus();
            }}
            onChange={(event) => {
              const text = event.target.value;
              if (text.trim() === "") return setBlank(text);
              setBlank(null);
              store((timeline) => updateCaption(timeline, caption.id, { text }), {
                track: "captions",
                mergeKey: `text ${caption.id}`,
                keepPlaying: true,
              });
            }}
            onBlur={() => setBlank(null)}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <SecondsField
          label="From, in seconds"
          valueMs={caption.startMs}
          disabled={locked}
          onCommit={(ms) => edit((timeline) => trimItem(timeline, caption.id, "start", ms))}
        />
        <SecondsField
          label="To, in seconds"
          valueMs={caption.endMs}
          disabled={locked}
          onCommit={(ms) => edit((timeline) => trimItem(timeline, caption.id, "end", ms))}
        />
      </div>
      <Field label="Style">
        {(props) => (
          <select
            {...props}
            disabled={locked}
            className={selectClass}
            value={getCaptionPreset(style.presetId).id}
            onChange={(event) => setStyle({ presetId: event.target.value })}
          >
            {CAPTION_PRESETS.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Position">
        {(props) => (
          <select
            {...props}
            disabled={locked}
            className={selectClass}
            value={style.position}
            onChange={(event) =>
              setStyle({ position: event.target.value as Caption["style"]["position"] })
            }
          >
            {CAPTION_POSITIONS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      {clips.length > 1 && (
        <Button
          disabled={locked || allMatch}
          onClick={() => edit((timeline) => styleAllCaptions(timeline, style))}
        >
          {allMatch ? "All captions match" : "Use on all captions"}
        </Button>
      )}
      <Button
        disabled={locked}
        onClick={() => edit((timeline) => deleteItem(timeline, caption.id))}
      >
        <Trash2 size={14} aria-hidden />
        Delete caption
      </Button>
    </div>
  );
}
