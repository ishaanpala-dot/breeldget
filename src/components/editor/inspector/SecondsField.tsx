"use client";

import { useState } from "react";
import { controlClass, Field } from "@/components/shared/Field";

/** A time in seconds that applies on Enter or when leaving the field. */
export function SecondsField({
  label,
  valueMs,
  disabled,
  onCommit,
}: {
  label: string;
  valueMs: number;
  disabled: boolean;
  onCommit: (ms: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = String(Number((valueMs / 1000).toFixed(3)));

  function commit() {
    const seconds = Number(draft);
    if (draft !== null && draft.trim() !== "" && Number.isFinite(seconds) && draft !== shown) {
      onCommit(Math.round(seconds * 1000));
    }
    setDraft(null);
  }

  return (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          inputMode="decimal"
          disabled={disabled}
          className={`${controlClass} disabled:opacity-50`}
          value={draft ?? shown}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") setDraft(null);
          }}
        />
      )}
    </Field>
  );
}
