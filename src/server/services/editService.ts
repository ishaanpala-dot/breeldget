import "server-only";
import { randomUUID } from "node:crypto";
import type { AiNotes } from "@/features/ai/schema";
import type { Project } from "@/features/projects/schema";
import { countUses, createTimeline } from "@/features/timeline/operations";
import type { EditSummary, EditVersion, Timeline } from "@/features/timeline/schema";
import { findTimelineProblem } from "@/features/timeline/validate";
import { AppError } from "@/server/errors";
import type { AssetRepository } from "@/server/repositories/assetRepository";
import type { EditRepository } from "@/server/repositories/editRepository";
import type { ProjectService } from "./projectService";

export function createEditService({
  repository,
  assets,
  projects,
  hasExports,
  now = () => new Date(),
}: {
  repository: EditRepository;
  assets: Pick<AssetRepository, "listByProject">;
  projects: Pick<ProjectService, "get" | "touch">;
  /** Deleting an edit would lose track of the videos made from it. */
  hasExports: (editId: string) => boolean;
  now?: () => Date;
}) {
  /** The project's settings decide the canvas, so a timeline can never disagree with them. */
  const withCanvas = (timeline: Timeline, { settings }: Project): Timeline => {
    const { width, height, frameRate } = settings;
    return { ...timeline, width, height, frameRate };
  };

  function find(projectId: string, editId: string): EditVersion {
    const edit = repository.listByProject(projectId).find((item) => item.id === editId);
    if (!edit) throw new AppError("not_found", "This edit doesn’t exist any more.");
    return edit;
  }

  return {
    /** The edit worked on most recently, or a new empty one for a new project. */
    getCurrent(projectId: string): EditVersion {
      const project = projects.get(projectId);
      const existing = repository.listByProject(projectId)[0];
      if (existing) return { ...existing, timeline: withCanvas(existing.timeline, project) };
      const { width, height, frameRate } = project.settings;
      const edit: EditVersion = {
        id: randomUUID(),
        projectId,
        name: "Edit 1",
        createdAt: now().toISOString(),
        brief: "",
        timeline: createTimeline({ width, height, frameRate }, randomUUID),
        status: "draft",
        revision: 0,
      };
      repository.insert(edit);
      return edit;
    },

    get(projectId: string, editId: string): EditVersion {
      const project = projects.get(projectId);
      const edit = find(projectId, editId);
      return { ...edit, timeline: withCanvas(edit.timeline, project) };
    },

    /** Oldest first, so the list keeps its order while the user works. */
    list(projectId: string): EditSummary[] {
      projects.get(projectId);
      return repository
        .listByProject(projectId)
        .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(({ id, name, createdAt, timeline, ai }) => ({
          id,
          name,
          createdAt,
          durationMs: timeline.durationMs,
          byAi: ai !== undefined,
        }));
    },

    /** Saves an edit the AI made beside the others. It never replaces one. */
    addFromAi(
      projectId: string,
      { brief, timeline, ai }: { brief: string; timeline: Timeline; ai: AiNotes },
    ): EditVersion {
      const project = projects.get(projectId);
      const problem = findTimelineProblem(timeline, assets.listByProject(projectId));
      if (problem) throw new AppError("invalid_input", problem);
      const numbers = repository
        .listByProject(projectId)
        .map(({ name }) => Number(/^AI edit (\d+)$/.exec(name)?.[1] ?? 0));
      const edit: EditVersion = {
        id: randomUUID(),
        projectId,
        name: `AI edit ${Math.max(0, ...numbers) + 1}`,
        createdAt: now().toISOString(),
        brief,
        timeline: withCanvas(timeline, project),
        status: "draft",
        revision: 0,
        ai,
      };
      repository.insert(edit);
      projects.touch(projectId);
      return edit;
    },

    delete(projectId: string, editId: string) {
      projects.get(projectId);
      const edit = find(projectId, editId);
      if (repository.listByProject(projectId).length === 1) {
        throw new AppError("conflict", "A project needs at least one edit.");
      }
      if (hasExports(editId)) {
        throw new AppError(
          "conflict",
          `Videos were exported from “${edit.name}”. Delete those exports first.`,
        );
      }
      repository.delete(editId);
      projects.touch(projectId);
    },

    saveTimeline(
      projectId: string,
      editId: string,
      { revision, timeline }: { revision: number; timeline: Timeline },
    ): EditVersion {
      const project = projects.get(projectId);
      const edit = find(projectId, editId);
      const problem = findTimelineProblem(timeline, assets.listByProject(projectId));
      if (problem) throw new AppError("invalid_input", problem);

      const saved = withCanvas(timeline, project);
      const updatedAt = now().toISOString();
      if (!repository.saveTimeline(editId, revision, saved, updatedAt)) {
        throw new AppError(
          "conflict",
          "This edit was changed in another tab. Reload this page to get the latest version.",
        );
      }
      projects.touch(projectId);
      return { ...edit, timeline: saved, revision: revision + 1, updatedAt };
    },

    /** The name of an edit that uses this file, if any does. */
    findUse: (projectId: string, assetId: string): string | null =>
      repository.listByProject(projectId).find((edit) => countUses(edit.timeline, assetId) > 0)
        ?.name ?? null,
  };
}

export type EditService = ReturnType<typeof createEditService>;
