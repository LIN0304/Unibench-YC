// Diagnosis (harness only): a cold deep link measured over raw CDP, with or
// without the Network domain (Playwright always enables it, and with it
// Chromium captures a JS stack for every script-initiated request, which
// makes V8 collect source positions). Long tasks, the content moment (same
// definition as perf-chk.mjs, sampled every frame in the page) and CDP
// metrics, interleaved HEAD / unit.
//   node rawcdp.mjs <view> <runs> <network:on|off>
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [view, runsArg, networkArg] = process.argv.slice(2);
const runs = Number(runsArg);
const BASE = { head: "http://127.0.0.1:5004", unit: "http://127.0.0.1:5002" };
const ROOT = { live: ".live-workspace", reviews: '[data-testid="review-workspace"]', frontier: '[data-testid="frontier-lab"]',
  monitor: '[data-testid="agent-monitor"]', dashboard: "#ov-hero", explore: ".stats-strip", lineage: "#lineage-empty-title",
  launches: "#launches-empty-title" }[view];
const BIN = "/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell";
const dir = mkdtempSync(join("/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/chk-pinlazy-notes", "rawcdp-"));
const chrome = spawn(BIN, ["--remote-debugging-port=0", "--no-sandbox", "--headless", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((resolve) => {
  let buf = "";
  chrome.stderr.on("data", (d) => {
    buf += d;
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) resolve(m[1]);
  });
});
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
const listeners = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else for (const l of listeners) l(msg);
});
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
const INIT = `(() => {
  window.__tasks = []; window.__cls = 0; window.__t = {};
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
  const tick = () => {
    const t = performance.now();
    const h1 = document.querySelector("h1");
    if (!window.__t.h1 && h1 && h1.getBoundingClientRect().height > 0) window.__t.h1 = t;
    const main = document.querySelector("main");
    const el = main && main.querySelector(${JSON.stringify(ROOT)});
    if (!window.__t.content && el && !el.closest("[hidden]") && main.dataset.workspace === ${JSON.stringify(view)} && !main.querySelector("p.cs-loading")) window.__t.content = t;
    if (!window.__t.content || !window.__t.h1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();`;
async function measure(build) {
  const { browserContextId } = await send("Target.createBrowserContext");
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Performance.enable", {}, sessionId);
  if (networkArg === "on" || networkArg === "both") await send("Network.enable", {}, sessionId);
  if (networkArg === "runtime" || networkArg === "both") await send("Runtime.enable", {}, sessionId);
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: INIT }, sessionId);
  await send("Page.navigate", { url: `${BASE[build]}/dashboard?view=${view}` }, sessionId);
  await new Promise((r) => setTimeout(r, 4500));
  const { result } = await send("Runtime.evaluate", { expression: "JSON.stringify({ tasks: window.__tasks, cls: window.__cls, t: window.__t, ready: document.querySelector('main')?.dataset.viewReady ?? null })", returnByValue: true }, sessionId);
  const m = Object.fromEntries((await send("Performance.getMetrics", {}, sessionId)).metrics.map((x) => [x.name, x.value]));
  await send("Target.closeTarget", { targetId });
  await send("Target.disposeBrowserContext", { browserContextId });
  const r = JSON.parse(result.value);
  return { build, h1: Math.round(r.t.h1 ?? -1), content: Math.round(r.t.content ?? -1), first: Math.round(r.tasks[0]?.[1] ?? 0),
    longest: Math.round(Math.max(0, ...r.tasks.map((t) => t[1]))), tasks: r.tasks.map((t) => `${Math.round(t[0])}+${Math.round(t[1])}`).join(" "),
    TaskDuration: Math.round(m.TaskDuration * 1000), ScriptDuration: Math.round(m.ScriptDuration * 1000), cls: r.cls };
}
const rows = [];
for (let i = 0; i < runs; i++)
  for (const build of i % 2 ? ["unit", "head"] : ["head", "unit"]) {
    const r = await measure(build);
    rows.push(r);
    console.log(JSON.stringify(r));
  }
const med = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
for (const k of ["h1", "content", "first", "longest", "TaskDuration", "ScriptDuration", "cls"]) {
  const h = med(rows.filter((r) => r.build === "head").map((r) => r[k]));
  const u = med(rows.filter((r) => r.build === "unit").map((r) => r[k]));
  console.log(`${view} network ${networkArg} ${k.padEnd(15)} head ${h.toFixed(k === "cls" ? 4 : 0).padStart(7)} unit ${u.toFixed(k === "cls" ? 4 : 0).padStart(7)} d ${(u - h).toFixed(k === "cls" ? 4 : 0)}`);
}
ws.close();
chrome.kill();
await new Promise((r) => setTimeout(r, 500));
rmSync(dir, { recursive: true, force: true });
