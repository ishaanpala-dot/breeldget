import { expect, test } from "./server";

// Starts from an empty project list.
test.use({ serverName: "projects" });

test("create, open, rename, archive, restore and delete a project", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("No projects yet.")).toBeVisible();

  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Name").fill("Beach day");
  await page.getByLabel("Frame rate").selectOption("60");
  await page.getByRole("button", { name: "Create project" }).click();

  // Rename and change settings in the editor, then reload to prove they were saved.
  await page.getByRole("button", { name: "Beach day, rename project" }).click();
  await page.getByLabel("Project name").fill("Sunset reel");
  await page.keyboard.press("Enter");
  await page.getByLabel("Canvas").selectOption("1080x1350");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /Sunset reel/ })).toBeVisible();
  await expect(page.getByLabel("Canvas")).toHaveValue("1080x1350");
  await expect(page.getByLabel("Frame rate")).toHaveValue("60");

  await page.getByRole("link", { name: "Back to projects" }).click();
  await expect(page.getByRole("link", { name: "Sunset reel" })).toBeVisible();

  const openMenu = () => page.getByRole("button", { name: "Actions for Sunset reel" }).click();
  await openMenu();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByText("No projects yet.")).toBeVisible();

  await page.getByRole("link", { name: "Archived" }).click();
  await openMenu();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await expect(page.getByText("No archived projects.")).toBeVisible();

  await page.getByRole("link", { name: "Active" }).click();
  await openMenu();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByLabel("Type the project name to confirm").fill("Sunset reel");
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page.getByText("Deleted “Sunset reel”.")).toBeVisible();
  await expect(page.getByText("No projects yet.")).toBeVisible();
});
