"use client";

import { Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { projectNameSchema } from "@/features/projects/schema";

/** Click to rename. Enter or clicking away saves; Escape cancels. */
export function ProjectTitle({
  name,
  onRename,
}: {
  name: string;
  onRename: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const parsed = draft === null ? null : projectNameSchema.safeParse(draft);
  const error = parsed?.error?.issues[0]?.message;

  useEffect(() => {
    if (draft === null && refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [draft]);

  function commit() {
    if (!parsed?.success) return false;
    if (parsed.data !== name) onRename(parsed.data);
    setDraft(null);
    return true;
  }

  if (draft === null) {
    return (
      <h1 className="min-w-0 max-sm:min-w-28">
        <button
          ref={button}
          type="button"
          aria-label={`${name}, rename project`}
          title="Rename project"
          onClick={() => setDraft(name)}
          className="group hover:bg-hover flex h-8 max-w-full items-center gap-2 rounded px-2 font-semibold"
        >
          <span className="truncate">{name}</span>
          <Pencil size={13} aria-hidden className="text-ink-faint group-hover:text-ink shrink-0" />
        </button>
      </h1>
    );
  }

  return (
    <div className="relative min-w-0">
      <input
        autoFocus
        aria-label="Project name"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "title-error" : undefined}
        value={draft}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          // Leaving with an unusable name keeps the old one.
          if (draft !== null && !commit()) setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            refocus.current = true;
            if (!commit()) refocus.current = false;
          } else if (event.key === "Escape") {
            refocus.current = true;
            setDraft(null);
          }
        }}
        className="border-line-strong bg-canvas aria-invalid:border-danger h-8 w-72 max-w-full rounded border px-2 font-semibold"
      />
      {error && (
        <p
          id="title-error"
          role="alert"
          className="border-line bg-raised text-danger absolute top-full left-0 z-20 mt-1 rounded border px-2 py-1 whitespace-nowrap"
        >
          {error}
        </p>
      )}
    </div>
  );
}
