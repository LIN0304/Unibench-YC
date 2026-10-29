// Harness-only Playwright config for clean copies: the repo's config without
// the webServer (each copy runs its own servers and sets ATLAS_TEST_BASE_URL),
// a list reporter only, and per-copy output. Copy to <copy>/.cache/pw.config.ts
// and run: npx playwright test -c .cache/pw.config.ts <specs>
import base from "../playwright.config";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  ...base,
  testDir: "../tests/e2e",
  webServer: undefined,
  reporter: [["list"]],
  outputDir: "../test-results-copy",
  use: { ...base.use, trace: "retain-on-failure", video: "off" },
});
