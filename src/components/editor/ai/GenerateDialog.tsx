"use client";

import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { Dialog } from "@/components/shared/Dialog";
import { controlClass, Field } from "@/components/shared/Field";
import { useSubmit } from "@/components/shared/useSubmit";
import { type DraftInput, isDrafting, TARGET_SECONDS } from "@/features/ai/schema";
import { formatDuration } from "@/features/media/format";
import type { AssetView } from "@/features/media/schema";
import { Progress } from "../Progress";
import type { Draft } from "./useDraft";

/** What the form holds. Kept by the editor, so closing the dialog doesn't lose it. */
export type DraftForm = Omit<DraftInput, "assetIds"> & {
  /** Files the user has unticked. Everything else is used, including later imports. */
  leftOut: string[];
};

export function GenerateDialog({
  assets,
  draft: { draft, start, clear },
  form,
  onChange,
  blockedBy,
  onOpenEdit,
  onClose,
}: {
  assets: AssetView[];
  draft: Draft;
  form: DraftForm;
  onChange: (form: DraftForm) => void;
  /** Why another edit can't be opened right now, or null if it can. */
  blockedBy: string | null;
  onOpenEdit: (editId: string) => void;
  onClose: () => void;
}) {
  const { busy, error, submit, reset } = useSubmit();
  const [tried, setTried] = useState(false);
  const set = (change: Partial<DraftForm>) => onChange({ ...form, ...change });

  const footage = assets.filter(({ kind }) => kind === "video" || kind === "image");
  const ready = footage.filter((asset) => asset.status === "ready");
  const music = assets.filter((asset) => asset.kind === "audio" && asset.status === "ready");
  const chosen = ready.filter((asset) => !form.leftOut.includes(asset.id));
  const speaks = chosen.some((asset) => asset.audioPresent);
  const noBrief = form.brief.trim() === "";

  if (draft && isDrafting(draft)) {
    // Between hearing the last word and the next step, there is nothing to measure.
    const listening = draft.status === "listening" && draft.progress < 1;
    const measured = listening || draft.status === "looking";
    return (
      <Dialog title="Generate edit" onClose={onClose}>
        <p role="status">
          {listening
            ? "Listening to your footage"
            : draft.status === "looking"
              ? "Looking at your footage"
              : "Choosing the best moments"}
        </p>
        <Progress label="AI edit" value={measured && draft.progress > 0 ? draft.progress : null} />
        <p className="text-ink-soft mt-3">
          This runs on your computer, so it can take a few minutes. You can close this and keep
          editing. Your current edit won’t be changed.
        </p>
        <Button
          className="mt-3"
          disabled={busy}
          onClick={() =>
            submit(async () => {
              await clear();
              reset();
            })
          }
        >
          {busy ? "Cancelling…" : "Cancel"}
        </Button>
        {error && (
          <p role="alert" className="text-danger mt-3">
            {error}
          </p>
        )}
      </Dialog>
    );
  }

  if (draft?.status === "ready" && draft.editId) {
    const { editId } = draft;
    return (
      <Dialog title="Your AI edit is ready" onClose={onClose}>
        <p className="text-ink-soft">
          It’s saved beside your other edits, and you can change anything in it.
        </p>
        <Button
          autoFocus
          variant="primary"
          className="mt-4 w-full"
          disabled={busy || blockedBy !== null}
          onClick={() =>
            submit(async () => {
              await clear();
              onOpenEdit(editId);
            })
          }
        >
          {busy ? "Opening…" : "Open the AI edit"}
        </Button>
        {blockedBy && <p className="text-ink-soft mt-3">{blockedBy}</p>}
        {error && (
          <p role="alert" className="text-danger mt-3">
            {error}
          </p>
        )}
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Generate edit"
      description="The AI goes through your footage, picks the best moments and puts them in order. Nothing leaves this computer."
      onClose={onClose}
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (noBrief || chosen.length === 0) return;
          void submit(async () => {
            const { brief, targetMs, captions, musicId } = form;
            const assetIds = chosen.map((asset) => asset.id);
            await start({ brief, targetMs, captions, musicId, assetIds });
            reset();
          });
        }}
      >
        <Field
          label="What should the video be about?"
          error={tried && noBrief ? "Say what the video should be about" : null}
        >
          {(props) => (
            <textarea
              {...props}
              autoFocus
              rows={4}
              maxLength={2000}
              value={form.brief}
              placeholder="For example: my three best tips, upbeat, ending with a question"
              onChange={(event) => set({ brief: event.target.value })}
              className={`${controlClass} h-auto py-1.5`}
            />
          )}
        </Field>
        <Field label="Length, roughly">
          {(props) => (
            <select
              {...props}
              className={controlClass}
              value={form.targetMs / 1000}
              onChange={(event) => set({ targetMs: Number(event.target.value) * 1000 })}
            >
              {TARGET_SECONDS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds} seconds
                </option>
              ))}
            </select>
          )}
        </Field>
        <fieldset>
          <legend className="text-ink-soft">Footage to use</legend>
          {footage.length === 0 && (
            <p className="mt-1.5">Import some footage first, from the Media panel.</p>
          )}
          <ul className="mt-1.5 grid max-h-40 gap-1.5 overflow-y-auto">
            {footage.map((asset) => {
              const usable = asset.status === "ready";
              return (
                <li key={asset.id}>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      className="accent-accent"
                      disabled={!usable}
                      checked={usable && !form.leftOut.includes(asset.id)}
                      onChange={(event) =>
                        set({
                          leftOut: event.target.checked
                            ? form.leftOut.filter((id) => id !== asset.id)
                            : [...form.leftOut, asset.id],
                        })
                      }
                    />
                    <span className="min-w-0 flex-1 truncate" title={asset.originalName}>
                      {asset.originalName}
                    </span>
                    <span className="text-ink-faint shrink-0">
                      {!usable
                        ? asset.status === "failed"
                          ? "Not usable"
                          : "Still preparing"
                        : asset.durationMs !== null && formatDuration(asset.durationMs)}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {tried && footage.length > 0 && chosen.length === 0 && (
            <p role="alert" className="text-danger mt-1.5">
              Choose at least one file to use
            </p>
          )}
        </fieldset>
        {music.length > 0 && (
          <Field label="Music">
            {(props) => (
              <select
                {...props}
                className={controlClass}
                value={form.musicId ?? ""}
                onChange={(event) => set({ musicId: event.target.value || null })}
              >
                <option value="">None</option>
                {music.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.originalName}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="accent-accent"
            checked={form.captions}
            onChange={(event) => set({ captions: event.target.checked })}
          />
          Add captions from speech
        </label>
        {chosen.length > 0 && !speaks && (
          <p className="text-accent">
            None of this footage has sound, so the AI will look at pictures from it instead. It
            chooses better when it can hear people talk.
          </p>
        )}
        {(error ?? draft?.error) && (
          <p role="alert" className="text-danger">
            {error ?? draft?.error}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          className="w-full"
          disabled={busy || footage.length === 0}
        >
          {busy ? "Starting…" : "Generate edit"}
        </Button>
      </form>
    </Dialog>
  );
}
