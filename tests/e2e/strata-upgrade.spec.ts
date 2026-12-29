import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { cellState, countScale } from "../../src/lib/cohort";
import { fixtureObservations, fixtureSources } from "../score-fixture";
import {
  amberScan,
  contrastOf,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// The Evidence strata after the upgrade: neutral ink (a report is never
// coloured by one of its providers), the four kinds of cell in their own
// glyphs and words, one baseline, a layer head that counts cells and always
// contains the tallest report, a chart that fits at 1440, the report list as
// the keyboard path with an outline on the matching column, one Undated
// label after a break, and a replay that moves only the chart.

test.describe.configure({ mode: "parallel" });
// 60s per test on a busy machine, or longer when the command line asks for it
// (a lone re-run with --timeout).
test.beforeEach(({}, testInfo) => {
  testInfo.setTimeout(Math.max(testInfo.timeout, 60_000));
});

type Kind =
  | "numeric"
  | "not-reported"
  | "plotted-without-number"
  | "not-applicable";

/** Reports in publication order, undated last: the chart's own order. */
const ordered = [...fixtureSources].sort(
  (a, b) =>
    (a.publishedAt || "9999").localeCompare(b.publishedAt || "9999") ||
    a.id.localeCompare(b.id),
);
const kindOf = (row: (typeof fixtureObservations)[number]): Kind => {
  const state = cellState(row);
  return state === "unlabeled-chart-point" ? "plotted-without-number" : state;
};
const tallies = new Map(
  ordered.map((source) => {
    const counts: Record<Kind, number> = {
      numeric: 0,
      "not-reported": 0,
      "plotted-without-number": 0,
      "not-applicable": 0,
    };
    for (const row of fixtureObservations)
      if (row.sourceId === source.id) counts[kindOf(row)] += 1;
    return [source.id, counts];
  }),
);
const cellsOf = (id: string) =>
  fixtureObservations.filter((row) => row.sourceId === id).length;
const largest = Math.max(...ordered.map((s) => cellsOf(s.id)));
const undated = ordered.filter((s) => !s.publishedAt);
const datedCount = ordered.length - undated.length;

/** Every provider ink, read from the one place that defines them. */
const providerInks = (() => {
  const source = readFileSync(
    new URL("../../src/lib/modelScores.ts", import.meta.url),
    "utf8",
  );
  const block = source.slice(
    source.indexOf("export const providerColor"),
    source.indexOf("export function observationsInWindow"),
  );
  return [
    ...new Set(block.match(/#[0-9a-f]{6}/gi)!.map((c) => c.toLowerCase())),
  ];
})();
const publishers = JSON.parse(
  readFileSync(
    new URL("../../data/frontier/card-curation.json", import.meta.url),
    "utf8",
  ),
).sourcePublishers as Record<string, string | null>;

async function openStrata(
  page: Page,
  {
    width = 1440,
    theme = "dark",
    reduced = true,
  }: { width?: number; theme?: "dark" | "light"; reduced?: boolean } = {},
) {
  await page.setViewportSize({ width, height: 1000 });
  await page.emulateMedia({
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem("unibench-theme-v2", theme);
    } catch {
      /* The attribute below still applies. */
    }
  }, theme);
  await page.goto("/?view=observatory");
  if (theme === "light")
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
    });
  const section = page.locator(".evidence-strata");
  await section.scrollIntoViewIfNeeded();
  await expect(page.locator(".strata-voxel")).toHaveCount(
    fixtureObservations.length,
  );
  return section;
}

/** Switches the theme in place, as the theme button does, without a reload. */
async function setTheme(page: Page, theme: "dark" | "light") {
  await page.evaluate(async (theme) => {
    if (theme === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
  }, theme);
}

/** The plot has room from here up; under it each report is a hive. */
const PLOT_FROM = 1280;
/** A new width without a reload: waits until the plot has re-laid itself out,
 *  or the hives have taken its place. */
async function resizeTo(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const box = document.querySelector(".strata-canvas");
        const svg = box?.querySelector(":scope svg.strata-svg");
        if (!box || !svg)
          return document.querySelector(".strata-hives") ? "hives" : "none";
        return Math.abs(Number(svg.getAttribute("width")) - box.clientWidth) <=
          1
          ? "plot"
          : "none";
      }),
    )
    .toBe(width >= PLOT_FROM ? "plot" : "hives");
}

