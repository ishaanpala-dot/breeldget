import "server-only";
import { getEnv } from "@/lib/config/env";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import { createMediaTools, type MediaTools } from "@/lib/ffmpeg/mediaTools";
import { createAssetStorage } from "@/lib/filesystem/assetStorage";
import { createDataPaths } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import { createJobQueue } from "./jobs/jobQueue";
import { createAssetRepository } from "./repositories/assetRepository";
import { createEditRepository } from "./repositories/editRepository";
import { createProjectRepository } from "./repositories/projectRepository";
import { type AssetService, createAssetService } from "./services/assetService";
import { createEditService, type EditService } from "./services/editService";
import { createProjectService, type ProjectService } from "./services/projectService";

type Container = {
  db: AppDatabase;
  projects: ProjectService;
  assets: AssetService;
  edits: EditService;
  tools: MediaTools;
};

// Kept on globalThis so reloading code in development doesn't open a second connection.
const holder = globalThis as typeof globalThis & { __breeldget?: Promise<Container> };

async function start(): Promise<Container> {
  const env = getEnv();
  const paths = createDataPaths(env.BREELDGET_DATA_DIR);
  const db = openDatabase(paths.database);
  const tools = createMediaTools({ ffmpeg: env.FFMPEG_PATH, ffprobe: env.FFPROBE_PATH });
  const projects: ProjectService = createProjectService({
    repository: createProjectRepository(db),
    storage: createProjectStorage(paths),
    mediaWork: { stop: (id) => assets.stopWork(id), resume: (id) => assets.resumeWork(id) },
  });
  const assetStorage = createAssetStorage(paths);
  const assetRepository = createAssetRepository(db);
  const edits = createEditService({
    repository: createEditRepository(db),
    assets: assetRepository,
    projects,
  });
  const assets = createAssetService({
    repository: assetRepository,
    isUsed: edits.isAssetUsed,
    storage: assetStorage,
    tools,
    jobs: createJobQueue(),
    projects,
    limits: {
      maxBytes: env.MAX_UPLOAD_MB * 1024 ** 2,
      maxDurationMs: env.MAX_MEDIA_DURATION_SECONDS * 1000,
    },
  });
  await projects.finishInterruptedDeletes().catch((error: unknown) => {
    console.error("Couldn't finish an earlier delete. Will try again at next start.", error);
  });
  await assetStorage.clearWork().catch((error: unknown) => {
    console.error("Couldn't clear unfinished files. Will try again at next start.", error);
  });
  assets.resumeWork();
  return { db, projects, assets, edits, tools };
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
export const getAssetService = async () => (await getContainer()).assets;
export const getEditService = async () => (await getContainer()).edits;
