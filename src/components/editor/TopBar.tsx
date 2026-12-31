"use client";

import { ArrowLeft, PanelLeft, PanelRight, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { type DraftView, isDrafting } from "@/features/ai/schema";
import type { Project } from "@/features/projects/schema";
import { Button } from "@/components/shared/Button";
import { useEditor } from "@/stores/editorStore";
import { ProjectTitle } from "./ProjectTitle";
import type { Exports } from "./export/useExports";
import type { PanelSide } from "./useEditorPanels";
import type { SaveState } from "./useSaveQueue";

const iconButton =
  "grid size-8 shrink-0 place-items-center rounded text-ink-soft hover:bg-hover hover:text-ink aria-pressed:text-ink disabled:cursor-not-allowed disabled:opacity-40";

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state.status === "error") {
    return (
      <div role="alert" className="text-danger flex min-w-0 items-center gap-2">
        <span className="truncate" title={state.message}>
          Not saved. {state.message}
        </span>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  return (
    <p role="status" className="text-ink-faint shrink-0 max-md:sr-only">
      {state.status === "saving" ? "Saving…" : "Saved"}
    </p>
  );
}

export function TopBar({
  project,
  saveState,
  panels,
  onRename,
  onRetrySave,
  onTogglePanel,
  editMenu,
  draft,
  onGenerate,
  exports,
  onExport,
}: {
  project: Project;
  saveState: SaveState;
  panels: Record<PanelSide, boolean>;
  onRename: (name: string) => void;
  onRetrySave: () => void;
  onTogglePanel: (side: PanelSide) => void;
  editMenu: ReactNode;
  draft: DraftView | null;
  onGenerate: () => void;
  exports: Pick<Exports, "active" | "unseen">;
  onExport: () => void;
}) {
  const { active, unseen } = exports;
  const canUndo = useEditor((state) => state.past.length > 0);
  const canRedo = useEditor((state) => state.future.length > 0);
  const undo = useEditor((state) => state.undo);
  const redo = useEditor((state) => state.redo);
  return (
    <header className="border-line bg-panel flex min-h-12 items-center gap-2 border-b px-2 max-sm:flex-wrap max-sm:py-2">
      <Link href="/" className={iconButton} aria-label="Back to projects" title="Back to projects">
        <ArrowLeft size={18} aria-hidden />
      </Link>
      <ProjectTitle name={project.name} onRename={onRename} />
      {project.archivedAt && (
        <span className="border-line-strong text-ink-soft rounded border px-1.5 text-xs">
          Archived
        </span>
      )}
      {editMenu}
      <SaveIndicator state={saveState} onRetry={onRetrySave} />

      <div className="ml-auto flex shrink-0 gap-1">
        <button
          type="button"
          className={iconButton}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          onClick={undo}
        >
          <Undo2 size={16} aria-hidden />
        </button>
        <button
          type="button"
          className={iconButton}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          onClick={redo}
        >
          <Redo2 size={16} aria-hidden />
        </button>
      </div>
      <Button onClick={onGenerate}>
        {draft && isDrafting(draft)
          ? "Making edit…"
          : draft?.status === "ready"
            ? "AI edit ready"
            : "Generate edit"}
      </Button>
      <Button variant="primary" onClick={onExport}>
        {active
          ? `Exporting ${Math.floor(active.progress * 100)}%`
          : unseen
            ? "Export finished"
            : "Export"}
      </Button>

      <div className="border-line flex gap-1 md:border-l md:pl-2">
        <button
          type="button"
          className={iconButton}
          aria-label="Media panel"
          aria-pressed={panels.left}
          title="Media panel ( [ )"
          onClick={() => onTogglePanel("left")}
        >
          <PanelLeft size={18} aria-hidden />
        </button>
        <button
          type="button"
          className={iconButton}
          aria-label="Inspector panel"
          aria-pressed={panels.right}
          title="Inspector panel ( ] )"
          onClick={() => onTogglePanel("right")}
        >
          <PanelRight size={18} aria-hidden />
        </button>
      </div>
    </header>
  );
}