/** Picks a report through its list button (the chart's keyboard path). */
async function pickReport(page: Page, id: string) {
  const index = ordered.findIndex((s) => s.id === id);
  const button = page.locator(".strata-report-list button").nth(index);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

test("report columns carry no provider colour", async ({ page }) => {
  await openStrata(page);
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    // Every fill and stroke the chart draws, as the browser resolves it.
    const drawn = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      const hex = (css: string) => {
        if (!css || css === "none" || css.startsWith("url(")) return null;
        ctx.fillStyle = "#010203";
        ctx.fillStyle = css;
        return String(ctx.fillStyle).toLowerCase();
      };
      const seen = new Set<string>();
      for (const el of document.querySelectorAll(
        ".strata-svg *, .strata-head *, .strata-legend *",
      )) {
        const cs = getComputedStyle(el);
        for (const value of [cs.fill, cs.stroke, cs.color]) {
          const h = hex(value);
          if (h) seen.add(h);
        }
      }
      return {
        colours: [...seen],
        inline: document.querySelectorAll(
          '.evidence-strata [style*="--strata-color"]',
        ).length,
      };
    });
    expect(drawn.inline).toBe(0);
    expect(drawn.colours.filter((c) => providerInks.includes(c))).toEqual([]);
    // Amber marks only the selection outline, the scrubber thumb, the
    // pressed report, the primary action and focus.
    expect(
      await amberScan(page, ".evidence-strata", {
        allow: [".strata-outline"],
      }),
    ).toEqual([]);
    // Provider marks stay in the inspector, drawn through the shared ink.
    const marks = page.locator(".strata-provider-marks > .ev-ink");
    expect(await marks.count()).toBeGreaterThan(0);
    await expect(
      page.locator(".strata-provider-marks .company-mark"),
    ).toHaveCount(await marks.count());
    for (const style of await marks.evaluateAll((els) =>
      els.map((el) => el.getAttribute("style") ?? ""),
    )) {
      expect(style).toContain("--ev-ink");
      expect(style).toContain("var(--ev-ink-drawn)");
    }
    expect(
      (await contrastOf(page, ".strata-provider-marks > .ev-ink")).min,
    ).toBeGreaterThanOrEqual(3);
  }
  // "Report by" names the curated publisher of each report, and only that.
  const chips = await page.evaluate(async () => {
    const out: (string | null)[] = [];
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      ".strata-report-list button",
    )) {
      button.click();
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      out.push(
        document.querySelector(".strata-publisher")?.textContent?.trim() ??
          null,
      );
    }
    return out;
  });
  expect(chips).toEqual(
    ordered.map((s) =>
      publishers[s.id] ? `Report by ${publishers[s.id]}` : null,
    ),
  );
});

test("each missing kind keeps its own glyph and words", async ({ page }) => {
  await openStrata(page);
  const found = await page.evaluate(() =>
    [...document.querySelectorAll<SVGGElement>(".strata-column")].map(
      (column) => {
        const counts: Record<string, number> = {};
        for (const voxel of column.querySelectorAll<SVGGElement>(
          ".strata-voxel",
        ))
          counts[voxel.dataset.state!] =
            (counts[voxel.dataset.state!] ?? 0) + 1;
        return {
          id: column.dataset.sourceId!,
          counts,
          missing: column.querySelectorAll('.strata-voxel[data-missing="true"]')
            .length,
        };
      },
    ),
  );
  expect(found.map((c) => c.id)).toEqual(ordered.map((s) => s.id));
  const overall: Record<string, number> = {};
  for (const column of found) {
    const expected = tallies.get(column.id)!;
    for (const kind of Object.keys(expected) as Kind[]) {
      expect(column.counts[kind] ?? 0, `${column.id} ${kind}`).toBe(
        expected[kind],
      );
      overall[kind] = (overall[kind] ?? 0) + expected[kind];
    }
    expect(column.missing).toBe(cellsOf(column.id) - expected.numeric);
  }
  expect(overall).toEqual({
    numeric: 1664,
    "not-reported": 296,
    "plotted-without-number": 60,
    "not-applicable": 2,
  });
  await expect(page.locator('.strata-voxel[data-missing="true"]')).toHaveCount(
    358,
  );

  // Four glyphs: filled, hollow, dashed, slashed.
  const glyphs = await page.evaluate(() => {
    const ground = getComputedStyle(
      document.querySelector(".evidence-strata")!,
    ).backgroundColor;
    const read = (state: string) => {
      const voxel = document.querySelector(
        `.strata-voxel[data-state="${state}"]`,
      )!;
      const top = getComputedStyle(voxel.querySelector(".voxel-top")!);
      return {
        filledWithGround: top.fill === ground,
        dashed: top.strokeDasharray !== "none",
        strokeWidth: top.strokeWidth,
        slash: Boolean(voxel.querySelector(".voxel-slash")),
      };
    };
    return {
      numeric: read("numeric"),
      notReported: read("not-reported"),
      plotted: read("plotted-without-number"),
      notApplicable: read("not-applicable"),
    };
  });
  expect(glyphs.numeric).toMatchObject({
    filledWithGround: false,
    dashed: false,
    slash: false,
  });
  expect(glyphs.notReported).toMatchObject({
    filledWithGround: true,
    dashed: false,
    slash: false,
    strokeWidth: "1.5px",
  });
  expect(glyphs.plotted).toMatchObject({
    filledWithGround: true,
    dashed: true,
  });
  expect(glyphs.notApplicable).toMatchObject({
    filledWithGround: true,
    dashed: false,
    slash: true,
  });
  // The slash runs at 45°, across no edge of the prism (those run at ±27° or
  // upright), and crosses the lid: both not-applicable cells sit at the back
  // of their report's top layer, where only the lid shows, and the slash is
  // what the reader sees there.
  const slashes = await page.evaluate(() =>
    [
      ...document.querySelectorAll<SVGPathElement>(
        ".strata-voxel .voxel-slash",
      ),
    ].map((slash) => {
      const box = slash.getBBox();
      const ctm = slash.getScreenCTM()!;
      const point = new DOMPoint(3.9, 0.1).matrixTransform(ctm);
      const top = document.elementFromPoint(point.x, point.y);
      return {
        ratio: box.height / box.width,
        entersLid: box.y < 0,
        seen: top === slash,
        width: getComputedStyle(slash).strokeWidth,
      };
    }),
  );
  expect(slashes).toHaveLength(2);
  for (const slash of slashes) {
    expect(slash.ratio).toBeCloseTo(1, 1);
    expect(slash).toMatchObject({
      entersLid: true,
      seen: true,
      width: "1.5px",
    });
  }

  // The legend names every glyph, counts it, and says what a layer holds.
  const legend = page.locator(".strata-legend");
  await expect(legend.locator("li")).toHaveText([
    /Numeric\s*1,664/,
    /Not reported\s*296/,
    /Plotted without a number\s*60/,
    /Not applicable\s*2/,
    "1 layer = 16 cells",
  ]);
  for (const state of [
    "numeric",
    "not-reported",
    "plotted-without-number",
    "not-applicable",
  ])
    await expect(
      legend.locator(
        `li[data-state="${state}"] svg.strata-glyph[data-state="${state}"]`,
      ),
    ).toHaveCount(1);

  // The inspector keeps two counts and splits "without a number" in words.
  await pickReport(page, "gemini-3-8-flash-flash-cyber");
  await expect(page.locator(".strata-count-pair strong")).toHaveText([
    "111",
    "60",
  ]);
  await expect(page.locator(".strata-split")).toContainText(
    "60 without a number: 60 plotted without a number",
  );
  await expect(
    page.locator(
      '.strata-split svg.strata-glyph[data-state="plotted-without-number"]',
    ),
  ).toHaveCount(1);
  await pickReport(page, "nvidia-nemotron-3-ultra");
  await expect(page.locator(".strata-split")).toContainText(
    "2 without a number: 2 N/A (max 256K)",
  );
  await pickReport(page, "deepseek-v4-1-flash-2026-09-10");
  await expect(page.locator(".strata-split")).toContainText(
    "31 without a number: 31 not reported",
  );
  await pickReport(page, "minimax-m3");
  await expect(page.locator(".strata-split")).toHaveText(
    "Every acquired cell has a number.",
  );
});

