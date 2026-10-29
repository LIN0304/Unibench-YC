// U16 checker round 0 (harness only, never committed): independent evidence
// for the Benchmark graph. Copied into the clean copy as
// tests/e2e/zz-u16-check.spec.ts and run with -c .cache/pw.config.ts.
// Writes JSON and screenshots under $U16_OUT.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { amberScan, chromeOnDataScan, contrastOf, overlaps, targets, textFloor } from "./helpers/audit";

const OUT = process.env.U16_OUT ?? "/tmp/u16-check";
mkdirSync(`${OUT}/shots`, { recursive: true });
const save = (name: string, data: unknown) => writeFileSync(`${OUT}/${name}.json`, JSON.stringify(data, null, 1));

async function open(page: Page, { width = 1440, height = 1000, still = true, query = "" } = {}) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await page.setViewportSize({ width, height });
  if (still) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dashboard?view=lineage${query}`);
  await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached" });
  return errors;
}
const complete = (page: Page) => page.locator('.lineage[data-stage="complete"]').waitFor({ state: "attached", timeout: 60_000 });

/** Every word a reader or a screen reader gets from main. */
async function words(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main")!;
    const labels = [...main.querySelectorAll("[aria-label]")].map((el) => el.getAttribute("aria-label"));
    const sr = [...main.querySelectorAll(".cs-sr")].map((el) => el.textContent);
    const frames = [...document.querySelectorAll("[data-frame], [data-trace]")].map(
      (el) => el.getAttribute("data-frame") ?? el.getAttribute("data-trace"),
    );
    const title = [...document.querySelectorAll(".page-header, header.topbar, .workspace-header")].map((el) => (el as HTMLElement).innerText);
    const svgText = [...main.querySelectorAll("svg text")].map((el) => el.textContent);
    return {
      title: document.title,
      header: title,
      main: (main as HTMLElement).innerText,
      labels,
      sr,
      frames,
      svgText,
    };
  });
}

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000); // harness only: the checker's own collection runs many passes

test("collect every word at 1440 (every disclosure open), the dossiers and boards", async ({ page }) => {
  const errors = await open(page);
  await complete(page);
  // Open every disclosure so its words are read too.
  await page.evaluate(() => document.querySelectorAll("main details").forEach((d) => ((d as HTMLDetailsElement).open = true)));
  await page.waitForTimeout(500);
  const view = await words(page);
  const out: Record<string, unknown> = { view };
  // Hover tips on a family point and a lane mark.
  const point = page.locator('.lg-universe-svg [data-target^="family:terminal-bench"]');
  if (await point.count()) {
    await point.first().hover({ force: true });
    out.tipUniverse = await page.locator(".lg-tip").first().innerText().catch(() => null);
  }
  for (const family of [
    "terminal-bench",
    "frontiermath",
    "cyberseceval",
    "kernelbench",
    "lmarena",
    "mcp-atlas",
    "arc-agi",
    "osworld",
    "aime",
    "audiomultichallenge",
    "zai-code-bench",
    "tau-bench",
    "aa-intelligence-index",
    "public-benefits-bench",
    "screenspot-pro",
    "video-mme",
    "worldvqa",
    "noveltybench",
    "designarena",
    "simpleqa",
  ]) {
    await page.goto(`/dashboard?view=lineage&family=${family}`);
    await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached" });
    const dossier = page.locator(".lg-dossier");
    const found = await dossier.waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    );
    out[`dossier:${family}`] = found
      ? await dossier.evaluate((el) => ({
          text: (el as HTMLElement).innerText,
          labels: [...el.querySelectorAll("[aria-label]")].map((x) => x.getAttribute("aria-label")),
          links: [...el.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]),
          svgText: [...el.querySelectorAll("svg text")].map((x) => x.textContent),
        }))
      : "no dossier (unknown id?)";
  }
  for (const domain of ["agents", "safety", "mathematics", "unresolved", "coding"]) {
    await page.goto(`/dashboard?view=lineage&domain=${domain}`);
    await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached" });
    const board = page.locator(".lg-board");
    const found = await board.waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    );
    await page.waitForTimeout(300);
    out[`board:${domain}`] = found
      ? await board.evaluate((el) => ({
          text: (el as HTMLElement).innerText,
          rows: [...el.querySelectorAll("button.lg-row")].length,
        }))
      : "no board";
  }
  out.errors = errors;
  save("words-1440", out);
});

test("collect every word at 375", async ({ page }) => {
  const errors = await open(page, { width: 375, height: 812 });
  await complete(page);
  await page.evaluate(() => document.querySelectorAll("main details").forEach((d) => ((d as HTMLDetailsElement).open = true)));
  await page.waitForTimeout(500);
  const view = await words(page);
  await page.goto(`/dashboard?view=lineage&family=terminal-bench`);
  await page.locator('main[data-view-ready="lineage"]').waitFor({ state: "attached" });
  await page.locator(".lg-dossier").waitFor();
  const dossier = await page.locator(".lg-dossier").innerText();
  save("words-375", { view, dossier, errors });
});

test("export: the CSV against the data", async ({ page }) => {
  await open(page);
  await page.locator("#lg-every tbody tr[data-family]").first().waitFor();
  const action = page.getByRole("button", { name: "Export families (CSV)" });
  await expect(action).not.toHaveAttribute("aria-disabled", "true");
  const download = page.waitForEvent("download");
  await action.click();
  const file = await download;
  const text = await readFile(await file.path(), "utf8");
  writeFileSync(`${OUT}/families.csv`, text);
  const status = await page.locator(".lineage [role=status]").filter({ hasText: /Exported/ }).innerText();
  save("export", { name: file.suggestedFilename(), status, bytes: text.length });
});

test("SVG and chart words keep 4.5:1, unfiltered and filtered; marks keep 3:1", async ({ page }) => {
  await open(page);
  await complete(page);
  const svgWords =
    ".lineage :is(.lg-label, .lg-plate, .lg-axis-label, .lg-lane-label, .lg-row-label, .lg-col-label, .lg-col-note, .lg-key-list span, .lg-filter-words, .lg-graph-status, .lg-status, .lg-open-items, .lg-axis-note, .lg-plate-word, .lg-shelf-note, .lg-tally, .lg-chart-note, .lg-chip-words, .lg-chip-name, .lg-deck, a, button)";
  const result: Record<string, unknown> = {};
  for (const pass of ["unfiltered", "filtered"]) {
    if (pass === "filtered") {
      await page.getByRole("button", { name: "Only families with versions" }).click();
      await expect(page.locator(".lg-filter-words")).toHaveText(/^Showing 8 of 363 families/);
    }
    const text = await contrastOf(page, svgWords);
    const marksFill = await contrastOf(
      page,
      ".lg-universe-svg :is(.lg-point, .lg-bead.is-filled, .lg-arc:not(.is-empty)), .lg-chain .lg-link-line",
      { part: "fill" },
    );
    const lines = await contrastOf(page, ".lg-universe-svg :is(.lg-arc, .lg-link-line, .lg-link-head, .lg-chord, .lg-bead)", { part: "stroke" });
    result[pass] = {
      textMin: text.min,
      textLow: text.items.filter((i) => i.ratio < 4.5).slice(0, 20),
      textCount: text.items.length,
      marksMin: marksFill.min,
      marksLow: marksFill.items.filter((i) => i.ratio < 3).slice(0, 20),
      linesMin: lines.min,
      linesLow: lines.items.filter((i) => i.ratio < 3).slice(0, 20),
    };
  }
  save("contrast", result);
});

test("A-U16-3 geometry from the drawn DOM", async ({ page }) => {
  await open(page);
  await complete(page);
  const geo = await page.evaluate(() => {
    const svg = document.querySelector<SVGSVGElement>(".lg-universe-svg")!;
    const vb = svg.viewBox.baseVal;
    const scale = svg.getBoundingClientRect().width / vb.width;
    const points = [...svg.querySelectorAll<SVGCircleElement>(".lg-point")].map((c) => ({
      id: c.getAttribute("data-family")!,
      x: +c.getAttribute("cx")!,
      y: +c.getAttribute("cy")!,
      r: +c.getAttribute("r")!,
    }));
    const beads = [...svg.querySelectorAll<SVGCircleElement>(".lg-bead")].map((c) => ({
      id: c.getAttribute("data-version")!,
      family: c.closest(".lg-chain") ? null : null,
      x: +c.getAttribute("cx")!,
      y: +c.getAttribute("cy")!,
      r: +c.getAttribute("r")!,
      status: c.getAttribute("data-status"),
      cls: c.getAttribute("class"),
    }));
    const links = [...svg.querySelectorAll(".lg-link")].length;
    const arcs = [...svg.querySelectorAll(".lg-arc")].map((p) => (p as SVGPathElement).getBBox());
    const plates = [...svg.querySelectorAll<SVGTextElement>(".lg-plate")].map((t) => {
      const b = t.getBBox();
      const m = t.getCTM();
      return { text: t.textContent, x: b.x, y: b.y, w: b.width, h: b.height, rot: t.getAttribute("transform") };
    });
    const labels = [...svg.querySelectorAll<SVGTextElement>(".lg-label")].map((t) => {
      const b = t.getBBox();
      return { text: t.textContent, x: b.x, y: b.y, w: b.width, h: b.height };
    });
    const hits = [...svg.querySelectorAll(".lg-target")].map((g) => {
      const r = (g as SVGGraphicsElement).getBoundingClientRect();
      return { id: g.getAttribute("data-target"), w: r.width, h: r.height };
    });
    return {
      viewBox: [vb.x, vb.y, vb.width, vb.height],
      drawnWidth: svg.getBoundingClientRect().width,
      scale,
      points,
      beads,
      links,
      arcs,
      plates,
      labels: labels.length,
      labelBoxes: labels,
      hits,
      sectors: svg.querySelectorAll(".lg-arc").length,
    };
  });
  save("geometry-1440", geo);
});

for (const [width, height] of [
  [320, 700],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 1000],
  [1920, 1080],
] as const)
  for (const motion of ["on", "reduced"] as const)
    test(`screens at ${width} with motion ${motion}`, async ({ page }) => {
      const errors = await open(page, { width, height, still: motion === "reduced" });
      await complete(page);
      if (motion === "on") {
        const frame = page.locator(".lg-frame").first();
        if (await frame.count()) {
          await frame.scrollIntoViewIfNeeded();
          await expect(page.locator(".lg-universe-svg")).toHaveAttribute("data-arrival", "done", { timeout: 15_000 });
        }
        await page.waitForTimeout(1500);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(400);
      }
      const facts = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        height: document.documentElement.scrollHeight,
        outline: !!document.querySelector(".lg-outline"),
        table: !!document.querySelector("#lg-every"),
        svg: !!document.querySelector(".lg-universe-svg"),
        chapterWidth: (() => {
          const el = document.querySelector("#lg-ch-universe") as HTMLElement | null;
          if (!el) return null;
          const cs = getComputedStyle(el);
          return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        })(),
        frame: document.querySelector(".lg-frame")?.getBoundingClientRect().width ?? null,
      }));
      const floor = await textFloor(page, ".lineage");
      const small = await targets(page, ".lineage");
      await page.screenshot({ path: `${OUT}/shots/w${width}-${motion}-top.png` });
      await page.screenshot({ path: `${OUT}/shots/w${width}-${motion}-full.png`, fullPage: true });
      // Each chapter in view, one shot each.
      for (const id of ["lg-ch-universe", "lg-ch-versions", "lg-ch-dates", "lg-ch-reports", "lg-ch-every"]) {
        const el = page.locator(`#${id}`);
        await el.scrollIntoViewIfNeeded();
        await page.waitForTimeout(motion === "on" ? 1300 : 200);
        await page.screenshot({ path: `${OUT}/shots/w${width}-${motion}-${id}.png` });
      }
      save(`screens-${width}-${motion}`, { facts, floor, small, errors });
    });

test("overlaps of drawn labels at 1920 and 1024 (between the spec's widths)", async ({ page }) => {
  const out: Record<string, unknown> = {};
  for (const [w, h] of [
    [1920, 1080],
    [1024, 768],
    [1280, 800],
  ] as const) {
    await open(page, { width: w, height: h });
    await complete(page);
    const svg = await page.locator(".lg-universe-svg").count();
    out[`w${w}`] = {
      universe: svg
        ? await overlaps(page, ".lg-universe-svg", { marks: ".lg-point, .lg-bead", texts: ".lg-label, .lg-plate text" })
        : "no svg",
      versions: await overlaps(page, "#lg-ch-versions", { marks: ".lg-mark", texts: ".lg-lane-label, .lg-axis-label" }),
      dates: await overlaps(page, "#lg-ch-dates .lg-dates-svg", { marks: ".lg-mark, .lg-tick", texts: ".lg-row-label, .lg-axis-label" }),
      amber: await amberScan(page, ".lineage"),
      chrome: await chromeOnDataScan(page, ".lineage"),
    };
  }
  save("overlaps-extra", out);
});
