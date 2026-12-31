import fs from "node:fs";
import type { Page } from "@playwright/test";
import type { AssetView } from "@/features/media/schema";
import { hasFfmpeg, makeFixtures } from "../helpers/media";
import { makeTempDir } from "../helpers/tempDir";
import { expect, test } from "./server";

test.skip(!hasFfmpeg(), "FFmpeg isn't installed");

const temp = makeTempDir();
let fixture: (name: string) => string;
test.beforeAll(async () => {
  fixture = await makeFixtures(temp.dir);
});
test.afterAll(() => temp.remove());

/** Each test gets a project with clip.mp4 (2 s), photo.png and music.mp3 (2 s) ready to use. */
test.beforeEach(async ({ page, request, baseURL }) => {
  const created = await request.post(`${baseURL}/api/projects`, { data: { name: "Beach day" } });
  const assets = `${baseURL}/api/projects/${(await created.json()).project.id}/assets`;
  for (const name of ["clip.mp4", "photo.png", "music.mp3"]) {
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

const add = (page: Page, name: string) =>
  page.getByRole("button", { name: `Add ${name} to timeline` }).click();
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true })).toBeVisible();
const shown = (page: Page) => page.getByTestId("caption-preview");

/** Clicks the ruler. The timeline opens at 60 pixels a second. */
async function seek(page: Page, seconds: number) {
  const ruler = (await page.getByTestId("ruler").boundingBox())!;
  await page.mouse.click(ruler.x + seconds * 60, ruler.y + 10);
}
async function drag(page: Page, from: { x: number; y: number }, deltaX: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + deltaX, from.y, { steps: 5 });
  await page.mouse.up();
}

test("add, style, move and reload a caption", async ({ page }) => {
  await add(page, "clip.mp4");
  await add(page, "photo.png");
  await seek(page, 2);
  await page.keyboard.press("c");
  // The new caption's words are selected, so typing replaces them.
  await expect(page.getByLabel("Text")).toBeFocused();
  await page.keyboard.type("Sunny day");
  await expect(shown(page)).toHaveText("Sunny day");

  // Empty text is refused, and the last good words come back.
  await page.getByLabel("Text").fill("");
  await expect(page.getByText(/A caption needs some text/)).toBeVisible();
  await page.getByLabel("Style").focus();
  await expect(page.getByLabel("Text")).toHaveValue("Sunny day");

  await page.getByLabel("Style").selectOption({ label: "Punchy: large yellow capitals" });
  await page.getByLabel("Position").selectOption("Top");
  await expect(shown(page)).toHaveCSS("text-transform", "uppercase");
  const frame = (await page.getByTestId("preview-frame").boundingBox())!;
  const box = (await shown(page).boundingBox())!;
  expect((box.y - frame.y) / frame.height).toBeCloseTo(0.14, 2);

  // Drag it 30 pixels, half a second, later. Snapping off, so the distance is exact.
  await page.getByRole("button", { name: "Snap" }).click();
  const block = page.getByTestId("caption");
  const at = (await block.boundingBox())!;
  await drag(page, { x: at.x + 60, y: at.y + 15 }, 30);
  await expect(block.getByRole("button")).toHaveAccessibleName(/starts at 2\.5 s/);

  // Moving the photo to the front takes its caption along.
  await page.getByTestId("clip").nth(1).getByRole("button").click();
  await page.getByRole("button", { name: "Earlier" }).click();
  await expect(block.getByRole("button")).toHaveAccessibleName(/starts at 0\.5 s/);

  await saved(page);
  await page.reload();
  await expect(block.getByRole("button")).toHaveAccessibleName(/^Sunny day, 2 s, starts at 0\.5/);
  await expect(shown(page)).toHaveCount(0);
  await seek(page, 1);
  await expect(shown(page)).toHaveText("Sunny day");
  await page.getByRole("button", { name: "Hide captions" }).click();
  await expect(shown(page)).toHaveCount(0);
});