test("every column stands on one baseline and the head counts layers in cells", async ({
  page,
}) => {
  await openStrata(page);
  // Expand restyles layer groups only: no voxel carries its own height and
  // nothing sets a pitch on the whole section.
  expect(
    await page.evaluate(() => ({
      voxelStyles: document.querySelectorAll(".strata-voxel[style]").length,
      sectionStyle:
        document.querySelector(".evidence-strata")!.getAttribute("style") ?? "",
      layers: document.querySelectorAll(".strata-layer").length,
    })),
  ).toEqual({
    voxelStyles: 0,
    sectionStyle: "",
    layers: ordered.reduce((n, s) => n + Math.ceil(cellsOf(s.id) / 16), 0),
  });
  const head = page.locator(".strata-head");
  const scale = countScale(largest);
  await expect(head).toHaveAttribute("data-scale-max", String(scale.max));
  await expect(head).toHaveAttribute("data-direction", "count");
  expect(scale.max).toBeGreaterThanOrEqual(largest);
  expect(scale.max).toBe(400);
  await expect(page.locator(".strata-head-words")).toHaveText(
    "cells acquired · a count, not a score",
  );
  await expect(page.locator(".strata-head-tick text")).toHaveText(
    scale.ticks.map((t) => t.toLocaleString("en")),
  );
  await expect(head).not.toContainText("better");

  // Both pitches come from one place: the plot's canvas carries them, and
  // the layer groups are lifted by them.
  expect(
    await page.locator(".strata-canvas").evaluate((el) => ({
      stacked: getComputedStyle(el)
        .getPropertyValue("--strata-pitch-stacked")
        .trim(),
      expanded: getComputedStyle(el)
        .getPropertyValue("--strata-pitch-expanded")
        .trim(),
    })),
  ).toEqual({ stacked: "5.2px", expanded: "7.2px" });

  // The voxel grows with the plot: 10px at 1366, 11px at 1440, 16px at 1920.
  // Under the plot's floor the hives stand in for it (tested below).
  for (const [width, unit] of [
    [1366, 1.25],
    [1440, 1.375],
    [1920, 2],
  ] as const)
    for (const expand of [false, true]) {
      if (!expand) {
        await resizeTo(page, width);
        const stack = page.getByRole("button", { name: "Stack layers" });
        if (await stack.count()) {
          await stack.click();
          await expect(page.locator(".evidence-strata")).not.toHaveClass(
            /is-expanded/,
          );
        }
      } else {
        await page.getByRole("button", { name: "Expand layers" }).click();
        await expect(page.locator(".evidence-strata")).toHaveClass(
          /is-expanded/,
        );
      }
      await expect(head).toHaveAttribute("data-voxel-scale", String(unit));
      const geometry = await page.evaluate(() => {
        const tickY = (tick: number) => {
          const line = document.querySelector(
            `.strata-head-tick[data-tick="${tick}"] line`,
          )!;
          const r = line.getBoundingClientRect();
          return (r.top + r.bottom) / 2;
        };
        const ticks = [
          ...document.querySelectorAll<SVGGElement>(".strata-head-tick"),
        ].map((g) => ({
          tick: Number(g.dataset.tick),
          y: tickY(Number(g.dataset.tick)),
        }));
        const columns = [
          ...document.querySelectorAll<SVGGElement>(".strata-column"),
        ].map((column) => {
          const r = column
            .querySelector(".strata-voxels")!
            .getBoundingClientRect();
          return {
            id: column.dataset.sourceId!,
            cells: Number(column.dataset.cells),
            layers: Number(column.dataset.layers),
            top: r.top,
            bottom: r.bottom,
          };
        });
        const head = document.querySelector<SVGSVGElement>(".strata-head")!;
        return {
          ticks,
          columns,
          pitch: Number(head.dataset.pitch),
          headTop: head.getBoundingClientRect().top,
        };
      });
      // One baseline.
      const bottoms = geometry.columns.map((c) => c.bottom);
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(
        0.5,
      );
      // Tops order by layer count.
      for (const a of geometry.columns)
        for (const b of geometry.columns) {
          if (a.layers > b.layers) expect(a.top).toBeLessThan(b.top);
          if (a.layers === b.layers)
            expect(Math.abs(a.top - b.top)).toBeLessThanOrEqual(0.5);
        }
      // The head is linear in cells: each tick at tick / 16 layers.
      const zero = geometry.ticks.find((t) => t.tick === 0)!.y;
      const top = geometry.ticks.at(-1)!;
      const perCell = (zero - top.y) / top.tick;
      const pitch = perCell * 16;
      expect(pitch).toBeCloseTo((expand ? 7.2 : 5.2) * unit, 1);
      expect(pitch).toBeCloseTo(geometry.pitch, 1);
      // The head prints its pitch without float noise.
      expect(await head.getAttribute("data-pitch"), `${width} pitch`).toMatch(
        /^\d+(\.\d{1,2})?$/,
      );
      expect(await head.getAttribute("data-zero"), `${width} zero`).toMatch(
        /^\d+(\.\d{1,2})?$/,
      );
      // The top tick sits just below the readout in both modes (room for its
      // label, no empty band), so expanding grows the chart downward.
      expect(top.y - geometry.headTop).toBeCloseTo(12, 0);
      for (const t of geometry.ticks)
        expect(Math.abs(zero - t.tick * perCell - t.y)).toBeLessThanOrEqual(1);
      // Each column tops out within one layer pitch of its count on the head.
      for (const c of geometry.columns.filter((c) => c.cells > 0)) {
        const at = zero - c.cells * perCell;
        expect(Math.abs(c.top - at), c.id).toBeLessThanOrEqual(pitch);
        expect(c.top).toBeGreaterThanOrEqual(top.y - 0.5);
      }
      expect(geometry.columns.find((c) => c.cells === largest)).toBeTruthy();
    }
});

