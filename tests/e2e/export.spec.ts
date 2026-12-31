import { execFileSync } from "node:child_process";
import fs from "node:fs";
import type { AssetView } from "@/features/media/schema";
import { hasFfmpeg, makeFixtures } from "../helpers/media";
import { makeTempDir } from "../helpers/tempDir";
import { expect, test } from "./server";

test.skip(!hasFfmpeg(), "FFmpeg isn't installed");
test.setTimeout(60_000);

const temp = makeTempDir();
let fixture: (name: string) => string;
test.beforeAll(async () => {
  fixture = await makeFixtures(temp.dir);
});
test.afterAll(() => temp.remove());

test("export an edit with a caption and music, then download and delete it", async ({
  page,
  request,
  baseURL,
}) => {
  const created = await request.post(`${baseURL}/api/projects`, { data: { name: "Beach day" } });
  const project = `/projects/${(await created.json()).project.id}`;
  const assets = `${baseURL}/api${project}/assets`;
  for (const name of ["clip.mp4", "photo.png", "music.mp3"]) {
    await request.post(`${assets}/upload?role=source&name=${name}`, {
      data: fs.readFileSync(fixture(name)),
      headers: { "content-type": "application/octet-stream" },
    });
  }
  await expect
    .poll(
      async () => {
        const body = (await (await request.get(assets)).json()) as { assets: AssetView[] };
        return body.assets.every((asset) => asset.status === "ready");
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await page.goto(project);

  const dialog = page.getByRole("dialog", { name: "Export" });
  const open = page.getByRole("button", { name: /^Export/ });
  await open.click();
  await expect(dialog.getByRole("button", { name: "Export video" })).toBeDisabled();
  await expect(dialog.getByText("Add footage to the timeline before exporting.")).toBeVisible();
  await page.keyboard.press("Escape");

  for (const name of ["clip.mp4", "photo.png", "music.mp3"]) {
    await page.getByRole("button", { name: `Add ${name} to timeline` }).click();
  }
  await page.getByRole("button", { name: "Go to start" }).click();
  await page.keyboard.press("c");
  await page.keyboard.type("Sun & <sea> 🌊");
  await page.getByLabel("Style").selectOption({ label: "Boxed: white on black" });
  await page.getByLabel("Position").selectOption("Middle");

  await open.click();
  await expect(dialog.getByText(/1080 × 1920\), 30 fps, 0:05 long/)).toBeVisible();
  await dialog.getByRole("button", { name: "Export video" }).click();
  await dialog.getByRole("button", { name: "Cancel export" }).click();
  await expect(dialog.getByRole("button", { name: "Export video" })).toBeEnabled();
  await expect(dialog.getByRole("list")).toHaveCount(0);

  await dialog.getByRole("button", { name: "Export video" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel export" })).toBeVisible();
  const video = dialog.getByLabel("Finished video");
  await expect(video).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeCloseTo(5, 0);
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "Download" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("Beach day.mp4");
  const file = temp.dir + "/downloaded.mp4";
  await download.saveAs(file);

  const probe = [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_name,width,height",
    "-of",
    "csv=p=0",
  ];
  const streams = execFileSync(process.env.FFPROBE_PATH || "ffprobe", [...probe, file]).toString();
  expect(streams.trim().split(/\s+/)).toEqual(["h264,1080,1920", "aac"]);
  // The caption's black box sits across the middle while it is on, and is gone afterwards.
  const isBlack = (seconds: string) => {
    const crop = ["-vf", "crop=8:4:540:918,scale=1:1,format=rgb24", "-frames:v", "1"];
    const args = ["-v", "error", "-ss", seconds, "-i", file, ...crop, "-f", "rawvideo", "-"];
    return Math.max(...execFileSync(process.env.FFMPEG_PATH || "ffmpeg", args)) < 30;
  };
  expect([isBlack("0.5"), isBlack("3")]).toEqual([true, false]);

  await page.keyboard.press("Escape");
  await page.reload();
  await open.click();
  await expect(video).toBeVisible();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(video).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: "Exports" })).toHaveCount(0);
});
