// Diagnosis (harness only): where a cold deep link spends main-thread time,
// per build. A devtools timeline trace over navigation + SETTLE ms; every
// main-thread RunTask is attributed to its first-level child event kinds
// (EvaluateScript/v8.evaluateModule, FunctionCall, TimerFire,
// FireAnimationFrame, UpdateLayoutTree, Layout, Paint, ParseHTML, ...), and
// to its own time when nothing below it covers it. Summed per run, averaged
// over runs, builds interleaved. Builds are served by abserve.mjs on 5000.
//   BUILDS=head,unit node trace-all.mjs <view> <runs> [settleMs]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
const [view, runsArg, settleArg] = process.argv.slice(2);
const runs = Number(runsArg);
const SETTLE = Number(settleArg ?? 4500);
const BUILDS = (process.env.BUILDS ?? "head,unit").split(",");
const browser = await chromium.launch();
const sum = Object.fromEntries(BUILDS.map((b) => [b, {}]));
const sumT = Object.fromEntries(BUILDS.map((b) => [b, {}]));
const totalT = Object.fromEntries(BUILDS.map((b) => [b, []]));
const total = Object.fromEntries(BUILDS.map((b) => [b, []]));
for (let i = 0; i < runs; i++)
  for (const build of [...BUILDS.slice(i % BUILDS.length), ...BUILDS.slice(0, i % BUILDS.length)]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    await browser.startTracing(page, { categories: ["devtools.timeline", "v8", "disabled-by-default-v8.compile", "disabled-by-default-devtools.timeline", "blink.user_timing", "loading"] });
    await page.goto(`http://${build}.localhost:5000/dashboard?view=${view}`, { waitUntil: "commit" });
    await page.waitForTimeout(SETTLE);
    const buf = await browser.stopTracing();
    await ctx.close();
    const events = JSON.parse(buf.toString()).traceEvents;
    const mains = new Set(events.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain").map((e) => `${e.pid}:${e.tid}`));
    const byThread = new Map();
    for (const e of events) if (e.name === "RunTask" && e.ph === "X") {
      const k = `${e.pid}:${e.tid}`;
      if (mains.has(k)) byThread.set(k, (byThread.get(k) ?? 0) + e.dur);
    }
    const main = [...byThread].sort((a, b) => b[1] - a[1])[0]?.[0];
    const onMain = events.filter((e) => `${e.pid}:${e.tid}` === main && e.ph === "X" && e.dur > 0).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const tasks = onMain.filter((e) => e.name === "RunTask");
    const kinds = {};
    const kindsT = {};
    let t = 0, tt = 0;
    for (const task of tasks) {
      t += task.dur;
      tt += task.tdur ?? 0;
      // First-level children: events inside the task not inside another inside event.
      const inside = onMain.filter((e) => e !== task && e.name !== "RunTask" && e.ts >= task.ts && e.ts + e.dur <= task.ts + task.dur);
      let covered = 0, end = -1;
      for (const e of inside) {
        if (e.ts < end) continue; // nested in the previous first-level event
        kinds[e.name] = (kinds[e.name] ?? 0) + e.dur / 1000;
        kindsT[e.name] = (kindsT[e.name] ?? 0) + (e.tdur ?? 0) / 1000;
        covered += e.dur;
        end = e.ts + e.dur;
      }
      kinds["(task self)"] = (kinds["(task self)"] ?? 0) + (task.dur - covered) / 1000;
    }
    total[build].push(t / 1000);
    totalT[build].push(tt / 1000);
    for (const [k, v] of Object.entries(kinds)) sum[build][k] = (sum[build][k] ?? 0) + v;
    for (const [k, v] of Object.entries(kindsT)) sumT[build][k] = (sumT[build][k] ?? 0) + v;
    console.log(`run ${i} ${build}: main-thread task time ${(t / 1000).toFixed(1)} ms wall, ${(tt / 1000).toFixed(1)} ms cpu, in ${tasks.length} tasks`);
  }
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(`task time median wall / cpu: ${BUILDS.map((b) => `${b} ${med(total[b]).toFixed(1)} / ${med(totalT[b]).toFixed(1)}`).join(", ")}`);
console.log(`per-run mean by first-level event (${BUILDS.join(" / ")}), rows that differ by > 1 ms or exceed 5 ms:`);
const keys = new Set(BUILDS.flatMap((b) => Object.keys(sum[b])));
const rows = [...keys].map((k) => [k, BUILDS.map((b) => (sum[b][k] ?? 0) / runs), BUILDS.map((b) => (sumT[b][k] ?? 0) / runs)]);
rows.sort((a, b) => Math.abs(b[1].at(-1) - b[1][0]) - Math.abs(a[1].at(-1) - a[1][0]));
for (const [k, v, vt] of rows)
  if (Math.abs(v.at(-1) - v[0]) > 1 || v[0] > 5) console.log(`  ${k.padEnd(34)} wall ${v.map((x) => x.toFixed(1).padStart(7)).join(" ")} d ${(v.at(-1) - v[0]).toFixed(1).padStart(6)} | cpu ${vt.map((x) => x.toFixed(1).padStart(7)).join(" ")} d ${(vt.at(-1) - vt[0]).toFixed(1).padStart(6)}`);
await browser.close();
