import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_CAPTION_STYLE } from "@/features/captions/styles";
import type { Asset } from "@/features/media/schema";
import { createRenderPlan, type RenderPlan } from "@/features/rendering/plan";
import { trimClip, updateClip } from "@/features/timeline/operations";
import { addAudio, addCaption, trimItem, updateAudio } from "@/features/timeline/placed";
import type { Timeline } from "@/features/timeline/schema";
import { createMediaTools } from "@/lib/ffmpeg/mediaTools";
import { createRenderer } from "@/lib/rendering/renderer";
import { hasFfmpeg, makeFixtures } from "../helpers/media";
import { makeTempDir } from "../helpers/tempDir";
import { makeTimeline } from "../helpers/timeline";

const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
const run = promisify(execFile);
const canvas = { width: 240, height: 426 };

describe.runIf(hasFfmpeg())("rendering real files", { timeout: 40_000 }, () => {
  const temp = makeTempDir();
  const file = (name: string) => path.join(temp.dir, name);
  const tools = createMediaTools({ ffmpeg, ffprobe: process.env.FFPROBE_PATH || "ffprobe" });
  const renderer = createRenderer({ ffmpeg, tools });
  const colour = (name: string, size: string) => [
    "-f",
    "lavfi",
    "-i",
    `color=${name}:s=${size}:r=30`,
  ];

  beforeAll(async () => {
    const make = (...args: string[]) =>
      run(ffmpeg, ["-v", "error", "-y", ...args], { cwd: temp.dir });
    const encode = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"];
    const bt709 = ["-vf", "scale=out_color_matrix=bt709", "-colorspace", "bt709"];
    const tone = ["-f", "lavfi", "-i", "sine=frequency=440:r=48000"];
    await Promise.all([
      makeFixtures(temp.dir),
      make(...colour("red", "640x360"), ...tone, "-t", "2", ...bt709, ...encode, "red.mp4"),
      make(...colour("blue", "300x300"), "-frames:v", "1", "blue.png"),
      make(...colour("lime", "240x426"), "-vf", "format=rgba", "-frames:v", "1", "caption.png"),
      // The sound goes on for a second after the picture ends.
      make("-t", "1", ...colour("red", "320x240"), "-t", "2", ...tone, ...encode, "long-sound.mp4"),
    ]);
  });
  afterAll(() => temp.remove());

  async function load(name: string): Promise<Asset> {
    const info = await tools.inspect(file(name));
    return { ...info, id: crypto.randomUUID(), storagePath: name, originalName: name } as Asset;
  }
  async function render(timeline: Timeline, assets: Asset[]) {
    const plan = createRenderPlan({ ...timeline, ...canvas }, assets);
    const workFolder = fs.mkdtempSync(path.join(temp.dir, "work-"));
    const progress: number[] = [];
    const ids = plan.segments.flatMap((part) => part.captions.map((item) => item.captionId));
    const image = fs.readFileSync(file("caption.png"));
    const result = await renderer.render({
      plan,
      quality: "high",
      captions: new Map(ids.filter((id) => id !== null).map((id) => [id, image])),
      resolve: file,
      workFolder,
      signal: new AbortController().signal,
      onProgress: (value) => progress.push(value),
    });
    return { ...result, plan, progress };
  }
  /** The main colour in the middle of every frame. */
  function getColours(video: string): string[] {
    const args = [
      "-v",
      "error",
      "-i",
      video,
      "-vf",
      "crop=16:16,scale=1:1,format=rgb24",
      "-f",
      "rawvideo",
      "-",
    ];
    const pixels = execFileSync(ffmpeg, args);
    return Array.from({ length: pixels.length / 3 }, (_, index) => {
      const [r, g, b] = pixels.subarray(index * 3, index * 3 + 3);
      if (r! > 235 && g! < 20 && b! < 20) return "red";
      if (r! < 20 && g! > 235 && b! < 20) return "green";
      if (r! < 20 && g! < 20 && b! > 235) return "blue";
      return `${r},${g},${b}`;
    });
  }
  /** How loud a stretch is. */
  function getLevels(video: string) {
    const args = ["-v", "error", "-i", video, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"];
    const bytes = execFileSync(ffmpeg, args, { maxBuffer: 1e9 });
    const samples = new Float32Array(new Uint8Array(bytes).buffer);
    return (fromMs: number, toMs: number) => {
      const part = samples.subarray(fromMs * 48, toMs * 48);
      return Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / part.length);
    };
  }

  it("puts every cut, caption and sound exactly where the timeline has it", async () => {
    const [red, blue] = [await load("red.mp4"), await load("blue.png")];
    const made = makeTimeline(red, blue);
    let edit = trimClip(made.timeline, made.ids[0], "end", 1_000, red);
    edit = trimClip(edit, made.ids[1]!, "end", 1_500, blue);
    edit = trimItem(addCaption(edit, 0, "c", DEFAULT_CAPTION_STYLE), "c", "end", 1_200);
    edit = trimItem(edit, "c", "start", 700);
    // Half volume, fading in for a second from 1.5 s. It would run on past the end.
    edit = updateAudio(addAudio(edit, { ...red, kind: "audio" }, "song", 1_500), "song", {
      volume: 0.5,
      fadeInMs: 1_000,
    });
    const { file: video, progress } = await render(edit, [red, blue]);

    expect(getColours(video)).toEqual([
      ...Array<string>(21).fill("red"),
      ...Array<string>(15).fill("green"),
      ...Array<string>(39).fill("blue"),
    ]);
    const level = getLevels(video);
    const full = level(300, 700);
    expect(full).toBeGreaterThan(0.03);
    expect(level(900, 980) / full).toBeCloseTo(1, 1);
    expect(level(1_050, 1_450)).toBeLessThan(0.001);
    // Half volume, a quarter and three quarters of the way through the fade.
    expect(level(1_700, 1_800) / full).toBeCloseTo(0.125, 1);
    expect(level(2_200, 2_300) / full).toBeCloseTo(0.375, 1);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual(progress.toSorted((x, y) => x - y));
  });

  it("handles phone video, HDR, odd frame rates, speed changes and early endings", async () => {
    const names = ["clip.mp4", "phone.mp4", "hdr.mp4", "silent.mp4", "photo.png", "long-sound.mp4"];
    const assets = await Promise.all(names.map(load));
    const { timeline, ids } = makeTimeline(...assets);
    let edit = updateClip(timeline, ids[1]!, {
      transform: { fit: "contain", scale: 1, x: 0, y: 0 },
    });
    // Starts after this file's picture has ended.
    edit = trimClip(edit, ids[5]!, "start", edit.durationMs - 500, assets[5]!);
    const spedUp = structuredClone(edit);
    const [first] = spedUp.tracks.find((track) => track.type === "video")!.clips as {
      playbackRate: number;
      sourceOutMs: number;
    }[];
    // Quarter speed over a quarter of the clip takes the same time.
    first!.playbackRate = 0.25;
    first!.sourceOutMs = Math.round(first!.sourceOutMs / 4);
    const { file: video, plan } = await render(spedUp, assets);
    const count = ["-v", "error", "-count_frames", "-select_streams", "v", "-of", "csv=p=0"];
    const ffprobe = process.env.FFPROBE_PATH || "ffprobe";
    const entries = "stream=nb_read_frames,color_space,pix_fmt,r_frame_rate";
    const { stdout } = await run(ffprobe, [...count, "-show_entries", entries, video]);
    expect(stdout.trim()).toBe(`yuv420p,bt709,30/1,${plan.frames}`);
  });

  it("leaves the colours of unlabelled video alone, as browsers do", async () => {
    const source = await load("long-sound.mp4");
    expect(await tools.hasColourSpace(file("long-sound.mp4"))).toBe(false);
    expect(await tools.hasColourSpace(file("red.mp4"))).toBe(true);
    const { file: video } = await render(makeTimeline(source).timeline, [source]);
    const getStored = (input: string) => {
      const pick = ["-frames:v", "1", "-vf", "crop=16:16", "-f", "rawvideo", "-pix_fmt", "yuv420p"];
      const bytes = execFileSync(ffmpeg, ["-v", "error", "-i", input, ...pick, "-"]);
      return [bytes[0]!, bytes[256]!, bytes[320]!];
    };
    const wanted = getStored(file("long-sound.mp4"));
    getStored(video).forEach((value, i) => expect(Math.abs(value - wanted[i]!)).toBeLessThan(3));
  });

  it("stops at once when cancelled, and says when the result is wrong", async () => {
    const red = await load("red.mp4");
    const plan = createRenderPlan({ ...makeTimeline(red).timeline, ...canvas }, [red]);
    const options = (signal: AbortSignal, changed: RenderPlan = plan) => ({
      plan: changed,
      quality: "small" as const,
      captions: new Map<string, Uint8Array>(),
      resolve: file,
      workFolder: fs.mkdtempSync(path.join(temp.dir, "work-")),
      signal,
      onProgress: () => {},
    });
    const controller = new AbortController();
    const cancelled = renderer.render(options(controller.signal));
    controller.abort(new Error("Cancelled"));
    await expect(cancelled).rejects.toThrow("Cancelled");
    const wrong = createRenderer({
      ffmpeg,
      tools: {
        ...tools,
        inspect: async (...args) => ({ ...(await tools.inspect(...args)), durationMs: 900 }),
      },
    });
    const signal = new AbortController().signal;
    await expect(wrong.render(options(signal))).rejects.toThrow(/length 900 ms, not 2000/);
  });
});
