import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  // Each worker runs its own server, so keep the number small.
  workers: 3,
  fullyParallel: false,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    // Everything is local, so an element that takes longer than this is missing.
    actionTimeout: 5_000,
    // Uses the Chrome already on this computer instead of downloading a browser.
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
});
