import type { ReactNode } from "react";

export function InspectorPanel({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <aside
      aria-label="Inspector"
      // Lets the keyboard scroll it when nothing inside can take focus, such as a transcript.
      tabIndex={0}
      className={`border-line bg-panel w-64 shrink-0 overflow-y-auto border-l p-4 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-2xl ${open ? "" : "hidden"}`}
    >
      {children}
    </aside>
  );
}
