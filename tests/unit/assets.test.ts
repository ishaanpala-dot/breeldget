import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AssetView } from "@/features/media/schema";
import { insertClip } from "@/features/timeline/operations";
import { hasFfmpeg, makeFixtures } from "../helpers/media";
import { makeTempDir } from "../helpers/tempDir";

const temp = makeTempDir();
const fixturesDir = makeTempDir();
const dataDir = path.join(temp.dir, "data");
const origin = "http://127.0.0.1:3000";

type Handler = (request: Request, context: { params: Promise<never> }) => Promise<Response>;
let routes: Record<"list" | "upload" | "item" | "retry" | "file", Record<string, Handler>>;
let fixture: (name: string) => string;
let projectId: string;
let container: Awaited<ReturnType<(typeof import("@/server/container"))["getContainer"]>>;

const call = (handler: Handler, params: object, init?: RequestInit, query = "") =>
  handler(new Request(`${origin}/x${query}`, init), { params: Promise.resolve(params as never) });

function upload(name: string, role = "source", options: { headers?: object; as?: string } = {}) {
  const query = `?${new URLSearchParams({ role, name: options.as ?? name })}`;
  const headers = { host: "127.0.0.1:3000", ...options.headers };
  const body = new Blob([fs.readFileSync(fixture(name))]).stream();
  const init = { method: "POST", headers, body, duplex: "half" } as RequestInit;
  return call(routes.upload.POST!, { projectId }, init, query);
}

async function importFile(name: string, role?: string): Promise<AssetView> {
  const response = await upload(name, role);
  const body = await response.json();
  expect(body.error).toBeUndefined();
  expect(response.status).toBe(201);
  return body.asset;
}

const list = async (): Promise<AssetView[]> =>
  (await (await call(routes.list.GET!, { projectId })).json()).assets;

async function whenDone(id: string): Promise<AssetView> {
  return vi.waitFor(
    async () => {
      const asset = (await list()).find((item) => item.id === id)!;
      expect(["ready", "failed"]).toContain(asset.status);
      return asset;
    },
    { timeout: 15_000, interval: 50 },
  );
}

const filesIn = (folder: string) =>
  fs.readdirSync(path.join(dataDir, "projects", projectId, folder));
const workFolders = () => {
  const folder = path.join(dataDir, "cache", "work");
  return fs.existsSync(folder) ? fs.readdirSync(folder) : [];
};

