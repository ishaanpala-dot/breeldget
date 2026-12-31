"use client";

import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { Button } from "@/components/shared/Button";
import { Dialog } from "@/components/shared/Dialog";
import { useSubmit } from "@/components/shared/useSubmit";
import { formatDuration } from "@/features/media/format";
import type { EditSummary } from "@/features/timeline/schema";

const itemClass =
  "data-highlighted:bg-hover flex items-center gap-2 rounded px-2.5 py-1.5 outline-none data-disabled:opacity-50";

/** Switches between the project's edits. */
export function EditMenu({
  edits,
  currentId,
  blockedBy,
  onOpen,
  onDelete,
}: {
  edits: EditSummary[];
  currentId: string;
  /** Why another edit can't be opened right now, or null if it can. */
  blockedBy: string | null;
  onOpen: (editId: string) => void;
  onDelete: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const { busy, error, submit } = useSubmit();
  const current = edits.find((edit) => edit.id === currentId);
  // With a single edit there is nothing to switch between.
  if (!current || edits.length < 2) return null;
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          aria-label={`${current.name}, switch edit`}
          className="text-ink-soft hover:bg-hover hover:text-ink flex h-8 shrink-0 items-center gap-1 rounded px-2"
        >
          {current.name}
          <ChevronDown size={14} aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            className="border-line bg-raised z-30 min-w-48 rounded-md border p-1 shadow-xl"
          >
            <DropdownMenu.RadioGroup value={currentId} onValueChange={onOpen}>
              {edits.map((edit) => (
                <DropdownMenu.RadioItem
                  key={edit.id}
                  value={edit.id}
                  disabled={blockedBy !== null && edit.id !== currentId}
                  className={itemClass}
                >
                  <span className="w-3.5">
                    <DropdownMenu.ItemIndicator>
                      <Check size={14} aria-hidden />
                    </DropdownMenu.ItemIndicator>
                  </span>
                  <span className="flex-1">{edit.name}</span>
                  <span className="text-ink-faint">{formatDuration(edit.durationMs)}</span>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
            {blockedBy && <p className="text-ink-faint max-w-56 px-2.5 py-1.5">{blockedBy}</p>}
            <DropdownMenu.Separator className="bg-line my-1 h-px" />
            <DropdownMenu.Item
              disabled={blockedBy !== null}
              onSelect={() => setAsking(true)}
              className={`${itemClass} text-danger`}
            >
              Delete {current.name}…
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {asking && (
        <Dialog
          title={`Delete “${current.name}”?`}
          description="This can’t be undone. Your footage and your other edits stay."
          busy={busy}
          onClose={() => setAsking(false)}
        >
          {error && (
            <p role="alert" className="text-danger mb-3">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button autoFocus disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => submit(onDelete)}>
              {busy ? "Deleting…" : "Delete edit"}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
