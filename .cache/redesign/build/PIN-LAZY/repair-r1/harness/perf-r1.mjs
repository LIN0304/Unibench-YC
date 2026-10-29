// Checker's performance A/B (SPEC §6.4, §6.5) for PIN-LAZY: HEAD's production
// build vs the unit's, each served by its own `vite preview` (proxying /api to
// its own backend), interleaved per run (HEAD first on even runs, the unit
// first on odd ones), each run in a fresh browser context at 1440 x 1000.
//   node perf-chk.mjs <runs> <out.jsonl> <scenario,...>
// Scenarios: deep:<view> (cold deep link), rail:<view> (rail click after the
// hover preload has finished), railcold:<view> (rail click with no wait: the
// click's own pointer movement starts the chunk; information only).
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { loadavg } from "node:os";

const [runsArg, out, only] = process.argv.slice(2);
const runs = Number(runsArg);
// Builds served by abserve.mjs on one port, picked by host name.
const BUILDS = (process.env.BUILDS ?? "head,unit").split(",");
const BASE = Object.fromEntries(BUILDS.map((b) => [b, `http://${b}.localhost:5000`]));
// view: [content root selector, a header action that is enabled once the
// view can act, rail label]. Each root is the view's own outermost element at
// HEAD (the same component code on both builds).
const VIEWS = {
  live: [".live-workspace", "Explore releases", "Fetch & pricing"],
  reviews: ['[data-testid="review-workspace"]', "Review source checks", "Benchmark intelligence"],
  frontier: ['[data-testid="frontier-lab"]', "Fetch official data", "Frontier lab"],
  monitor: ['[data-testid="agent-monitor"]', "Inspect model evidence", "Agent monitor"],
  dashboard: ["#ov-hero", "Plan a task", "Overview"],
  explore: [".stats-strip", "Export data", "Benchmark catalog"],
  lineage: ["#lineage-empty-title", "Export families (CSV)", "Benchmark graph"],
  launches: ["#launches-empty-title", "Export ledger (CSV)", "Model releases"],
  models: [":scope > :not(.page-header):not(.workspace-footer):not(.cs-sr)", "Benchmark atlas", "Model scores"],
  // Eager views timed only for parity (no own root needed: an eager view's
  // content is main's first child after the page header, in the place's
  // first commit on both builds). Run them with SKIP_ACT=1.
  observatory: [":scope > :not(.page-header):not(.workspace-footer):not(.cs-sr)", "", "Observatory"],
  journal: [":scope > :not(.page-header):not(.workspace-footer):not(.cs-sr)", "", "Journal"],
  compare: [":scope > :not(.page-header):not(.workspace-footer):not(.cs-sr)", "", "Comparison lab"],
};
const SCENARIOS = only.split(",").map((id) => {
  const [kind, view] = id.split(":");
  return { id, kind, view };
});

const cpu = () => {
  const f = readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
  return { idle: f[3] + f[4], total: f.reduce((a, b) => a + b, 0) };
};
const busy = async () => {
  const a = cpu();
  await new Promise((r) => setTimeout(r, 1000));
  const b = cpu();
  return Math.round((1 - (b.idle - a.idle) / (b.total - a.total)) * 100) / 100;
};


// Load-robust work measure: the CPU time (schedstat, ns) of this browser's
// renderer threads, read from /proc. Being preempted by another process does
// not add to it, unlike a task's wall time. Main = each renderer's main
// thread; all = every thread of every renderer process.
const children = () => {
  const kids = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push(Number(d));
    } catch {}
  }
  return kids;
};
function rendererThreads() {
  const kids = children();
  const out = new Map();
  const walk = (pid) => {
    for (const k of kids.get(pid) ?? []) {
      walk(k);
      let cmd = "";
      try { cmd = readFileSync(`/proc/${k}/cmdline`, "utf8"); } catch { continue; }
      if (!cmd.includes("--type=renderer")) continue;
      let tids = [];
      try { tids = readdirSync(`/proc/${k}/task`); } catch { continue; }
      for (const t of tids) {
        try {
          // Chrome leaves the main thread unnamed on Linux: it is the
          // thread whose id is the process id.
          const ns = Number(readFileSync(`/proc/${k}/task/${t}/schedstat`, "utf8").split(" ")[0]);
          out.set(`${k}/${t}`, { main: t === String(k), ns });
        } catch {}
      }
    }
  };
  walk(process.pid);
  return out;
}
function cpuSince(before) {
  const after = rendererThreads();
  let main = 0, all = 0;
  for (const [key, t] of after) {
    const d = (t.ns - (before.get(key)?.ns ?? 0)) / 1e6;
    all += d;
    if (t.main) main += d;
  }
  return { cpuMain: Math.round(main * 10) / 10, cpuAll: Math.round(all * 10) / 10 };
}

const browser = await chromium.launch();

