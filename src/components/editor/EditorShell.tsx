"use client";

import { useState } from "react";
import type { Project } from "@/features/projects/schema";
import { InspectorPanel } from "./InspectorPanel";
import { LibraryPanel } from "./LibraryPanel";
import { PreviewPanel } from "./PreviewPanel";
import { TimelinePanel } from "./TimelinePanel";
import { TopBar } from "./TopBar";
import { type PanelSide, useEditorPanels } from "./useEditorPanels";
import { useProjectAutosave } from "./useProjectAutosave";
import { useShortcuts } from "./useShortcuts";

export function EditorShell({ initialProject }: { initialProject: Project }) {
  const { project, saveState, save, retry } = useProjectAutosave(initialProject);
  const { isWide, panels, setPanel } = useEditorPanels();
  const [showGuides, setShowGuides] = useState(true);

  const togglePanel = (side: PanelSide) => setPanel(side, !panels[side]);
  const toggleGuides = () => setShowGuides((shown) => !shown);
  const overlayOpen = !isWide && (panels.left || panels.right);
  const closeOverlay = () => setPanel("left", false);

  // Keep the Help page in step with these.
  useShortcuts({
    "[": () => togglePanel("left"),
    "]": () => togglePanel("right"),
    g: toggleGuides,
    ...(overlayOpen ? { escape: closeOverlay } : {}),
  });

  return (
    <div className="flex h-dvh min-h-[34rem] flex-col">
      <TopBar
        project={project}
        saveState={saveState}
        panels={panels}
        onRename={(name) => save({ name })}
        onRetrySave={() => void retry()}
        onTogglePanel={togglePanel}
      />
      <main className="relative flex min-h-0 flex-1">
        <LibraryPanel open={panels.left} onOpen={() => setPanel("left", true)} />
        <PreviewPanel
          settings={project.settings}
          showGuides={showGuides}
          onToggleGuides={toggleGuides}
        />
        {overlayOpen && (
          <div aria-hidden className="absolute inset-0 z-10 bg-black/40" onClick={closeOverlay} />
        )}
        <InspectorPanel
          open={panels.right}
          settings={project.settings}
          onChange={(settings) => save({ settings })}
        />
      </main>
      <TimelinePanel />
    </div>
  );
}
