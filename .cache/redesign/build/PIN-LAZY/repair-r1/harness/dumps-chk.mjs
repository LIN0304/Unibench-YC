// Checker's A-LAZY-14 harness (not committed): computed styles of every
// element in <main> (and, with CHROME=1, the shell chrome around it), HEAD's
// production build vs the unit's, served port-free through page.route.
// Lazy views: cold (deep link) and warm (rail click at 1440 / drawer at 375,
// after the intent preload finished). Eager views: deep link. Preconditions
// as A-LAZY-13: Motion switch on, fonts ready, content in (no loading line,
// <main> names the view), no running animation, /api answered 404, clock
// fixed, pointer parked, nothing focused.
//   node dumps-chk.mjs <headDist> <unitDist> <view[:mode],...>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";

const [headDist, unitDist, list, outFile] = process.argv.slice(2);
const ORIGIN = "http://unibench.test";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain", ".xml": "application/xml" };
async function serve(context, dist) {
  await context.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
    let file = join(dist, decodeURIComponent(url.pathname));
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (extname(url.pathname)) return route.fulfill({ status: 404, body: "" });
      file = join(dist, "index.html");
    }
    return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  });
}
const LABELS = { live: "Fetch & pricing", reviews: "Benchmark intelligence", frontier: "Frontier lab", monitor: "Agent monitor",
  lineage: "Benchmark graph", launches: "Model releases" };
const PREFIXES = ["font-", "background-", "border-", "padding-", "margin-", "grid-"];
const NAMES = ["color", "display", "gap", "row-gap", "column-gap", "width", "height", "position", "opacity", "transform",
  "text-transform", "letter-spacing", "line-height", "top", "left", "right", "bottom", "min-height", "max-width",
  "visibility", "z-index", "box-shadow", "outline-color", "outline-style", "cursor", "overflow-x", "overflow-y"];
const SCOPE = process.env.CHROME ? "main, .skip-link, .icon-rail, .topbar, .sidebar, .compare-tray, footer" : "main";
const browser = await chromium.launch();

async function snapshot(dist, view, mode, width) {
  const context = await browser.newContext({ viewport: { width, height: width <= 400 ? 812 : 1000 } });
  await serve(context, dist);
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-10-28T09:00:00Z") });
  await page.addInitScript(() => localStorage.setItem("unibench-motion", "reduced"));
  if (mode === "warm") {
    await page.goto(`${ORIGIN}/dashboard?view=dashboard`);
    await page.locator(".ov-kpi").first().waitFor({ state: "attached" });
    const label = LABELS[view];
    if (width <= 400) {
      await page.getByRole("button", { name: "Toggle navigation", exact: true }).click();
      const item = page.getByRole("dialog", { name: "Workspace menu" }).getByRole("button", { name: label, exact: true });
      await item.focus();
      await page.waitForFunction((v) => !window.__unibenchLazy || window.__unibenchLazy.loaded(v), view);
      await item.click();
    } else {
      const button = page.getByRole("navigation", { name: "Workspace navigation", exact: true }).getByRole("button", { name: label, exact: true });
      await button.hover();
      await page.waitForFunction((v) => !window.__unibenchLazy || window.__unibenchLazy.loaded(v), view);
      await button.click();
    }
  } else {
    await page.goto(view === "model" ? `${ORIGIN}/dashboard?view=model&model=gpt-5` : `${ORIGIN}/dashboard?view=${view}`);
  }
  await page.waitForFunction((v) => {
    const main = document.querySelector("main");
    return !!main && main.dataset.workspace === v && !main.querySelector("p.cs-loading") && main.children.length > 1;
  }, view, { timeout: 20000 });
  if (view === "explore")
    await page.locator('[data-testid="galaxy-scene"][data-count]').first().waitFor({ state: "attached", timeout: 20000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(width - 5, 5);
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 15000 }).catch(() => {});
  await page.clock.runFor(1000).catch(() => {});
  const dump = await page.evaluate(([prefixes, names, scope]) => {
    const all = getComputedStyle(document.body);
    const compared = [];
    for (let i = 0; i < all.length; i++) if (names.includes(all[i]) || prefixes.some((p) => all[i].startsWith(p))) compared.push(all[i]);
    const skipped = (el) => el.closest("[hidden], [aria-hidden='true'], .cs-ticker") !== null;
    const key = (el) => {
      const parts = [];
      for (let a = el; a && a !== document.body; a = a.parentElement) {
        const tag = a.tagName;
        const nth = [...(a.parentElement?.children ?? [])].filter((s) => s.tagName === tag && !skipped(s)).indexOf(a);
        const id = a.id && !/^(_r_|«r|:r)/.test(a.id) ? `#${a.id}` : a.getAttribute("data-testid") ? `[${a.getAttribute("data-testid")}]` : "";
        const cls = a.classList[0] ? `.${a.classList[0]}` : "";
        parts.unshift(`${tag.toLowerCase()}${id}${cls}:${nth}`);
      }
      return parts.join(">");
    };
    const out = {};
    for (const root of document.querySelectorAll(scope))
      for (const el of [root, ...root.querySelectorAll("*")]) {
        if (skipped(el)) continue;
        const s = getComputedStyle(el);
        out[key(el)] = compared.map((n) => `${n}: ${s.getPropertyValue(n)}`).join("; ");
      }
    return out;
  }, [PREFIXES, NAMES, SCOPE]);
  await context.close();
  return dump;
}

let total = 0;
const report = [];
for (const item of list.split(",")) {
  const [view, modeArg] = item.split(":");
  const modes = modeArg ? [modeArg] : LABELS[view] ? ["cold", "warm"] : ["cold"];
  for (const mode of modes)
    for (const width of (process.env.WIDTHS ?? "1440,375").split(",").map(Number)) {
      let a, b;
      try {
        a = await snapshot(headDist, view, mode, width);
        b = await snapshot(unitDist, view, mode, width);
      } catch (e) {
        console.log(`${view} ${mode} ${width}: ERROR ${String(e).slice(0, 200)}`);
        report.push({ view, mode, width, error: String(e).slice(0, 300) });
        continue;
      }
      const diffs = [];
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!(key in b)) { diffs.push(`${key} · only in HEAD`); continue; }
        if (!(key in a)) { diffs.push(`${key} · only in unit`); continue; }
        if (a[key] === b[key]) continue;
        const x = a[key].split("; "), y = b[key].split("; ");
        for (let i = 0; i < x.length; i++)
          if (x[i] !== y[i]) diffs.push(`${key} · ${x[i].split(": ")[0]} · ${x[i].split(": ").slice(1).join(": ")} → ${y[i]?.split(": ").slice(1).join(": ")}`);
      }
      total += diffs.length;
      report.push({ view, mode, width, head: Object.keys(a).length, unit: Object.keys(b).length, diffs });
      console.log(`${view} ${mode} ${width}: ${Object.keys(a).length} elements HEAD, ${Object.keys(b).length} unit, ${diffs.length} differences`);
      for (const d of diffs.slice(0, 15)) console.log("   " + d);
    }
}
console.log(`TOTAL ${total} differences`);
if (outFile) writeFileSync(outFile, JSON.stringify(report, null, 1));
await browser.close();
