import type { Page } from "@playwright/test";
import { expect, test } from "./server";

test.beforeEach(async ({ page, request, baseURL }) => {
  const response = await request.post(`${baseURL}/api/projects`, { data: { name: "Beach day" } });
  const { project } = await response.json();
  await page.goto(`/projects/${project.id}`);
});

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });

test("panels, guide and preview shape respond", async ({ page }) => {
  const frame = page.getByTestId("preview-frame");
  const ratio = async () => {
    const box = (await frame.boundingBox())!;
    return box.width / box.height;
  };
  expect(await ratio()).toBeCloseTo(9 / 16, 1);
  await page.getByLabel("Canvas").selectOption("1920x1080");
  await expect.poll(ratio).toBeCloseTo(16 / 9, 1);

  await page.getByRole("tab", { name: "References" }).click();
  await expect(page.getByText(/No reference videos yet/)).toBeVisible();

  await page.keyboard.press("]");
  await expect(inspector(page)).toBeHidden();
  await page.keyboard.press("]");
  await expect(inspector(page)).toBeVisible();
  await page.keyboard.press("g");
  await expect(page.getByTestId("safe-area")).toBeHidden();
});

test("typing a shortcut letter in the name doesn't trigger it", async ({ page }) => {
  await page.getByRole("button", { name: "Beach day, rename project" }).click();
  await page.keyboard.type("g]");
  await expect(page.getByTestId("safe-area")).toBeVisible();
  await expect(inspector(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Beach day, rename project" })).toBeFocused();
});

test("features that aren't built are disabled and labelled", async ({ page }) => {
  const group = page.getByRole("group", { name: "Coming soon" });
  for (const name of ["Undo", "Redo", "Generate edit", "Export"]) {
    await expect(group.getByRole("button", { name })).toBeDisabled();
  }
});

test("a narrow window stays usable", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 800 });
  await expect(inspector(page)).toBeHidden();
  await page.getByRole("button", { name: "Inspector panel" }).click();
  await expect(page.getByLabel("Canvas")).toBeVisible();
  await page.getByRole("tab", { name: "Media" }).click();
  await expect(inspector(page)).toBeHidden();
  await expect(page.getByText(/No footage yet/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/No footage yet/)).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a failed save is shown and can be retried", async ({ page, browserErrors }) => {
  await page.route("**/api/projects/*", (route) => route.abort());
  await page.getByLabel("Frame rate").selectOption("24");
  await expect(page.getByText(/Not saved/)).toBeVisible();
  await page.unroute("**/api/projects/*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Frame rate")).toHaveValue("24");
  // The browser logs the request this test blocked on purpose.
  browserErrors.length = 0;
});
