import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createOllamaServer } from "@/lib/ai/ollamaServer";
import { createOllamaPlanner, type EditPlanner } from "@/lib/ai/ollama";
import aiDefaults from "@/lib/config/aiDefaults.json";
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
import { createDraftService, type DraftService } from "./services/draftService";
import { createEditService, type EditService } from "./services/editService";
import { createExportService, type ExportService } from "./services/exportService";
import { createProjectService, type ProjectService } from "./services/projectService";
import { createTranscriptService, type TranscriptService } from "./services/transcriptService";

type Container = {
  db: AppDatabase;
  projects: ProjectService;
  assets: AssetService;
  drafts: DraftService;
  edits: EditService;
  exports: ExportService;
  transcripts: TranscriptService;
  tools: MediaTools;
  transcriber: Transcriber;
  planner: EditPlanner;
};

// Kept on globalThis so reloading code in development doesn't open a second connection.
const holder = globalThis as typeof globalThis & { __breeldget?: Promise<Container> };

/** Where Ollama's installers put it. */
const findOllama = () =>
  [
    path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Ollama", "ollama.exe"),
    "/usr/local/bin/ollama",
    "/opt/homebrew/bin/ollama",
    "/usr/bin/ollama",
  ].find((place) => fs.existsSync(place)) ?? null;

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
        drafts.forget(id);
      },
    },
  });
  const assetStorage = createAssetStorage(paths);
  const assetRepository = createAssetRepository(db);
  const renderJobRepository = createRenderJobRepository(db);
  const edits = createEditService({
    repository: createEditRepository(db),
    assets: assetRepository,
    projects,
    hasExports: renderJobRepository.existsForEdit,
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
    repository: renderJobRepository,
    assets: assetRepository,
    edits,
    projects,
    storage: assetStorage,
    renderer: createRenderer({ ffmpeg: env.FFMPEG_PATH, tools }),
    jobs,
  });
  const ownUrl = aiDefaults.url;
  const planner = createOllamaPlanner({
    url: env.OLLAMA_URL ?? ownUrl,
    model: env.AI_MODEL,
    // An address in the settings means somebody else is in charge of starting it.
    ...(env.OLLAMA_URL
      ? {}
      : {
          ensureRunning: createOllamaServer({
            url: ownUrl,
            program: env.OLLAMA_PATH ?? findOllama(),
          }),
        }),
  });
  const drafts = createDraftService({
    assets: assetRepository,
    edits,
    jobs,
    planner,
    projects,
    storage: assetStorage,
    tools,
    transcripts,
  });
  const assets = createAssetService({
    repository: assetRepository,
    findUse: edits.findUse,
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
  return { db, projects, assets, drafts, edits, exports, transcripts, tools, transcriber, planner };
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
export const getDraftService = async () => (await getContainer()).drafts;
export const getEditService = async () => (await getContainer()).edits;
