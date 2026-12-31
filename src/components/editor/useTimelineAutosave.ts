"use client";

import { useCallback, useEffect, useRef } from "react";
import type { EditVersion, Timeline } from "@/features/timeline/schema";
import { saveTimeline } from "@/lib/api/editsClient";
import type { EditorStore } from "@/stores/editorStore";
import { useSaveQueue } from "./useSaveQueue";

export function useTimelineAutosave(edit: EditVersion, store: EditorStore) {
  const revision = useRef(edit.revision);
  const { saveState, save, retry } = useSaveQueue<Timeline>(
    async (timeline) => {
      const saved = await saveTimeline(edit, { revision: revision.current, timeline });
      revision.current = saved.revision;
    },
    (_older, newer) => newer,
  );

  useEffect(
    () =>
      store.subscribe((state, previous) => {
        if (state.timeline !== previous.timeline) save(state.timeline);
      }),
    [store, save],
  );

  /** The last save that succeeded. */
  const getSaved = useCallback(() => ({ editId: edit.id, revision: revision.current }), [edit.id]);

  return { saveState, retry, getSaved };
}
