// Diagnosis (harness only): the first long task of a cold deep link, per
// build, by event kind, in wall time (dur) and in the thread's own CPU time
// (tdur, which being preempted by another process does not lengthen). Builds
// served by abserve.mjs on 5000, interleaved, fresh context per run.
//   BUILDS=head,before,unit node trace-first-r2.mjs <view> <runs>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
const [view, runsArg] = process.argv.slice(2);
const runs = Number(runsArg);
const BUILDS = (process.env.BUILDS ?? "head,unit").split(",");
const KEYS = ["v8.evaluateModule", "V8.CollectSourcePositions", "V8.ParseProgram", "V8.PreParse", "V8.CompileCode", "V8.ParseFunction"];
const browser = await chromium.launch();
const acc = Object.fromEntries(BUILDS.map((b) => [b, { task: [], taskT: [], kinds: {}, kindsT: {} }]));
for (let i = 0; i < runs; i++)
  for (const build of [...BUILDS.slice(i % BUILDS.length), ...BUILDS.slice(0, i % BUILDS.length)]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    await browser.startTracing(page, { categories: ["devtools.timeline", "v8", "disabled-by-default-v8.compile", "disabled-by-default-v8.gc", "disabled-by-default-devtools.timeline", "blink.user_timing", "loading"] });
    await page.goto(`http://${build}.localhost:5000/dashboard?view=${view}`);
    await page.waitForTimeout(2500);
    const buf = await browser.stopTracing();
    await ctx.close();
    const events = JSON.parse(buf.toString()).traceEvents;
    const mains = new Set(events.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain").map((n) => `${n.pid}:${n.tid}`));
    const byThread = new Map();
    for (const e of events) if (e.name === "RunTask" && e.ph === "X") {
      const k = `${e.pid}:${e.tid}`;
      if (mains.has(k)) byThread.set(k, (byThread.get(k) ?? 0) + e.dur);
    }
    const main = [...byThread].sort((a, b) => b[1] - a[1])[0]?.[0];
    const onMain = events.filter((e) => `${e.pid}:${e.tid}` === main && e.ph === "X");
    // The entry's evaluation: the first task that evaluates a module.
    const task = onMain.filter((e) => e.name === "RunTask").sort((a, b) => a.ts - b.ts)
      .find((t) => onMain.some((e) => e.name === "v8.evaluateModule" && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e.dur > 20000));
    if (!task) { console.log(`run ${i} ${build}: no module task`); continue; }
    const inside = onMain.filter((e) => e !== task && e.ts >= task.ts && e.ts + e.dur <= task.ts + task.dur);
    const a = acc[build];
    a.task.push(task.dur / 1000); a.taskT.push((task.tdur ?? NaN) / 1000);
    const line = [];
    for (const k of KEYS) {
      const ev = inside.filter((e) => e.name === k);
      // Count only outermost events of a kind (an event of the same kind inside another is nested).
      const outer = ev.filter((e) => !ev.some((o) => o !== e && o.ts <= e.ts && o.ts + o.dur >= e.ts + e.dur));
      const w = outer.reduce((s, e) => s + e.dur, 0) / 1000;
      const t = outer.reduce((s, e) => s + (e.tdur ?? 0), 0) / 1000;
      a.kinds[k] = (a.kinds[k] ?? 0) + w; a.kindsT[k] = (a.kindsT[k] ?? 0) + t;
      line.push(`${k.replace("V8.", "")} ${w.toFixed(0)}/${t.toFixed(0)}`);
    }
    console.log(`run ${i} ${build}: task ${(task.dur / 1000).toFixed(0)}/${((task.tdur ?? 0) / 1000).toFixed(0)} ms (wall/cpu): ${line.join(", ")}`);
  }
const med = (x) => [...x].sort((p, q) => p - q)[Math.floor(x.length / 2)];
console.log(`first module task, median wall / cpu ms: ${BUILDS.map((b) => `${b} ${med(acc[b].task).toFixed(1)} / ${med(acc[b].taskT).toFixed(1)}`).join("; ")}`);
console.log(`per-run mean inside it, wall / cpu ms (${BUILDS.join(" | ")}):`);
for (const k of KEYS)
  console.log(`  ${k.padEnd(26)} ${BUILDS.map((b) => `${(acc[b].kinds[k] / acc[b].task.length).toFixed(1)} / ${(acc[b].kindsT[k] / acc[b].task.length).toFixed(1)}`).join(" | ")}`);
await browser.close();
