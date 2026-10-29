// Diagnosis (harness only): the long tasks of a cold deep link, with the
// moments the view's content and its export action arrive, per build, so a
// longer task can be placed in the page's timeline.
//   node diag-tasks.mjs <view> <runs> [profile]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
const [view, runs, profileArg] = process.argv.slice(2);
const BASE = { head: "http://127.0.0.1:5004", unit: "http://127.0.0.1:5002" };
const browser = await chromium.launch();
const totals = { head: {}, unit: {} };
for (let i = 0; i < Number(runs); i++)
  for (const build of i % 2 ? ["unit", "head"] : ["head", "unit"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      const w = window;
      w.__tasks = [];
      w.__ev = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.__tasks.push([Math.round(e.startTime), Math.round(e.duration)]);
      }).observe({ type: "longtask", buffered: true });
      for (const type of ["unibench:export-ready", "unibench:export-gone"])
        addEventListener(type, () => w.__ev.push(`${type.split(":")[1]} ${Math.round(performance.now())}`));
      new MutationObserver(() => {
        const main = document.getElementById("main-content");
        if (!main) return;
        const k = `${main.querySelector("p.cs-loading") ? "loading" : ""}${main.querySelector("section.panel, [data-testid]") ? "+content" : ""}`;
        if (w.__last !== k) { w.__last = k; w.__ev.push(`${k || "empty"} ${Math.round(performance.now())}`); }
      }).observe(document, { subtree: true, childList: true });
    });
    let cdp;
    if (profileArg) {
      cdp = await ctx.newCDPSession(page);
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
      await cdp.send("Profiler.start");
    }
    await page.goto(`${BASE[build]}/dashboard?view=${view}`);
    await page.waitForTimeout(3000);
    const r = await page.evaluate(() => ({ tasks: window.__tasks, ev: window.__ev,
      marks: performance.getEntriesByType("mark").map((m) => `${m.name} ${Math.round(m.startTime)}`) }));
    console.log(`run ${i} ${build}: tasks ${JSON.stringify(r.tasks)} | ${r.ev.join(", ")} | ${r.marks.join(", ")}`);
    if (cdp) {
      const { profile } = await cdp.send("Profiler.stop");
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      profile.samples.forEach((id, k) => {
        const n = byId.get(id).callFrame;
        const file = (n.url || "").split("/").pop().replace(/-[A-Za-z0-9_-]{8}\.js$/, ".js");
        const key = n.url ? `${n.functionName || "(anon)"} ${file}:${n.lineNumber}:${n.columnNumber}` : n.functionName;
        totals[build][key] = (totals[build][key] ?? 0) + (profile.timeDeltas[k] ?? 0) / 1000;
      });
    }
    await ctx.close();
  }
if (profileArg) {
  const n = Number(runs);
  const keys = new Set([...Object.keys(totals.head), ...Object.keys(totals.unit)]);
  console.log("self time per run, biggest increases (head -> unit):");
  [...keys].map((k) => [k, ((totals.unit[k] ?? 0) - (totals.head[k] ?? 0)) / n, (totals.head[k] ?? 0) / n, (totals.unit[k] ?? 0) / n])
    .sort((a, b) => b[1] - a[1]).slice(0, 25)
    .forEach(([k, d, h, u]) => console.log(`  +${d.toFixed(1).padStart(6)}  (${h.toFixed(1)} -> ${u.toFixed(1)})  ${k}`));
  console.log("biggest decreases:");
  [...keys].map((k) => [k, ((totals.unit[k] ?? 0) - (totals.head[k] ?? 0)) / n, (totals.head[k] ?? 0) / n, (totals.unit[k] ?? 0) / n])
    .sort((a, b) => a[1] - b[1]).slice(0, 10)
    .forEach(([k, d, h, u]) => console.log(`  ${d.toFixed(1).padStart(7)}  (${h.toFixed(1)} -> ${u.toFixed(1)})  ${k}`));
}
await browser.close();
