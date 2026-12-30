"use client";

import { ArrowLeft, PanelLeft, PanelRight, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import type { Project } from "@/features/projects/schema";
import { Button } from "@/components/shared/Button";
import { ProjectTitle } from "./ProjectTitle";
import type { PanelSide } from "./useEditorPanels";
import type { SaveState } from "./useProjectAutosave";

const iconButton =
  "grid size-8 shrink-0 place-items-center rounded text-ink-soft hover:bg-hover hover:text-ink aria-pressed:text-ink";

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
    <p role="status" className="text-ink-faint shrink-0">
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
}: {
  project: Project;
  saveState: SaveState;
  panels: Record<PanelSide, boolean>;
  onRename: (name: string) => void;
  onRetrySave: () => void;
  onTogglePanel: (side: PanelSide) => void;
}) {
  return (
    <header className="border-line bg-panel flex h-12 items-center gap-2 border-b px-2">
      <Link href="/" className={iconButton} aria-label="Back to projects" title="Back to projects">
        <ArrowLeft size={18} aria-hidden />
      </Link>
      <ProjectTitle name={project.name} onRename={onRename} />
      {project.archivedAt && (
        <span className="border-line-strong text-ink-soft rounded border px-1.5 text-xs">
          Archived
        </span>
      )}
      <SaveIndicator state={saveState} onRetry={onRetrySave} />

      <div
        role="group"
        aria-label="Coming soon"
        className="ml-auto hidden shrink-0 items-center gap-1 md:flex"
      >
        <span aria-hidden className="text-ink-faint mr-1 text-xs">
          Coming soon
        </span>
        <Button variant="ghost" disabled aria-label="Undo" className="w-8 px-0!">
          <Undo2 size={16} aria-hidden />
        </Button>
        <Button variant="ghost" disabled aria-label="Redo" className="w-8 px-0!">
          <Redo2 size={16} aria-hidden />
        </Button>
        <Button disabled>Generate edit</Button>
        <Button disabled>Export</Button>
      </div>

      <div className="border-line ml-auto flex gap-1 md:ml-1 md:border-l md:pl-2">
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
