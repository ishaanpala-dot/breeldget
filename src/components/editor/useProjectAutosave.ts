"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Project, UpdateProjectInput } from "@/features/projects/schema";
import { updateProject } from "@/lib/api/projectsClient";

export type SaveState = { status: "saved" | "saving" } | { status: "error"; message: string };
type Change = Pick<UpdateProjectInput, "name" | "settings">;

/** Combines two unsaved changes. The newer value wins. */
export function mergeChanges(older: Change | null, newer: Change): Change {
  if (!older) return newer;
  const merged = { ...older, ...newer };
  if (older.settings && newer.settings) merged.settings = { ...older.settings, ...newer.settings };
  return merged;
}

/**
 * Shows a change at once and saves it in the background, one request at a time so an
 * older save can't overwrite a newer one. A failed change is kept for `retry`.
 */
export function useProjectAutosave(initialProject: Project) {
  const router = useRouter();
  const { id } = initialProject;
  const [project, setProject] = useState(initialProject);
  const [saveState, setSaveState] = useState<SaveState>({ status: "saved" });
  const unsaved = useRef<Change | null>(null);
  const running = useRef(false);

  const flush = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setSaveState({ status: "saving" });
    try {
      while (unsaved.current) {
        const change = unsaved.current;
        unsaved.current = null;
        try {
          await updateProject(id, change);
        } catch (error) {
          unsaved.current = unsaved.current ? mergeChanges(change, unsaved.current) : change;
          throw error;
        }
      }
      setSaveState({ status: "saved" });
      // Other pages may have cached the old name or settings.
      router.refresh();
    } catch (error) {
      setSaveState({ status: "error", message: (error as Error).message });
    } finally {
      running.current = false;
    }
  }, [id, router]);

  const save = useCallback(
    (change: Change) => {
      setProject((current) => ({
        ...current,
        name: change.name ?? current.name,
        settings: { ...current.settings, ...change.settings },
      }));
      unsaved.current = mergeChanges(unsaved.current, change);
      void flush();
    },
    [flush],
  );

  useEffect(() => {
    if (saveState.status === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState.status]);

  return { project, saveState, save, retry: flush };
}