test("the chart fits its frame, and under its floor every report is a hive", async ({
  page,
}) => {
  await openStrata(page);
  /** Where the figure and the inspector stand in the workspace. */
  const layout = () =>
    page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect();
      const workspace = box(".strata-workspace");
      const figure = box(".strata-figure");
      const inspector = box(".strata-inspector");
      return {
        spans: figure.width >= workspace.width - 1,
        inspectorBelow: inspector.top >= figure.bottom - 1,
        inspectorBeside: Math.abs(inspector.top - figure.top) <= 1,
      };
    });
  for (const width of [1366, 1440, 1920]) {
    await resizeTo(page, width);
    const fit = await page.locator(".strata-canvas").evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
      tabIndex: el.getAttribute("tabindex"),
    }));
    expect(fit.scroll, `${width}`).toBeLessThanOrEqual(fit.client + 1);
    // Nothing to scroll, so the region is not a tab stop.
    expect(fit.tabIndex).toBeNull();
    // A wide section gives the figure its whole width, over the inspector's
    // column; the inspector starts under it.
    expect(await layout(), `${width}`).toEqual({
      spans: true,
      inspectorBelow: true,
      inspectorBeside: false,
    });
  }
  for (const width of [1280, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    const hives = page.locator(".strata-hives");
    await expect(hives.locator("button")).toHaveCount(ordered.length);
    await expect(page.locator(".strata-plot")).toHaveCount(0);
    const state = await hives.evaluate((el) => {
      const frame = el.getBoundingClientRect();
      return {
        over: el.scrollWidth - el.clientWidth,
        outside: [...el.querySelectorAll("button")].filter((button) => {
          const box = button.getBoundingClientRect();
          return box.left < frame.left - 1 || box.right > frame.right + 1;
        }).length,
        // One cell in the drawing for each score cell acquired.
        cells: [...el.querySelectorAll("button")].map((button) => ({
          said: Number(button.dataset.cells),
          drawn: [...button.querySelectorAll("path")].reduce(
            (n, path) => n + (path.getAttribute("d")!.match(/Z/g) ?? []).length,
            0,
          ),
        })),
      };
    });
    expect(state.over, `${width}`).toBeLessThanOrEqual(1);
    expect(state.outside, `${width}`).toBe(0);
    expect(state.cells.map(({ said }) => said)).toEqual(
      ordered.map((source) => cellsOf(source.id)),
    );
    for (const { said, drawn } of state.cells) expect(drawn).toBe(said);
    // Narrower, the inspector keeps its column beside the figure (or, on a
    // phone, follows the list).
    if (width > 800)
      expect(await layout(), `${width}`).toEqual({
        spans: false,
        inspectorBelow: false,
        inspectorBeside: true,
      });
    // Previous and Next keep clear of the index between them, even in the
    // narrow inspector.
    const nav = await page.evaluate(() => {
      const [previous, next] = document.querySelectorAll(
        ".strata-publication-nav button",
      );
      const index = document
        .querySelector(".strata-publication-index")!
        .getBoundingClientRect();
      return {
        before: index.left - previous.getBoundingClientRect().right,
        after: next.getBoundingClientRect().left - index.right,
      };
    });
    expect(nav.before, `${width} before the index`).toBeGreaterThanOrEqual(
      11.5,
    );
    expect(nav.after, `${width} after the index`).toBeGreaterThanOrEqual(11.5);
  }
  // No page-level horizontal scroll anywhere from 320 to 1920.
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      )
      .toBe(true);
  }
});

