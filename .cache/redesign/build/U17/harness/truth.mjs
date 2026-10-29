// Truth audit collection (SPEC §6.6) for view=launches, on a production build served through
// page.route (no port): node truth.mjs <dist> <outDir>
// Collects, at 1440 and 375, with default toggles and with every unit and
// unverified dates on: main.innerText, every aria-label, every .cs-sr text,
// every data-frame / data-trace value; runs the deny list over all of it;
// saves the CSV header and 3 sample rows.
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const [dist, out] = process.argv.slice(2);
const base = "http://unibench.local";
mkdirSync(out, { recursive: true });
const DENY = [
  /\b(now|currently|today|still (on|served|available)|no longer served|as of today|monitored|every 6 hours|installed|checked through|docs sources|API docs|NOT CHECKED|live|awaiting|pending|fully covered)\b/gi,
  /%|percent|share|average|mean|median/gi,
  /\b(observations?|cells?)\b/gi,
];
const NEAR = [
  [/\bbenchmarks?\b/i, /\d/],
  [/\bmodels?\b/i, /\b(75|252|502)\b/],
];

const browser = await chromium.launch();
const report = {};
for (const width of [1440, 375]) {
  for (const mode of ["default", "all"]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 1000 },
      reducedMotion: "reduce",
      acceptDownloads: true,
    });
    await ctx.route(`${base}/**`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, body: "" });
      let file = join(dist, decodeURIComponent(url.pathname));
      if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
      return route.fulfill({ status: 200, body: readFileSync(file), contentType: TYPES[extname(file)] ?? "application/octet-stream" });
    });
    const page = await ctx.newPage();
    await page.goto(`${base}/dashboard?view=launches`);
    await page.locator('main[data-view-ready="launches"]').waitFor({ state: "attached" });
    await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
    if (mode === "all") {
      for (const name of ["Previews", "Snapshots and variants", "Unverified dates"]) {
        await page.locator(".launches").getByRole("button", { name, exact: true }).click();
        await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
      }
    }
    if (width < 600) {
      const disclose = page.locator(".rl-disclose");
      if (await disclose.count()) {
        await disclose.click();
        await page.locator('.launches[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
      }
    }
    const data = await page.evaluate(() => {
      const main = document.querySelector("main");
      const labels = [...document.querySelectorAll("main [aria-label]")].map((el) => el.getAttribute("aria-label"));
      const sr = [...document.querySelectorAll("main .cs-sr")].map((el) => el.textContent);
      const frames = [...document.querySelectorAll("[data-frame]")].map((el) => el.getAttribute("data-frame"));
      const traces = [...document.querySelectorAll("[data-trace]")].map((el) => el.getAttribute("data-trace"));
      const tips = [...document.querySelectorAll("main [data-tip]")].map((el) => el.getAttribute("data-tip"));
      const header = [
        document.querySelector(".page-description")?.textContent,
        document.querySelector(".status-pill")?.textContent,
      ];
      return { text: main.innerText, labels, sr, frames, traces, tips, header };
    });
    let csv = null;
    if (width === 1440) {
      const action = page.getByRole("button", { name: "Export ledger (CSV)" });
      const download = page.waitForEvent("download");
      await action.click();
      const file = await download;
      const body = readFileSync(await file.path(), "utf8").split("\n");
      csv = { lines: body.length, head: body.slice(0, 4) };
      data.exportStatus = await page.locator(".rl-export").textContent();
    }
    const all = [data.text, ...data.labels, ...data.sr, ...data.frames, ...data.traces, ...data.tips, ...data.header].join("\n");
    const hits = [];
    for (const re of DENY)
      for (const m of all.matchAll(re)) {
        const i = m.index;
        hits.push(`${m[0]} :: …${all.slice(Math.max(0, i - 60), i + 60).replace(/\n/g, " ⏎ ")}…`);
      }
    for (const [word, num] of NEAR) {
      const tokens = all.split(/\s+/);
      tokens.forEach((t, i) => {
        if (!word.test(t)) return;
        const around = tokens.slice(Math.max(0, i - 3), i + 4).join(" ");
        if (num.test(tokens.slice(Math.max(0, i - 3), i).join(" ") + " " + tokens.slice(i + 1, i + 4).join(" ")))
          hits.push(`${t} near number :: ${around}`);
      });
    }
    const key = `${width}-${mode}`;
    writeFileSync(`${out}/${key}.txt`, all);
    report[key] = { hits: [...new Set(hits)], csv, exportStatus: data.exportStatus, frames: data.frames, header: data.header };
    await ctx.close();
  }
}
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
for (const [key, r] of Object.entries(report)) {
  console.log(`== ${key}: ${r.hits.length} hits`);
  for (const h of r.hits) console.log("   " + h.slice(0, 220));
  if (r.csv) console.log("   csv lines", r.csv.lines, "\n   " + r.csv.head.join("\n   "));
  if (r.exportStatus) console.log("   export:", r.exportStatus);
  console.log("   frames:", r.frames.join(" | "));
  console.log("   header:", r.header.join(" | "));
}
await browser.close();
