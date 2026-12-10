import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// The support link (src/lib/support.ts) shows only once a Stripe Payment Link
// is configured. The dev server the tests start gets a test-mode one, and
// tests/e2e/support.spec.ts reads the same value; a real one set beforehand
// is kept. Nothing in the suite follows it.
process.env.VITE_SUPPORT_URL ??= "https://buy.stripe.com/test_unibench_coffee";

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
    baseURL: process.env.ATLAS_TEST_BASE_URL || "http://127.0.0.1:4317",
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
