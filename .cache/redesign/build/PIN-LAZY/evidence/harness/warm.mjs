// Warms a dev server: opens every view once so Vite has transformed every
// module before a spec times anything.  node warm.mjs <base>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
const base = process.argv[2];
const views = ["dashboard", "continuum", "frontier", "launches", "observatory", "models", "reviews", "explore", "lineage", "compare", "ontology", "releases", "live", "monitor", "sources", "evidence", "journal", "model&model=gpt-5-6-sol"];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const v of views) {
  const t = Date.now();
  await page.goto(`${base}/dashboard?view=${v}`);
  await page.locator(`main[data-view-ready="${v.split("&")[0]}"]`).waitFor({ state: "attached", timeout: 60000 }).catch((e) => console.log("no ready", v, String(e).slice(0, 80)));
  console.log(v, Date.now() - t, "ms");
}
await browser.close();
