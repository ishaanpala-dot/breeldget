import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CAPTION_STYLE } from "@/features/captions/styles";
import type { Asset } from "@/features/media/schema";
import { insertClip, updateTrack } from "@/features/timeline/operations";
import { addCaption } from "@/features/timeline/placed";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import { ProcessError } from "@/lib/ffmpeg/runProcess";
import { createAssetStorage } from "@/lib/filesystem/assetStorage";
import { createDataPaths } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import type { Renderer } from "@/lib/rendering/renderer";
import { createJobQueue } from "@/server/jobs/jobQueue";
import { createAssetRepository } from "@/server/repositories/assetRepository";
import { createEditRepository } from "@/server/repositories/editRepository";
import { createProjectRepository } from "@/server/repositories/projectRepository";
import { createRenderJobRepository } from "@/server/repositories/renderJobRepository";
import { createEditService } from "@/server/services/editService";
import { createExportService, readPngSize } from "@/server/services/exportService";
import { createProjectService } from "@/server/services/projectService";
import { makeTempDir } from "../helpers/tempDir";

let temp: ReturnType<typeof makeTempDir>;
let db: AppDatabase;
type Work = Renderer["render"];

/** Only the start of a PNG, which is all the service reads. */
function png(width: number, height: number, colourType = 6) {
  const bytes = Buffer.alloc(26);
  Buffer.from("89504e470d0a1a0a", "hex").copy(bytes);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes.writeUInt8(8, 24);
  bytes.writeUInt8(colourType, 25);
  return new Uint8Array(bytes);
}
const succeed: Work = async ({ workFolder, onProgress }) => {
  onProgress(0.5);
  const file = path.join(workFolder, "export.mp4");
  fs.writeFileSync(file, "video");
  return { file, sizeBytes: 5 };
};
const untilCancelled: Work = ({ signal }) =>
  new Promise((_resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error);
    signal.addEventListener("abort", () => reject(signal.reason as Error));
  });

