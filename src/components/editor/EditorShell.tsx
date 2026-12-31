"use client";

import { useEffect, useState } from "react";
import { ProjectSettingsFields } from "@/components/projects/ProjectSettingsFields";
import type { AssetView } from "@/features/media/schema";
import type { Project } from "@/features/projects/schema";
import { AssetInspector } from "./AssetInspector";
import { AssetPreview } from "./AssetPreview";
import { InspectorPanel } from "./InspectorPanel";
import { LibraryPanel } from "./LibraryPanel";
import { PreviewPanel } from "./PreviewPanel";
import { TimelinePanel } from "./TimelinePanel";
import { TopBar } from "./TopBar";
import { useAssets } from "./useAssets";
import { type PanelSide, useEditorPanels } from "./useEditorPanels";
import { useProjectAutosave } from "./useProjectAutosave";
import { useShortcuts } from "./useShortcuts";

export function EditorShell({
  initialProject,
  initialAssets,
  maxUploadBytes,
}: {
  initialProject: Project;
  initialAssets: AssetView[];
  maxUploadBytes: number;
}) {
  const { project, saveState, save, retry } = useProjectAutosave(initialProject);
  const { isWide, panels, setPanel } = useEditorPanels();
  const media = useAssets(project.id, initialAssets, maxUploadBytes);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = media.assets.find((asset) => asset.id === selectedId) ?? null;
  const [showGuides, setShowGuides] = useState(true);

  const togglePanel = (side: PanelSide) => setPanel(side, !panels[side]);
  const toggleGuides = () => setShowGuides((shown) => !shown);
  const overlayOpen = !isWide && (panels.left || panels.right);
  const closeOverlay = () => setPanel("left", false);

  function selectAsset(id: string) {
    setSelectedId(id);
    // On a narrow window the panel would cover the preview that was just asked for.
    if (!isWide) closeOverlay();
  }

  // A file dropped outside a drop area would otherwise replace the editor with that file.
  useEffect(() => {
    const ignore = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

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
        <LibraryPanel
          open={panels.left}
          onOpen={() => setPanel("left", true)}
          media={media}
          selectedId={selected?.id ?? null}
          onSelect={selectAsset}
        />
        {selected ? (
          <AssetPreview key={selected.id} asset={selected} onClose={() => setSelectedId(null)} />
        ) : (
          <PreviewPanel
            settings={project.settings}
            showGuides={showGuides}
            onToggleGuides={toggleGuides}
          />
        )}
        {overlayOpen && (
          <div aria-hidden className="absolute inset-0 z-10 bg-black/40" onClick={closeOverlay} />
        )}
        <InspectorPanel open={panels.right}>
          {selected ? (
            <AssetInspector
              key={selected.id}
              asset={selected}
              onRetry={() => media.retry(selected.id)}
              onDelete={async () => {
                await media.remove(selected.id);
                setSelectedId(null);
              }}
            />
          ) : (
            <>
              <h2 className="font-semibold">Project settings</h2>
              <p className="text-ink-soft mt-1 mb-4">
                Nothing is selected, so these apply to the project.
              </p>
              <ProjectSettingsFields
                settings={project.settings}
                onChange={(settings) => save({ settings })}
              />
            </>
          )}
        </InspectorPanel>
      </main>
      <TimelinePanel />
    </div>
  );
}
