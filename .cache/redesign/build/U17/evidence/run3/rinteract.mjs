// node interact.mjs <base> [runs] : longest task after an in-page click (no driver work in the page)
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const [dist, runs = "3", reduced = ""] = process.argv.slice(2);
const base = "http://u17.local";
const browser = await chromium.launch();
const results = {};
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
  await page.goto(base + "/dashboard?view=launches");
  await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
  await page.waitForTimeout(2500);
  for (const [name, label] of [["year", "Year"], ["quarter", "Quarter"], ["unit", "Announcements"], ["models", "Models"], ["unverified", "Unverified dates"], ["unverified-off", "Unverified dates"], ["previews", "Previews"], ["previews-off", "Previews"], ["provider", null], ["provider-off", null]]) {
    const longest = await page.evaluate(async ([label, name]) => {
      window.__tasks = [];
      if (label) {
        const button = [...document.querySelectorAll(".launches button")].find((b) => b.textContent === label);
        button.click();
      } else {
        const select = [...document.querySelectorAll(".launches select")].find((s) => s.previousElementSibling?.textContent === "Provider");
        select.value = name === "provider" ? "OpenAI" : "";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await new Promise((r) => setTimeout(r, 2000));
      return Math.max(0, ...window.__tasks.map((t) => t[1]));
    }, [label, name]);
    (results[name] ??= []).push(Math.round(longest));
  }
  await ctx.close();
}
for (const [k, v] of Object.entries(results)) console.log(k.padEnd(16), v.join(" "), " median", [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]);
await browser.close();
