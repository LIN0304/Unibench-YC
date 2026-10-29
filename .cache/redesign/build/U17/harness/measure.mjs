// U17 performance harness (SPEC §6.4, §6.5): the §6.5 CDP recipe, run on a production build that
// Playwright serves itself through page.route (no port, no server), so two builds can be measured
// interleaved under the same load. One run per call, in a fresh browser; prints one JSON line.
//
//   node measure.mjs <dist> deep  [interactions]   cold deep link /dashboard?view=launches
//   node measure.mjs <dist> rail                   /dashboard?view=dashboard, point at the rail's
//                                                  "Model releases" (intent preload), wait for
//                                                  __unibenchLazy.loaded("launches"), click; times
//                                                  from the click
//   node measure.mjs <dist> dash                   cold /dashboard?view=dashboard (landing parity)
//
// interactions (deep only): a comma list of year,quarter,unit,models,unverified,unverified-off,
// previews,previews-off,provider,provider-off,sort,sort-off; each is clicked in the page (no driver
// work in between) and reported as the longest task of the 2 s after it and the time until the
// view says data-stage="complete" again.
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg", ".txt": "text/plain" };
const [dist, mode = "deep", interactions = ""] = process.argv.slice(2);
const base = "http://unibench.local";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.route(`${base}/**`, (route) => {
  const url = new URL(route.request().url());
  if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, body: "" });
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  return route.fulfill({ status: 200, body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" });
});
const page = await ctx.newPage();
await page.addInitScript(() => {
  window.__tasks = []; window.__cls = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]); })
    .observe({ type: "longtask", buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; })
    .observe({ type: "layout-shift", buffered: true });
});
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
const enabled = (name) => page.waitForFunction((n) => [...document.querySelectorAll("button")]
  .some((b) => b.textContent?.includes(n) && !b.disabled && b.getAttribute("aria-disabled") !== "true"), name, { timeout: 30000 });
const out = { mode };
let t0;
if (mode === "dash") {
  t0 = Date.now();
  await page.goto(`${base}/dashboard?view=dashboard`, { waitUntil: "commit" });
  await page.getByRole("heading", { level: 1 }).waitFor(); out.h1 = Date.now() - t0;
  await page.locator('main[data-view-ready="dashboard"]').waitFor({ state: "attached" }); out.content = Date.now() - t0;
  await page.locator("main h2").first().waitFor(); out.first = Date.now() - t0;
} else {
  if (mode === "rail") {
    await page.goto(`${base}/dashboard?view=dashboard`);
    await page.locator('main[data-view-ready="dashboard"]').waitFor({ state: "attached" });
    await page.waitForTimeout(1500);
    const button = page.locator('button.rail-button[aria-label="Model releases"]');
    await button.hover();
    await page.waitForFunction(() => window.__unibenchLazy?.loaded("launches") === true, null, { timeout: 30000 });
    await page.evaluate(() => { window.__tasks = []; window.__cls = 0; });
    t0 = Date.now();
    await button.click();
  } else {
    t0 = Date.now();
    await page.goto(`${base}/dashboard?view=launches`, { waitUntil: "commit" });
    await page.getByRole("heading", { level: 1 }).waitFor(); out.h1 = Date.now() - t0;
  }
  await page.locator('main[data-view-ready="launches"]').waitFor({ state: "attached" }); out.content = Date.now() - t0;
  await page.locator("main h2").first().waitFor(); out.first = Date.now() - t0;
  out.firstH2 = await page.locator("main h2").first().textContent();
  await enabled("Export ledger (CSV)"); out.act = Date.now() - t0;
  out.stage = await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 15000 })
    .then(() => Date.now() - t0, () => null);
}
await page.waitForTimeout(4000);
const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
const { tasks, mounted, cls } = await page.evaluate(() => ({ tasks: window.__tasks, cls: window.__cls,
  mounted: performance.getEntriesByName("view:launches:mounted")[0]?.startTime ?? null }));
out.longest = Math.max(0, ...tasks.map((t) => t[1]));
out.longestAfterMount = mode === "dash" || mounted == null ? null : Math.max(0, ...tasks.filter((t) => t[0] >= mounted).map((t) => t[1]));
out.tbt = tasks.reduce((s, t) => s + Math.max(0, t[1] - 50), 0);
out.cls = cls;
Object.assign(out, { TaskDuration: m.TaskDuration, LayoutCount: m.LayoutCount, RecalcStyleCount: m.RecalcStyleCount, ScriptDuration: m.ScriptDuration });
if (mode === "deep" && interactions && out.stage != null) {
  out.interactions = {};
  for (const name of interactions.split(",")) {
    out.interactions[name] = await page.evaluate(async (name) => {
      const root = document.querySelector(".launches");
      const byText = (text) => [...root.querySelectorAll("button")].find((b) => b.textContent === text);
      const provider = [...root.querySelectorAll("select")].find((s) => s.labels?.[0]?.textContent === "Provider");
      window.__tasks = [];
      const t0 = performance.now();
      const label = { year: "Year", quarter: "Quarter", unit: "Announcements", models: "Models", unverified: "Unverified dates", "unverified-off": "Unverified dates", previews: "Previews", "previews-off": "Previews", "sort-off": "Ledger order" }[name];
      if (name === "provider" || name === "provider-off") {
        provider.value = name === "provider" ? "OpenAI" : "";
        provider.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (name === "sort") {
        [...root.querySelectorAll("#rl-every thead button")].find((b) => b.textContent.startsWith("Model")).click();
      } else byText(label).click();
      let settled = null;
      await new Promise((resolve) => {
        const check = () => {
          const now = performance.now() - t0;
          if (settled == null && now > 32 && root.dataset.stage === "complete") settled = Math.round(now);
          if (now >= 2000) resolve(); else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      });
      return { longest: Math.round(Math.max(0, ...window.__tasks.map((t) => t[1]))), settled };
    }, name);
    await page.waitForTimeout(500);
  }
}
console.log(JSON.stringify(out));
await browser.close();