async function setUp(work: Work) {
  const paths = createDataPaths(temp.dir);
  db = openDatabase(paths.database);
  const assets = createAssetRepository(db);
  const repository = createRenderJobRepository(db);
  const jobs = createJobQueue();
  const projects = createProjectService({
    repository: createProjectRepository(db),
    storage: createProjectStorage(paths),
  });
  const edits = createEditService({
    repository: createEditRepository(db),
    assets,
    projects,
    hasExports: repository.existsForEdit,
  });
  const render = vi.fn(work);
  const exports = createExportService({
    repository,
    assets,
    edits,
    projects,
    storage: createAssetStorage(paths),
    renderer: { render },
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
    proxyPath: null,
    metadata: {
      container: "mp4",
      audioCodec: "aac",
      rotation: 0,
      variableFrameRate: false,
      hdr: false,
    },
    createdAt: new Date().toISOString(),
  };
  assets.insert(asset);
  const empty = edits.getCurrent(projectId);
  const captionId = randomUUID();
  const timeline = addCaption(
    insertClip(empty.timeline, asset, 0, randomUUID()),
    0,
    captionId,
    DEFAULT_CAPTION_STYLE,
  );
  const { revision } = edits.saveTimeline(projectId, empty.id, { revision: 0, timeline });
  const options = { editId: empty.id, revision, quality: "high" as const };
  const captions = new Map([[captionId, png(1080, 1920)]]);
  return {
    projectId,
    asset,
    repository,
    edits,
    timeline,
    exports,
    render,
    jobs,
    options,
    captions,
  };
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

describe("export service", () => {
  it("exports, keeps every file, and deletes only the one asked for", async () => {
    const { projectId, exports, jobs, options, captions } = await setUp(succeed);
    const first = exports.start(projectId, options, captions);
    expect(first).toMatchObject({
      status: expect.stringMatching(/queued|running/),
      durationMs: 4000,
    });
    await jobs.whenIdle();
    exports.start(projectId, { ...options, quality: "small" }, captions);
    await jobs.whenIdle();
    const list = exports.list(projectId);
    expect(list).toHaveLength(2);
    expect(list.every((job) => job.status === "succeeded" && job.progress === 1)).toBe(true);
    const files = list.map((job) => exports.getFile(projectId, job.id));
    expect(new Set(files).size).toBe(2);
    await exports.delete(projectId, first.id);
    expect(files.filter((file) => fs.existsSync(file))).toHaveLength(1);
    expect(exports.list(projectId)).toHaveLength(1);
  });

  it("refuses an out-of-date edit, an empty one, and bad caption pictures", async () => {
    const { projectId, edits, timeline, exports, render, options, captions, jobs } =
      await setUp(succeed);
    const start =
      (change = {}, pictures = captions) =>
      () =>
        exports.start(projectId, { ...options, ...change }, pictures);
    expect(start({ revision: 0 })).toThrow(/another tab/);
    expect(start({ editId: randomUUID() })).toThrow(/doesn’t exist/);
    expect(start({}, new Map())).toThrow(/caption/);
    const [id] = captions.keys();
    expect(start({}, new Map([[id!, png(1080, 1080)]]))).toThrow(/caption/);
    expect(start({}, new Map([[id!, new Uint8Array(100)]]))).toThrow(/caption/);
    expect(render).not.toHaveBeenCalled();
    // Hidden captions need no pictures.
    const hidden = updateTrack(timeline, "captions", { muted: true });
    const saved = edits.saveTimeline(projectId, options.editId, { revision: 1, timeline: hidden });
    exports.start(projectId, { ...options, revision: saved.revision }, new Map());
    await jobs.whenIdle();
    const none = {
      ...timeline,
      durationMs: 0,
      tracks: timeline.tracks.map((t) => ({ ...t, clips: [] })),
    };
    const cleared = edits.saveTimeline(projectId, options.editId, { revision: 2, timeline: none });
    expect(start({ revision: cleared.revision })).toThrow(/Add footage/);
  });

  it("runs one export at a time, protects its files, and leaves nothing when cancelled", async () => {
    const { projectId, asset, exports, options, captions } = await setUp(untilCancelled);
    const job = exports.start(projectId, options, captions);
    expect(() => exports.start(projectId, options, captions)).toThrow(/already being exported/);
    expect(() => exports.getFile(projectId, job.id)).toThrow(/isn’t finished/);
    expect(() => exports.checkNotReading(asset.id)).toThrow(/being exported/);
    await exports.delete(projectId, job.id);
    expect(exports.list(projectId)).toEqual([]);
    expect(() => exports.checkNotReading(asset.id)).not.toThrow();
    expect(fs.readdirSync(path.join(temp.dir, "cache", "work"))).toEqual([]);
  });

  it.each([
    [new ProcessError("ffmpeg", 1, "av_write: No space left on device"), /free disk space/],
    [new Error("secret detail"), /stopped unexpectedly/],
  ])("explains a failure", async (problem, message) => {
    const { projectId, exports, jobs, options, captions } = await setUp(() =>
      Promise.reject(problem),
    );
    exports.start(projectId, options, captions);
    await jobs.whenIdle();
    const [job] = exports.list(projectId);
    expect(job).toMatchObject({ status: "failed", error: expect.stringMatching(message) });
    expect(job!.error).not.toContain("secret");
  });

  it("says so if Breeldget closed part-way", async () => {
    const { projectId, exports, repository, jobs, options, captions } = await setUp(succeed);
    const job = exports.start(projectId, options, captions);
    await jobs.whenIdle();
    repository.update(job.id, { status: "running", outputPath: null, sizeBytes: null });
    exports.failInterrupted();
    expect(exports.list(projectId)[0]).toMatchObject({
      status: "failed",
      error: expect.stringMatching(/closed before/),
    });
  });

  it("reads the size of a real, see-through PNG only", () => {
    expect(readPngSize(png(12, 34, 2))).toBeNull();
    expect(readPngSize(png(12, 34))).toEqual({ width: 12, height: 34 });
    expect(readPngSize(new Uint8Array(5))).toBeNull();
  });
});
