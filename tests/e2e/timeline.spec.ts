import type { Page } from "@playwright/test";
import type { AssetView } from "@/features/media/schema";
import { hasFfmpeg, makeFixtures } from "../helpers/media";
import { makeTempDir } from "../helpers/tempDir";
import { expect, test } from "./server";
import fs from "node:fs";

test.skip(!hasFfmpeg(), "FFmpeg isn't installed");

const temp = makeTempDir();
let fixture: (name: string) => string;
test.beforeAll(async () => {
  fixture = await makeFixtures(temp.dir);
});
test.afterAll(() => temp.remove());

/** Each test gets a project with clip.mp4 (2 s), silent.mp4 (1 s) and photo.png ready to use. */
test.beforeEach(async ({ page, request, baseURL }) => {
  const created = await request.post(`${baseURL}/api/projects`, { data: { name: "Beach day" } });
  const assets = `${baseURL}/api/projects/${(await created.json()).project.id}/assets`;
  for (const name of ["clip.mp4", "silent.mp4", "photo.png"]) {
    const upload = await request.post(`${assets}/upload?role=source&name=${name}`, {
      data: fs.readFileSync(fixture(name)),
      headers: { "content-type": "application/octet-stream" },
    });
    expect(upload.status()).toBe(201);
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
  await page.goto(assets.replace("/api", "").replace("/assets", ""));
});

const clips = (page: Page) => page.getByTestId("clip");
const names = async (page: Page) =>
  (await clips(page).getByRole("button").allInnerTexts()).map((text) => text.trim());
const add = (page: Page, name: string) =>
  page.getByRole("button", { name: `Add ${name} to timeline` }).click();
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true })).toBeVisible();
const timecode = (page: Page) => page.getByTestId("timecode");
const playhead = async (page: Page) =>
  Number(await page.getByRole("slider", { name: "Playhead" }).getAttribute("aria-valuenow"));

async function drag(page: Page, from: { x: number; y: number }, deltaX: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + deltaX / 2, from.y);
  await page.mouse.move(from.x + deltaX, from.y, { steps: 4 });
  await page.mouse.up();
}
async function middle(page: Page, index: number) {
  const box = (await clips(page).nth(index).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("plays across cuts, with the preview following the timeline", async ({ page }) => {
  for (const name of ["clip.mp4", "photo.png", "silent.mp4"]) await add(page, name);
  // Show the photo for half a second, so the test doesn't wait for all three.
  await clips(page).nth(1).getByRole("button").click();
  await page.getByLabel("Show for, in seconds").fill("0.5");
  await page.keyboard.press("Enter");
  await expect(page.getByText("/ 0:03:15")).toBeVisible();

  await page.getByRole("button", { name: "Go to start" }).click();
  const video = page.getByTestId("active-video");
  await expect(video).toHaveAttribute("aria-label", "clip.mp4");
  const started = Date.now();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(video).toHaveAttribute("aria-label", "silent.mp4", { timeout: 8_000 });
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  const elapsed = Date.now() - started;
  expect(await playhead(page)).toBe(3500);
  // Real playback of 3.5 s: not skipped through, and without long stalls at the cuts.
  expect(elapsed).toBeGreaterThan(3200);
  expect(elapsed).toBeLessThan(6000);
});

test("the paused preview shows the exact moment under the playhead", async ({ page }) => {
  await add(page, "clip.mp4");
  await page.getByLabel("From").fill("0.5");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Go to start" }).click();
  await page.locator("body").click({ position: { x: 700, y: 24 } });
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowRight");
  await expect(timecode(page)).toHaveText("0:00:15");
  const time = () =>
    page.getByTestId("active-video").evaluate((video: HTMLVideoElement) => video.currentTime);
  await expect.poll(time).toBeCloseTo(1, 1);
});

test("split, trim, reorder, delete, undo and reload", async ({ page }) => {
  await add(page, "clip.mp4");
  await add(page, "silent.mp4");
  await expect(clips(page)).toHaveCount(2);

  // Split clip.mp4 one second in.
  await page.getByRole("button", { name: "Go to start" }).click();
  const ruler = (await page.getByTestId("ruler").boundingBox())!;
  await page.mouse.click(ruler.x + 61, ruler.y + 10);
  await expect(timecode(page)).toHaveText("0:01:00");
  await page.keyboard.press("s");
  await expect(clips(page)).toHaveCount(3);

  // Drag the last clip to the front.
  const last = await middle(page, 2);
  await drag(page, last, -170);
  await expect.poll(() => names(page)).toEqual(["silent.mp4", "clip.mp4", "clip.mp4"]);

  // Trim half a second (30 pixels) off its end. Snapping off, so the distance is exact.
  await page.getByRole("button", { name: "Snap" }).click();
  const handle = (await page.getByTestId("trim-end").boundingBox())!;
  await drag(page, { x: handle.x + 4, y: handle.y + 20 }, -30);
  await expect(clips(page).first().getByRole("button")).toHaveAccessibleName(/, 0\.5 s,/);

  // Escape abandons a drag.
  const first = await middle(page, 0);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x + 150, first.y, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await names(page)).toEqual(["silent.mp4", "clip.mp4", "clip.mp4"]);

  await page.keyboard.press("Delete");
  await expect(clips(page)).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(3);

  await saved(page);
  await page.reload();
  expect(await names(page)).toEqual(["silent.mp4", "clip.mp4", "clip.mp4"]);
  await expect(clips(page).first().getByRole("button")).toHaveAccessibleName(/, 0\.5 s,/);
});

test("drag footage from the media list onto the timeline", async ({ page }) => {
  await add(page, "clip.mp4");
  await page
    .getByRole("list", { name: "Media" })
    .getByRole("button", { name: /^photo\.png/ })
    .dragTo(page.getByTestId("video-lane"), { targetPosition: { x: 10, y: 20 } });
  await expect.poll(() => names(page)).toEqual(["photo.png", "clip.mp4"]);
});

test("a locked track can't be edited, and used files can't be removed", async ({ page }) => {
  await add(page, "clip.mp4");
  await page.getByRole("button", { name: "Lock video track" }).click();
  await page.keyboard.press("Delete");
  await expect(clips(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Delete clip" })).toBeDisabled();

  await page
    .getByRole("list", { name: "Media" })
    .getByRole("button", { name: /^clip\.mp4/ })
    .click();
  await expect(page.getByText("Used once on the timeline.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove from project" })).toBeDisabled();
});

test("Space plays after clicking a clip, and a second tab can't overwrite", async ({
  page,
  context,
  browserErrors,
}) => {
  await add(page, "clip.mp4");
  await saved(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(clips(other)).toHaveCount(1);

  const target = await middle(page, 0);
  await page.mouse.click(target.x, target.y);
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

  await add(page, "photo.png");
  await saved(page);
  await add(other, "silent.mp4");
  await expect(other.getByText(/changed in another tab/)).toBeVisible();
  await page.reload();
  expect(await names(page)).toEqual(["clip.mp4", "photo.png"]);
  // The browser logs the refused save.
  browserErrors.length = 0;
});
