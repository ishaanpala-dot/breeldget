import "server-only";
import { randomUUID } from "node:crypto";
import {
  type CreateProjectInput,
  DEFAULT_PROJECT_SETTINGS,
  type Project,
  projectSchema,
  type UpdateProjectInput,
} from "@/features/projects/schema";
import type { ProjectStorage } from "@/lib/filesystem/projectStorage";
import { idSchema } from "@/lib/validation/primitives";
import { AppError } from "@/server/errors";
import type { ProjectRepository } from "@/server/repositories/projectRepository";

export function createProjectService({
  repository,
  storage,
  mediaWork,
  now = () => new Date(),
}: {
  repository: ProjectRepository;
  storage: ProjectStorage;
  /** Conversions hold files open, which would block moving the project's folder. */
  mediaWork?: { stop: (id: string) => Promise<void>; resume: (id: string) => void };
  now?: () => Date;
}) {
  function get(id: string): Project {
    const project = idSchema.safeParse(id).success ? repository.find(id) : null;
    if (!project) throw new AppError("not_found", "This project doesn’t exist or was deleted.");
    return project;
  }

  return {
    get,

    list: (filter: { archived: boolean } = { archived: false }) => repository.list(filter),

    async create(input: CreateProjectInput): Promise<Project> {
      const timestamp = now().toISOString();
      const project = projectSchema.parse({
        id: randomUUID(),
        name: input.name,
        settings: { ...DEFAULT_PROJECT_SETTINGS, ...input.settings },
        createdAt: timestamp,
        updatedAt: timestamp,
        archivedAt: null,
      });
      await storage.createFolders(project.id);
      try {
        repository.insert(project);
      } catch (error) {
        await storage.discardNew(project.id);
        throw error;
      }
      return project;
    },

    update(id: string, { name, settings, archived }: UpdateProjectInput): Project {
      const current = get(id);
      const timestamp = now().toISOString();
      const edited = name !== undefined || settings !== undefined;
      const project = projectSchema.parse({
        ...current,
        name: name ?? current.name,
        settings: { ...current.settings, ...settings },
        // Archiving isn't an edit, so it leaves the "last edited" time alone.
        updatedAt: edited ? timestamp : current.updatedAt,
        archivedAt:
          archived === undefined
            ? current.archivedAt
            : archived
              ? (current.archivedAt ?? timestamp)
              : null,
      });
      repository.update(project);
      return project;
    },

    /** Records that something in the project changed. */
    touch(id: string) {
      repository.update({ ...get(id), updatedAt: now().toISOString() });
    },

    /** Permanently deletes a project and its files. */
    async delete(id: string): Promise<{ filesRemoved: boolean }> {
      get(id);
      await mediaWork?.stop(id);
      try {
        await storage.moveToTrash(id);
      } catch (error) {
        mediaWork?.resume(id);
        throw new AppError(
          "conflict",
          "Some of this project’s files are open in another program. Close them and try again. Nothing was deleted.",
          { cause: error },
        );
      }
      try {
        repository.delete(id);
      } catch (error) {
        await storage.restoreFromTrash(id);
        mediaWork?.resume(id);
        throw error;
      }
      try {
        await storage.emptyTrash(id);
        return { filesRemoved: true };
      } catch {
        // The project is gone; `finishInterruptedDeletes` removes the rest at next start.
        return { filesRemoved: false };
      }
    },

    /** If Breeldget closed in the middle of a delete, either undo it or finish it. */
    async finishInterruptedDeletes(): Promise<void> {
      for (const id of await storage.listTrash()) {
        if (repository.find(id)) await storage.restoreFromTrash(id);
        else await storage.emptyTrash(id);
      }
    },
  };
}

export type ProjectService = ReturnType<typeof createProjectService>;
