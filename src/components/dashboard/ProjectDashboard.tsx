"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import { controlClass } from "@/components/shared/Field";
import type { Project } from "@/features/projects/schema";
import { updateProject } from "@/lib/api/projectsClient";
import { CreateProjectDialog, DeleteProjectDialog, RenameProjectDialog } from "./ProjectDialogs";
import { menuButtonId, type ProjectAction, ProjectRow } from "./ProjectRow";

type OpenDialog = { kind: "create" } | { kind: "rename" | "delete"; project: Project };
type Notice = { kind: "done" | "error"; text: string };

export function ProjectDashboard({
  projects,
  view,
}: {
  projects: Project[];
  view: "active" | "archived";
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const returnFocusTo = useRef<string | null>(null);

  const query = search.trim().toLocaleLowerCase();
  const visible = projects.filter((project) => project.name.toLocaleLowerCase().includes(query));

  function open(next: OpenDialog) {
    returnFocusTo.current = next.kind === "create" ? null : menuButtonId(next.project.id);
    setNotice(null);
    setDialog(next);
  }

  function finish(text: string) {
    setDialog(null);
    setNotice({ kind: "done", text });
    router.refresh();
  }

  async function setArchived(project: Project, archived: boolean) {
    setNotice(null);
    try {
      await updateProject(project.id, { archived });
      finish(
        archived
          ? `Archived “${project.name}”. Find it under Archived.`
          : `Restored “${project.name}”.`,
      );
      // The row is about to leave this list, so move focus somewhere that stays.
      newButton.current?.focus();
    } catch (error) {
      setNotice({ kind: "error", text: (error as Error).message });
    }
  }

  function handleAction(action: ProjectAction, project: Project) {
    if (action === "rename" || action === "delete") open({ kind: action, project });
    else void setArchived(project, action === "archive");
  }

  const dialogProps = {
    onClose: () => setDialog(null),
    onRestoreFocus: () => {
      const id = returnFocusTo.current;
      ((id && document.getElementById(id)) || newButton.current)?.focus();
    },
  };

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold">Projects</h1>
        <Button ref={newButton} variant="primary" onClick={() => open({ kind: "create" })}>
          <Plus size={16} aria-hidden />
          New project
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Project list" className="flex gap-1">
          {(["active", "archived"] as const).map((option) => (
            <Link
              key={option}
              href={option === "active" ? "/" : "/?view=archived"}
              aria-current={view === option ? "true" : undefined}
              className={`rounded px-2.5 py-1 ${view === option ? "bg-hover text-ink" : "text-ink-soft hover:text-ink"}`}
            >
              {option === "active" ? "Active" : "Archived"}
            </Link>
          ))}
        </nav>
        {projects.length > 0 && (
          <input
            type="search"
            aria-label="Search projects"
            placeholder="Search projects"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${controlClass} sm:max-w-60`}
          />
        )}
      </div>

      <p role="status" className={notice?.kind === "done" ? "text-ok mt-3" : "sr-only"}>
        {notice?.kind === "done" && notice.text}
      </p>
      {notice?.kind === "error" && (
        <p role="alert" className="text-danger mt-3">
          {notice.text}
        </p>
      )}

      {visible.length > 0 ? (
        <ul className="border-line mt-3 border-t">
          {visible.map((project) => (
            <ProjectRow key={project.id} project={project} onAction={handleAction} />
          ))}
        </ul>
      ) : (
        <p className="border-line text-ink-soft mt-3 border-t py-10">
          {projects.length > 0
            ? `No projects match “${search.trim()}”.`
            : view === "archived"
              ? "No archived projects. Archiving hides a project from the main list without deleting it."
              : "No projects yet. Create one to set up its canvas and open the editor."}
        </p>
      )}

      {dialog?.kind === "create" && (
        <CreateProjectDialog
          {...dialogProps}
          onCreated={(project) => router.push(`/projects/${project.id}`)}
        />
      )}
      {dialog?.kind === "rename" && (
        <RenameProjectDialog
          {...dialogProps}
          project={dialog.project}
          onRenamed={(project) => finish(`Renamed to “${project.name}”.`)}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteProjectDialog
          {...dialogProps}
          project={dialog.project}
          onDeleted={({ filesRemoved }) => {
            returnFocusTo.current = null;
            finish(
              filesRemoved
                ? `Deleted “${dialog.project.name}”.`
                : `Deleted “${dialog.project.name}”. Some files were in use and will be removed next time Breeldget starts.`,
            );
          }}
        />
      )}
    </>
  );
}
