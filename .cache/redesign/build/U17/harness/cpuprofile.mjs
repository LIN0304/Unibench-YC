// Where the launches deep link spends CPU before and after its first commit: a V8 CPU profile of one
// cold /dashboard?view=launches on a production build with source maps (vite build --sourcemap),
// served through page.route. Prints self time by source function (file:line name) for two windows:
// navigation -> data-view-ready, and data-view-ready -> data-stage="complete".
//   node cpuprofile.mjs <dist-with-maps> [rail]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { SourceMapConsumer } from "/home/user/Unibench-YC/node_modules/source-map-js/source-map.js";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".map": "application/json" };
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
const cdp = await ctx.newCDPSession(page);
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
let t0;
if (mode === "rail") {
  await page.goto(`${base}/dashboard?view=dashboard`);
  await page.locator('main[data-view-ready="dashboard"]').waitFor({ state: "attached" });
  await page.waitForTimeout(1500);
  const button = page.locator('button.rail-button[aria-label="Model releases"]');
  await button.hover();
  await page.waitForFunction(() => window.__unibenchLazy?.loaded("launches") === true);
  await cdp.send("Profiler.start");
  await button.click();
} else {
  await cdp.send("Profiler.start");
  await page.goto(`${base}/dashboard?view=launches`, { waitUntil: "commit" });
}
await page.locator('main[data-view-ready="launches"]').waitFor({ state: "attached" });
const ready = await page.evaluate(() => performance.getEntriesByName("view:launches:mounted")[0]?.startTime ?? performance.now());
await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 30000 });
const { profile } = await cdp.send("Profiler.stop");
// The profile's clock: microseconds, in the same timebase as performance.now()*1000 + timeOrigin offset; align by the first sample.
const origin = await page.evaluate(() => performance.timeOrigin);
const maps = new Map();
async function mapFor(url) {
  if (!url.startsWith(base)) return null;
  if (maps.has(url)) return maps.get(url);
  const file = join(dist, new URL(url).pathname) + ".map";
  const consumer = existsSync(file) ? await new SourceMapConsumer(JSON.parse(readFileSync(file, "utf8"))) : null;
  maps.set(url, consumer);
  return consumer;
}
const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
const names = new Map();
for (const n of profile.nodes) {
  const cf = n.callFrame;
  let name = cf.functionName || "(anon)";
  let where = cf.url ? cf.url.split("/").pop() : cf.functionName ? "" : "(native)";
  const c = await mapFor(cf.url);
  if (c && cf.lineNumber >= 0) {
    const pos = c.originalPositionFor({ line: cf.lineNumber + 1, column: cf.columnNumber });
    if (pos.source) { where = `${pos.source.replace(/^.*?(src|node_modules|data)\//, "$1/")}:${pos.line}`; if (pos.name) name = pos.name; }
  }
  names.set(n.id, `${name} ${where}`);
}
// sample times: startTime + cumulative timeDeltas (µs, monotonic clock); performance.now() is relative to timeOrigin.
const startUs = profile.startTime;
let t = startUs;
const windows = [new Map(), new Map()];
// The monotonic clock of the profile and performance.now() differ by an offset: estimate it from the
// mount mark's nearest sample is not possible, so use the profile's own start as navigation (deep) or click (rail).
const readyUs = startUs + ready * 1000 - (mode === "rail" ? 0 : 0);
const navStartPerf = mode === "rail" ? null : 0;
for (let i = 0; i < profile.samples.length; i++) {
  t += profile.timeDeltas[i];
  const rel = (t - startUs) / 1000;
  const w = mode === "rail" ? (rel < 50 ? 0 : 1) : (rel <= ready ? 0 : 1);
  const id = profile.samples[i];
  const key = names.get(id);
  windows[w].set(key, (windows[w].get(key) ?? 0) + profile.timeDeltas[i] / 1000);
}
for (const [w, label] of [[0, mode === "rail" ? "click (first 50 ms)" : `navigation -> data-view-ready (${Math.round(ready)} ms)`], [1, "after data-view-ready -> complete"]]) {
  const filter = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
  const entries = [...windows[w].entries()].filter(([k]) => !/^\(idle\)|^\(program\)|^\(garbage collector\)/.test(k) && (!filter || filter.test(k))).sort((a, b) => b[1] - a[1]).slice(0, 30);
  const total = [...windows[w].entries()].filter(([k]) => !/^\(idle\)/.test(k)).reduce((s, [, v]) => s + v, 0);
  console.log(`\n== ${label}: busy ${Math.round(total)} ms (gc ${Math.round(windows[w].get("(garbage collector) (native)") ?? 0)}, program ${Math.round(windows[w].get("(program) (native)") ?? 0)})`);
  for (const [k, v] of entries) console.log(`  ${v.toFixed(1).padStart(7)} ms  ${k}`);
}
await browser.close();