test("keyboard focus uses the report list and outlines the matching column", async ({
  page,
}, testInfo) => {
  // A walk of more than thirty keyboard stops, one round trip each, at four
  // widths: more steps than the other tests, not a slower page.
  testInfo.setTimeout(Math.max(testInfo.timeout, 90_000));
  await openStrata(page);
  await page
    .locator(".strata-header .button")
    .evaluate((el: HTMLElement) => el.focus());
  const stops: { list: boolean; column: boolean; index: number }[] = [];
  // The first stop goes through the shared focus audit, which installs its
  // in-page library; every later stop reads the same focus state in the same
  // round trip as the column check, so the walk stays quick on a busy machine.
  for (let i = 0; i < 40; i++) {
    const [audited] = i === 0 ? await focusAudit(page, { tabs: 1 }) : [null];
    if (i > 0) await page.keyboard.press("Tab");
    const where = await page.evaluate(async () => {
      const audit = (
        window as unknown as {
          __unibenchAudit: {
            frame: () => Promise<void>;
            focusState: () => {
              ring: boolean;
              belowTopBar: boolean;
              opacity: number;
            } | null;
          };
        }
      ).__unibenchAudit;
      await audit.frame();
      const ring = audit.focusState();
      const el = document.activeElement!;
      const buttons = [
        ...document.querySelectorAll(".strata-report-list button"),
      ];
      const index = buttons.indexOf(el);
      const stop = {
        inside: Boolean(el.closest(".evidence-strata")),
        aside: Boolean(el.closest(".strata-inspector")),
        list: index >= 0,
        column: Boolean(el.closest(".strata-column, .strata-svg")),
        index,
        ring,
        check: null as null | Record<string, unknown>,
      };
      if (index < 0) return stop;
      // The focused report's column is outlined in amber and in view.
      const column =
        document.querySelectorAll<SVGGElement>(".strata-column")[index];
      const outline = column.querySelector(".strata-outline");
      const c = column.querySelector(".strata-voxels")!.getBoundingClientRect();
      const v = document
        .querySelector(".strata-canvas")!
        .getBoundingClientRect();
      const probe = document.createElement("span");
      probe.style.color = "var(--accent)";
      document.body.append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      stop.check = {
        focused: column.classList.contains("is-focused"),
        outlined: Boolean(outline),
        amber: outline ? getComputedStyle(outline).stroke === accent : false,
        width: outline ? getComputedStyle(outline).strokeWidth : "",
        inView: c.left >= v.left - 1 && c.right <= v.right + 1,
      };
      return stop;
    });
    const ring = audited ?? where.ring;
    if (!where.inside || where.aside) break;
    stops.push(where);
    if (where.list)
      expect(
        {
          ring: ring?.ring,
          belowTopBar: ring?.belowTopBar,
          opacity: ring?.opacity,
        },
        `report ${where.index + 1} focus ring`,
      ).toEqual({ ring: true, belowTopBar: true, opacity: 1 });
    if (where.check)
      expect(where.check, `report ${where.index + 1}`).toEqual({
        focused: true,
        outlined: true,
        amber: true,
        width: "2px",
        inView: true,
      });
  }
  expect(stops.filter((s) => s.list)).toHaveLength(ordered.length);
  expect(stops.filter((s) => s.column)).toHaveLength(0);
  expect(stops.filter((s) => s.list).map((s) => s.index)).toEqual(
    ordered.map((_, i) => i),
  );
  // The list is announced as a list of reports.
  await expect(
    page.getByRole("list", { name: "Source reports in publication order" }),
  ).toBeVisible();
  await expect(page.locator(".strata-report-list > li > button")).toHaveCount(
    ordered.length,
  );
  // The list names every report in full.
  await expect(
    page.locator(".strata-report-list button").nth(11),
  ).toHaveAccessibleName(
    "Report 12, DeepSeek V4.1 Flash official model card, 10 Sep 2026: 210 cells, 179 numeric, 31 without a number",
  );
  await expect(
    page.locator(".strata-report-list button").last(),
  ).toHaveAccessibleName(
    /^Report 18, Qwen3\.8-Max-0902, Undated: no score cells acquired$/,
  );
  // Every other stop of the section clears the sticky top bar too. The list
  // is long, so the stop after it (the inspector's Previous) and, going back,
  // the replay row are far from the reader's place when focus reaches them.
  const stopState = () =>
    page.evaluate(async () => {
      const audit = (
        window as unknown as {
          __unibenchAudit: {
            frame: () => Promise<void>;
            focusState: () => {
              name: string;
              ring: boolean;
              belowTopBar: boolean;
              rect: { bottom: number };
            } | null;
          };
        }
      ).__unibenchAudit;
      await audit.frame();
      const state = audit.focusState();
      return {
        inside: Boolean(document.activeElement?.closest(".evidence-strata")),
        list: Boolean(
          document.activeElement?.closest(".strata-report-list, .strata-hives"),
        ),
        name: state?.name ?? "",
        label: (() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return "";
          return (
            el.getAttribute("aria-label") ??
            el.closest("label")?.querySelector(".sr-only")?.textContent ??
            el.textContent ??
            ""
          ).trim();
        })(),
        ring: state?.ring ?? false,
        belowTopBar: state?.belowTopBar ?? false,
        inView: state ? state.rect.bottom <= innerHeight + 0.5 : false,
      };
    });
  // Forward from the list where the inspector stands beside it (1024) and
  // in the row under the spanning figure (1440); back from it at 1440, where
  // the scrubber comes straight before the list. On a phone the replay row
  // follows the hives. The first two stops
  // each way are the far ones; the rest follow them on screen.
  for (const [width, start, key, first] of [
    [1024, "last", "Tab", "Show all publications"],
    [1440, "last", "Tab", "Previous publication"],
    [1440, "first", "Shift+Tab", "Publication replay position"],
    [390, "last", "Tab", "Show all publications"],
  ] as const) {
    await page.setViewportSize({ width, height: 1000 });
    // Under the plot's floor the hives are the list.
    const list =
      width === 1440 ? ".strata-report-list button" : ".strata-hives button";
    await expect(page.locator(list)).toHaveCount(ordered.length);
    const report = page.locator(list)[start]();
    await report.evaluate((el: HTMLElement) => el.focus());
    // Read from the middle of the list, as a reader paging through it.
    await page.evaluate(() => scrollBy(0, 400));
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press(key);
      const state = await stopState();
      expect(state.inside && !state.list, `${width} ${key} ${i + 1}`).toBe(
        true,
      );
      if (i === 0) expect(state.label, `${width} ${key}`).toBe(first);
      expect(
        {
          ring: state.ring,
          belowTopBar: state.belowTopBar,
          inView: state.inView,
        },
        `${width} ${key} to ${state.label}`,
      ).toEqual({ ring: true, belowTopBar: true, inView: true });
    }
  }
});

