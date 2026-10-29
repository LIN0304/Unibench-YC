// Performance A/B (SPEC §6.4, §6.5) for PIN-LAZY: HEAD's build vs the unit's,
// interleaved, each run in a fresh browser context at 1440 x 1000.
//   node perf.mjs <port> <runs> <out.jsonl> [scenario,...]
// Builds are served by abserve.mjs on <port> as head.localhost / unit.localhost.
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { appendFileSync } from "node:fs";
const [port, runsArg, out, only] = process.argv.slice(2);
const runs = Number(runsArg);
// view: [root selector (content), header action, rail label]
const VIEWS = {
  live: [".live-workspace", "Explore releases", "Fetch & pricing"],
  reviews: ['[data-testid="review-workspace"]', "Review source checks", "Benchmark intelligence"],
  frontier: ['[data-testid="frontier-lab"]', "Fetch official data", "Frontier lab"],
  monitor: [".agent-monitor", "Inspect model evidence", "Agent monitor"],
  dashboard: ["#ov-hero", "Plan a task", "Overview"],
  explore: [".stats-strip", "Export data", "Benchmark catalog"],
};
const SCENARIOS = [
  ...["live", "reviews", "frontier", "monitor", "dashboard", "explore"].map((v) => ({ id: `deep:${v}`, view: v, kind: "deep" })),
  ...["live", "reviews", "frontier", "monitor"].map((v) => ({ id: `rail:${v}`, view: v, kind: "rail" })),
].filter((s) => !only || only.split(",").includes(s.id));
const browser = await chromium.launch();
async function measure(build, scenario) {
  const base = `http://${build}.localhost:${port}`;
  const [root, action, label] = VIEWS[scenario.view];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__tasks = []; window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
  });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  const actionReady = (name) => page.waitForFunction((n) => [...document.querySelectorAll(".header-actions button, .header-actions a")]
    .some((b) => b.textContent?.includes(n) && !b.disabled && b.getAttribute("aria-disabled") !== "true"), name);
  const content = (view) => page.waitForFunction(([sel, v]) => {
    const el = document.querySelector(sel);
    return !!el && !el.closest("[hidden]") && document.querySelector("main")?.dataset.workspace === v && !document.querySelector("main p.cs-loading");
  }, [VIEWS[view][0], view]);
  const r = { build, scenario: scenario.id };
  if (scenario.kind === "deep") {
    const t0 = Date.now();
    await page.goto(`${base}/dashboard?view=${scenario.view}`, { waitUntil: "commit" });
    await page.getByRole("heading", { level: 1 }).first().waitFor(); r.h1 = Date.now() - t0;
    await content(scenario.view); r.content = Date.now() - t0;
    await actionReady(action); r.act = Date.now() - t0;
    await page.waitForTimeout(4000);
    const m = await metrics();
    Object.assign(r, { TaskDuration: m.TaskDuration * 1000, LayoutCount: m.LayoutCount, RecalcStyleCount: m.RecalcStyleCount, ScriptDuration: m.ScriptDuration * 1000 });
    const { tasks, mounted, cls } = await page.evaluate((v) => ({ tasks: window.__tasks, cls: window.__cls, mounted: performance.getEntriesByName(`view:${v}:mounted`)[0]?.startTime ?? null }), scenario.view);
    r.longest = Math.max(0, ...tasks.map((t) => t[1]));
    r.longestAfterMount = mounted == null ? null : Math.max(0, ...tasks.filter((t) => t[0] >= mounted).map((t) => t[1]));
    r.cls = cls;
  } else {
    await page.goto(`${base}/dashboard?view=dashboard`);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    await content("dashboard");
    await page.waitForTimeout(2500);
    const button = page.getByRole("navigation", { name: "Workspace navigation", exact: true }).getByRole("button", { name: label, exact: true });
    await button.hover();
    // The preload case: wait for the chunk (the unit has the probe; HEAD's views are in the entry).
    await page.waitForFunction((v) => !window.__unibenchLazy || window.__unibenchLazy.loaded(v), scenario.view);
    await page.evaluate(() => { window.__tasks = []; window.__cls = 0; });
    const before = await metrics();
    const t0 = Date.now();
    await button.click();
    await content(scenario.view); r.content = Date.now() - t0;
    await page.waitForTimeout(3000);
    const m = await metrics();
    Object.assign(r, { TaskDuration: (m.TaskDuration - before.TaskDuration) * 1000, LayoutCount: m.LayoutCount - before.LayoutCount, RecalcStyleCount: m.RecalcStyleCount - before.RecalcStyleCount, ScriptDuration: (m.ScriptDuration - before.ScriptDuration) * 1000 });
    const { tasks, cls } = await page.evaluate(() => ({ tasks: window.__tasks, cls: window.__cls }));
    r.longest = Math.max(0, ...tasks.map((t) => t[1]));
    r.cls = cls;
  }
  await ctx.close();
  return r;
}
// Quiet gate (QUIET=<fraction>): before each interleaved pair, wait until
// the machine's CPUs (all of them, over one second) are at most that busy, so
// both builds of a pair are measured on a quiet machine. Gives up after
// QUIET_MAX_S seconds and measures anyway; each run records what it saw.
import { readFileSync } from "node:fs";
const QUIET = Number(process.env.QUIET ?? 0);
const QUIET_MAX = Number(process.env.QUIET_MAX_S ?? 900) * 1000;
const cpu = () => { const f = readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/).slice(1).map(Number); return { idle: f[3] + f[4], total: f.reduce((a, b) => a + b, 0) }; };
const busy = async () => { const a = cpu(); await new Promise((r) => setTimeout(r, 1000)); const b = cpu(); return 1 - (b.idle - a.idle) / (b.total - a.total); };
async function quiet() {
  if (!QUIET) return { busy: null, waited: 0 };
  const start = Date.now();
  for (;;) {
    const b = await busy();
    if (b <= QUIET || Date.now() - start > QUIET_MAX) return { busy: Math.round(b * 100) / 100, waited: Math.round((Date.now() - start) / 1000) };
    await new Promise((r) => setTimeout(r, 2000));
  }
}
for (let i = 0; i < runs; i++)
  for (const scenario of SCENARIOS) {
    const gate = await quiet();
    for (const build of i % 2 ? ["unit", "head"] : ["head", "unit"]) {
      let r;
      try { r = await measure(build, scenario); } catch (e) { r = { build, scenario: scenario.id, error: String(e).slice(0, 200) }; }
      r.run = i; r.load = (await import("node:os")).loadavg()[0]; r.busy = gate.busy; r.waited = gate.waited;
      appendFileSync(out, JSON.stringify(r) + "\n");
      console.log(JSON.stringify(r));
    }
  }
await browser.close();
