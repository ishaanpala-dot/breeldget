"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type DraftInput, type DraftView, isDrafting } from "@/features/ai/schema";
import { cancelDraft, getDraft, startDraft } from "@/lib/api/draftClient";

const POLL_MS = 700;

/** The AI edit being made in this project, kept up to date until it is done. */
export function useDraft(projectId: string, openEditId: string, initial: DraftView | null) {
  // An edit that is already on screen isn't news.
  const seen = initial?.editId === openEditId;
  const [draft, setDraft] = useState(seen ? null : initial);
  const activeId = draft && isDrafting(draft) ? draft.id : null;
  // A reply can arrive after a newer change made here, and must not undo it.
  const changes = useRef(0);

  const show = useCallback((next: DraftView | null) => {
    changes.current++;
    setDraft(next);
  }, []);

  useEffect(() => {
    if (!activeId) return;
    let timer: ReturnType<typeof setTimeout>;
    let open = true;
    async function poll() {
      const before = changes.current;
      try {
        const next = await getDraft(projectId);
        if (!open) return;
        if (before === changes.current) {
          setDraft(
            (current) =>
              next ??
              (current && {
                ...current,
                status: "failed",
                error: "Breeldget was restarted before the edit was finished. Try again.",
              }),
          );
        }
      } catch {
        // Breeldget may be restarting. Keep trying, because the page can't tell what happened.
      }
      if (open) timer = setTimeout(poll, POLL_MS);
    }
    timer = setTimeout(poll, POLL_MS);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [activeId, projectId]);

  useEffect(() => {
    if (seen) cancelDraft(projectId).catch(() => {});
  }, [seen, projectId]);

  const start = useCallback(
    async (input: DraftInput) => show(await startDraft(projectId, input)),
    [projectId, show],
  );
  /** Stops an unfinished one, or clears a finished one away. */
  const clear = useCallback(async () => {
    await cancelDraft(projectId);
    show(null);
  }, [projectId, show]);

  return { draft, start, clear };
}

export type Draft = ReturnType<typeof useDraft>;
