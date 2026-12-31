import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DraftInput } from "@/features/ai/schema";
import type { Asset } from "@/features/media/schema";
import { buildSegments } from "@/features/speech/transcript";
import { getTrack, getVideoTrack } from "@/features/timeline/operations";
import type { EditPlanner } from "@/lib/ai/ollama";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import type { MediaTools } from "@/lib/ffmpeg/mediaTools";
import { createAssetStorage } from "@/lib/filesystem/assetStorage";
import { createDataPaths } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import type { Transcriber } from "@/lib/speech/whisper";
import { AppError } from "@/server/errors";
import { createJobQueue } from "@/server/jobs/jobQueue";
import { createAssetRepository } from "@/server/repositories/assetRepository";
import { createEditRepository } from "@/server/repositories/editRepository";
import { createProjectRepository } from "@/server/repositories/projectRepository";
import { createTranscriptRepository } from "@/server/repositories/transcriptRepository";
import { createDraftService } from "@/server/services/draftService";
import { createEditService } from "@/server/services/editService";
import { createProjectService } from "@/server/services/projectService";
import { createTranscriptService } from "@/server/services/transcriptService";
import { makeTempDir } from "../helpers/tempDir";

let temp: ReturnType<typeof makeTempDir>;
let db: AppDatabase;

/** Hears two sentences in every file. */
const hear: Transcriber["transcribe"] = async ({ assetId }) => {
  const words = ["One", "two.", "Three", "four."].map((text, index) => ({
    startMs: index * 1000,
    endMs: index * 1000 + 1000,
    text,
  }));
  return { language: "en", segments: buildSegments(assetId, words, words, "en", randomUUID) };
};
const untilCancelled = ({ signal }: { signal: AbortSignal }) =>
  new Promise<never>((_resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error);
    signal.addEventListener("abort", () => reject(signal.reason as Error));
  });

