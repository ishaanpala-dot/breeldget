import "server-only";
import { getEnv } from "@/lib/config/env";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import { createDataPaths } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import { createProjectRepository } from "./repositories/projectRepository";
import { createProjectService, type ProjectService } from "./services/projectService";

type Container = { db: AppDatabase; projects: ProjectService };

// Kept on globalThis so reloading code in development doesn't open a second connection.
const holder = globalThis as typeof globalThis & { __breeldget?: Promise<Container> };

async function start(): Promise<Container> {
  const paths = createDataPaths(getEnv().BREELDGET_DATA_DIR);
  const db = openDatabase(paths.database);
  const projects = createProjectService({
    repository: createProjectRepository(db),
    storage: createProjectStorage(paths),
  });
  await projects.finishInterruptedDeletes().catch((error: unknown) => {
    console.error("Couldn't finish an earlier delete. Will try again at next start.", error);
  });
  return { db, projects };
}

export function getContainer(): Promise<Container> {
  holder.__breeldget ??= start().catch((error: unknown) => {
    // Let the next request try again instead of remembering the failure.
    holder.__breeldget = undefined;
    throw error;
  });
  return holder.__breeldget;
}

export const getProjectService = async () => (await getContainer()).projects;
