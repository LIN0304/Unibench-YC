import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const baseURL = process.env.ATLAS_TEST_BASE_URL || "http://127.0.0.1:4317";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    // The workspace specs read the whole page, so they open as a reader who
    // chose "Everything". story.spec.ts clears this and meets the simple page.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(baseURL).origin,
          localStorage: [{ name: "unibench-depth", value: "full" }],
        },
      ],
    },
    channel: existsSync(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    )
      ? "chrome"
      : undefined,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:4317",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
