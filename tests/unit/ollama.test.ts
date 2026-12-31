import { afterEach, describe, expect, it, vi } from "vitest";
import type { Moment } from "@/features/ai/moments";
import { createOllamaPlanner } from "@/lib/ai/ollama";
import { createOllamaServer } from "@/lib/ai/ollamaServer";
import { parseEnv } from "@/lib/config/envSchema";
import { startFakeOllama } from "../helpers/fakeOllama";

let fake: Awaited<ReturnType<typeof startFakeOllama>> | null = null;
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.stop();
  fake = null;
});

const moments = [1, 2, 3, 4].map((number): Moment => ({
  number,
  assetId: "a",
  fileName: "a.mp4",
  startMs: number * 5000,
  endMs: number * 5000 + 5000,
  speech: `Sentence ${number}.`,
  segmentId: null,
  picture: null,
}));
const pick = (...numbers: number[]) => ({
  picks: numbers.map((moment) => ({ moment, reason: "Good", role: "main point" as const })),
});
const planner = (url: string, model = "test-model") => createOllamaPlanner({ url, model });
const choose = (url: string, signal = new AbortController().signal) =>
  planner(url).choose({ brief: "Tips", targetMs: 10_000, moments, signal });

describe("the Ollama planner", () => {
  it("returns the AI's choices, with room for everything it has to read", async () => {
    fake = await startFakeOllama(() => pick(3, 1));
    expect(await choose(fake.url)).toEqual(pick(3, 1).picks);
    const [request] = fake.requests;
    expect(request!.messages.at(-1)!.content).toContain("4. [a.mp4, 5.0s] Sentence 4.");
    expect(request!.options.num_ctx).toBeGreaterThanOrEqual(4096);
    expect(JSON.stringify(request!.format)).toContain("moment");
  });

  it("asks once more after an unusable answer, saying what was wrong", async () => {
    fake = await startFakeOllama((_, attempt) => (attempt === 1 ? '{"picks":[{"mom' : pick(2)));
    expect(await choose(fake.url)).toEqual(pick(2).picks);
    expect(fake.requests[1]!.messages.at(-1)!.content).toMatch(/picked nothing/);
  });

  it("keeps the better of two answers that are both too long", async () => {
    fake = await startFakeOllama((_, attempt) =>
      attempt === 1 ? pick(1, 2, 3) : pick(4, 3, 2, 1),
    );
    expect(await choose(fake.url)).toHaveLength(3);
    expect(fake.requests).toHaveLength(2);
  });

  it("says so when nothing usable comes back", async () => {
    fake = await startFakeOllama(() => pick(77));
    await expect(choose(fake.url)).rejects.toThrow(/didn’t find anything/);
  });

  it("goes through a long list in sections first", async () => {
    const many = Array.from({ length: 70 }, (_, index) => ({ ...moments[0]!, number: index + 1 }));
    fake = await startFakeOllama((_, attempt) =>
      // The second section's answer can't be read, so all of it stays.
      [{ moments: [3, 99] }, "{", { moments: [] }, pick(3, 40)].at(attempt - 1),
    );
    const { signal } = new AbortController();
    const input = { brief: "Tips", targetMs: 10_000, moments: many, signal };
    expect(await planner(fake.url).choose(input)).toEqual(pick(3, 40).picks);
    expect(fake.requests).toHaveLength(4);
    const listed = [...fake.requests[3]!.messages[1]!.content.matchAll(/^(\d+)\. /gm)];
    expect(listed.map(([, number]) => Number(number))).toEqual([
      3,
      ...Array.from({ length: 30 }, (_, index) => index + 31),
    ]);
  });

  it("describes a picture in one line", async () => {
    fake = await startFakeOllama(() => pick());
    const { signal } = new AbortController();
    const said = await planner(fake.url).describe(Uint8Array.of(1, 2, 3), signal);
    expect(said).toBe("A test pattern.");
    expect(fake.pictures).toEqual([Buffer.from([1, 2, 3]).toString("base64")]);
  });

  it("tries the processor if the graphics chip fails, and only once", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fake = await startFakeOllama((_, attempt) => (attempt === 1 ? new Error("crash") : pick(1)));
    expect(await choose(fake.url)).toEqual(pick(1).picks);
    expect(fake.requests.map(({ options }) => options.num_gpu)).toEqual([undefined, 0]);
    await fake.stop();
    fake = await startFakeOllama(() => new Error("crash"));
    await expect(choose(fake.url)).rejects.toThrow("crash");
    expect(fake.requests).toHaveLength(2);
  });

  it("stops when cancelled", async () => {
    const controller = new AbortController();
    fake = await startFakeOllama(() => {
      controller.abort(new Error("Cancelled"));
      return new Promise(() => {});
    });
    await expect(choose(fake.url, controller.signal)).rejects.toThrow("Cancelled");
  });

  it("explains a missing program or model, and refuses one that runs elsewhere", async () => {
    fake = await startFakeOllama(
      () => pick(),
      [{ name: "test-model:latest" }, { name: "far", remote_host: "https://ollama.com:443" }],
    );
    expect(await planner(fake.url).getProblem()).toBeNull();
    expect(await planner(fake.url, "other").getProblem()).toMatch(/npm run models/);
    expect(await planner(fake.url, "far").getProblem()).toMatch(/somebody else’s computers/);
    expect(await planner(fake.url, "big:120b-cloud").getProblem()).toMatch(/somebody else’s/);
    expect(await planner("http://127.0.0.1:9").getProblem()).toMatch(/won’t start/);
    const ensureRunning = createOllamaServer({ url: "http://127.0.0.1:9", program: null });
    expect(await ensureRunning()).toBe(false);
  });
});

describe("the AI's address", () => {
  it("must be on this computer", () => {
    expect(parseEnv({ OLLAMA_URL: "http://localhost:1234/" }).OLLAMA_URL).toBe(
      "http://localhost:1234",
    );
    for (const url of [
      "https://ollama.com",
      "http://192.168.1.5:11434",
      "http://127.0.0.1.evil.com",
    ]) {
      expect(() => parseEnv({ OLLAMA_URL: url })).toThrow(/OLLAMA_URL/);
    }
  });
});
