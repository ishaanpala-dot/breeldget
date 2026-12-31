"use client";

import { useCallback, useState } from "react";
import type { Project, UpdateProjectInput } from "@/features/projects/schema";
import { updateProject } from "@/lib/api/projectsClient";
import { useSaveQueue } from "./useSaveQueue";

type Change = Pick<UpdateProjectInput, "name" | "settings">;

/** Combines two unsaved changes. The newer value wins. */
export function mergeChanges(older: Change, newer: Change): Change {
  const merged = { ...older, ...newer };
  if (older.settings && newer.settings) merged.settings = { ...older.settings, ...newer.settings };
  return merged;
}

/** Shows a change to the project's name or settings at once and saves it in the background. */
export function useProjectAutosave(initialProject: Project) {
  const [project, setProject] = useState(initialProject);
  const { id } = initialProject;
  const queue = useSaveQueue<Change>((change) => updateProject(id, change), mergeChanges);
  const { save: enqueue } = queue;

  const save = useCallback(
    (change: Change) => {
      setProject((current) => ({
        ...current,
        name: change.name ?? current.name,
        settings: { ...current.settings, ...change.settings },
      }));
      enqueue(change);
    },
    [enqueue],
  );

  return { project, saveState: queue.saveState, save, retry: queue.retry };
}
