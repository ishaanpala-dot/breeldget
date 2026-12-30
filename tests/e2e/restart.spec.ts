import { makeTempDir } from "../helpers/tempDir";
import { expect, startServer, test } from "./server";

test("projects are still there after Breeldget restarts", async ({ browser }) => {
  const temp = makeTempDir();
  let server = await startServer(temp.dir);
  try {
    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByLabel("Name").fill("Keep me");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("heading", { name: /Keep me/ })).toBeVisible();
    const { pathname } = new URL(page.url());

    await server.stop();
    server = await startServer(temp.dir);
    await page.goto(server.url);
    await page.getByRole("link", { name: "Keep me" }).click();
    await expect(page.getByRole("heading", { name: /Keep me/ })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(pathname);
    await page.close();
  } finally {
    await server.stop();
    temp.remove();
  }
});
