"use client";

import { useState } from "react";

/** Tracks one dialog action: whether it is running and what went wrong. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }

  /** For actions that leave their button on screen after they succeed. */
  const reset = () => setBusy(false);

  return { busy, error, setError, submit, reset };
}
