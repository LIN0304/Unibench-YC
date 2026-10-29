// Rapid-input stress for the table's slice growth: node rapid.mjs <dist> [rounds]
// Each round presses 2-4 unit chips and maybe a sort header with random gaps
// of 0-80 ms, then waits up to 15 s for data-stage="complete" and checks that
// the table holds every row its caption counts. Prints stalls.
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const [dist, rounds = "12"] = process.argv.slice(2);
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
await ctx.route("http://u17.local/**", (route) => {
  const url = new URL(route.request().url());
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  return route.fulfill({ status: 200, body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" });
});
const page = await ctx.newPage();
await page.goto("http://u17.local/dashboard?view=launches");
await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
let stalls = 0;
for (let r = 0; r < +rounds; r++) {
  const plan = await page.evaluate(async (seed) => {
    let s = seed * 9301 + 49297;
    const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    const chips = ["Previews", "Snapshots and variants", "Unverified dates"];
    const press = (name) => [...document.querySelectorAll(".launches button")].find((b) => b.textContent === name).click();
    const sortBy = (name) => [...document.querySelectorAll("#rl-every thead button")].find((b) => b.textContent.startsWith(name)).click();
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    // Let the first slice of the last change land, so a slice is pending.
    const steps = [];
    const n = 2 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const what = rand() < 0.25 ? `sort:${["Model", "Provider", "Release date"][Math.floor(rand() * 3)]}` : chips[Math.floor(rand() * 2)];
      steps.push(what);
      if (what.startsWith("sort:")) sortBy(what.slice(5));
      else press(what);
      await wait(Math.floor(rand() * 80));
    }
    return steps;
  }, r + 1);
  const t0 = Date.now();
  const ok = await page
    .locator('.launches[data-stage="complete"]')
    .waitFor({ state: "attached", timeout: 15000 })
    .then(() => true, () => false);
  const state = await page.evaluate(() => ({
    rows: document.querySelectorAll("#rl-every tbody tr").length,
    caption: document.querySelector("#rl-every caption")?.textContent,
    stage: document.querySelector(".launches")?.getAttribute("data-stage"),
  }));
  const want = Number(state.caption?.split(" ")[0]);
  const bad = !ok || state.rows !== want;
  if (bad) stalls++;
  console.log(`${String(r).padStart(2)} ${bad ? "STALL" : "ok   "} ${Date.now() - t0}ms rows ${state.rows}/${want} stage ${state.stage} :: ${plan.join(", ")}`);
  if (bad) {
    // Recover for the next round: back to the defaults by a fresh load.
    await page.goto("http://u17.local/dashboard?view=launches");
    await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
  }
}
console.log(`stalls ${stalls}/${rounds}`);
await browser.close();
