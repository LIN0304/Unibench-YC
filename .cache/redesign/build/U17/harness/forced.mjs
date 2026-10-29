// Forced layouts and big style recalcs in the launches arrival, with the script that forced them:
// a Chrome trace (with JS stacks) of one cold deep link or one preloaded rail click on a production
// build served through page.route. Lists every Layout / UpdateLayoutTree of >= 10 ms after the mount
// mark with its element count and the top of the stack that asked for it (none = the frame's own).
//   node forced.mjs <dist> [deep|rail]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const [dist, mode = "deep"] = process.argv.slice(2);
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
const categories = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.stack", "blink.user_timing"];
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
const events = trace.traceEvents ?? trace;
const mark = events.find((e) => e.name === "view:launches:mounted");
const pid = mark.pid;
const byTid = new Map();
for (const e of events) if (e.pid === pid && e.name === "RunTask" && e.ph === "X") byTid.set(e.tid, (byTid.get(e.tid) ?? 0) + e.dur);
const tid = [...byTid.entries()].sort((a, b) => b[1] - a[1])[0][0];
const main = events.filter((e) => e.pid === pid && e.tid === tid).sort((a, b) => a.ts - b.ts);
const top = (stack) => (stack ?? []).slice(0, 4).map((f) => `${f.functionName || "(anon)"}@${(f.url || "").split("/").pop()}:${f.lineNumber}:${f.columnNumber}`).join(" < ");
for (const e of main) {
  if (e.ts < mark.ts || e.ph !== "X" || e.dur < 10000) continue;
  if (e.name !== "Layout" && e.name !== "UpdateLayoutTree") continue;
  const stack = e.args?.beginData?.stackTrace ?? e.args?.data?.stackTrace;
  const count = e.name === "Layout" ? `${e.args?.beginData?.dirtyObjects ?? "?"}/${e.args?.beginData?.totalObjects ?? "?"} objects` : `${e.args?.elementCount ?? e.args?.data?.elementCount ?? "?"} elements`;
  console.log(`${String(Math.round((e.ts - mark.ts) / 1000)).padStart(6)} ms ${e.name.padEnd(16)} ${String(Math.round(e.dur / 1000)).padStart(4)} ms  ${count}  ${stack ? "forced by " + top(stack) : "(frame)"}`);
}
await browser.close();
