import fs from "node:fs";
import type { Page } from "@playwright/test";
import type { AssetView } from "@/features/media/schema";
import { hasFfmpeg, makeFixtures } from "../helpers/media";
import { makeTempDir } from "../helpers/tempDir";
import { expect, test } from "./server";

test.skip(!hasFfmpeg(), "FFmpeg isn't installed");

const temp = makeTempDir();
let fixture: (name: string) => string;
let assetsUrl: string;

test.beforeAll(async () => {
  fixture = await makeFixtures(temp.dir);
  // Next.js would cut a 10 MB body short if uploads went through proxy.ts. An MP4 "free" box
  // makes a valid file bigger than that.
  const padding = Buffer.alloc(24 * 1024 * 1024);
  padding.writeUInt32BE(padding.length, 0);
  padding.write("free", 4);
  fs.writeFileSync(fixture("large.mp4"), fs.readFileSync(fixture("clip.mp4")));
  fs.appendFileSync(fixture("large.mp4"), padding);
});
test.afterAll(() => temp.remove());

test.beforeEach(async ({ page, request, baseURL }) => {
  const response = await request.post(`${baseURL}/api/projects`, { data: { name: "Beach day" } });
  const { project } = await response.json();
  assetsUrl = `${baseURL}/api/projects/${project.id}/assets`;
  await page.goto(`/projects/${project.id}`);
});

const importInto = (page: Page, section: string, ...names: string[]) =>
  page.getByLabel(`Import files into ${section}`).setInputFiles(names.map(fixture));

/** The imported file in its list, not the buttons to cancel it or add it to the timeline. */
const assetRow = (page: Page, section: string, name: string) =>
  page
    .getByRole("list", { name: section, exact: true })
    .getByRole("button", { name: new RegExp(`^${name}`) });

test("import a large MP4, play it, and find it again after a reload", async ({ page, request }) => {
  await importInto(page, "Media", "large.mp4");
  const row = assetRow(page, "Media", "large.mp4");
  await expect(row).toContainText("Video, 0:02");
  await expect
    .poll(() => row.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  const { assets } = (await (await request.get(assetsUrl)).json()) as { assets: AssetView[] };
  expect(assets[0]!.sizeBytes).toBe(fs.statSync(fixture("large.mp4")).size);

  await page.reload();
  await row.click();
  const video = page.locator("video");
  await expect(video).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("complementary", { name: "Inspector" })).toContainText("1080 × 1920");
  const played = await video.evaluate(async (element: HTMLVideoElement) => {
    element.muted = true;
    await element.play();
    await new Promise((resolve) => element.addEventListener("timeupdate", resolve, { once: true }));
    element.pause();
    element.currentTime = 1.5;
    await new Promise((resolve) => element.addEventListener("seeked", resolve, { once: true }));
    return { time: element.currentTime, width: element.videoWidth, height: element.videoHeight };
  });
  expect(played).toEqual({ time: 1.5, width: 720, height: 1280 });
});

test("references stay separate from footage", async ({ page }) => {
  await page.getByRole("tab", { name: "References" }).click();
  await importInto(page, "References", "silent.mp4");
  await expect(assetRow(page, "References", "silent.mp4")).toContainText("Reference video");
  await page.getByRole("tab", { name: "Media" }).click();
  await expect(page.getByText("No footage yet.")).toBeVisible();
});

test("a bad file is explained and doesn't stop the others", async ({ page, browserErrors }) => {
  await importInto(page, "Media", "notes.mp4", "music.mp3", "photo.png");
  await expect(page.getByText(/Not imported.*damaged/)).toBeVisible();
  await expect(assetRow(page, "Media", "music.mp3")).toBeVisible();
  await expect(assetRow(page, "Media", "photo.png")).toBeVisible();
  await page.getByRole("button", { name: "Dismiss notes.mp4" }).click();
  await expect(page.getByText(/damaged/)).toBeHidden();

  await page.getByRole("tab", { name: "Audio" }).click();
  await assetRow(page, "Audio", "music.mp3").click();
  await expect(page.locator("audio")).toBeVisible();
  // The browser logs the refused upload.
  browserErrors.length = 0;
});

test("removing a file asks first", async ({ page }) => {
  await importInto(page, "Media", "photo.png");
  const row = assetRow(page, "Media", "photo.png");
  await row.click();
  await expect(page.getByRole("img", { name: "photo.png" })).toBeVisible();
  await page.getByRole("button", { name: "Remove from project" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: "Remove from project" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("No footage yet.")).toBeVisible();
  await expect(page.getByText("Project settings")).toBeVisible();
});
