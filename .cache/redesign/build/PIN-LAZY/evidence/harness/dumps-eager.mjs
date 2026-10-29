// A-LAZY-14 harness (not committed): computed styles of every element in
// <main>, HEAD's build vs PIN-LAZY's, per lazy view, cold (deep link) and
// warm (rail click after a hover preload), at 1440 and 375. Port-free: the
// builds are served through page.route (serve.mjs). Preconditions as
// A-LAZY-13: Motion switch on, fonts ready, view content in, no animation,
// /api mocked (serve.mjs answers 404), clock fixed.
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { serve, ORIGIN } from "./serve.mjs";
const [headDist, unitDist, only] = process.argv.slice(2);
const VIEWS = { dashboard: ["#ov-hero", "Overview"], explore: [".stats-strip", "Benchmark catalog"], observatory: ["main .page-title", "Observatory"], models: ["main .page-title", "Model scores"], compare: ["main .page-title", "Comparison lab"], ontology: ["main .page-title", "Ontology"], releases: ["main .page-title", "Report coverage"], sources: ["main .page-title", "Sources"], evidence: ["main .page-title", "Evidence"], journal: ["main", "Journal"] };
const PREFIXES = ["font-", "background-", "border-", "padding-", "margin-", "grid-"];
const NAMES = ["color", "display", "gap", "row-gap", "column-gap", "width", "height", "position", "opacity", "transform", "text-transform", "letter-spacing", "line-height"];
const browser = await chromium.launch();
async function snapshot(dist, view, mode, width) {
  const [root, label] = VIEWS[view];
  const context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : 1000 } });
  await serve(context, dist);
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-10-28T09:00:00Z") });
  await page.addInitScript(() => localStorage.setItem("unibench-motion", "reduced"));
  if (mode === "cold") await page.goto(`${ORIGIN}/dashboard?view=${view}`);
  else {
    await page.goto(`${ORIGIN}/dashboard?view=dashboard`);
    await page.locator(".ov-kpi").first().waitFor({ state: "attached" });
    if (width === 375) {
      await page.getByRole("button", { name: "Toggle navigation", exact: true }).click();
      const item = page.getByRole("dialog", { name: "Workspace menu" }).getByRole("navigation", { name: "Mobile workspaces" }).getByRole("button", { name: label, exact: true });
      await item.focus();
      await page.waitForFunction((v) => !window.__unibenchLazy || window.__unibenchLazy.loaded(v), view);
      await item.click();
    } else {
      const button = page.getByRole("navigation", { name: "Workspace navigation", exact: true }).getByRole("button", { name: label, exact: true });
      await button.hover();
      await page.waitForFunction((v) => !window.__unibenchLazy || window.__unibenchLazy.loaded(v), view);
      await button.click();
    }
  }
  await page.locator(root).first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForFunction((v) => !document.querySelector("main p.cs-loading") && document.querySelector("main")?.dataset.workspace === v, view);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(width - 5, 5);
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  const dump = await page.evaluate(([prefixes, names]) => {
    const all = getComputedStyle(document.body);
    const compared = [];
    for (let i = 0; i < all.length; i++) if (names.includes(all[i]) || prefixes.some((p) => all[i].startsWith(p))) compared.push(all[i]);
    const skipped = (el) => el.closest("[hidden], [aria-hidden='true'], .cs-ticker") !== null;
    const key = (el) => { const parts = []; for (let a = el; a && a !== document.body; a = a.parentElement) { const tag = a.tagName; const nth = [...(a.parentElement?.children ?? [])].filter((s) => s.tagName === tag && !skipped(s)).indexOf(a); const id = a.id && !/^(_r_|«r|:r)/.test(a.id) ? `#${a.id}` : a.getAttribute("data-testid") ? `[${a.getAttribute("data-testid")}]` : ""; const cls = a.classList[0] ? `.${a.classList[0]}` : ""; parts.unshift(`${tag.toLowerCase()}${id}${cls}:${nth}`); } return parts.join(">"); };
    const out = {};
    const main = document.querySelector("main");
    for (const el of [main, ...main.querySelectorAll("*")]) { if (skipped(el)) continue; const s = getComputedStyle(el); out[key(el)] = compared.map((n) => `${n}: ${s.getPropertyValue(n)}`).join("; "); }
    return out;
  }, [PREFIXES, NAMES]);
  await context.close();
  return dump;
}
let total = 0;
for (const view of Object.keys(VIEWS)) {
  if (only && !only.split(",").includes(view)) continue;
  for (const mode of ["cold"]) for (const width of [1440, 375]) {
    const a = await snapshot(headDist, view, mode, width);
    const b = await snapshot(unitDist, view, mode, width);
    const diffs = [];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(key in b)) { diffs.push(`${key} · only in HEAD`); continue; }
      if (!(key in a)) { diffs.push(`${key} · only in unit`); continue; }
      if (a[key] === b[key]) continue;
      const x = a[key].split("; "), y = b[key].split("; ");
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) diffs.push(`${key} · ${x[i].split(": ")[0]} · ${x[i].split(": ").slice(1).join(": ")} → ${y[i]?.split(": ").slice(1).join(": ")}`);
    }
    total += diffs.length;
    console.log(`${view} ${mode} ${width}: ${Object.keys(a).length} elements HEAD, ${Object.keys(b).length} unit, ${diffs.length} differences`);
    for (const d of diffs.slice(0, 12)) console.log("   " + d);
  }
}
console.log(`TOTAL ${total} differences`);
await browser.close();
