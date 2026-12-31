import "server-only";
import path from "node:path";
import { idSchema } from "@/lib/validation/primitives";

/** Joins path parts under `root`, refusing anything that would land outside it. */
export function resolveInside(root: string, ...parts: string[]): string {
  const base = path.resolve(root);
  const target = path.resolve(base, ...parts);
  const relative = path.relative(base, target);
  if (relative === "" || relative.split(path.sep)[0] === ".." || path.isAbsolute(relative)) {
    throw new Error("Refused a path outside the managed folder");
  }
  return target;
}

export function createDataPaths(dataDir: string) {
  const root = path.resolve(dataDir);
  const forProject = (area: "projects" | "trash", id: string) =>
    resolveInside(root, area, idSchema.parse(id));
  return {
    root,
    database: resolveInside(root, "breeldget.db"),
    trash: resolveInside(root, "trash"),
    /** Unfinished uploads and conversions. Emptied at every start. */
    work: resolveInside(root, "cache", "work"),
    project: (id: string) => forProject("projects", id),
    trashedProject: (id: string) => forProject("trash", id),
    /** Finds a file from the relative path kept in the database. */
    stored: (relativePath: string) => resolveInside(root, relativePath),
    /** The relative path to keep in the database for a project's file. */
    toStore: (projectId: string, ...parts: string[]) =>
      ["projects", idSchema.parse(projectId), ...parts].join("/"),
  };
}

export type DataPaths = ReturnType<typeof createDataPaths>;
