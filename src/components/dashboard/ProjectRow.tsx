"use client";

import { MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { describeCanvas, PLATFORM_LABELS } from "@/features/projects/format";
import type { Project } from "@/features/projects/schema";

export type ProjectAction = "rename" | "archive" | "restore" | "delete";

// A fixed locale, so the server and the browser always produce the same text.
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export const menuButtonId = (projectId: string) => `project-menu-${projectId}`;

export function ProjectRow({
  project,
  onAction,
}: {
  project: Project;
  onAction: (action: ProjectAction, project: Project) => void;
}) {
  const items: { action: ProjectAction; label: string; danger?: boolean }[] = [
    { action: "rename", label: "Rename" },
    project.archivedAt
      ? { action: "restore", label: "Restore" }
      : { action: "archive", label: "Archive" },
    { action: "delete", label: "Delete…", danger: true },
  ];

  return (
    <li className="border-line hover:bg-panel relative flex items-center gap-4 border-b py-3 pr-2 pl-3">
      <div className="min-w-0 flex-1">
        {/* The link's ::after covers the row, so clicking anywhere on it opens the project. */}
        <Link
          href={`/projects/${project.id}`}
          className="block truncate font-medium after:absolute after:inset-0"
        >
          {project.name}
        </Link>
        <p className="text-ink-faint mt-0.5 truncate">
          {PLATFORM_LABELS[project.settings.platform]}, {describeCanvas(project.settings)},{" "}
          {project.settings.frameRate} fps
        </p>
      </div>
      <p className="text-ink-faint hidden shrink-0 sm:block">
        Edited{" "}
        <time dateTime={project.updatedAt}>{dateFormat.format(new Date(project.updatedAt))}</time>
      </p>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          id={menuButtonId(project.id)}
          aria-label={`Actions for ${project.name}`}
          className="text-ink-soft hover:bg-hover hover:text-ink relative z-10 grid size-8 place-items-center rounded"
        >
          <MoreHorizontal size={18} aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="border-line bg-raised z-30 min-w-36 rounded-md border p-1 shadow-xl"
          >
            {items.map(({ action, label, danger }) => (
              <DropdownMenu.Item
                key={action}
                onSelect={() => onAction(action, project)}
                className={`data-highlighted:bg-hover rounded px-2.5 py-1.5 outline-none ${danger ? "text-danger" : ""}`}
              >
                {label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </li>
  );
}
