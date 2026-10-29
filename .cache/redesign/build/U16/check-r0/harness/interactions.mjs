// U16 checker round 0: C-12.3 "every later interaction has a median longest
// task < 200 ms". One run per call on a build; prints the longest task (ms)
// in the 2 s after each action (0 = no long task).
//   node interactions.mjs <baseURL>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync } from "node:fs";

const [base] = process.argv.slice(2);
const load = () => readFileSync("/proc/loadavg", "utf8").split(" ")[0];
const out = { load: [load()] };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
await page.addInitScript(() => {
  window.__tasks = [];
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]);
  }).observe({ type: "longtask", buffered: true });
});
await page.goto(base + "/dashboard?view=lineage");
await page.locator('.lineage[data-stage="complete"]').waitFor({ state: "attached", timeout: 60000 });
await page.waitForTimeout(1500);
const measure = async (name, action) => {
  await page.evaluate(() => (window.__tasks.length = 0));
  await action();
  await page.waitForTimeout(2000);
  out[name] = await page.evaluate(() => Math.round(Math.max(0, ...window.__tasks.map((t) => t[1]))));
};
const toggle = page.getByRole("button", { name: "Only families with versions" });
await measure("filter on", () => toggle.click());
await measure("filter off", () => toggle.click());
const chips = page.getByRole("toolbar", { name: /^Capability domains/ });
await measure("chip on", () => chips.getByRole("button", { name: /^Agentic execution/ }).click());
await measure("chip off", () => chips.getByRole("button", { name: /^Agentic execution/ }).click());
await page.locator(".lg-frame").scrollIntoViewIfNeeded();
await page.waitForTimeout(1200);
const sector = page.locator('[data-target="domain:agents"]');
await measure("L0->L1", async () => {
  await sector.focus();
  await page.keyboard.press("Enter");
});
await measure("L1->L2", () => page.keyboard.press("Enter"));
await measure("L2->L1", () => page.keyboard.press("Escape"));
await measure("L1->L0", () => page.keyboard.press("Escape"));
await page.locator("#lg-ch-dates").scrollIntoViewIfNeeded();
await page.waitForTimeout(1500);
await measure("regroup by domain", () => page.getByRole("button", { name: "Rows by domain" }).click());
await measure("regroup by kind", () => page.getByRole("button", { name: "Rows by kind" }).click());
await page.locator("#lg-every").scrollIntoViewIfNeeded();
await page.waitForTimeout(1500);
await measure("sort records", () => page.locator("#lg-every thead").getByRole("button", { name: "Records" }).click());
await measure("sort records again", () => page.locator("#lg-every thead").getByRole("button", { name: "Records" }).click());
await measure("sort family", () => page.locator("#lg-every thead").getByRole("button", { name: "Family" }).click());
await measure("open from table", () => page.locator('#lg-every tr[data-family="osworld"] .lg-family-link').click());
out.load.push(load());
console.log(JSON.stringify(out));
await browser.close();
