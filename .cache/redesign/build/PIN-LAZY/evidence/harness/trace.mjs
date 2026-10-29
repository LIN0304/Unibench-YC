// One cold deep link per build with a devtools timeline trace (harness only):
// prints each main-thread task over 30 ms with its breakdown (script, style,
// layout, paint, parse/compile) so the two builds' arrivals can be compared.
//   node trace.mjs <port> <view> <runs>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync } from "node:fs";
const [port, view, runs] = process.argv.slice(2);
const ROOT = { live: ".live-workspace", reviews: '[data-testid="review-workspace"]', frontier: '[data-testid="frontier-lab"]', monitor: ".agent-monitor" }[view];
const browser = await chromium.launch();
for (let i = 0; i < Number(runs); i++)
  for (const build of i % 2 ? ["unit", "head"] : ["head", "unit"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    const file = `/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/pinlazy-perf2/trace-${build}.json`;
    await browser.startTracing(page, { path: file, categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "v8.execute", "blink.user_timing"] });
    await page.goto(`http://${build}.localhost:${port}/dashboard?view=${view}`, { waitUntil: "commit" });
    await page.locator(ROOT).first().waitFor({ state: "attached" });
    await page.waitForTimeout(1500);
    await browser.stopTracing();
    await ctx.close();
    const events = JSON.parse(readFileSync(file, "utf8")).traceEvents ?? JSON.parse(readFileSync(file, "utf8"));
    // The renderer main thread: the thread with the most RunTask events named CrRendererMain.
    const names = events.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain");
    const mains = new Set(names.map((e) => `${e.pid}:${e.tid}`));
    const nav = events.find((e) => e.name === "navigationStart" || e.name === "TracingStartedInBrowser");
    const t0 = Math.min(...events.filter((e) => e.ts && mains.has(`${e.pid}:${e.tid}`)).map((e) => e.ts));
    const tasks = events.filter((e) => e.name === "RunTask" && e.ph === "X" && mains.has(`${e.pid}:${e.tid}`) && e.dur > 30000);
    const kinds = { EvaluateScript: "script", "v8.compile": "compile", "v8.compileModule": "compile", FunctionCall: "script", "v8.evaluateModule": "script", TimerFire: "script", FireAnimationFrame: "script", EventDispatch: "script", UpdateLayoutTree: "style", Layout: "layout", Paint: "paint", ParseHTML: "parse", "v8.parseOnBackground": "compile", RunMicrotasks: "script", ParseAuthorStyleSheet: "cssparse", PrePaint: "paint", Commit: "paint" };
    const rows = tasks.map((t) => {
      const inside = events.filter((e) => e.ph === "X" && mains.has(`${e.pid}:${e.tid}`) && e.ts >= t.ts && e.ts + (e.dur ?? 0) <= t.ts + t.dur && kinds[e.name]);
      // Top-level only: drop events nested in another counted event.
      const top = inside.filter((e) => !inside.some((o) => o !== e && o.ts <= e.ts && o.ts + o.dur >= e.ts + e.dur && (o.ts < e.ts || o.dur > e.dur)));
      const sum = {};
      for (const e of top) sum[kinds[e.name]] = (sum[kinds[e.name]] ?? 0) + e.dur / 1000;
      return `${Math.round((t.ts - t0) / 1000)}+${Math.round(t.dur / 1000)} ` + Object.entries(sum).map(([k, v]) => `${k} ${Math.round(v)}`).join(" ");
    });
    const marks = events.filter((e) => e.cat?.includes("blink.user_timing") && /view:/.test(e.name)).map((e) => `${e.name}@${Math.round((e.ts - t0) / 1000)}`);
    console.log(build, rows.join(" | "), marks.join(" "));
  }
await browser.close();
