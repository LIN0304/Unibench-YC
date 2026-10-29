// Checker's screenshots (harness, not committed). Serves a production build
// port-free (page.route; /api answered 404, clock fixed) and takes:
//   loading  the loading line of a lazy view, its chunk held (cold deep link)
//   error    the alert when the view's chunk fails, with "Try again"
//   view     the view once loaded (cold deep link), animations finished
//   waiting  the Benchmark graph export action while its chunk is held
// at the given widths, with motion on (system no-preference) or reduced
// (the Motion switch). Writes <out>/<build>-<what>-<view>-<width>-<motion>.png
// and prints, per shot, the visible words of <main> it contains.
//   node shots.mjs <dist> <build-name> <outDir> <what:view,...> [widths]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync, mkdirSync, appendFileSync } from "node:fs";
import { join, extname } from "node:path";

const [dist, build, outDir, list, widthsArg] = process.argv.slice(2);
const widths = (widthsArg ?? "320,390,768,1440,1920").split(",").map(Number);
mkdirSync(outDir, { recursive: true });
const ORIGIN = "http://unibench.test";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain", ".xml": "application/xml" };
const CHUNK = { monitor: /\/assets\/AgentMonitor-[^/]*\.js$/, live: /\/assets\/LiveSources-[^/]*\.js$/,
  reviews: /\/assets\/ReviewWorkspace-[^/]*\.js$/, frontier: /\/assets\/FrontierLab-[^/]*\.js$/,
  lineage: /\/assets\/lineage-[^/]*\.js$/, launches: /\/assets\/launches-[^/]*\.js$/ };
const browser = await chromium.launch();

async function shot(what, view, width, motion) {
  const context = await browser.newContext({ viewport: { width, height: width <= 400 ? 844 : width <= 800 ? 1024 : 1000 },
    reducedMotion: "no-preference" });
  let mode = "serve"; // serve | hold | abort
  if (what === "loading" || what === "waiting") mode = "hold";
  if (what === "error") mode = "abort";
  const held = [];
  await context.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (CHUNK[view]?.test(url.pathname)) {
      if (mode === "abort") return route.abort();
      if (mode === "hold") await new Promise((r) => held.push(r));
    }
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
    let file = join(dist, decodeURIComponent(url.pathname));
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (extname(url.pathname)) return route.fulfill({ status: 404, body: "" });
      file = join(dist, "index.html");
    }
    return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-10-28T09:00:00Z") });
  if (motion === "reduced") await page.addInitScript(() => localStorage.setItem("unibench-motion", "reduced"));
  await page.goto(`${ORIGIN}/dashboard?view=${view}`);
  if (what === "loading" || what === "waiting") await page.locator("main p.cs-loading").waitFor();
  else if (what === "error") await page.getByRole("alert").filter({ hasText: "could not be loaded" }).waitFor();
  else
    await page.waitForFunction((v) => {
      const main = document.querySelector("main");
      return main?.dataset.workspace === v && !main.querySelector("p.cs-loading") && main.children.length > 1;
    }, view);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(width - 3, 3);
  if (what === "waiting") await page.getByRole("button", { name: /Export (families|ledger)/ }).focus();
  await page.waitForFunction(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.playState === "running").length === 0, null, { timeout: 8000 }).catch(() => {});
  const words = await page.evaluate(() => {
    const main = document.querySelector("main");
    const status = [...document.querySelectorAll("[role=status], [role=alert], .cs-sr")].map((el) => `[${el.getAttribute("role") ?? "sr"}] ${el.textContent?.trim()}`).filter((t) => !t.endsWith("] "));
    const header = document.querySelector(".page-header")?.innerText.replace(/\s+/g, " ").trim();
    const body = [...(main?.children ?? [])].filter((el) => !el.classList.contains("page-header")).map((el) => el.innerText).join(" ").replace(/\s+/g, " ").trim();
    const overflow = document.documentElement.scrollWidth > innerWidth;
    const action = document.querySelector('.header-actions [aria-disabled="true"]');
    return { header, body: body.slice(0, 400), status, overflow,
      disabled: action ? `${action.textContent?.trim()} :: ${action.getAttribute("aria-describedby")} :: cursor ${getComputedStyle(action).cursor}` : null,
      focus: document.activeElement?.outerHTML.slice(0, 120) ?? null };
  });
  const name = `${build}-${what}-${view}-${width}-${motion}.png`;
  await page.screenshot({ path: join(outDir, name), fullPage: what !== "view" });
  appendFileSync(join(outDir, "words.jsonl"), JSON.stringify({ build, what, view, width, motion, ...words }) + "\n");
  console.log(name, JSON.stringify(words).slice(0, 300));
  for (const r of held) r();
  await context.close();
}

for (const item of list.split(",")) {
  const [what, view] = item.split(":");
  for (const width of widths) for (const motion of (process.env.MOTION ?? "on,reduced").split(","))
    await shot(what, view, width, motion).catch((e) => console.log(`${what} ${view} ${width} ${motion}: ERROR ${String(e).slice(0, 200)}`));
}
await browser.close();
