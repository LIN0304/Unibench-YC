// What invalidates style before the big style recalcs of the launches arrival: a Chrome trace with
// invalidation tracking of one preloaded rail click (or a cold deep link) on a production build served
// through page.route. For each UpdateLayoutTree of >= 30 ms after the mount mark, prints the
// invalidation records since the previous recalc, grouped by reason and node.
//   node invalidations.mjs <dist> [rail|deep]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const [dist, mode = "rail"] = process.argv.slice(2);
const base = "http://unibench.local";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.route(`${base}/**`, (route) => {
  const url = new URL(route.request().url());
  if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, body: "" });
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  return route.fulfill({ status: 200, body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" });
});
const page = await ctx.newPage();
const categories = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.invalidationTracking", "disabled-by-default-devtools.timeline.stack", "blink.user_timing"];
if (mode === "rail") {
  await page.goto(`${base}/dashboard?view=dashboard`);
  await page.locator('main[data-view-ready="dashboard"]').waitFor({ state: "attached" });
  await page.waitForTimeout(1500);
  const button = page.locator('button.rail-button[aria-label="Model releases"]');
  await button.hover();
  await page.waitForFunction(() => window.__unibenchLazy?.loaded("launches") === true);
  await browser.startTracing(page, { categories });
  await button.click();
} else {
  await browser.startTracing(page, { categories });
  await page.goto(`${base}/dashboard?view=launches`);
}
await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 30000 });
await page.waitForTimeout(1500);
const trace = JSON.parse((await browser.stopTracing()).toString());
const events = (trace.traceEvents ?? trace).sort((a, b) => a.ts - b.ts);
const mark = events.find((e) => e.name === "view:launches:mounted");
const recalcs = events.filter((e) => e.pid === mark.pid && e.name === "UpdateLayoutTree" && e.ph === "X");
let last = mark.ts;
for (const r of recalcs) {
  if (r.ts < mark.ts) continue;
  const inv = events.filter((e) => e.pid === mark.pid && e.ts >= last && e.ts < r.ts && /Invalidation/.test(e.name));
  last = r.ts + r.dur;
  if (r.dur < 30000) continue;
  const groups = new Map();
  for (const e of inv) {
    const d = e.args?.data ?? {};
    const key = `${e.name} | ${d.reason ?? d.invalidationList?.[0]?.classes ?? ""} | ${d.nodeName ?? ""} | ${JSON.stringify(d.invalidationList ?? d.extraData ?? "").slice(0, 160)}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  console.log(`\n${Math.round((r.ts - mark.ts) / 1000)} ms UpdateLayoutTree ${Math.round(r.dur / 1000)} ms, ${r.args?.elementCount ?? "?"} elements; ${inv.length} invalidation records before it:`);
  for (const [k, n] of [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${String(n).padStart(5)} × ${k}`);
}
await browser.close();
