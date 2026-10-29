// U16 checker round 0: A-U16-8's keyboard path on a build, optionally under a
// CPU throttle (the SPEC's 6x proof). One run per call; prints JSON.
//   node keys.mjs <baseURL> [cpuRate]
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync } from "node:fs";

const [base, rate = "1"] = process.argv.slice(2);
const load = () => readFileSync("/proc/loadavg", "utf8").split(" ")[0];
const out = { rate: +rate, load: [load()], steps: [] };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
if (+rate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: +rate });
const t0 = Date.now();
const name = () =>
  page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim() ?? "");
const until = async (what, fn, timeout = 20000) => {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};
try {
  await page.goto(base + "/dashboard?view=lineage");
  await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached", timeout: 60000 });
  await page.locator(".lg-universe-svg[data-graph-ready]").waitFor({ state: "attached", timeout: 60000 });
  out.graphReady = Date.now() - t0;
  await page.getByRole("button", { name: "Only families with versions" }).focus();
  await page.keyboard.press("Tab");
  out.steps.push(["tab", await name()]);
  await page.keyboard.press("ArrowRight");
  out.steps.push(["right", await name()]);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  const rows = page.locator(".lg-board .lg-row");
  await until("row 1 focused", () => rows.nth(1).evaluate((el) => el === document.activeElement).catch(() => false));
  out.steps.push(["enter+down", await rows.nth(1).locator(".lg-row-name").textContent()]);
  await page.keyboard.press("ArrowUp");
  await until("row 0 focused", () => rows.nth(0).evaluate((el) => el === document.activeElement).catch(() => false));
  out.steps.push(["up", await rows.nth(0).locator(".lg-row-name").textContent()]);
  await page.keyboard.press("Enter");
  await until("dossier heading focused", () =>
    page.evaluate(() => document.activeElement?.id === "lg-dossier-title" && document.activeElement.textContent),
  );
  out.steps.push(["enter", await page.evaluate(() => document.activeElement?.textContent)]);
  out.url1 = page.url().replace(base, "");
  await page.keyboard.press("Escape");
  await until("row 0 focused again", () => rows.nth(0).evaluate((el) => el === document.activeElement).catch(() => false));
  out.steps.push(["escape", await rows.nth(0).locator(".lg-row-name").textContent()]);
  await page.keyboard.press("Escape");
  await until("sector focused", async () => (await name()).startsWith("Agentic execution"));
  out.steps.push(["escape", await name()]);
  out.url2 = page.url().replace(base, "");
  const expected = [
    ["tab", "Software engineering, 50 families · 103 records"],
    ["right", "Agentic execution, 45 families · 69 records"],
    ["enter+down", null],
    ["up", "Terminal-Bench"],
    ["enter", "Terminal-Bench"],
    ["escape", "Terminal-Bench"],
    ["escape", "Agentic execution, 45 families · 69 records"],
  ];
  out.pass =
    expected.every(([k, v], i) => out.steps[i]?.[0] === k && (v === null || out.steps[i][1] === v)) &&
    /family=terminal-bench/.test(out.url1) &&
    !/(domain|family)=/.test(out.url2);
} catch (error) {
  out.pass = false;
  out.error = String(error);
}
out.done = Date.now() - t0;
out.load.push(load());
console.log(JSON.stringify(out));
await browser.close();
