import fs from "node:fs";
import type { AssetView } from "@/features/media/schema";
import { startFakeOllama } from "../helpers/fakeOllama";
import { hasFfmpeg, makeFixtures } from "../helpers/media";
import { canTestSpeech, makeSpokenVideo } from "../helpers/speech";
import { makeTempDir } from "../helpers/tempDir";
import { expect, startServer, test as base } from "./server";

type Fake = Awaited<ReturnType<typeof startFakeOllama>> & {
  setAnswer: (answer: () => unknown) => void;
};

/** A server whose AI is a stand-in giving fixed answers. */
const test = base.extend<object, { fake: Fake }>({
  fake: [
    async ({}, use) => {
      let answer: () => unknown = () => ({ picks: [] });
      const fake = await startFakeOllama(() => answer());
      await use({ ...fake, setAnswer: (next) => (answer = next) });
      await fake.stop();
    },
    { scope: "worker" },
  ],
  server: [
    async ({ fake }, use) => {
      const temp = makeTempDir("ai");
      const env = { OLLAMA_URL: fake.url, AI_MODEL: "test-model" };
      const server = await startServer(temp.dir, env);
      await use(server);
      await server.stop();
      temp.remove();
    },
    { scope: "worker" },
  ],
});

test.skip(!hasFfmpeg(), "FFmpeg isn't installed");
test.setTimeout(90_000);

const temp = makeTempDir();
test.afterAll(() => temp.remove());

const pick = (...picks: [number, string][]) => ({
  picks: picks.map(([moment, reason]) => ({ moment, reason, role: "main point" as const })),
});

