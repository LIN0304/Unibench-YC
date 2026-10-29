// SPEC §6.5 CDP recipe, as written, plus an optional interaction:
// node measure.mjs <baseURL> <path> <view-id> <ready-selector> <action-name> [cpuRate] [interaction]
// interaction: "unit" clicks Announcements, "unverified" clicks Unverified dates, "year" clicks Year;
// the longest task of the 2 s after the click is reported as `interaction`.
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon", ".webp": "image/webp", ".jpg": "image/jpeg", ".txt": "text/plain" };
const [dist, path, view, ready, action, rate = "1", interaction = ""] = process.argv.slice(2);
const base = "http://u17.local";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.route("http://u17.local/**", (route) => {
  const url = new URL(route.request().url());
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
if (+rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: +rate });
const t0 = Date.now();
await page.goto(base + path, { waitUntil: "commit" });
await page.getByRole("heading", { level: 1 }).waitFor(); const h1 = Date.now() - t0;
await page.locator(`main[data-view-ready="${view}"]`).waitFor({ state: "attached" }); const content = Date.now() - t0;
await page.locator(ready).first().waitFor(); const first = Date.now() - t0;
const btn = page.getByRole("button", { name: action });
await btn.waitFor(); await page.waitForFunction((n) => [...document.querySelectorAll("button")]
  .some((b) => b.textContent?.includes(n) && !b.disabled && b.getAttribute("aria-disabled") !== "true"), action);
const act = Date.now() - t0;
const stage = await page.locator(`[data-stage="complete"]`).first().waitFor({ timeout: 10000 })
  .then(() => Date.now() - t0, () => null);
await page.waitForTimeout(4000);
const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
const { tasks, mounted, cls } = await page.evaluate((v) => ({ tasks: window.__tasks, cls: window.__cls,
  mounted: performance.getEntriesByName(`view:${v}:mounted`)[0]?.startTime ?? null }), view);
const longest = Math.max(0, ...tasks.map((t) => t[1]));
const longestAfterMount = mounted == null ? null : Math.max(0, ...tasks.filter((t) => t[0] >= mounted).map((t) => t[1]));
const tbt = tasks.reduce((s, t) => s + Math.max(0, t[1] - 50), 0);
let inter = null;
if (interaction) {
  const name = { unit: "Announcements", unverified: "Unverified dates", year: "Year", provider: null }[interaction];
  await page.evaluate(() => { window.__tasks = []; });
  if (name) await page.locator(".launches").getByRole("button", { name, exact: true }).click();
  else await page.locator(".launches").getByLabel("Provider", { exact: true }).selectOption("OpenAI");
  await page.waitForTimeout(2000);
  inter = await page.evaluate(() => Math.max(0, ...window.__tasks.map((t) => t[1])));
}
console.log(JSON.stringify({ h1, content, first, act, stage, longest, longestAfterMount, tbt, cls,
  TaskDuration: m.TaskDuration, LayoutCount: m.LayoutCount, RecalcStyleCount: m.RecalcStyleCount,
  ScriptDuration: m.ScriptDuration, interaction: inter }));
await browser.close();
