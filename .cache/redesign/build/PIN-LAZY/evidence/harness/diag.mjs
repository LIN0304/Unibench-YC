// Where the time goes on a cold deep link (harness only): resource timing of
// the entry and the view's chunk, the page's first paint, the h1, the view's
// mount mark, the content, and every long task, per run.
//   node diag.mjs <port> <view> <runs>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
const [port, view, runs] = process.argv.slice(2);
const ROOT = { explore: ".stats-strip", dashboard: "#ov-hero", live: ".live-workspace", reviews: '[data-testid="review-workspace"]', frontier: '[data-testid="frontier-lab"]', monitor: ".agent-monitor" }[view];
const browser = await chromium.launch();
for (let i = 0; i < Number(runs); i++)
  for (const build of i % 2 ? ["unit", "head"] : ["head", "unit"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      window.__tasks = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true });
      // When the h1 and the view root first exist in the DOM (not when Playwright sees them).
      const seen = (window.__seen = {});
      new MutationObserver(() => {
        const now = Math.round(performance.now());
        if (!seen.h1 && document.querySelector("main h1")) seen.h1 = now;
        if (!seen.loading && document.querySelector("main p.cs-loading")) seen.loading = now;
        if (!seen.root && document.querySelector(window.__root)) seen.root = now;
      }).observe(document, { subtree: true, childList: true });
    });
    await page.addInitScript((r) => { window.__root = r; }, ROOT);
    const t0 = Date.now();
    await page.goto(`http://${build}.localhost:${port}/dashboard?view=${view}`, { waitUntil: "commit" });
    await page.locator(ROOT).first().waitFor({ state: "attached" });
    const wall = Date.now() - t0;
    await page.waitForTimeout(2500);
    const out = await page.evaluate((v) => {
      const res = performance.getEntriesByType("resource").filter((e) => /\/assets\/(index|FrontierLab|AgentMonitor|LiveSources|ReviewWorkspace)-[^/]*\.(js|css)$/.test(e.name))
        .map((e) => `${e.name.split("/").pop().split("-")[0]}.${e.name.split(".").pop()} ${Math.round(e.startTime)}-${Math.round(e.responseEnd)}`);
      const paint = performance.getEntriesByType("paint").map((e) => `${e.name}=${Math.round(e.startTime)}`);
      const mounted = performance.getEntriesByName(`view:${v}:mounted`)[0]?.startTime;
      return { res, paint, seen: window.__seen, mounted: mounted == null ? null : Math.round(mounted), tasks: window.__tasks.filter((t) => t[0] < 3000) };
    }, view);
    console.log(build, `wall ${wall}`, JSON.stringify(out));
    await ctx.close();
  }
await browser.close();