test("makes an AI edit beside the user's own, and switches between them", async ({
  page,
  request,
  baseURL,
  fake,
}) => {
  const fixture = await makeFixtures(temp.dir);
  const created = await request.post(`${baseURL}/api/projects`, { data: { name: "Beach day" } });
  const project = `/projects/${(await created.json()).project.id}`;
  const assets = `${baseURL}/api${project}/assets`;
  const add = async (name: string, path: string) =>
    request.post(`${assets}/upload?role=source&name=${name}`, {
      data: fs.readFileSync(path),
      headers: { "content-type": "application/octet-stream" },
    });

  await page.goto(project);
  const generate = page.getByRole("banner").getByRole("button", { name: "Generate edit" });
  const dialog = page.getByRole("dialog", { name: "Generate edit" });
  const clips = page.getByTestId("clip");
  await generate.click();
  await expect(dialog.getByText(/Import some footage first/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Generate edit" })).toBeDisabled();

  await add("silent.mp4", fixture("silent.mp4"));
  await add("photo.png", fixture("photo.png"));
  await add("music.mp3", fixture("music.mp3"));
  await expect
    .poll(async () => {
      const body = (await (await request.get(assets)).json()) as { assets: AssetView[] };
      return body.assets.every((asset) => asset.status === "ready");
    })
    .toBe(true);
  await page.goto(project);
  await page.getByRole("button", { name: "Add photo.png to timeline" }).click();
  await expect(clips).toHaveCount(1);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // Nothing happens without a description.
  await generate.click();
  await dialog.getByRole("button", { name: "Generate edit" }).click();
  await expect(dialog.getByText("Say what the video should be about")).toBeVisible();
  await expect(dialog.getByText(/None of this footage has sound/)).toBeVisible();
  await dialog.getByLabel("What should the video be about?").fill("A calm day at the beach");
  await dialog.getByLabel("Music").selectOption("music.mp3");

  // Cancelling leaves the edit alone and keeps what was typed.
  fake.setAnswer(() => new Promise(() => {}));
  await dialog.getByRole("button", { name: "Generate edit" }).click();
  await expect(dialog.getByText("Choosing the best moments")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog.getByLabel("What should the video be about?")).toHaveValue(
    "A calm day at the beach",
  );

  // Nothing usable is an error, not an empty edit.
  fake.setAnswer(() => pick([99, "Not a real moment"]));
  await dialog.getByRole("button", { name: "Generate edit" }).click();
  await expect(dialog.getByRole("alert")).toContainText("didn’t find anything to use");

  fake.setAnswer(() => pick([2, "A bright opening"], [1, "Then the waves"]));
  await dialog.getByRole("button", { name: "Generate edit" }).click();
  await expect(page.getByRole("button", { name: "Open the AI edit" })).toBeVisible();
  // Coming back to the project opens the new edit, so it is no longer announced.
  const returning = await page.context().newPage();
  await returning.goto(project);
  await expect(returning.getByRole("region", { name: "About this AI edit" })).toBeVisible();
  await expect(returning.getByRole("button", { name: "Generate edit" })).toBeVisible();
  await returning.close();
  await page.getByRole("button", { name: "Open the AI edit" }).click();
  await expect(clips).toHaveCount(2);
  const about = page.getByRole("region", { name: "About this AI edit" });
  await expect(about).toContainText("A calm day at the beach");
  await expect(about).toContainText("You asked for about 30.");
  await expect(about).toContainText("Nobody speaks in “silent.mp4”");
  expect(fake.requests.at(-1)!.messages[1]!.content).toContain("Picture: A test pattern.");
  // Real JPEGs of the footage.
  expect(fake.pictures.length).toBeGreaterThan(1);
  for (const picture of fake.pictures) expect(picture).toMatch(/^\/9j\//);
  await clips.first().click();
  await expect(page.getByText("A bright opening")).toBeVisible();

  // It is an ordinary edit: change it, and the change is kept.
  await page.keyboard.press("Delete");
  await expect(clips).toHaveCount(1);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(clips).toHaveCount(1);
  await clips.first().click();
  await expect(page.getByText("Then the waves")).toBeVisible();

  const open = async (from: string, to: string) => {
    await page.getByRole("button", { name: `${from}, switch edit`, exact: true }).click();
    await page.getByRole("menuitemradio", { name: new RegExp(`^${to} `) }).click();
    await expect(
      page.getByRole("button", { name: `${to}, switch edit`, exact: true }),
    ).toBeVisible();
  };
  await open("AI edit 1", "Edit 1");
  await expect(clips).toHaveCount(1);
  await clips.first().click();
  await expect(page.getByRole("heading", { name: "photo.png" })).toBeVisible();
  await expect(page.getByText("Why the AI chose this")).toBeHidden();

  await open("Edit 1", "AI edit 1");
  await page.getByRole("button", { name: "AI edit 1, switch edit" }).click();
  await page.getByRole("menuitem", { name: "Delete AI edit 1…" }).click();
  await page.getByRole("button", { name: "Delete edit" }).click();
  // Back to the only edit left, with nothing to switch to.
  await expect(page.getByRole("button", { name: /switch edit/ })).toBeHidden();
  await clips.first().click();
  await expect(page.getByRole("heading", { name: "photo.png" })).toBeVisible();
});

test("listens to real speech and captions the chosen part", async ({
  page,
  request,
  baseURL,
  fake,
}) => {
  test.skip(!canTestSpeech(), "The speech models or Windows' voices aren't available");
  fs.mkdirSync(temp.dir, { recursive: true });
  const said = "Is this thing recording? Clean your phone lens before you film.";
  const video = await makeSpokenVideo(said, temp.dir, "talk.mp4");
  const created = await request.post(`${baseURL}/api/projects`, { data: { name: "Tips" } });
  const project = `/projects/${(await created.json()).project.id}`;
  const assets = `${baseURL}/api${project}/assets`;
  await request.post(`${assets}/upload?role=source&name=talk.mp4`, {
    data: fs.readFileSync(video),
    headers: { "content-type": "application/octet-stream" },
  });
  await expect
    .poll(async () => {
      const body = (await (await request.get(assets)).json()) as { assets: AssetView[] };
      return body.assets[0]?.status;
    })
    .toBe("ready");

  fake.setAnswer(() => pick([2, "The tip"]));
  await page.goto(project);
  await page.getByRole("banner").getByRole("button", { name: "Generate edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Generate edit" });
  await dialog.getByLabel("What should the video be about?").fill("One phone tip");
  await dialog.getByRole("button", { name: "Generate edit" }).click();
  await expect(dialog.getByText("Listening to your footage")).toBeVisible();
  await page.getByRole("button", { name: "Open the AI edit" }).click({ timeout: 60_000 });
  expect(fake.requests.at(-1)!.messages.at(-1)!.content).toContain("Clean your phone lens");
  await expect(page.getByTestId("clip")).toHaveCount(1);
  await page.getByRole("tab", { name: "Captions" }).click();
  const captions = page.getByRole("list", { name: "Captions" });
  await expect(captions).toContainText("Clean your phone lens");
  await expect(captions).not.toContainText("recording");
});
