import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Asset } from "@/features/media/schema";
import { buildSegments } from "@/features/speech/transcript";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import { createAssetStorage } from "@/lib/filesystem/assetStorage";
import { createDataPaths } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import type { Transcriber } from "@/lib/speech/whisper";
import { AppError } from "@/server/errors";
import { createJobQueue } from "@/server/jobs/jobQueue";
import { createAssetRepository } from "@/server/repositories/assetRepository";
import { createProjectRepository } from "@/server/repositories/projectRepository";
import { createTranscriptRepository } from "@/server/repositories/transcriptRepository";
import { createProjectService } from "@/server/services/projectService";
import { createTranscriptService } from "@/server/services/transcriptService";
import { makeTempDir } from "../helpers/tempDir";

let temp: ReturnType<typeof makeTempDir>;
let db: AppDatabase;
type Work = Transcriber["transcribe"];

const hello: Work = async ({ assetId, onProgress }) => {
  onProgress(1);
  const words = [{ startMs: 0, endMs: 500, text: "Hello." }];
  return { language: "en", segments: buildSegments(assetId, words, words, "en", randomUUID) };
};
const untilCancelled: Work = ({ signal }) =>
  new Promise((_resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error);
    signal.addEventListener("abort", () => reject(signal.reason as Error));
  });

async function setUp(work: Work, overrides: Partial<Asset> = {}) {
  const paths = createDataPaths(temp.dir);
  db = openDatabase(paths.database);
  const assets = createAssetRepository(db);
  const repository = createTranscriptRepository(db);
  const jobs = createJobQueue();
  const projects = createProjectService({
    repository: createProjectRepository(db),
    storage: createProjectStorage(paths),
  });
  const transcribe = vi.fn(work);
  const transcripts = createTranscriptService({
    repository,
    assets,
    projects,
    storage: createAssetStorage(paths),
    transcriber: { transcribe, getProblem: async () => null },
    jobs,
  });
  const { id: projectId } = await projects.create({ name: "Beach day" });
  const asset: Asset = {
    id: randomUUID(),
    projectId,
    kind: "video",
    originalName: "clip.mp4",
    storagePath: "projects/x/source/clip.mp4",
    durationMs: 4000,
    width: 1080,
    height: 1920,
    fps: 30,
    codec: "h264",
    audioPresent: true,
    status: "ready",
    error: null,
    sizeBytes: 1,
    thumbnailPath: null,
    proxyPath: "projects/x/proxies/clip.mp4",
    metadata: {
      container: "mp4",
      audioCodec: "aac",
      rotation: 0,
      variableFrameRate: false,
      hdr: false,
    },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
  assets.insert(asset);
  return { projectId, asset, assets, projects, repository, transcripts, transcribe, jobs };
}

beforeEach(() => {
  temp = makeTempDir();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
  temp.remove();
});

describe("transcript service", () => {
  it("listens once, keeps the result, and forgets it with its file", async () => {
    const { projectId, asset, assets, transcripts, transcribe, jobs } = await setUp(hello);
    expect(transcripts.start(projectId, asset.id).status).toMatch(/pending|processing/);
    await jobs.whenIdle();
    const [done] = transcripts.list(projectId);
    expect(done).toMatchObject({ status: "ready", language: "en", progress: 1 });
    expect(done!.segments[0]).toMatchObject({ text: "Hello.", confidence: 1 });
    expect(transcripts.start(projectId, asset.id)).toEqual(done);
    expect(transcribe).toHaveBeenCalledTimes(1);
    assets.delete(asset.id);
    expect(transcripts.list(projectId)).toEqual([]);
  });

  it("explains a failure without repeating what was said, and can try again", async () => {
    let attempts = 0;
    const flaky: Work = (input) => {
      if (attempts++ > 0) return hello(input);
      return Promise.reject(new AppError("unavailable", "The speech models aren’t installed."));
    };
    const { projectId, asset, transcripts, jobs } = await setUp(flaky);
    transcripts.start(projectId, asset.id);
    await jobs.whenIdle();
    expect(transcripts.list(projectId)[0]).toMatchObject({
      status: "failed",
      error: "The speech models aren’t installed.",
    });
    transcripts.start(projectId, asset.id);
    await jobs.whenIdle();
    expect(transcripts.list(projectId)[0]).toMatchObject({ status: "ready", error: null });
  });

  it("cancels unfinished work but keeps a finished transcript", async () => {
    const { projectId, asset, transcripts, transcribe, jobs } = await setUp(untilCancelled);
    transcripts.start(projectId, asset.id);
    await transcripts.cancel(projectId, asset.id);
    expect(transcripts.list(projectId)).toEqual([]);
    transcribe.mockImplementation(hello);
    transcripts.start(projectId, asset.id);
    await jobs.whenIdle();
    await transcripts.cancel(projectId, asset.id);
    expect(transcripts.list(projectId)).toHaveLength(1);
  });

  it("carries on after a restart", async () => {
    const { projectId, asset, repository, transcripts, jobs } = await setUp(hello);
    const createdAt = new Date().toISOString();
    const unfinished = { error: null, language: null, segments: [], createdAt };
    repository.put({ ...unfinished, assetId: asset.id, status: "processing" });
    transcripts.resumeWork();
    await jobs.whenIdle();
    expect(transcripts.list(projectId)[0]).toMatchObject({ status: "ready" });
  });

  it.each([
    [{ kind: "reference-video" as const }, /Only footage/],
    [{ audioPresent: false }, /no sound/],
    [{ status: "processing" as const }, /still being prepared/],
  ])("refuses %o", async (overrides, message) => {
    const { projectId, asset, transcripts, transcribe } = await setUp(hello, overrides);
    expect(() => transcripts.start(projectId, asset.id)).toThrow(message);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("refuses another project's file", async () => {
    const { asset, projects, transcripts } = await setUp(hello);
    const other = await projects.create({ name: "Other" });
    expect(() => transcripts.start(other.id, asset.id)).toThrow(/isn’t in the project/);
  });
});