test("labels and marks meet contrast in both themes", async ({ page }) => {
  await openStrata(page);
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    await resizeTo(page, 1440);
    // Colour does not depend on width: contrast at 1440, floors at both.
    const labels = await contrastOf(
      page,
      ".strata-date-label, .strata-count, .strata-undated-label, .strata-head-tick text, .strata-break",
      { part: "fill" },
    );
    expect(labels.items.length).toBeGreaterThan(ordered.length * 2);
    expect(labels.min, `${theme} labels`).toBeGreaterThanOrEqual(4.5);
    const words = await contrastOf(
      page,
      ".strata-head-words, .strata-tally, .strata-legend li > span, .strata-legend b, .strata-report-name, .strata-report-name small, .strata-report-cells, .strata-report-n, .strata-replay-state, .strata-split, .strata-date",
    );
    expect(words.min, `${theme} words`).toBeGreaterThanOrEqual(4.5);
    // Every numeric face shares one ink per side: the tallest report's
    // column holds all three sides many times over.
    const faces = await contrastOf(
      page,
      '.strata-column[data-cells="369"] .strata-voxel[data-state="numeric"] path, .strata-legend .strata-glyph[data-state="numeric"] path',
      { part: "fill" },
    );
    expect(faces.items.length).toBe(308 * 3 + 3);
    expect(faces.min, `${theme} faces`).toBeGreaterThanOrEqual(3);
    const outlines = await contrastOf(
      page,
      '.strata-voxel:not([data-state="numeric"]) path',
      { part: "stroke" },
    );
    expect(outlines.items.length).toBe(358 * 3 + 2);
    expect(outlines.min, `${theme} missing outlines`).toBeGreaterThanOrEqual(3);
    const lines = await contrastOf(
      page,
      ".strata-baseline, .strata-slot-tick, .strata-head-tick line",
      { part: "stroke" },
    );
    expect(lines.min, `${theme} lines`).toBeGreaterThanOrEqual(3);
    expect(
      (await contrastOf(page, ".strata-head-line", { part: "fill" })).min,
    ).toBeGreaterThanOrEqual(3);
    expect(
      (await contrastOf(page, ".strata-publisher", { part: "border" })).min,
    ).toBeGreaterThanOrEqual(3);
    // The scrubber's unreached track is the same informative hairline.
    const track = await page
      .locator(".strata-scrubber input")
      .evaluate((el) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--line-mark)";
        el.parentElement!.append(probe);
        const mark = getComputedStyle(probe).color;
        probe.remove();
        return { image: getComputedStyle(el).backgroundImage, mark };
      });
    expect(track.image).toContain(track.mark);
    for (const width of [1440, 390]) {
      await resizeTo(page, width);
      expect(await textFloor(page, ".evidence-strata"), `${width}`).toEqual([]);
      expect(await targets(page, ".evidence-strata"), `${width}`).toEqual([]);
    }
  }
});

test("undated reports share one label after a break", async ({ page }) => {
  expect(undated).toHaveLength(6);
  await openStrata(page);
  // Hives come in the same order, the undated ones last, and each says so.
  for (const width of [390, 768, 1024]) {
    await resizeTo(page, width);
    const names = await page
      .locator(".strata-hives button")
      .evaluateAll((els) => els.map((el) => el.textContent ?? ""));
    expect(names).toHaveLength(ordered.length);
    names.forEach((name, i) =>
      expect(/undated/i.test(name), name).toBe(i >= datedCount),
    );
    expect(await overlaps(page, ".strata-hives")).toEqual([]);
  }
  for (const width of [1440, 1920]) {
    await resizeTo(page, width);
    const svg = page.locator(".strata-svg");
    const texts = await svg.locator("text").allTextContents();
    expect(texts.filter((t) => /undated/i.test(t))).toEqual([
      "Undated · 6 reports",
    ]);
    // Dated columns carry their own day and month; undated columns none.
    await expect(page.locator(".strata-date-label")).toHaveCount(datedCount);
    expect(
      await page
        .locator(".strata-date-label")
        .evaluateAll((els) => els.map((el) => el.children.length)),
    ).toEqual(Array(datedCount).fill(2));
    const layout = await page.evaluate(() => {
      const x = (el: Element) => {
        const r = el.getBoundingClientRect();
        return (r.left + r.right) / 2;
      };
      const ticks = [...document.querySelectorAll(".strata-slot-tick")].map(x);
      return {
        ticks,
        breakX: x(document.querySelector(".strata-break")!),
        breakText: document.querySelector(".strata-break")!.textContent,
        label: x(document.querySelector(".strata-undated-label")!),
        dotted: getComputedStyle(
          document.querySelector(".strata-baseline.is-undated")!,
        ).strokeDasharray,
      };
    });
    const spacing = layout.ticks[1] - layout.ticks[0];
    const gap = layout.ticks[datedCount] - layout.ticks[datedCount - 1];
    expect(layout.breakText).toBe("≈");
    expect(gap - spacing).toBeGreaterThanOrEqual(23.5);
    expect(layout.breakX).toBeGreaterThan(layout.ticks[datedCount - 1]);
    expect(layout.breakX).toBeLessThan(layout.ticks[datedCount]);
    expect(layout.label).toBeGreaterThan(layout.ticks[datedCount]);
    expect(layout.label).toBeLessThan(layout.ticks.at(-1)!);
    expect(layout.dotted).not.toBe("none");
    // The floor stops at the break too, on both sides of the ≈.
    const floors = await page.evaluate(() =>
      [...document.querySelectorAll(".strata-floor")].map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right };
      }),
    );
    expect(floors).toHaveLength(2);
    expect(floors[0].right).toBeLessThan(layout.breakX - 6);
    expect(floors[1].left).toBeGreaterThan(layout.breakX + 6);
    // No label covers another label or a column (I-8).
    expect(
      await overlaps(page, ".strata-svg", {
        marks: ".strata-voxels, .strata-outline",
        texts: "text",
      }),
    ).toEqual([]);
    // The whole section too; the chart's own texts and marks are checked just
    // above.
    expect(
      await overlaps(page, ".evidence-strata", { ground: ".strata-canvas" }),
    ).toEqual([]);
  }
  // The inspector says "Undated" too, and nothing prints an ISO date.
  await pickReport(page, undated[0].id);
  await expect(page.locator(".strata-date")).toHaveText("Undated");
  const iso = await page.evaluate(() => {
    const root = document.querySelector(".evidence-strata")!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      if (
        /\b20\d\d-\d\d-\d\d\b/.test(n.textContent ?? "") &&
        !n.parentElement?.closest("[data-verbatim], title")
      )
        found.push(n.textContent!.trim());
    return found;
  });
  expect(iso).toEqual([]);
});

