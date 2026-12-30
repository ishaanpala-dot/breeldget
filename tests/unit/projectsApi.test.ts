import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "../helpers/tempDir";

const temp = makeTempDir();
const url = "http://127.0.0.1:3000/api/projects";
const context = (projectId: string) => ({ params: Promise.resolve({ projectId }) });
const send = (method: string, body: unknown) =>
  new Request(url, { method, body: typeof body === "string" ? body : JSON.stringify(body) });

let list: typeof import("@/app/api/projects/route");
let item: typeof import("@/app/api/projects/[projectId]/route");

beforeAll(async () => {
  vi.stubEnv("BREELDGET_DATA_DIR", temp.dir);
  list = await import("@/app/api/projects/route");
  item = await import("@/app/api/projects/[projectId]/route");
});

afterAll(async () => {
  const { getContainer } = await import("@/server/container");
  (await getContainer()).db.close();
  temp.remove();
});

describe("projects API", () => {
  it("creates, reads, updates, archives and deletes", async () => {
    const created = await list.POST(send("POST", { name: "  Beach day " }));
    expect(created.status).toBe(201);
    const { project } = await created.json();
    expect(project.name).toBe("Beach day");

    const read = await item.GET(new Request(url), context(project.id));
    expect(await read.json()).toEqual({ project });

    const patched = await item.PATCH(
      send("PATCH", { name: "Sunset", archived: true }),
      context(project.id),
    );
    expect((await patched.json()).project).toMatchObject({ name: "Sunset" });
    expect((await (await list.GET(new Request(url))).json()).projects).toEqual([]);
    const archived = await list.GET(new Request(`${url}?archived=true`));
    expect((await archived.json()).projects).toHaveLength(1);

    const deleted = await item.DELETE(new Request(url), context(project.id));
    expect(await deleted.json()).toEqual({ filesRemoved: true });
    expect((await item.GET(new Request(url), context(project.id))).status).toBe(404);
  });

  it.each([
    ["a blank name", { name: " " }, /Enter a project name/],
    ["a bad canvas", { name: "A", settings: { width: 1081 } }, /even number/],
    ["broken JSON", "{", /valid JSON/],
  ])("explains %s", async (_label, body, message) => {
    const response = await list.POST(send("POST", body));
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toMatch(message);
  });

  it("hides internal details when something unexpected fails", async () => {
    const { getProjectService } = await import("@/server/container");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const spy = vi.spyOn(await getProjectService(), "list").mockImplementation(() => {
      throw new Error("secret path C:/x");
    });
    const response = await list.GET(new Request(url));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret");
    expect(log).toHaveBeenCalled();
    spy.mockRestore();
    log.mockRestore();
  });
});
