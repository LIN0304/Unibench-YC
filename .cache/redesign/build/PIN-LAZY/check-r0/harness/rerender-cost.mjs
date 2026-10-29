// Diagnosis (harness only): what one export-ready announcement costs on the
// unit's build. On a settled ?view=lineage page, App's exportReady state is
// toggled by dispatching the two events the view sends (gone, then ready);
// each toggle re-renders App. The main-thread time of each toggle is read
// from CDP TaskDuration around it; for scale, the same is read for an event
// nobody listens to. Builds are served port-free from their dist folders.
//   node rerender-cost.mjs <unitDist> <reps>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const [dist, repsArg] = process.argv.slice(2);
const ORIGIN = "http://unibench.test";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.route(`${ORIGIN}/**`, async (route) => {
  const url = new URL(route.request().url());
  if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(url.pathname)) return route.fulfill({ status: 404, body: "" });
    file = join(dist, "index.html");
  }
  return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
});
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
await page.goto(`${ORIGIN}/dashboard?view=lineage`);
await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached" });
await page.waitForTimeout(3000);
const td = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value * 1000;
const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))));
const measure = async (types) => {
  await settle();
  const before = await td();
  await page.evaluate((types) => { for (const t of types) window.dispatchEvent(new CustomEvent(t, { detail: "lineage" })); }, types);
  await settle();
  return (await td()) - before;
};
const toggles = [], idle = [];
for (let i = 0; i < Number(repsArg); i++) {
  idle.push(await measure(["unibench:nothing"]));
  // gone (re-render: action disabled), then ready (re-render: enabled), in separate tasks
  toggles.push(await measure(["unibench:export-gone"]) + await measure(["unibench:export-ready"]));
}
const enabled = await page.getByRole("button", { name: "Export families (CSV)" }).getAttribute("aria-disabled");
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(JSON.stringify({ idleMedian: med(idle).toFixed(1), idleMin: Math.min(...idle).toFixed(1),
  twoTogglesMedian: med(toggles).toFixed(1), twoTogglesMin: Math.min(...toggles).toFixed(1), actionDisabledAfter: enabled }));
await browser.close();
