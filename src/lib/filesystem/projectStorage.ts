import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { idSchema } from "@/lib/validation/primitives";
import type { DataPaths } from "./paths";

/** Source footage and references are kept apart on disk as well as in the interface. */
const PROJECT_FOLDERS = ["source", "references", "thumbnails", "proxies", "exports"];

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Moves a folder. Returns false if there was nothing to move. */
async function moveFolder(from: string, to: string): Promise<boolean> {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

const removeFolder = (folder: string) =>
  fs.rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });

export function createProjectStorage(paths: DataPaths) {
  return {
    async createFolders(id: string) {
      const root = paths.project(id);
      await Promise.all(
        PROJECT_FOLDERS.map((folder) => fs.mkdir(path.join(root, folder), { recursive: true })),
      );
    },

    /** Undoes `createFolders` for a project that was never saved. */
    discardNew: (id: string) => removeFolder(paths.project(id)),

    // Deleting has two steps so a failure part-way never leaves a project without its media.
    moveToTrash: (id: string) => moveFolder(paths.project(id), paths.trashedProject(id)),
    restoreFromTrash: (id: string) => moveFolder(paths.trashedProject(id), paths.project(id)),
    emptyTrash: (id: string) => removeFolder(paths.trashedProject(id)),

    async listTrash(): Promise<string[]> {
      try {
        const names = await fs.readdir(paths.trash);
        return names.filter((name) => idSchema.safeParse(name).success);
      } catch (error) {
        if (isMissing(error)) return [];
        throw error;
      }
    },
  };
}

export type ProjectStorage = ReturnType<typeof createProjectStorage>;
