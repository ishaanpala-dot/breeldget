import fs from "node:fs";
import type { AssetView } from "@/features/media/schema";
import { canTestSpeech, makeSpokenVideo } from "../helpers/speech";
import { makeTempDir } from "../helpers/tempDir";
import { expect, test } from "./server";

test.skip(!canTestSpeech(), "The speech models or Windows' voices aren't available");
test.setTimeout(90_000);

const temp = makeTempDir();
test.afterAll(() => temp.remove());

test("captions real speech, keeps typed captions, and shows the transcript", async ({
  page,
  request,
  baseURL,
}) => {
  const said = "Clean your phone lens. Then face the window for better light.";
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

  await page.goto(project);
  await page.getByRole("button", { name: "Add talk.mp4 to timeline" }).click();
  await page.getByRole("tab", { name: "Captions" }).click();

  // Cancelling leaves nothing behind.
  await page.getByRole("button", { name: "Make captions from speech" }).click();
  await expect(page.getByText(/listen(ing)? to talk\.mp4/i)).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Make captions from speech" })).toBeEnabled();
  await expect(page.getByTestId("caption")).toHaveCount(0);

  await page.getByRole("button", { name: "Make captions from speech" }).click();
  await expect(page.getByText(/^Added \d captions/)).toBeVisible({ timeout: 60_000 });
  const list = page.getByRole("list", { name: "Captions" });
  await expect(list).toContainText("Clean your phone lens.");
  const count = await page.getByTestId("caption").count();
  expect(count).toBeGreaterThan(1);
  await list.getByRole("button", { name: /Clean your phone lens/ }).click();
  await expect(page.getByTestId("caption-preview")).toHaveText("Clean your phone lens.");

  // A second run starts from the kept transcript, so it is immediate and changes nothing.
  await page.getByRole("button", { name: "Make captions again" }).click();
  await expect(page.getByText(/^Added \d captions/)).toBeVisible();
  await expect(page.getByTestId("caption")).toHaveCount(count);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("caption")).toHaveCount(0);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.getByTestId("caption")).toHaveCount(count);

  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("caption")).toHaveCount(count);
  await page
    .getByRole("list", { name: "Media" })
    .getByRole("button", { name: /^talk\.mp4/ })
    .click();
  await expect(page.getByRole("region", { name: "Transcript" })).toContainText(
    "Then face the window for better light.",
  );
});