async function measure(build, sc) {
  const base = BASE[build];
  const [root, action, label] = VIEWS[sc.view];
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
  const metrics = async () =>
    Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  // Same definition on both builds: the view's own root is in <main>, not in
  // a hidden kept-view wrapper, <main> names the view, and no loading line
  // stands in <main>.
  const content = (v) =>
    page.waitForFunction(
      ([sel, v]) => {
        const main = document.querySelector("main");
        const el = main?.querySelector(sel);
        return !!el && !el.closest("[hidden]") && main.dataset.workspace === v && !main.querySelector("p.cs-loading");
      },
      [VIEWS[v][0], v],
    );
  const actionReady = (name) =>
    page.waitForFunction(
      (n) =>
        [...document.querySelectorAll(".header-actions button, .header-actions a")].some(
          (b) => b.textContent?.includes(n) && !b.disabled && b.getAttribute("aria-disabled") !== "true",
        ),
      name,
    );
  const r = { build, scenario: sc.id };
  if (sc.kind === "deep") {
    const cpu0 = rendererThreads();
    const t0 = Date.now();
    await page.goto(`${base}/dashboard?view=${sc.view}`, { waitUntil: "commit" });
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    r.h1 = Date.now() - t0;
    await content(sc.view);
    r.content = Date.now() - t0;
    if (!process.env.SKIP_ACT) {
      await actionReady(action);
      r.act = Date.now() - t0;
    }
    await page.waitForTimeout(4000);
    const m = await metrics();
    Object.assign(r, cpuSince(cpu0));
    Object.assign(r, {
      TaskDuration: m.TaskDuration * 1000,
      LayoutCount: m.LayoutCount,
      RecalcStyleCount: m.RecalcStyleCount,
      ScriptDuration: m.ScriptDuration * 1000,
    });
    const e = await page.evaluate((v) => {
      const nav = performance.getEntriesByType("navigation")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return {
        tasks: window.__tasks,
        cls: window.__cls,
        mounted: performance.getEntriesByName(`view:${v}:mounted`)[0]?.startTime ?? null,
        viewReady: document.querySelector("main")?.dataset.viewReady ?? null,
        fcp: fcp?.startTime ?? null,
        dcl: nav?.domContentLoadedEventEnd ?? null,
      };
    }, sc.view);
    r.longest = Math.max(0, ...e.tasks.map((t) => t[1]));
    r.longestAfterMount =
      e.mounted == null ? null : Math.max(0, ...e.tasks.filter((t) => t[0] >= e.mounted).map((t) => t[1]));
    r.tbt = e.tasks.reduce((s, t) => s + Math.max(0, t[1] - 50), 0);
    r.cls = e.cls;
    r.mounted = e.mounted;
    r.viewReady = e.viewReady;
    r.fcp = e.fcp;
    r.dcl = e.dcl;
  } else {
    await page.goto(`${base}/dashboard?view=dashboard`);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    await content("dashboard");
    await page.waitForTimeout(2500);
    const button = page
      .getByRole("navigation", { name: "Workspace navigation", exact: true })
      .getByRole("button", { name: label, exact: true });
    if (sc.kind === "rail") {
      await button.hover();
      // The preload case (SPEC §6.5): wait for the chunk, never a fixed
      // delay. HEAD has no probe: its views are in the entry.
      await page.waitForFunction((v) => !window.__unibenchLazy || window.__unibenchLazy.loaded(v), sc.view);
    }
    await page.evaluate(() => {
      window.__tasks = [];
      window.__cls = 0;
    });
    const before = await metrics();
    const cpu0 = rendererThreads();
    const t0 = Date.now();
    await button.click();
    await content(sc.view);
    r.content = Date.now() - t0;
    await page.waitForTimeout(3000);
    const m = await metrics();
    Object.assign(r, cpuSince(cpu0));
    Object.assign(r, {
      TaskDuration: (m.TaskDuration - before.TaskDuration) * 1000,
      LayoutCount: m.LayoutCount - before.LayoutCount,
      RecalcStyleCount: m.RecalcStyleCount - before.RecalcStyleCount,
      ScriptDuration: (m.ScriptDuration - before.ScriptDuration) * 1000,
    });
    const e = await page.evaluate(() => ({ tasks: window.__tasks, cls: window.__cls }));
    r.longest = Math.max(0, ...e.tasks.map((t) => t[1]));
    r.tbt = e.tasks.reduce((s, t) => s + Math.max(0, t[1] - 50), 0);
    r.cls = e.cls;
  }
  await ctx.close();
  return r;
}

const QUIET = Number(process.env.QUIET ?? 0);
const QUIET_MAX = Number(process.env.QUIET_MAX_S ?? 120) * 1000;
for (let i = 0; i < runs; i++)
  for (const sc of SCENARIOS) {
    const start = Date.now();
    let b = await busy();
    while (QUIET && b > QUIET && Date.now() - start < QUIET_MAX) {
      await new Promise((r) => setTimeout(r, 2000));
      b = await busy();
    }
    const gate = { busy: b, waited: Math.round((Date.now() - start) / 1000) };
    for (const build of [...BUILDS.slice(i % BUILDS.length), ...BUILDS.slice(0, i % BUILDS.length)]) {
      let r;
      try {
        r = await measure(build, sc);
      } catch (e) {
        r = { build, scenario: sc.id, error: String(e).slice(0, 300) };
      }
      r.run = i;
      r.load = Math.round(loadavg()[0] * 100) / 100;
      r.busy = gate.busy;
      r.waited = gate.waited;
      appendFileSync(out, JSON.stringify(r) + "\n");
      console.log(JSON.stringify(r));
    }
  }
await browser.close();
