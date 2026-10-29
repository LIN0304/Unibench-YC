// Diagnosis (harness only): what one export-ready announcement costs on the
// unit's build. On a settled ?view=lineage page, App's exportReady state is
// toggled by dispatching the two events the view sends (gone, then ready);
// each toggle re-renders App. The main-thread time of each toggle is read
// from CDP TaskDuration around it; for scale, the same is read for an event
// nobody listens to. Builds are served port-free from their dist folders.
//   node rerender-cost.mjs <unitDist> <reps>
import { chromium } from "/home/user/Unibench-YC/node_modules/@playwright/test/index.mjs";
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
const [dist, repsArg] = process.argv.slice(2);
const ORIGIN = "http://unibench.test";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };

// The renderer main threads' CPU time (schedstat, ns): a load-robust
// measure of the work an announcement costs (preemption does not add to it).
const kidsOf = () => {
  const kids = new Map();
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push(Number(d));
    } catch {}
  }
  return kids;
};
const mainCpu = () => {
  const kids = kidsOf();
  let ns = 0;
  const walk = (pid) => {
    for (const k of kids.get(pid) ?? []) {
      walk(k);
      try {
        if (!readFileSync(`/proc/${k}/cmdline`, "utf8").includes("--type=renderer")) continue;
        ns += Number(readFileSync(`/proc/${k}/task/${k}/schedstat`, "utf8").split(" ")[0]);
      } catch {}
    }
  };
  walk(process.pid);
  return ns / 1e6;
};
const browser = await chromium.launch();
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
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
await page.goto(`${ORIGIN}/dashboard?view=lineage`);
await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached" });
await page.waitForTimeout(3000);
const td = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value * 1000;
const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))));
const cpu = [];
const measure = async (types) => {
  await settle();
  const before = await td();
  const c0 = mainCpu();
  await page.evaluate((types) => { for (const t of types) window.dispatchEvent(new CustomEvent(t, { detail: "lineage" })); }, types);
  await settle();
  cpu.push(mainCpu() - c0);
  return (await td()) - before;
};
const toggles = [], idle = [], idleCpu = [], toggleCpu = [];
for (let i = 0; i < Number(repsArg); i++) {
  idle.push(await measure(["unibench:nothing"]));
  idleCpu.push(cpu.pop());
  // gone (re-render: action disabled), then ready (re-render: enabled), in separate tasks
  const gone = await measure(["unibench:export-gone"]);
  const goneCpu = cpu.pop();
  toggles.push(gone + await measure(["unibench:export-ready"]));
  toggleCpu.push(goneCpu + cpu.pop());
}
const enabled = await page.getByRole("button", { name: "Export families (CSV)" }).getAttribute("aria-disabled");
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(JSON.stringify({ idleMedian: med(idle).toFixed(1), idleMin: Math.min(...idle).toFixed(1),
  twoTogglesMedian: med(toggles).toFixed(1), twoTogglesMin: Math.min(...toggles).toFixed(1),
  cpuIdleMedian: med(idleCpu).toFixed(2), cpuTwoTogglesMedian: med(toggleCpu).toFixed(2), actionDisabledAfter: enabled }));
await browser.close();