describe.skipIf(!hasFfmpeg())("importing media", { timeout: 20_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv("BREELDGET_DATA_DIR", dataDir);
    vi.stubEnv("MAX_UPLOAD_MB", "20");
    fixture = await makeFixtures(fixturesDir.dir);
    routes = {
      list: await import("@/app/api/projects/[projectId]/assets/route"),
      upload: await import("@/app/api/projects/[projectId]/assets/upload/route"),
      item: await import("@/app/api/projects/[projectId]/assets/[assetId]/route"),
      retry: await import("@/app/api/projects/[projectId]/assets/[assetId]/retry/route"),
      file: await import("@/app/api/projects/[projectId]/assets/[assetId]/file/[variant]/route"),
    } as unknown as typeof routes;
    container = await (await import("@/server/container")).getContainer();
    projectId = (await container.projects.create({ name: "Beach day" })).id;
  }, 30_000);

  afterAll(async () => {
    await container?.assets.stopWork(projectId);
    container?.db.close();
    temp.remove();
    fixturesDir.remove();
  });

  it("imports an MP4 with its details, thumbnail and a playable copy", async () => {
    const imported = await importFile("clip.mp4");
    expect(imported).toMatchObject({
      kind: "video",
      originalName: "clip.mp4",
      width: 1080,
      height: 1920,
      fps: 29.97,
      codec: "h264",
      audioPresent: true,
    });
    expect(Math.abs(imported.durationMs! - 2000)).toBeLessThan(100);
    const ready = await whenDone(imported.id);
    expect(ready).toMatchObject({ status: "ready", progress: 1 });

    const proxy = await container.tools.inspect(path.join(dataDir, ready.proxyPath!));
    expect(proxy).toMatchObject({ width: 720, height: 1280, codec: "h264", audioPresent: true });
    const original = fs.readFileSync(path.join(dataDir, ready.storagePath));
    expect(original.equals(fs.readFileSync(fixture("clip.mp4")))).toBe(true);

    const params = { projectId, assetId: ready.id };
    const thumbnail = await call(routes.file.GET!, { ...params, variant: "thumbnail" });
    expect(thumbnail.headers.get("content-type")).toBe("image/jpeg");
    expect((await thumbnail.arrayBuffer()).byteLength).toBeGreaterThan(500);

    const part = await call(
      routes.file.GET!,
      { ...params, variant: "proxy" },
      { headers: { range: "bytes=4-7" } },
    );
    expect(part.status).toBe(206);
    expect(await part.text()).toBe("ftyp");
  });

  it("recognises each type by its content", async () => {
    const [music, cover, photo, silent, phone, hdr] = await Promise.all(
      ["music.mp3", "cover.mp3", "photo.png", "silent.mp4", "phone.mp4", "hdr.mp4"].map((name) =>
        importFile(name),
      ),
    );
    expect(music).toMatchObject({ kind: "audio", width: null, thumbnailPath: null });
    expect(cover).toMatchObject({ kind: "audio" });
    expect(photo).toMatchObject({ kind: "image", durationMs: null, width: 1200, height: 800 });
    expect(silent).toMatchObject({ kind: "video", audioPresent: false, width: 320, height: 240 });
    expect(phone).toMatchObject({ width: 240, height: 320, metadata: { rotation: 90 } });
    expect(hdr).toMatchObject({ metadata: { hdr: true } });

    const done = await Promise.all(
      [music, cover, photo, silent, phone, hdr].map((asset) => whenDone(asset!.id)),
    );
    expect(done.map((asset) => asset.status)).toEqual(Array(6).fill("ready"));
    // The playable copy is already upright, and HDR has been converted.
    const phoneProxy = await container.tools.inspect(path.join(dataDir, done[4]!.proxyPath!));
    expect(phoneProxy).toMatchObject({ width: 240, height: 320, metadata: { rotation: 0 } });
    const hdrProxy = await container.tools.inspect(path.join(dataDir, done[5]!.proxyPath!));
    expect(hdrProxy.metadata.hdr).toBe(false);
  });

  it("takes JPEG photos, and can make pictures of any footage for the AI", async () => {
    for (const [name, atMs] of [
      ["photo.jpg", null],
      ["clip.mp4", 1000],
    ] as const) {
      const asset = await importFile(name);
      const { status, proxyPath } = await whenDone(asset.id);
      expect(status).toBe("ready");
      const output = path.join(dataDir, `${name}.look.jpg`);
      const input = path.join(dataDir, proxyPath!);
      const picture = await container.tools.makePicture(input, output, atMs);
      expect([...picture.slice(0, 2)]).toEqual([0xff, 0xd8]);
      const { width, height } = await container.tools.inspect(output);
      expect(Math.max(width!, height!)).toBe(448);
    }
  });

  it("keeps references apart from footage", async () => {
    const reference = await importFile("silent.mp4", "reference");
    expect(reference.kind).toBe("reference-video");
    expect(reference.storagePath).toContain("/references/");
    expect(filesIn("references")).toEqual([`${reference.id}.mp4`]);
    expect((await upload("music.mp3", "reference")).status).toBe(415);
  });

  it.each([
    ["notes.mp4", 415, /damaged/],
    ["empty.mp4", 400, /empty/],
    ["playlist.mp4", 415, /damaged/],
  ])("refuses %s and leaves nothing behind", async (name, status, message) => {
    // IDs only: files imported earlier may still be changing status.
    const contents = async () => [(await list()).map(({ id }) => id), filesIn("source")];
    const before = await contents();
    const response = await upload(name);
    expect(response.status).toBe(status);
    expect((await response.json()).error.message).toMatch(message);
    expect(await contents()).toEqual(before);
    await container.assets.stopWork(projectId);
    expect(workFolders()).toEqual([]);
    container.assets.resumeWork();
  });

  it("refuses files over the limit, and uploads from other websites", async () => {
    const tooBig = await upload("clip.mp4", "source", {
      headers: { "content-length": "99999999" },
    });
    expect(tooBig.status).toBe(413);
    const foreign = await upload("clip.mp4", "source", {
      headers: { origin: "https://evil.example" },
    });
    expect(foreign.status).toBe(403);
  });

  it("never uses the uploaded name as a path", async () => {
    const response = await upload("photo.png", "source", { as: "../../../evil.png" });
    const { asset } = await response.json();
    expect(asset.originalName).toBe("../../../evil.png");
    expect(asset.storagePath).toBe(`projects/${projectId}/source/${asset.id}.png`);
  });

  it("removes a file while it is still being prepared", async () => {
    const asset = await importFile("clip.mp4");
    const params = { projectId, assetId: asset.id };
    expect((await call(routes.item.DELETE!, params)).status).toBe(200);
    expect((await list()).some((item) => item.id === asset.id)).toBe(false);
    for (const folder of ["source", "thumbnails", "proxies"]) {
      expect(filesIn(folder).filter((name) => name.startsWith(asset.id))).toEqual([]);
    }
    expect((await call(routes.item.DELETE!, params)).status).toBe(404);
  });

  it("reports a failed conversion and can try again", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failOnce = vi.spyOn(container.tools, "makeProxy").mockRejectedValueOnce(new Error("no"));
    const asset = await importFile("photo.png");
    const failed = await whenDone(asset.id);
    expect(failed).toMatchObject({ status: "failed", proxyPath: null });
    expect(failed.error).toMatch(/original file is unchanged/);

    const params = { projectId, assetId: asset.id };
    expect((await call(routes.retry.POST!, params)).status).toBe(200);
    expect(await whenDone(asset.id)).toMatchObject({ status: "ready", error: null });
    expect((await call(routes.retry.POST!, params)).status).toBe(409);
    failOnce.mockRestore();
    log.mockRestore();
  });

  it("doesn't show one project's files through another", async () => {
    const [asset] = await list();
    const other = await container.projects.create({ name: "Other" });
    const params = { projectId: other.id, assetId: asset!.id };
    expect((await call(routes.file.GET!, { ...params, variant: "proxy" })).status).toBe(404);
    expect((await call(routes.item.DELETE!, params)).status).toBe(404);
  });

  it("saves an edit, then refuses to delete the file it uses", async () => {
    const asset = await whenDone((await importFile("silent.mp4")).id);
    const { PUT } =
      (await import("@/app/api/projects/[projectId]/edits/[editId]/route")) as unknown as Record<
        string,
        Handler
      >;
    const edit = container.edits.getCurrent(projectId);
    const save = (body: object) =>
      call(PUT!, { projectId, editId: edit.id }, { method: "PUT", body: JSON.stringify(body) });
    const timeline = insertClip(edit.timeline, asset, 0, randomUUID());

    expect((await save({ revision: 0, timeline })).status).toBe(200);
    expect((await save({ revision: 0, timeline })).status).toBe(409);
    expect((await save({ revision: 1, timeline: { tracks: [] } })).status).toBe(400);

    const params = { projectId, assetId: asset.id };
    const refused = await call(routes.item.DELETE!, params, { method: "DELETE" });
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.message).toMatch(/used in “Edit 1”/);
    expect((await list()).some((item) => item.id === asset.id)).toBe(true);

    expect((await save({ revision: 1, timeline: edit.timeline })).status).toBe(200);
    const deleted = await call(routes.item.DELETE!, params, { method: "DELETE" });
    expect(deleted.ok).toBe(true);
  });

  it("deletes a project whose media is still being prepared", async () => {
    const mine = projectId;
    projectId = (await container.projects.create({ name: "Short-lived" })).id;
    const asset = await importFile("clip.mp4");
    expect(await container.projects.delete(projectId)).toEqual({ filesRemoved: true });
    expect(fs.existsSync(path.join(dataDir, asset.storagePath))).toBe(false);
    projectId = mine;
  });
});
