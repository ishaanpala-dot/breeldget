"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = { status: "saved" | "saving" } | { status: "error"; message: string };

/**
 * Saves changes in the background, one request at a time so an older save can't overwrite a
 * newer one. Changes made meanwhile are combined, and a failed one is kept for `retry`.
 */
export function useSaveQueue<T>(
  send: (change: T) => Promise<unknown>,
  merge: (older: T, newer: T) => T,
) {
  const router = useRouter();
  const [saveState, setSaveState] = useState<SaveState>({ status: "saved" });
  const unsaved = useRef<{ change: T } | null>(null);
  const running = useRef(false);
  const latest = useRef({ send, merge });
  useEffect(() => {
    latest.current = { send, merge };
  });

  const retry = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setSaveState({ status: "saving" });
    try {
      while (unsaved.current) {
        const { change } = unsaved.current;
        unsaved.current = null;
        try {
          await latest.current.send(change);
        } catch (error) {
          const newer = unsaved.current as { change: T } | null;
          unsaved.current = {
            change: newer ? latest.current.merge(change, newer.change) : change,
          };
          throw error;
        }
      }
      setSaveState({ status: "saved" });
      // The browser may have kept older copies of this page and the project list.
      router.refresh();
    } catch (error) {
      setSaveState({ status: "error", message: (error as Error).message });
    } finally {
      running.current = false;
    }
  }, [router]);

  const save = useCallback(
    (change: T) => {
      const waiting = unsaved.current;
      unsaved.current = {
        change: waiting ? latest.current.merge(waiting.change, change) : change,
      };
      void retry();
    },
    [retry],
  );

  useEffect(() => {
    if (saveState.status === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState.status]);

  return { saveState, save, retry };
}
