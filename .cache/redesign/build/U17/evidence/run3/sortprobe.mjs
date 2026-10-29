// node sortprobe.mjs <dist> [runs] [reduced]: time from a click (sort, provider filter, unit) to
// data-stage="complete" on the route-served production build, with the longest task in between.
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const [dist, runs = "3", reduced = ""] = process.argv.slice(2);
const browser = await chromium.launch();
const out = {};
for (let r = 0; r < +runs; r++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.route("http://u17.local/**", (route) => {
    const url = new URL(route.request().url());
    let file = join(dist, decodeURIComponent(url.pathname));
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
    return route.fulfill({ status: 200, body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" });
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__tasks = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
  });
  await page.goto("http://u17.local/dashboard?view=launches");
  await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
  await page.waitForTimeout(1500);
  for (const step of ["sort-model", "sort-ledger", "provider", "provider-off", "previews", "previews-off"]) {
    const res = await page.evaluate(async (step) => {
      window.__tasks = [];
      const t0 = performance.now();
      const root = document.querySelector(".launches");
      if (step === "sort-model") [...document.querySelectorAll("#rl-every thead button")].find((b) => b.textContent.startsWith("Model")).click();
      else if (step === "sort-ledger") [...document.querySelectorAll(".launches button")].find((b) => b.textContent === "Ledger order").click();
      else if (step.startsWith("provider")) {
        const select = [...document.querySelectorAll(".launches select")].find((s) => s.previousElementSibling?.textContent === "Provider");
        select.value = step === "provider" ? "OpenAI" : "";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      } else [...document.querySelectorAll(".launches button")].find((b) => b.textContent === "Previews").click();
      // wait for staging then complete
      await new Promise((resolve) => {
        const check = () => {
          if (root.dataset.stage === "complete" && performance.now() - t0 > 50) resolve();
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      });
      const t1 = performance.now() - t0;
      return { ms: Math.round(t1), longest: Math.round(Math.max(0, ...window.__tasks.map((t) => t[1]))), n: window.__tasks.length, rows: document.querySelectorAll("#rl-every tbody tr").length };
    }, step);
    (out[step] ??= []).push(res);
    await page.waitForTimeout(800);
  }
  await ctx.close();
}
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(14), v.map((x) => `${x.ms}ms/${x.longest}/${x.n}t/${x.rows}r`).join("  "));
console.log("load", readFileSync("/proc/loadavg", "utf8").trim());
await browser.close();
