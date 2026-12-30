import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AppDatabase, openDatabase } from "@/lib/db/client";
import { createDataPaths, resolveInside } from "@/lib/filesystem/paths";
import { createProjectStorage } from "@/lib/filesystem/projectStorage";
import { createProjectRepository } from "@/server/repositories/projectRepository";
import { createProjectService } from "@/server/services/projectService";
import { makeTempDir } from "../helpers/tempDir";

let temp: ReturnType<typeof makeTempDir>;
let db: AppDatabase;
let clock: number;

function build() {
  const paths = createDataPaths(temp.dir);
  db = openDatabase(paths.database);
  const repository = createProjectRepository(db);
  const storage = createProjectStorage(paths);
  const now = () => new Date((clock += 1000));
  return {
    paths,
    repository,
    storage,
    service: createProjectService({ repository, storage, now }),
  };
}

beforeEach(() => {
  temp = makeTempDir();
  clock = Date.UTC(2026, 0, 1);
});

afterEach(() => {
  db.close();
  temp.remove();
});

describe("project service", () => {
  it("creates a project with Reels defaults and separate media folders", async () => {
    const { service, paths } = build();
    const project = await service.create({ name: "Beach day", settings: { frameRate: 60 } });
    expect(project.settings).toEqual({
      platform: "instagram-reels",
      width: 1080,
      height: 1920,
      frameRate: 60,
    });
    expect(service.get(project.id)).toEqual(project);
    const folders = fs.readdirSync(paths.project(project.id));
    expect(folders).toEqual(expect.arrayContaining(["source", "references"]));
  });

  it("keeps projects after the database is closed and reopened", async () => {
    const project = await build().service.create({ name: "Beach day" });
    db.close();
    expect(build().service.list()).toEqual([project]);
  });

  it("lists the most recently edited first", async () => {
    const { service } = build();
    const first = await service.create({ name: "First" });
    await service.create({ name: "Second" });
    service.update(first.id, { name: "First, edited" });
    expect(service.list().map((project) => project.name)).toEqual(["First, edited", "Second"]);
  });

  it("changes one setting without touching the rest", async () => {
    const { service } = build();
    const { id } = await service.create({ name: "Beach day" });
    const updated = service.update(id, { settings: { width: 1920, height: 1080 } });
    expect(updated.settings).toMatchObject({ width: 1920, height: 1080, frameRate: 30 });
    expect(service.get(id)).toEqual(updated);
  });

  it("archives and restores without changing the edited time", async () => {
    const { service } = build();
    const project = await service.create({ name: "Beach day" });
    const archived = service.update(project.id, { archived: true });
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.updatedAt).toBe(project.updatedAt);
    expect(service.list()).toEqual([]);
    expect(service.list({ archived: true })).toEqual([archived]);
    expect(service.update(project.id, { archived: false })).toEqual(project);
  });

  it("deletes the project and its files, and nothing else", async () => {
    const { service, paths } = build();
    const doomed = await service.create({ name: "Doomed" });
    const kept = await service.create({ name: "Kept" });
    fs.writeFileSync(path.join(paths.project(doomed.id), "source", "clip.mp4"), "x");
    expect(await service.delete(doomed.id)).toEqual({ filesRemoved: true });
    expect(service.list()).toEqual([kept]);
    expect(fs.existsSync(paths.project(doomed.id))).toBe(false);
    expect(fs.existsSync(paths.trashedProject(doomed.id))).toBe(false);
    expect(fs.existsSync(paths.project(kept.id))).toBe(true);
  });

  it("reports unknown and malformed IDs as not found", async () => {
    const { service } = build();
    const unknown = "3f0c1f5e-8a55-4c5e-9d3b-1f2a3b4c5d6e";
    for (const id of [unknown, "../../etc", ""]) {
      expect(() => service.get(id)).toThrow(/doesn’t exist/);
      await expect(service.delete(id)).rejects.toThrow(/doesn’t exist/);
    }
  });
});

describe("when something fails part-way", () => {
  it("puts the files back if the database can't delete the project", async () => {
    const { service, repository, paths } = build();
    const project = await service.create({ name: "Beach day" });
    const clip = path.join(paths.project(project.id), "source", "clip.mp4");
    fs.writeFileSync(clip, "footage");
    vi.spyOn(repository, "delete").mockImplementation(() => {
      throw new Error("disk full");
    });
    await expect(service.delete(project.id)).rejects.toThrow("disk full");
    expect(service.get(project.id)).toEqual(project);
    expect(fs.readFileSync(clip, "utf8")).toBe("footage");
  });

  it("deletes nothing if the files are in use", async () => {
    const { service, storage, paths } = build();
    const project = await service.create({ name: "Beach day" });
    vi.spyOn(storage, "moveToTrash").mockRejectedValue(new Error("EBUSY"));
    await expect(service.delete(project.id)).rejects.toMatchObject({ code: "conflict" });
    expect(service.get(project.id)).toEqual(project);
    expect(fs.existsSync(paths.project(project.id))).toBe(true);
  });

  it("leaves no folder behind if a new project can't be saved", async () => {
    const { service, repository, paths } = build();
    vi.spyOn(repository, "insert").mockImplementation(() => {
      throw new Error("disk full");
    });
    await expect(service.create({ name: "Beach day" })).rejects.toThrow("disk full");
    expect(fs.readdirSync(path.join(paths.root, "projects"))).toEqual([]);
  });

  it("undoes or finishes a delete that was cut short", async () => {
    const { service, repository, storage, paths } = build();
    const undone = await service.create({ name: "Row still there" });
    const finished = await service.create({ name: "Row already gone" });
    await storage.moveToTrash(undone.id);
    await storage.moveToTrash(finished.id);
    repository.delete(finished.id);

    await service.finishInterruptedDeletes();
    expect(fs.existsSync(paths.project(undone.id))).toBe(true);
    expect(await storage.listTrash()).toEqual([]);
  });
});

describe("managed paths", () => {
  it.each([["../outside"], ["projects/../../outside"], ["C:\\Windows"], [""], ["."]])(
    "refuses %j",
    (part) => {
      expect(() => resolveInside(temp.dir, part)).toThrow();
      db = openDatabase(path.join(temp.dir, "x.db"));
    },
  );

  it("accepts only real project IDs", () => {
    const { paths } = build();
    expect(() => paths.project("..")).toThrow();
    expect(() => paths.project("a/b")).toThrow();
  });
});
