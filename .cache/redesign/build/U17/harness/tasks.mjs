// Where the launches arrival spends its main thread: a Chrome trace of one cold deep link (or, with
// "rail", one click on the rail's Model releases after its chunk was preloaded by pointing at it) on a
// production build served through page.route, listing every main-thread task of >= 8 ms from the
// view's mount mark until data-stage="complete" (and the 2 s after), with what ran inside it.
//   node tasks.mjs <dist> [deep|rail] [out.json]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const [dist, mode = "deep", outFile] = process.argv.slice(2);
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
const categories = ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing", "v8.execute"];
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
await page.waitForTimeout(2000);
const buf = await browser.stopTracing();
const trace = JSON.parse(buf.toString());
const events = trace.traceEvents ?? trace;
const mark = events.find((e) => e.name === "view:launches:mounted");
// The renderer main thread: the one with the mount mark's pid and the most RunTask time.
const pid = mark?.pid;
const byTid = new Map();
for (const e of events) if (e.pid === pid && e.name === "RunTask" && e.ph === "X") byTid.set(e.tid, (byTid.get(e.tid) ?? 0) + e.dur);
const tid = [...byTid.entries()].sort((a, b) => b[1] - a[1])[0][0];
const main = events.filter((e) => e.pid === pid && e.tid === tid && e.ph === "X").sort((a, b) => a.ts - b.ts);
const tasks = main.filter((e) => e.name === "RunTask");
const start = mark ? mark.ts : tasks[0].ts;
const out = [];
for (const t of tasks) {
  if (t.ts + t.dur < start || t.dur < 8000) continue;
  const inside = main.filter((e) => e !== t && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur);
  const sum = {};
  for (const e of inside) if (["FunctionCall", "EvaluateScript", "v8.compile", "TimerFire", "FireAnimationFrame", "FireIdleCallback", "EventDispatch", "UpdateLayoutTree", "Layout", "Paint", "PrePaint", "Layerize", "ParseHTML", "RunMicrotasks", "MajorGC", "MinorGC", "V8.GC_SCAVENGER", "HitTest", "ScheduleStyleRecalculation"].includes(e.name)) sum[e.name] = (sum[e.name] ?? 0) + e.dur;
  const fn = inside.find((e) => e.name === "FunctionCall")?.args?.data;
  out.push({ at: Math.round((t.ts - start) / 1000), ms: Math.round(t.dur / 1000), what: Object.fromEntries(Object.entries(sum).filter(([, v]) => v >= 2000).map(([k, v]) => [k, Math.round(v / 1000)])), fn: fn ? `${fn.functionName || "(anon)"}@${(fn.url || "").split("/").pop()}:${fn.lineNumber}` : null });
}
for (const o of out) console.log(`${String(o.at).padStart(6)} ms  ${String(o.ms).padStart(4)} ms  ${JSON.stringify(o.what)}  ${o.fn ?? ""}`);
if (outFile) writeFileSync(outFile, JSON.stringify(out, null, 1));
await browser.close();
