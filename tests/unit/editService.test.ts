import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Asset } from "@/features/media/schema";
import { deleteClip, insertClip } from "@/features/timeline/operations";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import { createDataPaths } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import { createAssetRepository } from "@/server/repositories/assetRepository";
import { createEditRepository } from "@/server/repositories/editRepository";
import { createProjectRepository } from "@/server/repositories/projectRepository";
import { createEditService } from "@/server/services/editService";
import { createProjectService } from "@/server/services/projectService";
import { makeTempDir } from "../helpers/tempDir";

let temp: ReturnType<typeof makeTempDir>;
let db: AppDatabase;

function build() {
  const paths = createDataPaths(temp.dir);
  db = openDatabase(paths.database);
  const assets = createAssetRepository(db);
  const projects = createProjectService({
    repository: createProjectRepository(db),
    storage: createProjectStorage(paths),
  });
  const hasExports = vi.fn(() => false);
  const edits = createEditService({
    repository: createEditRepository(db),
    assets,
    projects,
    hasExports,
  });
  return { hasExports, assets, projects, edits };
}

const makeAsset = (projectId: string, overrides: Partial<Asset> = {}): Asset => ({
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
  ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  temp = makeTempDir();
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
  temp.remove();
});

describe("edit service", () => {
  it("creates one empty edit and keeps returning it", async () => {
    const { projects, edits } = build();
    const { id } = await projects.create({ name: "Beach day" });
    const edit = edits.getCurrent(id);
    expect(edit).toMatchObject({ revision: 0, timeline: { durationMs: 0, frameRate: 30 } });
    expect(edits.getCurrent(id)).toEqual(edit);
  });

  it("saves, survives a restart, and follows the project's canvas", async () => {
    const first = build();
    const { id } = await first.projects.create({ name: "Beach day" });
    const asset = makeAsset(id);
    first.assets.insert(asset);
    const edit = first.edits.getCurrent(id);
    const timeline = insertClip(edit.timeline, asset, 0, randomUUID());
    const saved = first.edits.saveTimeline(id, edit.id, { revision: 0, timeline });
    expect(saved.revision).toBe(1);
    db.close();

    const second = build();
    expect(second.edits.getCurrent(id)).toEqual(saved);
    expect(second.edits.findUse(id, asset.id)).toBe("Edit 1");
    second.projects.update(id, { settings: { width: 1920, height: 1080 } });
    expect(second.edits.getCurrent(id).timeline).toMatchObject({ width: 1920, height: 1080 });
  });

  it("refuses to overwrite a newer save", async () => {
    const { assets, projects, edits } = build();
    const { id } = await projects.create({ name: "Beach day" });
    const asset = makeAsset(id);
    assets.insert(asset);
    const { id: editId, timeline } = edits.getCurrent(id);
    const clipId = randomUUID();
    const mine = insertClip(timeline, asset, 0, clipId);
    edits.saveTimeline(id, editId, { revision: 0, timeline: mine });
    const stale = { revision: 0, timeline: deleteClip(mine, clipId) };
    expect(() => edits.saveTimeline(id, editId, stale)).toThrow(/another tab/);
    expect(edits.getCurrent(id).timeline).toEqual(mine);
  });

  it("refuses other projects' files, references and other projects' edits", async () => {
    const { assets, projects, edits } = build();
    const [mine, other] = await Promise.all([
      projects.create({ name: "Mine" }),
      projects.create({ name: "Other" }),
    ]);
    const foreign = makeAsset(other.id);
    const reference = makeAsset(mine.id, { kind: "reference-video" });
    assets.insert(foreign);
    assets.insert(reference);
    const edit = edits.getCurrent(mine.id);
    for (const source of [foreign, { ...reference, kind: "video" as const }]) {
      const timeline = insertClip(edit.timeline, source, 0, randomUUID());
      const save = () => edits.saveTimeline(mine.id, edit.id, { revision: 0, timeline });
      expect(save).toThrow(expect.objectContaining({ code: "invalid_input" }));
    }
    const input = { revision: 0, timeline: edit.timeline };
    expect(() => edits.saveTimeline(other.id, edit.id, input)).toThrow(/doesn’t exist/);
  });

  it("keeps the AI's edits beside the user's own, and opens the one last worked on", async () => {
    const { hasExports, assets, projects, edits } = build();
    const { id } = await projects.create({ name: "Beach day" });
    const asset = makeAsset(id);
    assets.insert(asset);
    const wait = () => vi.setSystemTime(Date.now() + 1000);
    const mine = edits.getCurrent(id);
    const clipId = randomUUID();
    const timeline = insertClip(mine.timeline, asset, 0, clipId);
    const ai = {
      model: "m",
      targetMs: 30_000,
      reasons: [{ clipId, reason: "Hook" }],
      warnings: [],
    };
    wait();
    const first = edits.addFromAi(id, { brief: "Tips", timeline, ai });
    wait();
    expect(edits.addFromAi(id, { brief: "Tips", timeline, ai }).name).toBe("AI edit 2");
    expect(edits.get(id, first.id)).toMatchObject({ name: "AI edit 1", brief: "Tips", ai });
    expect(edits.get(id, mine.id)).toEqual(mine);
    expect(edits.list(id).map(({ name, byAi }) => [name, byAi])).toEqual([
      ["Edit 1", false],
      ["AI edit 1", true],
      ["AI edit 2", true],
    ]);

    wait();
    edits.saveTimeline(id, mine.id, { revision: 0, timeline: mine.timeline });
    expect(edits.getCurrent(id).id).toBe(mine.id);

    hasExports.mockReturnValueOnce(true);
    expect(() => edits.delete(id, first.id)).toThrow(/Delete those exports first/);
    edits.delete(id, first.id);
    edits.delete(id, edits.list(id)[1]!.id);
    expect(() => edits.delete(id, mine.id)).toThrow(/at least one edit/);

    const unknown = insertClip(mine.timeline, makeAsset(id), 0, randomUUID());
    expect(() => edits.addFromAi(id, { brief: "Tips", timeline: unknown, ai })).toThrow();
    expect(edits.list(id)).toHaveLength(1);
  });

  it("goes when its project is deleted", async () => {
    const { projects, edits } = build();
    const { id } = await projects.create({ name: "Beach day" });
    edits.getCurrent(id);
    await projects.delete(id);
    expect(db.query.editVersions.findMany().sync()).toEqual([]);
  });
});