async function setUp(
  options: { choose?: EditPlanner["choose"]; hear?: Transcriber["transcribe"] } = {},
) {
  const paths = createDataPaths(temp.dir);
  db = openDatabase(paths.database);
  const assets = createAssetRepository(db);
  const jobs = createJobQueue();
  const storage = createAssetStorage(paths);
  const projects = createProjectService({
    repository: createProjectRepository(db),
    storage: createProjectStorage(paths),
  });
  const edits = createEditService({
    repository: createEditRepository(db),
    assets,
    projects,
    hasExports: () => false,
  });
  const transcripts = createTranscriptService({
    repository: createTranscriptRepository(db),
    assets,
    projects,
    storage,
    transcriber: { transcribe: options.hear ?? hear, getProblem: async () => null },
    jobs,
  });
  const choose = vi.fn(
    options.choose ??
      (async () => [{ moment: 2, reason: "Best line", role: "main point" as const }]),
  );
  const describe = vi.fn(async () => "Waves on a beach");
  const getProblem = vi.fn(async (): Promise<string | null> => null);
  const makePicture = vi.fn<MediaTools["makePicture"]>(async () => new Uint8Array());
  const drafts = createDraftService({
    assets,
    edits,
    jobs,
    planner: { model: "test-model", choose, describe, getProblem },
    projects,
    storage,
    tools: { findSilences: async () => [], makePicture },
    transcripts,
  });
  const { id: projectId } = await projects.create({ name: "Tips" });
  let added = 0;
  const add = (change: Partial<Asset> = {}): Asset => {
    const asset: Asset = {
      id: randomUUID(),
      projectId,
      kind: "video",
      originalName: "talk.mp4",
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
      // In the order they were added, however quickly that was.
      createdAt: new Date(Date.UTC(2026, 0, 1) + added++).toISOString(),
      ...change,
    };
    assets.insert(asset);
    return asset;
  };
  const ask = (files: Asset[], change: Partial<DraftInput> = {}): DraftInput => ({
    brief: "My tips",
    targetMs: 2_000,
    assetIds: files.map((file) => file.id),
    captions: true,
    musicId: null,
    ...change,
  });
  return { projectId, add, ask, choose, makePicture, drafts, edits, getProblem, jobs, transcripts };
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

describe("draft service", () => {
  it("listens, asks the AI, and saves a new edit without touching the user's", async () => {
    const { projectId, add, ask, choose, drafts, edits, jobs } = await setUp();
    const mine = edits.getCurrent(projectId);
    const talk = add();
    const music = add({ kind: "audio", originalName: "song.mp3", durationMs: 9000 });
    const started = await drafts.start(projectId, ask([talk], { musicId: music.id }));
    expect(started).toMatchObject({ status: "listening", editId: null });
    await jobs.whenIdle();

    const draft = drafts.get(projectId)!;
    expect(draft).toMatchObject({ status: "ready", progress: 1, error: null });
    expect(choose.mock.calls[0]![0].moments.map((moment) => moment.speech)).toEqual([
      "One two.",
      "Three four.",
    ]);
    const edit = edits.get(projectId, draft.editId!);
    const [clip] = getVideoTrack(edit.timeline).clips;
    expect(clip).toMatchObject({ assetId: talk.id, sourceInMs: 2000, sourceOutMs: 4000 });
    expect(getTrack(edit.timeline, "captions").clips.map(({ text }) => text)).toEqual([
      "Three four.",
    ]);
    expect(getTrack(edit.timeline, "audio").clips).toHaveLength(1);
    expect(edit.ai).toEqual({
      model: "test-model",
      targetMs: 2000,
      reasons: [{ clipId: clip!.id, reason: "Best line" }],
      warnings: [],
    });
    expect(edits.get(projectId, mine.id)).toEqual(mine);
    await drafts.cancel(projectId);
    expect(drafts.get(projectId)).toBeNull();
    expect(edits.list(projectId)).toHaveLength(2);
  });

  it("looks where nobody speaks, and warns about what it didn't hear, use or fit", async () => {
    const { projectId, add, ask, choose, makePicture, drafts, edits, jobs } = await setUp({
      choose: async () => [{ moment: 3, reason: "Scenery", role: "main point" as const }],
    });
    const files = [add(), add({ originalName: "view.mp4", audioPresent: false })];
    await drafts.start(projectId, ask(files, { targetMs: 30_000 }));
    await jobs.whenIdle();
    // Two sentences were heard, so only the silent file is looked at, once.
    expect(makePicture.mock.calls.map(([, , atMs]) => atMs)).toEqual([2000]);
    const { moments } = choose.mock.calls[0]![0];
    expect(moments.map(({ speech, picture }) => speech ?? picture)).toEqual([
      "One two.",
      "Three four.",
      "Waves on a beach",
    ]);
    const { warnings } = edits.get(projectId, drafts.get(projectId)!.editId!).ai!;
    expect(warnings).toEqual([
      "The edit is 4 seconds long. You asked for about 30.",
      "Nobody speaks in “view.mp4”, so the AI judged it from one picture per clip.",
      "Nothing was used from “talk.mp4”.",
    ]);
  });

  it("explains failures, never saves a broken edit, and can try again", async () => {
    let attempt = 0;
    const { projectId, add, ask, drafts, edits, jobs } = await setUp({
      choose: async () => {
        if (++attempt === 1) throw new Error("boom");
        return [{ moment: 1, reason: "", role: "main point" as const }];
      },
    });
    const talk = add();
    await drafts.start(projectId, ask([talk]));
    await jobs.whenIdle();
    expect(drafts.get(projectId)).toMatchObject({ status: "failed", editId: null });
    expect(drafts.get(projectId)!.error).toMatch(/stopped unexpectedly/);
    expect(edits.list(projectId)).toEqual([]);
    await drafts.start(projectId, ask([talk]));
    await jobs.whenIdle();
    expect(drafts.get(projectId)!.status).toBe("ready");
  });

  it("fails honestly when it can't hear the footage", async () => {
    const { projectId, add, ask, choose, drafts, jobs } = await setUp({
      hear: async () => {
        throw new AppError("unavailable", "The speech models aren’t installed.");
      },
    });
    await drafts.start(projectId, ask([add()]));
    await jobs.whenIdle();
    expect(drafts.get(projectId)!.error).toMatch(/“talk\.mp4”.*models aren’t installed/);
    expect(choose).not.toHaveBeenCalled();
  });

  it.each(["hear", "choose"] as const)("stops cleanly during %s", async (step) => {
    const { projectId, add, ask, drafts, edits, jobs, transcripts } = await setUp({
      [step]: untilCancelled,
    });
    await drafts.start(projectId, ask([add()]));
    if (step === "choose") {
      await vi.waitFor(() => expect(drafts.get(projectId)!.status).toBe("choosing"));
    }
    await expect(drafts.start(projectId, ask([]))).rejects.toThrow(/already being made/);
    await drafts.cancel(projectId);
    await jobs.whenIdle();
    expect(drafts.get(projectId)).toBeNull();
    expect(edits.list(projectId)).toEqual([]);
    // Finished listening is worth keeping. Unfinished listening ends with the draft.
    expect(transcripts.list(projectId)).toHaveLength(step === "choose" ? 1 : 0);
  });

  it("refuses files it can't use, and says when there is no AI", async () => {
    const { projectId, add, ask, drafts, getProblem } = await setUp();
    const start = (files: Asset[], change?: Partial<DraftInput>) =>
      drafts.start(projectId, ask(files, change));
    await expect(start([add({ kind: "reference-video" })])).rejects.toThrow(/Only footage/);
    await expect(start([add({ status: "processing" })])).rejects.toThrow(/still being prepared/);
    await expect(start([], { assetIds: [randomUUID()] })).rejects.toThrow(/aren’t in the project/);
    await expect(start([add()], { musicId: add().id })).rejects.toThrow(/music isn’t/);
    getProblem.mockResolvedValueOnce("Ollama isn’t installed.");
    await expect(start([add()])).rejects.toThrow("Ollama isn’t installed.");
    expect(drafts.get(projectId)).toBeNull();
  });
});
