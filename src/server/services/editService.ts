import "server-only";
import { randomUUID } from "node:crypto";
import type { Project } from "@/features/projects/schema";
import { countUses, createTimeline } from "@/features/timeline/operations";
import type { EditVersion, Timeline } from "@/features/timeline/schema";
import { findTimelineProblem } from "@/features/timeline/validate";
import { AppError } from "@/server/errors";
import type { AssetRepository } from "@/server/repositories/assetRepository";
import type { EditRepository } from "@/server/repositories/editRepository";
import type { ProjectService } from "./projectService";

export function createEditService({
  repository,
  assets,
  projects,
  now = () => new Date(),
}: {
  repository: EditRepository;
  assets: Pick<AssetRepository, "listByProject">;
  projects: Pick<ProjectService, "get" | "touch">;
  now?: () => Date;
}) {
  /** The project's settings decide the canvas, so a timeline can never disagree with them. */
  const withCanvas = (timeline: Timeline, { settings }: Project): Timeline => {
    const { width, height, frameRate } = settings;
    return { ...timeline, width, height, frameRate };
  };

  return {
    /** The edit being worked on: the newest one, or a new empty one for a new project. */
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

    saveTimeline(
      projectId: string,
      editId: string,
      { revision, timeline }: { revision: number; timeline: Timeline },
    ): EditVersion {
      const project = projects.get(projectId);
      const edit = repository.listByProject(projectId).find((item) => item.id === editId);
      if (!edit) throw new AppError("not_found", "This edit doesn’t exist any more.");
      const problem = findTimelineProblem(timeline, assets.listByProject(projectId));
      if (problem) throw new AppError("invalid_input", problem);

      const saved = withCanvas(timeline, project);
      if (!repository.saveTimeline(editId, revision, saved)) {
        throw new AppError(
          "conflict",
          "This edit was changed in another tab. Reload this page to get the latest version.",
        );
      }
      projects.touch(projectId);
      return { ...edit, timeline: saved, revision: revision + 1 };
    },

    isAssetUsed: (projectId: string, assetId: string) =>
      repository.listByProject(projectId).some((edit) => countUses(edit.timeline, assetId) > 0),
  };
}

export type EditService = ReturnType<typeof createEditService>;
