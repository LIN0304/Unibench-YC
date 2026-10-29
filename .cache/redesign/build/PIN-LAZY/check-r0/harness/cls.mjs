// CLS of a cold deep link, HEAD's build vs the unit's, served port-free
// (page.route; /api answered 404), with the browser's scrollbars shown
// (SCROLLBARS=1: Playwright hides them by default) or hidden. Prints the
// per-run CLS and, for the first run, what moved.
//   node cls.mjs <headDist> <unitDist> <views> <runs>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const [headDist, unitDist, views, runsArg] = process.argv.slice(2);
const ORIGIN = "http://unibench.test";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const browser = await chromium.launch(process.env.SCROLLBARS ? { ignoreDefaultArgs: ["--hide-scrollbars"] } : {});
async function run(dist, view, explain) {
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
  await page.addInitScript(() => {
    window.__cls = 0; window.__shifts = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (e.hadRecentInput) continue;
        window.__cls += e.value;
        window.__shifts.push(`${e.value.toFixed(4)} @${Math.round(e.startTime)}: ` + (e.sources ?? []).slice(0, 4).map((s) => {
          const n = s.node; const tag = n ? (n.id ? `#${n.id}` : n.className && typeof n.className === "string" ? `${n.tagName.toLowerCase()}.${n.className.split(" ")[0]}` : n.nodeName) : "?";
          return `${tag} ${Math.round(s.previousRect.y)}->${Math.round(s.currentRect.y)} w${Math.round(s.previousRect.width)}->${Math.round(s.currentRect.width)}`;
        }).join("; "));
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(`${ORIGIN}/dashboard?view=${view}`);
  await page.waitForTimeout(4000);
  const r = await page.evaluate(() => ({ cls: window.__cls, shifts: window.__shifts, sb: innerWidth - document.documentElement.clientWidth }));
  await ctx.close();
  if (explain) console.log(`   ${dist.includes("head") ? "HEAD" : "unit"} ${view} scrollbar ${r.sb}px shifts: ${r.shifts.join(" | ")}`);
  return r.cls;
}
for (const view of views.split(",")) {
  const h = [], u = [];
  for (let i = 0; i < Number(runsArg); i++) {
    h.push(await run(headDist, view, i === 0));
    u.push(await run(unitDist, view, i === 0));
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`${view} scrollbars ${process.env.SCROLLBARS ? "shown" : "hidden"}: CLS head ${h.map((x) => x.toFixed(4)).join(",")} (median ${med(h).toFixed(4)}) unit ${u.map((x) => x.toFixed(4)).join(",")} (median ${med(u).toFixed(4)}) d ${(med(u) - med(h)).toFixed(4)}${med(u) > med(h) + 0.01 ? "  OVER" : ""}`);
}
await browser.close();
