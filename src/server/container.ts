import "server-only";
import path from "node:path";
import { getEnv } from "@/lib/config/env";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import { createMediaTools, type MediaTools } from "@/lib/ffmpeg/mediaTools";
import { createAssetStorage } from "@/lib/filesystem/assetStorage";
import { createDataPaths } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import { createRenderer } from "@/lib/rendering/renderer";
import { createWhisperTranscriber, type Transcriber } from "@/lib/speech/whisper";
import { createJobQueue } from "./jobs/jobQueue";
import { createAssetRepository } from "./repositories/assetRepository";
import { createEditRepository } from "./repositories/editRepository";
import { createProjectRepository } from "./repositories/projectRepository";
import { createRenderJobRepository } from "./repositories/renderJobRepository";
import { createTranscriptRepository } from "./repositories/transcriptRepository";
import { type AssetService, createAssetService } from "./services/assetService";
import { createEditService, type EditService } from "./services/editService";
import { createExportService, type ExportService } from "./services/exportService";
import { createProjectService, type ProjectService } from "./services/projectService";
import { createTranscriptService, type TranscriptService } from "./services/transcriptService";

type Container = {
  db: AppDatabase;
  projects: ProjectService;
  assets: AssetService;
  edits: EditService;
  exports: ExportService;
  transcripts: TranscriptService;
  tools: MediaTools;
  transcriber: Transcriber;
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
    mediaWork: {
      // Speech recognition and exports share the queue, so this stops them all.
      stop: (id) => assets.stopWork(id),
      resume: (id) => {
        assets.resumeWork(id);
        transcripts.resumeWork(id);
        exports.failInterrupted(id);
      },
    },
  });
  const assetStorage = createAssetStorage(paths);
  const assetRepository = createAssetRepository(db);
  const edits = createEditService({
    repository: createEditRepository(db),
    assets: assetRepository,
    projects,
  });
  const jobs = createJobQueue();
  const transcriber = createWhisperTranscriber({
    ffmpeg: env.FFMPEG_PATH,
    modelsDir: path.resolve(env.SPEECH_MODELS_DIR ?? path.join(paths.root, "models")),
  });
  const transcripts = createTranscriptService({
    repository: createTranscriptRepository(db),
    assets: assetRepository,
    projects,
    storage: assetStorage,
    transcriber,
    jobs,
  });
  const exports = createExportService({
    repository: createRenderJobRepository(db),
    assets: assetRepository,
    edits,
    projects,
    storage: assetStorage,
    renderer: createRenderer({ ffmpeg: env.FFMPEG_PATH, tools }),
    jobs,
  });
  const assets = createAssetService({
    repository: assetRepository,
    isUsed: edits.isAssetUsed,
    storage: assetStorage,
    tools,
    releaseFile: async (assetId) => {
      exports.checkNotReading(assetId);
      await transcripts.release(assetId);
    },
    jobs,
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
  transcripts.resumeWork();
  exports.failInterrupted();
  return { db, projects, assets, edits, exports, transcripts, tools, transcriber };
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
export const getTranscriptService = async () => (await getContainer()).transcripts;
export const getExportService = async () => (await getContainer()).exports;
export const getEditService = async () => (await getContainer()).edits;
