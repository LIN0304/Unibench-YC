// CPU profile of a cold deep link (harness only): self time by function and
// by category (script / GC / program / idle) over navigation + settle, per
// build, summed over N runs, so HEAD and the unit can be compared.
//   node profile.mjs <port> <view> <runs> [settle-ms]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
const [port, view, runs, settle = "2500"] = process.argv.slice(2);
const ROOT = { explore: ".stats-strip", dashboard: "#ov-hero", live: ".live-workspace", reviews: '[data-testid="review-workspace"]', frontier: '[data-testid="frontier-lab"]', monitor: ".agent-monitor" }[view];
const browser = await chromium.launch();
const totals = { head: {}, unit: {} }, cats = { head: {}, unit: {} }, busyRuns = { head: [], unit: [] };
for (let i = 0; i < Number(runs); i++)
  for (const build of i % 2 ? ["unit", "head"] : ["head", "unit"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
    await page.goto(`http://${build}.localhost:${port}/dashboard?view=${view}`, { waitUntil: "commit" });
    await page.locator(ROOT).first().waitFor({ state: "attached" });
    await page.waitForTimeout(Number(settle));
    const { profile } = await cdp.send("Profiler.stop");
    await ctx.close();
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const dt = profile.timeDeltas;
    const self = new Map();
    profile.samples.forEach((id, k) => self.set(id, (self.get(id) ?? 0) + (dt[k] ?? 0)));
    let busy = 0;
    for (const [id, us] of self) {
      if (byId.get(id).callFrame.functionName !== "(idle)") busy += us / 1000;
      const n = byId.get(id).callFrame;
      const file = (n.url || "").split("/").pop().replace(/-[A-Za-z0-9_-]{8}\.js$/, ".js");
      const key = n.url ? `${n.functionName || "(anon)"} ${file}:${n.lineNumber}:${n.columnNumber}` : n.functionName;
      totals[build][key] = (totals[build][key] ?? 0) + us / 1000;
      const cat = n.url ? file : n.functionName;
      cats[build][cat] = (cats[build][cat] ?? 0) + us / 1000;
    }
    busyRuns[build].push(Math.round(busy));
  }
await browser.close();
const n = Number(runs);
console.log("busy per run (all but idle):", JSON.stringify(busyRuns));
console.log("per run, ms (head / unit / delta):");
for (const c of new Set([...Object.keys(cats.head), ...Object.keys(cats.unit)])) {
  const h = (cats.head[c] ?? 0) / n, u = (cats.unit[c] ?? 0) / n;
  if (Math.abs(u - h) > 3 || h > 20 || u > 20) console.log(`  ${c.padEnd(40)} ${h.toFixed(0).padStart(6)} ${u.toFixed(0).padStart(6)} ${(u - h).toFixed(0).padStart(6)}`);
}
console.log("functions with the biggest increase:");
const keys = new Set([...Object.keys(totals.head), ...Object.keys(totals.unit)]);
[...keys].map((k) => [k, ((totals.unit[k] ?? 0) - (totals.head[k] ?? 0)) / n, (totals.head[k] ?? 0) / n, (totals.unit[k] ?? 0) / n])
  .sort((a, b) => b[1] - a[1]).slice(0, 25)
  .forEach(([k, d, h, u]) => console.log(`  +${d.toFixed(1).padStart(6)}  (${h.toFixed(1)} → ${u.toFixed(1)})  ${k}`));