test("replay moves only the chart, and reduced motion disables it", async ({
  page,
}, testInfo) => {
  // A timed replay, a pause, an out-of-view wait, Reduce motion mid-replay
  // and both reduced-motion paths: more steps than the other tests, not a
  // slower page.
  testInfo.setTimeout(Math.max(testInfo.timeout, 90_000));
  const section = await openStrata(page, { reduced: false });
  // Let the block's own arrival finish first.
  await page.waitForTimeout(1600);
  const replay = section.getByRole("button", {
    name: "Replay publications",
    exact: true,
  });
  // Each step's own time, taken when its column turns revealed (a mutation
  // record, not a sampled frame, so frame jitter does not blur it).
  await page.evaluate(() => {
    const w = window as unknown as { __strataSteps: number[] };
    w.__strataSteps = [];
    let count = document.querySelectorAll(".strata-column.is-revealed").length;
    new MutationObserver(() => {
      const next = document.querySelectorAll(
        ".strata-column.is-revealed",
      ).length;
      if (next === count + 1) w.__strataSteps.push(performance.now());
      count = next;
    }).observe(document.querySelector(".strata-svg")!, {
      attributes: true,
      attributeFilter: ["class"],
      subtree: true,
    });
  });
  const frames = await sampleFrames(
    page,
    () => {
      const svg = document.querySelector(".strata-svg")!;
      const root = document.querySelector(".evidence-strata")!;
      const moving = new Set<Element>();
      for (const a of document.getAnimations()) {
        const target = (a.effect as KeyframeEffect | null)?.target;
        if (
          target &&
          a.playState === "running" &&
          root.contains(target) &&
          !svg.contains(target)
        )
          moving.add(target);
      }
      const buttons = [
        ...document.querySelectorAll(".strata-report-list button"),
      ];
      return {
        outside: moving.size,
        through: document.querySelectorAll(".strata-column.is-revealed").length,
        motion: root.getAttribute("data-motion"),
        pressed: buttons.filter(
          (b) => b.getAttribute("aria-pressed") === "true",
        ).length,
        selected: buttons.findIndex(
          (b) => b.getAttribute("aria-pressed") === "true",
        ),
      };
    },
    {
      every: 16,
      for: 3000,
      trigger: () => {
        (window as unknown as { __strataStart: number }).__strataStart =
          performance.now();
        (
          document.querySelector(
            'button[aria-label="Replay publications"]',
          ) as HTMLButtonElement
        ).click();
      },
    },
  );
  // A loaded machine paints few frames; the steps are timed separately below.
  expect(frames.length).toBeGreaterThanOrEqual(5);
  // From the full view a replay starts with report 1 shown and selected, not
  // an empty chart under the old selection.
  expect(frames[0].value).toMatchObject({ through: 1, selected: 0 });
  expect(Math.max(...frames.map((f) => f.value.outside))).toBeLessThanOrEqual(
    1,
  );
  expect(frames.every((f) => f.value.pressed === 1)).toBe(true);
  expect(frames.some((f) => f.value.motion === "playing")).toBe(true);
  // One report per 700ms: the revealed count steps by one at that pace.
  for (let i = 1; i < frames.length; i++)
    if (frames[i].value.through > frames[i - 1].value.through)
      expect(frames[i].value.through - frames[i - 1].value.through).toBe(1);
  const steps = await page.evaluate(
    () => (window as unknown as { __strataSteps: number[] }).__strataSteps,
  );
  expect(steps.length).toBeGreaterThanOrEqual(2);
  // The replay is a clock: step k never comes before k × 700ms after the
  // press. A busy machine may delay one step, after which the next on-time
  // step follows sooner, so single gaps are not the measure; the mean is.
  const started = await page.evaluate(
    () => (window as unknown as { __strataStart: number }).__strataStart,
  );
  steps.forEach((t, k) =>
    expect(t - started, `step ${k + 2}`).toBeGreaterThanOrEqual(
      (k + 1) * 700 - 5,
    ),
  );
  const mean = (steps.at(-1)! - steps[0]) / (steps.length - 1);
  expect(mean).toBeLessThanOrEqual(1100);
  // Pausing leaves the selected record as it is: no fade restarts on it.
  const paused = await sampleFrames(
    page,
    () => {
      const h3 = document.querySelector(".strata-inspector h3")!;
      return {
        opacity: Number(getComputedStyle(h3).opacity),
        fading: document
          .getAnimations()
          .filter(
            (a) =>
              (a as CSSAnimation).animationName === "strata-swap-in" &&
              a.playState === "running",
          ).length,
        motion: document
          .querySelector(".evidence-strata")!
          .getAttribute("data-motion"),
      };
    },
    {
      every: 16,
      for: 400,
      trigger: () =>
        (
          document.querySelector(
            'button[aria-label="Pause publication replay"]',
          ) as HTMLButtonElement
        ).click(),
    },
  );
  expect(paused.at(-1)!.value.motion).toBe("paused");
  expect(Math.min(...paused.map((f) => f.value.opacity))).toBe(1);
  expect(Math.max(...paused.map((f) => f.value.fading))).toBe(0);
  await expect(replay).toBeEnabled();

  // Out of view, a replay waits and says so: the button still offers Pause,
  // so the words name the wait rather than "Publication order". After Show
  // all has landed, Replay (which then starts from the first report) and
  // leaving the chart happen in one task, so no step can land, or end the
  // replay, before the check; each check reads everything in one round trip.
  const replayState = () =>
    section.evaluate((root) => ({
      words: root.querySelector("#strata-replay-state")!.textContent,
      motion: root.getAttribute("data-motion"),
      pause: Boolean(
        root.querySelector('button[aria-label="Pause publication replay"]'),
      ),
      revealed: root.querySelectorAll(".strata-column.is-revealed").length,
      inView: root.getBoundingClientRect().top < innerHeight,
    }));
  await section.evaluate(async (root) => {
    const button = (name: string) =>
      root.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
    button("Show all publications").click();
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    button("Replay publications").click();
    scrollTo(0, 0);
  });
  await expect
    .poll(async () => {
      const { words, motion, pause, inView } = await replayState();
      return { words, motion, pause, inView };
    })
    .toEqual({
      words: "Replay waits while the chart is out of view",
      motion: "paused",
      pause: true,
      inView: false,
    });
  // Waiting, it does not step: a tick and more later the same reports are
  // shown.
  const waiting = (await replayState()).revealed;
  expect(waiting).toBeLessThanOrEqual(2);
  await page.waitForTimeout(1000);
  expect((await replayState()).revealed).toBe(waiting);
  await section.evaluate((root) => root.scrollIntoView());
  await expect
    .poll(async () => {
      const { words, motion, pause } = await replayState();
      return { words, motion, pause };
    })
    .toEqual({
      words: "Replaying one report at a time",
      motion: "playing",
      pause: true,
    });
  // Paused in the same task as the check, so the replay cannot have ended
  // (and the click restarted it) in between.
  expect(
    await section.evaluate((root) => {
      const button = root.querySelector<HTMLButtonElement>(
        'button[aria-label="Pause publication replay"]',
      );
      button?.click();
      return Boolean(button);
    }),
  ).toBe(true);
  await expect(page.locator("#strata-replay-state")).toHaveText(
    "Publication order",
  );

  // Reduce motion switched on mid-replay stops it and shows every report.
  await replay.click();
  await expect(section).toHaveAttribute("data-motion", "playing");
  await page.evaluate(() => {
    const root = document.documentElement;
    root.dataset.motion = "reduced";
    root.classList.add("motion-reduced");
    window.dispatchEvent(new Event("unibench:motion"));
  });
  await expect(section).toHaveAttribute("data-motion", "paused");
  await expect(section.locator(".strata-column.is-revealed")).toHaveCount(
    ordered.length,
  );
  await expect(replay).toBeDisabled();
  await page.evaluate(() => {
    const root = document.documentElement;
    delete root.dataset.motion;
    root.classList.remove("motion-reduced");
    window.dispatchEvent(new Event("unibench:motion"));
  });
  await expect(replay).toBeEnabled();

  // Reduced motion, by the system setting and by the switch: Replay is off,
  // the steppers stay, and every step lands without movement.
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await expect(replay).toBeDisabled();
      await expect(section).toHaveAttribute("data-motion", "paused");
      await expect(page.locator("#strata-replay-state")).toContainText(
        "Replay is off while Reduce motion is on",
      );
      await section
        .getByRole("button", { name: "Show all publications", exact: true })
        .click();
      await expect(section.locator(".strata-column.is-revealed")).toHaveCount(
        ordered.length,
      );
      await checkpoint("show all");
      await section.locator(".strata-report-list button").first().click();
      await section
        .getByRole("button", { name: "Next publication", exact: true })
        .click();
      await expect(page.locator(".strata-publication-index")).toHaveText(
        `02 / ${ordered.length}`,
      );
      await checkpoint("next");
      await section
        .getByRole("button", { name: /Expand layers|Stack layers/ })
        .click();
      await checkpoint("expand");
      await page.locator(".strata-scrubber input").focus();
      await page.keyboard.press("Home");
      await expect(section.locator(".strata-column.is-revealed")).toHaveCount(
        0,
      );
      await checkpoint("scrub");
      await page.keyboard.press("End");
    },
    {
      probes: [
        { selector: ".strata-publication-index" },
        { selector: ".evidence-strata", kind: "attr", attr: "data-motion" },
      ],
    },
  );
});
