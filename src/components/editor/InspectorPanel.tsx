"use client";

import { ProjectSettingsFields } from "@/components/projects/ProjectSettingsFields";
import type { ProjectSettings } from "@/features/projects/schema";

export function InspectorPanel({
  open,
  settings,
  onChange,
}: {
  open: boolean;
  settings: ProjectSettings;
  onChange: (change: Partial<ProjectSettings>) => void;
}) {
  return (
    <aside
      aria-label="Inspector"
      className={`border-line bg-panel w-64 shrink-0 overflow-y-auto border-l p-4 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-2xl ${open ? "" : "hidden"}`}
    >
      <h2 className="font-semibold">Project settings</h2>
      <p className="text-ink-soft mt-1 mb-4">Nothing is selected, so these apply to the project.</p>
      <ProjectSettingsFields settings={settings} onChange={onChange} />
    </aside>
  );
}
