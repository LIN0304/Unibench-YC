// U16 checker round 0: the SPEC §6.5 CDP measurement, one run per call (a
// fresh browser each run), plus the view's own stages. Harness only.
//   node measure.mjs <baseURL> <mode> [cpuRate]
// mode: deep  -> /dashboard?view=lineage (cold deep link)
//       rail  -> /dashboard?view=dashboard, hover the rail button, wait for the
//                chunk (__unibenchLazy.loaded), click; times from the click
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync } from "node:fs";

const [base, mode = "deep", rate = "1"] = process.argv.slice(2);
const load = () => readFileSync("/proc/loadavg", "utf8").split(" ")[0];
const load0 = load();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
await page.addInitScript(() => {
  window.__tasks = [];
  window.__cls = 0;
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]);
  }).observe({ type: "longtask", buffered: true });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
});
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
if (+rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: +rate });
const H2 = "#lg-universe-title, #lineage-empty-title";
const result = { mode, rate: +rate };
let t0;
if (mode === "deep") {
  t0 = Date.now();
  await page.goto(base + "/dashboard?view=lineage", { waitUntil: "commit" });
  await page.getByRole("heading", { level: 1 }).waitFor();
  result.h1 = Date.now() - t0;
} else {
  await page.goto(base + "/dashboard?view=dashboard");
  await page.locator('main[data-view-ready="dashboard"]').waitFor({ state: "attached" });
  const button = page.locator('nav button, aside button, [role="navigation"] button').filter({ hasText: "Benchmark graph" }).first();
  await button.hover();
  await page.waitForFunction(() => window.__unibenchLazy?.loaded("lineage") === true);
  await page.waitForTimeout(1000);
  await page.evaluate(() => (window.__tasks.length = 0));
  t0 = Date.now();
  await button.click();
}
await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached" });
result.content = Date.now() - t0;
await page.locator(H2).first().waitFor();
result.first = Date.now() - t0;
await page.waitForFunction(
  (n) =>
    [...document.querySelectorAll("button")].some(
      (b) => b.textContent?.includes(n) && !b.disabled && b.getAttribute("aria-disabled") !== "true",
    ),
  "Export families (CSV)",
);
result.act = Date.now() - t0;
result.rows363 = await page
  .waitForFunction(() => document.querySelectorAll("#lg-every tbody tr[data-family]").length === 363, null, { timeout: 15000 })
  .then(
    () => Date.now() - t0,
    () => null,
  );
result.graph = await page
  .locator(".lg-universe-svg[data-graph-ready]")
  .waitFor({ state: "attached", timeout: 15000 })
  .then(
    () => Date.now() - t0,
    () => null,
  );
result.stage = await page
  .locator('[data-stage="complete"]')
  .first()
  .waitFor({ state: "attached", timeout: 15000 })
  .then(
    () => Date.now() - t0,
    () => null,
  );
await page.waitForTimeout(4000);
const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
const { tasks, mounted, cls, readyMark } = await page.evaluate(() => ({
  tasks: window.__tasks,
  cls: window.__cls,
  mounted: performance.getEntriesByName("view:lineage:mounted")[0]?.startTime ?? null,
  readyMark: null,
}));
result.longest = Math.max(0, ...tasks.map((t) => t[1]));
result.longestAfterMount = mounted == null ? null : Math.max(0, ...tasks.filter((t) => t[0] >= mounted).map((t) => t[1]));
result.tasksAfterMount = mounted == null ? null : tasks.filter((t) => t[0] >= mounted).map((t) => Math.round(t[1]));
result.tbt = tasks.reduce((s, t) => s + Math.max(0, t[1] - 50), 0);
result.cls = cls;
result.TaskDuration = m.TaskDuration * 1000;
result.ScriptDuration = m.ScriptDuration * 1000;
result.LayoutCount = m.LayoutCount;
result.RecalcStyleCount = m.RecalcStyleCount;
result.load = [load0, load()];
console.log(JSON.stringify(result));
await browser.close();