test("captions change as the edit plays", async ({ page }) => {
  await add(page, "clip.mp4");
  for (const [start, text] of [
    [0, "First"],
    [1, "Second"],
  ] as const) {
    await seek(page, start);
    await page.keyboard.press("c");
    await page.keyboard.type(text);
    await page.getByLabel(start === 0 ? "To, in seconds" : "From, in seconds").fill("1");
    await page.keyboard.press("Enter");
  }
  await expect(page.getByTestId("caption")).toHaveCount(2);
  await page.getByRole("button", { name: "Go to start" }).click();
  await expect(shown(page)).toHaveText("First");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(shown(page)).toHaveText("Second");
});

test("music plays in step with the picture, with its volume and fades", async ({ page }) => {
  await add(page, "clip.mp4");
  await add(page, "photo.png");
  await add(page, "music.mp3");
  // Start the music one second in, over the cut from the video to the photo.
  await page.getByLabel("Starts on the timeline at, in seconds").fill("1");
  await page.keyboard.press("Enter");
  await page.getByLabel("Fade in").fill("1");
  await page.keyboard.press("Enter");
  await page.getByLabel(/^Volume/).fill("50");

  await page.getByRole("button", { name: "Go to start" }).click();
  // Watch every frame from inside the page, so nothing between checks is missed.
  const samples = page.evaluate(async () => {
    const seen: { at: number; playing: boolean; time: number; volume: number }[] = [];
    const slider = document.querySelector("[role=slider][aria-label=Playhead]")!;
    let skips = 0;
    const count = () => skips++;
    document.addEventListener("seeking", (e) => e.target instanceof HTMLAudioElement && count(), {
      capture: true,
    });
    const end = performance.now() + 4500;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      const audio = document.querySelector("audio");
      const at = Number(slider.getAttribute("aria-valuenow"));
      if (audio) {
        const { paused, currentTime: time, volume } = audio;
        seen.push({ at, playing: !paused, time: time * 1000, volume });
      }
    }
    return { seen, skips };
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const { seen, skips } = await samples;

  const before = seen.filter(({ at }) => at > 0 && at < 950);
  const during = seen.filter(({ at, playing }) => playing && at > 1200 && at < 2900);
  expect(before.length).toBeGreaterThan(4);
  expect(before.every(({ playing }) => !playing)).toBe(true);
  expect(during.length).toBeGreaterThan(10);
  // The typical gap, because a dropped frame leaves the playhead on the page briefly behind.
  const gaps = during.map(({ at, time }) => Math.abs(time - (at - 1000))).sort((x, y) => x - y);
  expect(gaps[Math.floor(gaps.length / 2)]).toBeLessThan(120);
  // Each correction is heard as a skip. Starting the music counts as one or two.
  expect(skips).toBeLessThanOrEqual(4);
  const fading = during.filter(({ at }) => at < 1900);
  expect(fading.length).toBeGreaterThan(3);
  for (const { at, volume } of fading) {
    expect(Math.abs(volume - ((at - 1000) / 1000) * 0.5)).toBeLessThan(0.06);
  }
  expect(during.at(-1)!.volume).toBeCloseTo(0.5, 1);
});

test("drag, split and delete music, and undo", async ({ page }) => {
  await add(page, "clip.mp4");
  await page
    .getByRole("list", { name: "Media" })
    .getByRole("button", { name: /^music\.mp3/ })
    .dragTo(page.getByTestId("audio-lane"), { targetPosition: { x: 60, y: 20 } });
  const music = page.getByTestId("audio-clip");
  await expect(music.getByRole("button")).toHaveAccessibleName(/starts at 1 s/);
  await expect(page.getByText(/and this stops with it/)).toBeVisible();

  await seek(page, 1.5);
  await page.keyboard.press("s");
  await expect(music).toHaveCount(2);
  // The video underneath isn't cut.
  await expect(page.getByTestId("clip")).toHaveCount(1);
  await page.keyboard.press("Delete");
  await expect(music).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(music).toHaveCount(2);

  await page.getByRole("button", { name: "Lock audio track" }).click();
  await page.keyboard.press("Delete");
  await expect(music).toHaveCount(2);
});
