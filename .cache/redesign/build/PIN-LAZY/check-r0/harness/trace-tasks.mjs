// Diagnosis (harness only): a devtools timeline trace of a cold deep link per
// build; for each main-thread task over 50 ms, the time by event kind
// (EvaluateScript, v8.compile, FunctionCall, UpdateLayoutTree, Layout, ...),
// summed over N runs, so a task that grew can be explained.
//   node trace-tasks.mjs <view> <runs>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
const [view, runs] = process.argv.slice(2);
const BASE = { head: "http://127.0.0.1:5004", unit: "http://127.0.0.1:5002" };
const browser = await chromium.launch();
const sum = { head: {}, unit: {} };
const taskSum = { head: [], unit: [] };
for (let i = 0; i < Number(runs); i++)
  for (const build of i % 2 ? ["unit", "head"] : ["head", "unit"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    await browser.startTracing(page, { categories: ["devtools.timeline", "v8", "disabled-by-default-devtools.timeline", "blink.user_timing", "loading"] });
    await page.goto(`${BASE[build]}/dashboard?view=${view}`);
    await page.waitForTimeout(2500);
    const buf = await browser.stopTracing();
    await ctx.close();
    const events = JSON.parse(buf.toString()).traceEvents;
    // The renderer main thread: the one with CrRendererMain name for the page's process.
    const names = events.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain");
    // Pick the main thread that ran the most RunTask time.
    const byThread = new Map();
    for (const e of events) if (e.name === "RunTask" && e.ph === "X") {
      const k = `${e.pid}:${e.tid}`;
      byThread.set(k, (byThread.get(k) ?? 0) + e.dur);
    }
    const mains = new Set(names.map((n) => `${n.pid}:${n.tid}`));
    const main = [...byThread].filter(([k]) => mains.has(k)).sort((a, b) => b[1] - a[1])[0]?.[0];
    const onMain = events.filter((e) => `${e.pid}:${e.tid}` === main && e.ph === "X");
    const tasks = onMain.filter((e) => e.name === "RunTask" && e.dur > 50000).sort((a, b) => a.ts - b.ts);
    const t0 = Math.min(...onMain.map((e) => e.ts));
    const list = [];
    for (const task of tasks) {
      const inside = onMain.filter((e) => e !== task && e.ts >= task.ts && e.ts + e.dur <= task.ts + task.dur);
      // Top-level children only: events not contained in another inside event.
      const kinds = {};
      for (const e of inside) {
        const parent = inside.find((p) => p !== e && p.ts <= e.ts && p.ts + p.dur >= e.ts + e.dur && p.dur > e.dur);
        if (parent) continue;
        kinds[e.name] = (kinds[e.name] ?? 0) + e.dur / 1000;
      }
      list.push({ at: Math.round((task.ts - t0) / 1000), dur: Math.round(task.dur / 1000), kinds });
      for (const [k, v] of Object.entries(kinds)) sum[build][k] = (sum[build][k] ?? 0) + v;
    }
    taskSum[build].push(list.map((t) => t.dur));
    console.log(`run ${i} ${build}: ` + list.map((t) => `${t.dur}ms[${Object.entries(t.kinds).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", ")}]`).join(" | "));
  }
console.log("long-task time by top-level event kind, per run (head -> unit):");
const n = Number(runs);
for (const k of new Set([...Object.keys(sum.head), ...Object.keys(sum.unit)]))
  if (Math.abs((sum.unit[k] ?? 0) - (sum.head[k] ?? 0)) / n > 1 || (sum.head[k] ?? 0) / n > 5)
    console.log(`  ${k.padEnd(28)} ${((sum.head[k] ?? 0) / n).toFixed(1).padStart(7)} ${((sum.unit[k] ?? 0) / n).toFixed(1).padStart(7)} ${(((sum.unit[k] ?? 0) - (sum.head[k] ?? 0)) / n).toFixed(1).padStart(7)}`);
await browser.close();
