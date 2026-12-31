"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getVisibleCaptions } from "@/features/rendering/plan";
import {
  isExporting,
  type RenderJobView,
  type StartExportInput,
} from "@/features/rendering/schema";
import type { Timeline } from "@/features/timeline/schema";
import { deleteExport, listExports, startExport } from "@/lib/api/exportsClient";
import { drawCaption } from "./drawCaption";

const POLL_MS = 700;

/** The project's exports, kept up to date while one is running. */
export function useExports(projectId: string, initial: RenderJobView[]) {
  const router = useRouter();
  const [exports, setExports] = useState(initial);
  /** An export that finished here and hasn't been looked at yet. */
  const [unseen, setUnseen] = useState(false);
  const active = exports.find(isExporting);
  const activeId = active?.id;
  // Replies can arrive after a newer change made here, and must not undo it.
  const changes = useRef(0);

  const show = useCallback((next: (current: RenderJobView[]) => RenderJobView[]) => {
    changes.current++;
    setExports(next);
  }, []);

  useEffect(() => {
    if (!activeId) return;
    let timer: ReturnType<typeof setTimeout>;
    let open = true;
    async function poll() {
      const before = changes.current;
      try {
        const next = await listExports(projectId);
        if (!open) return;
        if (before === changes.current) {
          setExports(next);
          const job = next.find((item) => item.id === activeId);
          if (job && !isExporting(job)) {
            setUnseen(true);
            // The browser may have kept an older copy of this page.
            router.refresh();
          }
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
  }, [activeId, projectId, router]);

  const start = useCallback(
    async (timeline: Timeline, options: StartExportInput) => {
      const pictures = new Map<string, Blob>();
      for (const caption of getVisibleCaptions(timeline)) {
        pictures.set(caption.id, await drawCaption(caption, timeline));
      }
      const job = await startExport(projectId, options, pictures);
      setUnseen(false);
      show((current) => [job, ...current]);
    },
    [projectId, show],
  );

  const remove = useCallback(
    async (id: string) => {
      await deleteExport(projectId, id);
      show((current) => current.filter((item) => item.id !== id));
      router.refresh();
    },
    [projectId, router, show],
  );

  const markSeen = useCallback(() => setUnseen(false), []);

  return { exports, active, unseen, markSeen, start, remove };
}

export type Exports = ReturnType<typeof useExports>;
