import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  amberScan,
  contrastOf,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
  toSrgb,
} from "./helpers/audit";

// The catalog map (Constellation and Honeycomb), its distribution rows, the
// catalog table beside the inspector and the explore snapshot line. The map
// fits its frame, prints its count as a numeral through the frame's top
// rule, names the selection on a plate over the frame's bottom seam, draws
// every record at full contrast in one domain palette, keeps each record in
// one place, and draws a selection's other capabilities only when the
// reader makes the selection.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

type Theme = "dark" | "light";
type Mode = "network" | "treemap";

const MAP = "#benchmark-universe";
const FRAME = "#benchmark-universe .map-figure .ontology-map";
const SVG = "#benchmark-universe .map-svg";
/** Aria-hidden ground: halos, edges, rings, leaving ghosts, the measuring text. */
const GROUND =
  ".map-halos, .relationship-edges, .map-rings, .map-ghosts, .map-measure";
const OVERLAP = {
  // A group's cells interlock with its neighbours', so its box says little:
  // `wordsOnOtherCells` reads the cells themselves.
  marks: ".map-node .map-dot",
  texts: [
    ".cluster-label",
    ".treemap-group",
    ".map-kicker",
    ".map-selection",
    ".map-caption > p",
    ".map-notes > p",
    ".zero-primary-title",
    ".zero-primary-list > li",
    ".treemap-index-title",
    ".treemap-index li",
  ].join(", "),
  // The labels' 4-unit paint-order stroke is a 2px halo on screen.
  halo: 2,
  // One control or one claim each: a label and its count, a tile and its
  // words, the numeral and its words, the plate's name and its line.
  sameControl: ".cluster-label, .treemap-group, .map-kicker, .map-selection",
  ground: GROUND,
};

/** Words of the honeycomb map that stand on a cell which is not their own. */
const wordsOnOtherCells = (page: Page) =>
  page.evaluate((texts) => {
    const svg = document.querySelector<SVGSVGElement>(".map-svg")!;
    const toUser = svg.getScreenCTM()!.inverse();
    const hives = [
      ...document.querySelectorAll<SVGGeometryElement>(".treemap-hit"),
    ];
    const problems: string[] = [];
    for (const box of document.querySelectorAll(
      texts
        .split(", ")
        .map((s) => `.map-figure ${s}`)
        .join(", "),
    )) {
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walk.currentNode);
        const own = walk.currentNode.parentElement!.closest(".treemap-group");
        for (const r of range.getClientRects()) {
          if (!r.width) continue;
          // The letters themselves, without the room above and below them.
          const hit = hives.find((hive) => {
            if (own?.contains(hive)) return false;
            for (let i = 0; i <= 20; i++)
              for (const y of [0.2, 0.35, 0.5, 0.65, 0.8])
                if (
                  hive.isPointInFill(
                    new DOMPoint(
                      r.left + (r.width * i) / 20,
                      r.top + r.height * y,
                    ).matrixTransform(toUser),
                  )
                )
                  return true;
            return false;
          });
          if (hit)
            problems.push(
              `"${walk.currentNode.textContent}" × ${hit.parentElement!.getAttribute("aria-label")}`,
            );
        }
      }
    }
    return problems;
  }, OVERLAP.texts);

/** Opens the explore view on a map mode, in a theme, at a width. */
async function openMap(
  page: Page,
  {
    mode = "network",
    query = "",
    theme = "dark",
    width = 1440,
    height = 1000,
  }: {
    mode?: Mode;
    query?: string;
    theme?: Theme;
    width?: number;
    height?: number;
  } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem("unibench-theme-v2", theme);
    } catch {
      /* The attribute below still applies. */
    }
  }, theme);
  await page.goto(`/?view=explore&map=${mode}${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator(SVG)).toBeVisible();
  if (mode === "network")
    await expect(page.locator(".map-node").first()).toBeAttached();
  else await expect(page.locator(".treemap-group").first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return errors;
}

/** Two frames and a short wait: the ResizeObserver and a re-measure land. */
async function settle(page: Page, ms = 120) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.waitForTimeout(ms);
}

async function resize(page: Page, width: number, height = 1000) {
  await page.setViewportSize({ width, height });
  await settle(page, 200);
}

async function chooseMode(page: Page, mode: Mode) {
  await page
    .locator(MAP)
    .getByRole("button", {
      name: mode === "network" ? "Constellation" : "Honeycomb",
      exact: true,
    })
    .click();
  await expect(page.locator(`${MAP} .map-figure`)).toHaveAttribute(
    "data-mode",
    mode,
  );
  await settle(page, 320);
}

/** A tap inside the map opens the inspector's sheet below 1,251px: close it. */
async function closeSheet(page: Page) {
  const sheet = page.locator("dialog[open]");
  if (await sheet.count()) {
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  }
}

/** Selects a record by its dot, closing a sheet the tap may open. */
async function selectDot(page: Page, id: string) {
  await page.locator(`.map-node[data-id="${id}"]`).click({ force: true });
  await expect(page.locator(`.map-selection[data-id="${id}"]`)).toBeVisible();
  await closeSheet(page);
  await settle(page, 300);
}

/** The catalog module the page itself runs, asked in the page. */
const CATALOG = "/src/lib/catalog.ts";

test("the constellation fits its frame from 768px to 1920px, and stands upright on a phone", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const theme of ["dark"] as const) {
    const errors = await openMap(page, { theme, width: 768 });
    for (const width of [768, 1024, 1280, 1366, 1440, 1536, 1920]) {
      await resize(page, width);
      const fit = await page.evaluate(
        ([frameSelector]) => {
          const frame = document.querySelector(frameSelector)!;
          const box = frame.getBoundingClientRect();
          const outside = [
            ...document.querySelectorAll(".cluster-label text"),
          ].filter((text) => {
            const r = text.getBoundingClientRect();
            return (
              r.left < box.left - 0.5 ||
              r.right > box.right + 0.5 ||
              r.top < box.top - 0.5 ||
              r.bottom > box.bottom + 0.5
            );
          }).length;
          return {
            over: frame.scrollWidth - frame.clientWidth,
            labels: document.querySelectorAll(".cluster-label text").length,
            outside,
            page: document.documentElement.scrollWidth - innerWidth,
          };
        },
        [FRAME] as const,
      );
      expect(fit.over, `${theme} ${width}: frame scrolls`).toBeLessThanOrEqual(
        1,
      );
      expect(fit.labels, `${theme} ${width}: labels`).toBe(13);
      expect(fit.outside, `${theme} ${width}: labels cut`).toBe(0);
      expect(fit.page, `${theme} ${width}: page scrolls`).toBeLessThanOrEqual(
        1,
      );
    }
    expect(errors).toEqual([]);
  }

  // A wide frame gives the plot its width while the figure, from the
  // numeral to the plate's line, still fits one screen under the top bar.
  for (const height of [1080, 1000]) {
    await resize(page, 1920, height);
    const wide = await page.evaluate((frameSelector) => {
      const frame = document.querySelector(frameSelector)!;
      const top = document
        .querySelector(".map-kicker")!
        .getBoundingClientRect().top;
      const bottom = document
        .querySelector(".map-selection-meta")!
        .getBoundingClientRect().bottom;
      return {
        plot: document.querySelector(".map-svg")!.getBoundingClientRect().width,
        frame: frame.clientWidth,
        figure: bottom - top,
        room:
          innerHeight -
          parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue(
              "--topbar-h",
            ),
          ),
      };
    }, FRAME);
    expect(
      wide.plot,
      `1920x${height}: plot wider than 1,080px`,
    ).toBeGreaterThan(1200);
    expect(wide.plot).toBeLessThanOrEqual(wide.frame + 0.5);
    expect(
      wide.figure,
      `1920x${height}: figure fits one screen`,
    ).toBeLessThanOrEqual(wide.room);
    if (height === 1080)
      expect(wide.plot, "1920x1080: nearly the frame's width").toBeGreaterThan(
        wide.frame * 0.98,
      );
  }

  // A phone gets the same map standing up, whole: nothing scrolls sideways.
  for (const width of [320, 375, 390]) {
    await resize(page, width, 844);
    await expect(page.locator(`${MAP} .ontology-map`)).toHaveAttribute(
      "data-tall",
      "true",
    );
    const sizes = await page.locator(FRAME).evaluate((el) => {
      const plot = el.querySelector(".map-svg")!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return {
        over: el.scrollWidth - el.clientWidth,
        page: document.documentElement.scrollWidth - innerWidth,
        tall: plot.height / plot.width,
        cut: [...el.querySelectorAll(".cluster-label text")].filter((text) => {
          const r = text.getBoundingClientRect();
          return r.left < box.left - 0.5 || r.right > box.right + 0.5;
        }).length,
        labels: el.querySelectorAll(".cluster-label text").length,
      };
    });
    expect(sizes.over).toBeLessThanOrEqual(1);
    expect(sizes.page).toBeLessThanOrEqual(1);
    expect(sizes.tall).toBeGreaterThan(1.5);
    expect(sizes.labels).toBe(13);
    expect(sizes.cut).toBe(0);
    // The three views share one row, inside their control.
    const row = await page
      .locator(`${MAP} .segmented-control`)
      .evaluate((control) => {
        const box = control.getBoundingClientRect();
        const buttons = [...control.querySelectorAll("button")].map((b) =>
          b.getBoundingClientRect(),
        );
        return {
          tops: new Set(buttons.map((b) => Math.round(b.top))).size,
          inside: buttons.every(
            (b) => b.left >= box.left - 0.5 && b.right <= box.right + 0.5,
          ),
          fits: [...control.querySelectorAll("button")].every(
            (b) => b.scrollWidth <= b.clientWidth + 0.5,
          ),
        };
      });
    expect(row, `${width}: one row of views`).toEqual({
      tops: 1,
      inside: true,
      fits: true,
    });
  }

  // A phone opens the scroller on the selected record, so the plate under
  // the frame and the dot it names are seen together.
  for (const width of [320, 390]) {
    await openMap(page, { width, height: 844 });
    const seen = await page.locator(FRAME).evaluate((el) => {
      const frame = el.getBoundingClientRect();
      const dot = el
        .querySelector(".map-node.is-selected .map-dot")!
        .getBoundingClientRect();
      return {
        scrolled: el.scrollLeft,
        inside: dot.left >= frame.left + 24 && dot.right <= frame.right - 24,
      };
    });
    expect(seen.inside, `${width}: selected dot in view`).toBe(true);
    await expect(page.locator(".map-selection-name")).toHaveText(
      "Terminal-Bench 4.0",
    );
  }

  // With the selected record outside the view, a filter whose records all
  // sit right of the scroller's start brings them into view rather than
  // leaving the visible part of the plot empty.
  await openMap(page, {
    width: 390,
    height: 844,
    query: "&domain=safety&selected=B0458",
  });
  await expect(page.locator(".map-selection-meta")).toContainText(
    "not in this view",
  );
  const shown = await page.locator(FRAME).evaluate((el) => {
    const frame = el.getBoundingClientRect();
    return [...el.querySelectorAll(".map-node .map-dot")].filter((dot) => {
      const r = dot.getBoundingClientRect();
      return r.left >= frame.left + 24 && r.right <= frame.right - 24;
    }).length;
  });
  expect(shown, "390 &domain=safety: dots in the visible part").toBeGreaterThan(
    0,
  );
});

test("every map label and count stays at least 12px at every fitted width", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await openMap(page, { width: 640 });
  const plots: string[] = [];
  let fitted600 = false;
  for (const mode of ["network", "treemap"] as const) {
    if (mode === "treemap") await chooseMode(page, "treemap");
    const widths = [375, 390];
    for (let width = 640; width <= 1280; width += 64) widths.push(width);
    for (const width of widths) {
      await resize(page, width, width < 500 ? 844 : 1000);
      const plot = await page
        .locator(SVG)
        .evaluate((svg) => svg.getBoundingClientRect().width);
      const k = await page
        .locator(SVG)
        .evaluate((svg) =>
          (svg as SVGElement).style.getPropertyValue("--map-k"),
        );
      plots.push(`${mode} ${width}px: plot ${plot.toFixed(0)}px, k ${k}`);
      if (plot >= 600 && plot <= 700) fitted600 = true;
      await expect
        .poll(() => textFloor(page, SVG), {
          message: `${mode} at ${width}px (plot ${plot.toFixed(0)}px)`,
        })
        .toEqual([]);
      // Every text class is actually drawn at 12.5px or more.
      const smallest = await page.evaluate(
        ([svgSelector]) => {
          const sizes = [
            ...document.querySelectorAll<SVGTextElement>(
              `${svgSelector} text:not(.map-measure)`,
            ),
          ]
            .filter((t) => (t.textContent ?? "").trim())
            .map((t) => {
              const m = t.getScreenCTM()!;
              return (
                parseFloat(getComputedStyle(t).fontSize) *
                Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))
              );
            });
          return Math.min(...sizes);
        },
        [SVG] as const,
      );
      expect(smallest, `${mode} ${width}px`).toBeGreaterThanOrEqual(12.4);
      if (width < 500)
        await expect(page.locator(`${MAP} .ontology-map`)).toHaveAttribute(
          "data-tall",
          "true",
        );
    }
  }
  console.log(plots.join("\n"));
  expect(fitted600, "one run draws the plot between 600 and 700px").toBe(true);
});

test("labels, kicker, plate and caption never cover each other or a dot", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const check = async (label: string) => {
    const pairs = await overlaps(page, `${MAP} .map-figure`, OVERLAP);
    expect(
      pairs.map(
        (p) =>
          `${p.a.path} "${p.a.text ?? ""}" × ${p.b.path} "${p.b.text ?? ""}"`,
      ),
      label,
    ).toEqual([]);
    expect(await wordsOnOtherCells(page), label).toEqual([]);
  };
  for (const width of [390, 768, 1024, 1440]) {
    await openMap(page, { width, height: width < 500 ? 844 : 1000 });
    for (const selection of ["B0125", "B0127"]) {
      if (selection === "B0127") {
        await chooseMode(page, "network");
        await selectDot(page, "B0127");
        await expect(page.locator(".relationship-edge")).toHaveCount(2);
      }
      for (const mode of ["network", "treemap"] as const) {
        if (mode === "treemap") await chooseMode(page, "treemap");
        const where = `${width}px ${mode} ${selection}`;
        if (width < 500) {
          // Each region of the scroller in turn, and the plate and caption.
          for (const at of [0, 0.5, 1]) {
            await page.locator(FRAME).evaluate((el, at) => {
              el.scrollLeft = (el.scrollWidth - el.clientWidth) * at;
            }, at);
            await page.locator(FRAME).scrollIntoViewIfNeeded();
            await settle(page, 60);
            await check(`${where} scrolled ${at}`);
          }
        } else await check(where);
      }
    }
  }

  // Where the type factor is largest (a 600-640px plot, k about 1.23-1.29)
  // each label's box (its text, rule, ring and hit pad) is at its biggest:
  // no part of it may lie over a dot, its own cluster's or another's, so a
  // pointer on any dot reaches that dot. Nor may a label's ring (1.5px on
  // hover, 2px on focus) meet the 2px selection or focus ring any record
  // can wear (r = 8 units): two state marks never cross, whichever record
  // is selected. Checked with no selection and with B0256 selected, which
  // rings its other capabilities' labels (Mathematics among them), and at
  // 1440 (k = 1) for the rings.
  for (const width of [704, 1120, 1440]) {
    for (const query of width === 1440 ? [""] : ["", "&selected=B0256"]) {
      await openMap(page, { width, query });
      const k = await page
        .locator(SVG)
        .evaluate((svg) =>
          parseFloat(getComputedStyle(svg).getPropertyValue("--map-k")),
        );
      if (width < 1440)
        expect(k, `${width}px: type factor`).toBeGreaterThan(1.2);
      await page.locator(SVG).scrollIntoViewIfNeeded();
      await settle(page, 60);
      const covered = await page.evaluate(() => {
        const problems: string[] = [];
        // Screen pixels per user unit.
        const scale = document
          .querySelector<SVGSVGElement>(".map-svg")!
          .getScreenCTM()!.a;
        const boxes = [...document.querySelectorAll(".cluster-label")].map(
          (g) => ({
            id: g.getAttribute("data-domain"),
            box: g.querySelector(".map-label-hit")!.getBoundingClientRect(),
          }),
        );
        for (const node of document.querySelectorAll<SVGGElement>(
          ".map-node",
        )) {
          const dot = node.querySelector(".map-dot")!.getBoundingClientRect();
          const cx = (dot.left + dot.right) / 2;
          const cy = (dot.top + dot.bottom) / 2;
          const r = dot.width / 2 + 1;
          for (const { id, box } of boxes) {
            const dx = Math.max(box.left - cx, 0, cx - box.right);
            const dy = Math.max(box.top - cy, 0, cy - box.bottom);
            const d = Math.hypot(dx, dy);
            if (d < r)
              problems.push(`${node.dataset.id} under the ${id} label's box`);
            // The record's ring reaches 8 units and half its stroke; the
            // label's ring half its stroke outside the box. Half a pixel
            // of the pixel between them is allowed for rounding.
            const gap = d - 8 * scale - 1 - 1;
            if (gap < 0.5)
              problems.push(
                `${node.dataset.id}'s ring meets the ${id} label's ring (${gap.toFixed(2)}px)`,
              );
          }
          if (cy > 70 && cy < innerHeight - 4) {
            const top = document.elementFromPoint(cx, cy);
            const owner = top?.closest(".map-node, .cluster-label");
            if (owner !== node)
              problems.push(
                `${node.dataset.id}: a pointer at its centre reaches ${owner?.getAttribute("data-domain") ?? owner?.getAttribute("data-id") ?? top?.tagName}`,
              );
          }
        }
        return problems;
      });
      expect(covered, `${width}px${query}`).toEqual([]);
    }
  }

  // The drawn marks themselves: B0512 sits in Coding's bottom row. With it
  // selected, pointing at the Coding label (or focusing it from the
  // keyboard) draws that label's ring clear of the record's amber ring.
  for (const width of [1120, 1440]) {
    await openMap(page, { width, query: "&selected=B0512" });
    const label = page.locator('.cluster-label[data-domain="coding"]');
    await label.scrollIntoViewIfNeeded();
    const ringGap = (ring: string) =>
      page.evaluate((ring) => {
        const circle = document
          .querySelector(".map-selected-ring")!
          .getBoundingClientRect();
        const rect = document
          .querySelector(`.cluster-label[data-domain="coding"] > ${ring}`)!
          .getBoundingClientRect();
        const cx = (circle.left + circle.right) / 2;
        const cy = (circle.top + circle.bottom) / 2;
        const dx = Math.max(rect.left - cx, 0, cx - rect.right);
        const dy = Math.max(rect.top - cy, 0, cy - rect.bottom);
        // Both strokes are 2px or less, centred on their outlines.
        return Math.hypot(dx, dy) - circle.width / 2 - 1 - 1;
      }, ring);
    await label.hover();
    await expect(
      label.locator(".map-label-ring"),
      `${width}px: hover ring`,
    ).toBeVisible();
    expect(
      await ringGap(".map-label-ring"),
      `${width}px hover`,
    ).toBeGreaterThan(0.5);
    await label.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(label).toBeFocused();
    await expect(label.locator(".focus-ring")).toBeVisible();
    expect(await ringGap(".focus-ring"), `${width}px focus`).toBeGreaterThan(
      0.5,
    );
  }

  // A selection's dashed edges land on their labels, 3 units off the box
  // (level with its middle at either end, at its foot from below, or at its
  // top), and never run through a label's text or ring on the way: a dashed
  // line through a word reads as a strike-through. At k = 1 no edge crosses
  // the dots of the capability it points to either, which would read as
  // pointing at one of its records. Every tenth (at 704px every twentieth)
  // record with another capability, plus the ones whose way is crowded.
  // (Each selection re-renders the inspector, so the whole catalog is swept
  // by a probe, not here.)
  for (const [width, stride] of [
    [1440, 10],
    [704, 20],
  ]) {
    await openMap(page, { width });
    const sweep = await page.evaluate(
      async ({ path, stride }) => {
        const { benchmarks } = await import(path);
        type B = {
          id: string;
          classification: { primaryDomain: string; domains: string[] };
        };
        const others = (b: B) =>
          b.classification.domains.filter(
            (d) => d !== b.classification.primaryDomain && d !== "unresolved",
          );
        const ids = (benchmarks as B[])
          .filter((b) => others(b).length > 0)
          .filter(
            (b, i) =>
              i % stride === 0 ||
              ["B0127", "B0256", "B0458", "B0499", "B0512"].includes(b.id),
          )
          .map((b) => b.id);
        const frame = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
        const translate = (g: Element) =>
          (
            /translate\(([-\d.]+)[ ,]([-\d.]+)\)/.exec(
              g.getAttribute("transform")!,
            ) ?? []
          )
            .slice(1)
            .map(Number);
        // Each dot's centre and capability (its group's label), user units.
        const dots = [
          ...document.querySelectorAll<SVGGElement>(".map-dots"),
        ].flatMap((group) =>
          [...group.querySelectorAll<SVGCircleElement>(".map-dot")].map(
            (c) => ({
              group,
              x: c.cx.baseVal.value,
              y: c.cy.baseVal.value,
            }),
          ),
        );
        const groupOf = new Map<SVGGElement, string>();
        for (const b of benchmarks as B[]) {
          const node = document.querySelector(`.map-node[data-id="${b.id}"]`);
          const group = node?.parentElement as SVGGElement | null;
          if (group && !groupOf.has(group))
            groupOf.set(group, b.classification.primaryDomain);
        }
        const problems: string[] = [];
        const crowded: string[] = [];
        let edges = 0;
        for (const id of ids) {
          document
            .querySelector(`.map-node[data-id="${id}"]`)!
            .dispatchEvent(new MouseEvent("click", { bubbles: true }));
          await frame();
          const want = others((benchmarks as B[]).find((b) => b.id === id)!);
          const paths = [
            ...document.querySelectorAll<SVGPathElement>(".relationship-edge"),
          ];
          if (paths.length !== want.length)
            problems.push(`${id}: ${paths.length} of ${want.length} edges`);
          const labels = [...document.querySelectorAll(".cluster-label")].map(
            (g) => {
              const [tx, ty] = translate(g);
              const b = g
                .querySelector<SVGGraphicsElement>(".map-label-hit")!
                .getBBox();
              // The ring's box holds the text, its halo and its rule.
              return {
                id: g.getAttribute("data-domain"),
                ring: {
                  x0: tx + b.x,
                  y0: ty + b.y,
                  x1: tx + b.x + b.width,
                  y1: ty + b.y + b.height,
                },
              };
            },
          );
          for (const edge of paths) {
            edges += 1;
            const to = edge.getAttribute("data-domain");
            const length = edge.getTotalLength();
            const end = edge.getPointAtLength(length);
            const { ring } = labels.find((l) => l.id === to)!;
            const centre = (ring.x0 + ring.x1) / 2;
            const middle = (ring.y0 + ring.y1) / 2;
            const near = (x: number, y: number) =>
              Math.abs(end.x - x) < 0.6 && Math.abs(end.y - y) < 0.6;
            const landed =
              near(ring.x0 - 3, middle) ||
              near(ring.x1 + 3, middle) ||
              near(centre, ring.y1 + 3) ||
              near(centre, ring.y0 - 3);
            if (!landed)
              problems.push(
                `${id}→${to}: ends at ${end.x.toFixed(1)},${end.y.toFixed(1)}`,
              );
            let through = 0;
            for (let at = 0; at <= length; at += 1.5) {
              const p = edge.getPointAtLength(at);
              const hit = labels.find(
                (l) =>
                  p.x > l.ring.x0 &&
                  p.x < l.ring.x1 &&
                  p.y > l.ring.y0 &&
                  p.y < l.ring.y1,
              );
              if (hit) {
                problems.push(`${id}→${to} crosses ${hit.id}`);
                break;
              }
              if (
                dots.some(
                  (d) =>
                    groupOf.get(d.group) === to &&
                    Math.hypot(d.x - p.x, d.y - p.y) < 3.65,
                )
              )
                through += 1;
            }
            if (through) crowded.push(`${id}→${to}`);
          }
        }
        return { records: ids.length, edges, problems, crowded };
      },
      { path: CATALOG, stride },
    );
    expect(sweep.records, `${width}px`).toBeGreaterThan(
      stride === 10 ? 25 : 12,
    );
    expect(sweep.edges, `${width}px`).toBeGreaterThan(sweep.records);
    expect(sweep.problems, `${width}px`).toEqual([]);
    if (width === 1440)
      expect(sweep.crowded, "edges through their own target's dots").toEqual(
        [],
      );
  }
});

test("dots, counts and domain dots meet contrast floors in both themes without hover dimming", async ({
  page,
}) => {
  test.setTimeout(120_000);
  /** Background-drawn dots and bars, against what their ancestors paint. */
  const dotContrast = async (selector: string) =>
    (await contrastOf(page, selector, { part: "background" })).items.map(
      (item) => item.ratio,
    );

  for (const theme of ["dark"] as const) {
    await openMap(page, { theme });
    // Read until the panel's own arrival has faded in.
    await expect
      .poll(
        async () => {
          const dots = await contrastOf(
            page,
            `${MAP} .map-dot:not(.is-report-only)`,
            { part: "fill" },
          );
          return dots.items.length > 400 ? dots.min : 0;
        },
        { message: `${theme}: dot fill` },
      )
      .toBeGreaterThanOrEqual(3);
    const rings = await contrastOf(page, `${MAP} .map-dot.is-report-only`, {
      part: "stroke",
    });
    expect(rings.items.length, `${theme}: report-only rings`).toBe(66);
    expect(rings.min, `${theme}: report-only ring`).toBeGreaterThanOrEqual(3);
    for (const selector of [
      ".cluster-label .map-label",
      ".cluster-label .map-count",
    ]) {
      const text = await contrastOf(page, `${MAP} ${selector}`, {
        part: "fill",
      });
      expect(text.items.length).toBeGreaterThan(0);
      expect(text.min, `${theme}: ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
    const secondaryRing = await contrastOf(
      page,
      `${MAP} .cluster-label.is-secondary > .map-label-ring`,
      { part: "stroke" },
    );
    expect(secondaryRing.items.length, `${theme}: secondary ring`).toBe(1);
    expect(secondaryRing.min).toBeGreaterThanOrEqual(3);
    // Pointing at a label strengthens its hairline to --text-strong: it
    // never wears the secondary ring's --line-mark.
    await page
      .locator('.cluster-label[data-domain="mathematics"]')
      .hover({ force: true });
    const labelRings = await page.evaluate(() => {
      const read = (selector: string) => {
        const el = document.querySelector(selector)!;
        const cs = getComputedStyle(el);
        return { stroke: cs.stroke, width: cs.strokeWidth, shown: cs.display };
      };
      const root = getComputedStyle(document.documentElement);
      return {
        hovered: read(
          '.cluster-label[data-domain="mathematics"] > .map-label-ring',
        ),
        secondary: read(".cluster-label.is-secondary > .map-label-ring"),
        strong: root.getPropertyValue("--text-strong"),
        mark: root.getPropertyValue("--line-mark"),
      };
    });
    expect(labelRings.hovered.shown).not.toBe("none");
    expect(labelRings.hovered.width).toBe("1.5px");
    expect(await toSrgb(page, labelRings.hovered.stroke)).toEqual(
      await toSrgb(page, labelRings.strong),
    );
    expect(await toSrgb(page, labelRings.secondary.stroke)).toEqual(
      await toSrgb(page, labelRings.mark),
    );
    const hoverRing = await contrastOf(
      page,
      `${MAP} .cluster-label[data-domain="mathematics"] > .map-label-ring`,
      { part: "stroke" },
    );
    expect(
      hoverRing.min,
      `${theme}: hovered label ring`,
    ).toBeGreaterThanOrEqual(3);
    await page.mouse.move(0, 0);
    const caption = await contrastOf(
      page,
      `${MAP} :is(.map-kicker-words, .map-selection-name, .map-selection-meta > span, .map-selection-open, .map-notes > p, .zero-primary-title, .zero-primary-list > li)`,
    );
    expect(caption.min, `${theme}: caption text`).toBeGreaterThanOrEqual(4.5);

    // No hover dimming: pointing at a dot changes no other dot.
    const inks = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".map-node")].map((node) => {
          const dot = node.querySelector(".map-dot")!;
          return `${getComputedStyle(node).opacity}|${getComputedStyle(dot).opacity}|${getComputedStyle(dot).fill}`;
        }),
      );
    const before = await inks();
    await page.locator('.map-node[data-id="B0001"]').hover({ force: true });
    await settle(page, 200);
    const after = await inks();
    const hovered = await page.evaluate(() =>
      [...document.querySelectorAll(".map-node")].findIndex(
        (n) => n.getAttribute("data-id") === "B0001",
      ),
    );
    expect(after.filter((v, i) => i !== hovered)).toEqual(
      before.filter((v, i) => i !== hovered),
    );
    expect(before.every((v) => v.startsWith("1|1|"))).toBe(true);

    // Honeycomb words on their cells.
    await chooseMode(page, "treemap");
    const tile = await contrastOf(
      page,
      `${MAP} :is(.treemap-label, .treemap-count, .treemap-unit)`,
      { part: "fill" },
    );
    expect(tile.min, `${theme}: tile words`).toBeGreaterThanOrEqual(4.5);
    // A tile's edge is a bevel of one metal, lit from above: the lit half
    // carries it, whichever ground it stands on.
    const rim = await page
      .locator("#alloy-rim stop")
      .evaluateAll((stops) =>
        stops.map((stop) => getComputedStyle(stop).stopColor),
      );
    expect(rim).toHaveLength(3);
    for (const lit of rim.slice(0, 2)) {
      const sheet = await page.addStyleTag({
        content: `:root:root:root:root ${MAP} .treemap-edge { stroke: ${lit} !important; }`,
      });
      const tileEdge = await contrastOf(page, `${MAP} .treemap-edge`, {
        part: "stroke",
      });
      await sheet.evaluate((el) => (el as HTMLStyleElement).remove());
      expect(tileEdge.items.length, `${theme}: tile edges`).toBeGreaterThan(5);
      expect(
        tileEdge.min,
        `${theme}: tile edges in ${lit}`,
      ).toBeGreaterThanOrEqual(3);
    }

    // The rail's and the table's domain dots (drawn through .ev-ink, §4.1).
    const legend = await dotContrast(".legend-dot.ev-ink");
    expect(legend.length, `${theme}: legend dots`).toBeGreaterThan(10);
    expect(Math.min(...legend), `${theme}: legend dots`).toBeGreaterThanOrEqual(
      3,
    );
  }

  // Distribution bars (shown while no record is inspected).
  await page
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  await expect(page.locator(".mini-domain-bars .mini-row")).toHaveCount(13);
  const bars = await dotContrast(".mini-domain-bars .mini-bar-track > span");
  expect(Math.min(...bars), "distribution bars").toBeGreaterThanOrEqual(3);
});

test("a record keeps its place when a capability filter changes the view", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const places = () =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".map-node")].map((node) => {
          const dot = node.querySelector(".map-dot")!;
          return [
            node.getAttribute("data-id"),
            [Number(dot.getAttribute("cx")), Number(dot.getAttribute("cy"))],
          ];
        }),
      ),
    );
  await openMap(page);
  const all = await places();
  expect(Object.keys(all)).toHaveLength(527);

  // A fresh load filtered to Coding draws the records it keeps where they were.
  await page.goto("/?view=explore&map=network&domain=coding");
  await expect(page.locator(".map-node")).toHaveCount(144);
  const coding = await places();
  const shared = Object.keys(coding).filter((id) => id in all);
  expect(shared.length).toBeGreaterThanOrEqual(20);
  for (const id of shared.slice(0, 20)) {
    expect(Math.abs(coding[id][0] - all[id][0]), id).toBeLessThanOrEqual(0.5);
    expect(Math.abs(coding[id][1] - all[id][1]), id).toBeLessThanOrEqual(0.5);
  }

  // Live: choosing a label hides records; the kept ones never move in any frame.
  await page.goto("/?view=explore&map=network");
  await expect(page.locator(".map-node")).toHaveCount(527);
  await settle(page, 400);
  const frames = await sampleFrames(
    page,
    () => {
      const rect = (id: string) => {
        const r = document
          .querySelector(`.map-node[data-id="${id}"] .map-dot`)
          ?.getBoundingClientRect();
        return r ? `${r.left.toFixed(2)},${r.top.toFixed(2)}` : "gone";
      };
      return {
        kept: ["B0125", "B0001"].map(rect).join(" "),
        nodes: document.querySelectorAll(".map-node").length,
        ghosts: document.querySelectorAll(".map-ghost").length,
      };
    },
    {
      for: 700,
      trigger: () =>
        (
          document.querySelector(
            '.cluster-label[data-domain="safety"]',
          ) as SVGGElement
        ).dispatchEvent(new MouseEvent("click", { bubbles: true })),
    },
  );
  const kept = new Set(frames.map((f) => f.value.kept));
  expect(kept.size, [...kept].join(" / ")).toBe(1);
  expect(frames.at(-1)!.value.nodes).toBe(121);
  expect(frames.at(-1)!.value.ghosts).toBe(0);

  // Reduced motion: leaving dots are simply gone. No ghost of the old view
  // paints, not even for the one frame a 0ms timer would leave it, and
  // nothing animates.
  await reducedMotionPass(
    page,
    async (checkpoint, mode) => {
      await page.goto("/?view=explore&map=network");
      await expect(page.locator(".map-node")).toHaveCount(527);
      const reducedFrames = await sampleFrames(
        page,
        () => ({
          nodes: document.querySelectorAll(".map-node").length,
          ghosts: document.querySelectorAll(".map-ghost").length,
        }),
        {
          for: 300,
          arg: mode === "os" ? "coding" : "agents",
          trigger: (id: string) =>
            document
              .querySelector(`.cluster-label[data-domain="${id}"]`)!
              .dispatchEvent(new MouseEvent("click", { bubbles: true })),
        },
      );
      expect(
        reducedFrames.filter((f) => f.value.ghosts > 0).length,
        `${mode}: frames with ghosts`,
      ).toBe(0);
      expect(reducedFrames.at(-1)!.value.nodes).toBeLessThan(527);
      await checkpoint(`${mode}: filtered`);
      await expect(page.locator(".map-ghost")).toHaveCount(0);
    },
    {
      probes: [
        { selector: ".map-ghost", kind: "attr", attr: "cx" },
        { selector: ".map-kicker-figure" },
      ],
    },
  );
});

test("roving focus stays inside the visible map, below the top bar, with a ring under the dots", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openMap(page, { width: 390, height: 844 });
  const state = () =>
    page.evaluate(
      ([frameSelector]) => {
        const active = document.activeElement as Element | null;
        const node = active?.closest(".map-node, .treemap-group");
        const frame = document
          .querySelector(frameSelector)!
          .getBoundingClientRect();
        const bar = document.querySelector(".topbar")?.getBoundingClientRect();
        const top = Math.max(frame.top, bar ? bar.bottom : 0);
        const bottom = Math.min(frame.bottom, innerHeight);
        const mark = node?.querySelector(".map-dot, .treemap-tile");
        const r = mark?.getBoundingClientRect();
        const cx = r ? (r.left + r.right) / 2 : NaN;
        const cy = r ? (r.top + r.bottom) / 2 : NaN;
        const ring = node?.matches(".map-node")
          ? document.querySelector(".map-rings .focus-ring")
          : node?.querySelector(".focus-ring");
        const ringRect = ring?.getBoundingClientRect();
        return {
          id:
            node?.getAttribute("data-id") ?? node?.getAttribute("data-domain"),
          inside:
            cx >= frame.left - 0.5 &&
            cx <= frame.right + 0.5 &&
            cy >= top - 0.5 &&
            cy <= bottom + 0.5,
          ringShown: Boolean(ring && getComputedStyle(ring).display !== "none"),
          ringBelowBar: ringRect
            ? ringRect.top >= (bar ? bar.bottom : 0) - 0.5
            : false,
        };
      },
      [FRAME] as const,
    );

  await page.locator('.map-node[tabindex="0"]').focus();
  const visited = new Set<string>();
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("ArrowRight");
    await settle(page, 20);
    const s = await state();
    visited.add(String(s.id));
    expect(s.inside, `press ${i + 1}: ${s.id} inside the visible map`).toBe(
      true,
    );
    expect(s.ringShown, `press ${i + 1}: ring`).toBe(true);
    expect(s.ringBelowBar, `press ${i + 1}: ring below the top bar`).toBe(true);
  }
  expect(visited.size).toBeGreaterThan(10);

  // The ring: accent, 2px on screen, painted beneath the dots.
  const ring = await page.evaluate(() => {
    const ringEl = document.querySelector(".map-rings .focus-ring")!;
    const cs = getComputedStyle(ringEl);
    const layers = [
      ".map-halos",
      ".map-rings",
      ".map-nodes",
      ".map-labels",
    ].map((s) => document.querySelector(s));
    const ordered = layers.every(
      (el, i) =>
        i === 0 ||
        Boolean(
          layers[i - 1]!.compareDocumentPosition(el!) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ),
    );
    // The nearest neighbour of the focused record, hit-tested at its centre.
    const active = document.activeElement!.closest(".map-node")!;
    const dot = active.querySelector(".map-dot")!;
    const [x, y] = [
      Number(dot.getAttribute("cx")),
      Number(dot.getAttribute("cy")),
    ];
    const nearest = [...document.querySelectorAll(".map-node")]
      .filter((n) => n !== active)
      .map((n) => {
        const d = n.querySelector(".map-dot")!;
        return {
          id: n.getAttribute("data-id"),
          d: Math.hypot(
            Number(d.getAttribute("cx")) - x,
            Number(d.getAttribute("cy")) - y,
          ),
          r: d.getBoundingClientRect(),
        };
      })
      .sort((a, b) => a.d - b.d)[0];
    const hit = document.elementFromPoint(
      (nearest.r.left + nearest.r.right) / 2,
      (nearest.r.top + nearest.r.bottom) / 2,
    );
    return {
      stroke: cs.stroke,
      width: parseFloat(cs.strokeWidth),
      vector: cs.getPropertyValue("vector-effect"),
      ordered,
      neighbour: nearest.id,
      distance: nearest.d,
      hit: hit?.closest(".map-node")?.getAttribute("data-id"),
    };
  });
  const accent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--accent"),
  );
  expect(await toSrgb(page, ring.stroke)).toEqual(await toSrgb(page, accent));
  expect(ring.width).toBeGreaterThanOrEqual(2);
  expect(ring.vector).toBe("non-scaling-stroke");
  expect(ring.ordered).toBe(true);
  expect(ring.distance).toBeLessThanOrEqual(16);
  expect(ring.hit).toBe(ring.neighbour);

  // One tab stop per group: Tab from the dots reaches the labels, Shift+Tab returns.
  await expect(page.locator('.cluster-label[tabindex="0"]')).toHaveCount(1);
  await expect(page.locator('.map-node[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(page.locator('.cluster-label[tabindex="0"]')).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator('.map-node[tabindex="0"]')).toBeFocused();

  // Honeycomb groups: five presses stay in view with the ring shown.
  await chooseMode(page, "treemap");
  await page.locator('.treemap-group[tabindex="0"]').focus();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press(i % 2 ? "ArrowDown" : "ArrowRight");
    await settle(page, 20);
    const s = await state();
    expect(s.inside, `tile press ${i + 1}: ${s.id}`).toBe(true);
    expect(s.ringShown, `tile press ${i + 1}: ring`).toBe(true);
    expect(s.ringBelowBar, `tile press ${i + 1}: ring below the top bar`).toBe(
      true,
    );
  }

  // Targets: every control but the dots (each also a catalog row) is 24px or more.
  for (const mode of ["treemap", "network"] as const) {
    if (mode === "network") await chooseMode(page, "network");
    for (const width of [390, 1440]) {
      await resize(page, width);
      expect(
        await targets(page, MAP, { exempt: ".map-node" }),
        `${mode} ${width}px`,
      ).toEqual([]);
    }
  }
  await expect(
    page.locator(
      `#${await page.locator(SVG).getAttribute("aria-describedby")}`,
    ),
  ).toContainText("catalog table below");
});

test("treemap text stays inside its tiles and small tiles are listed under the frame", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openMap(page, { mode: "treemap", width: 390, height: 844 });
  const plots: number[] = [];
  // 680px draws the fitted plot at about 600px.
  for (const width of [390, 680, 1024, 1440]) {
    await resize(page, width);
    const result = await page.evaluate(() => {
      const bad: string[] = [];
      const fits: Record<string, string> = {};
      for (const group of document.querySelectorAll(".treemap-group")) {
        const tile = group
          .querySelector(".treemap-tile")!
          .getBoundingClientRect();
        const id = group.getAttribute("data-domain")!;
        fits[id] = group.getAttribute("data-fit")!;
        for (const text of group.querySelectorAll("text")) {
          const r = text.getBoundingClientRect();
          if (
            r.left < tile.left - 0.5 ||
            r.right > tile.right + 0.5 ||
            r.top < tile.top - 0.5 ||
            r.bottom > tile.bottom + 0.5
          )
            bad.push(`${id}: "${text.textContent}"`);
        }
      }
      const indexed = [
        ...document.querySelectorAll(".treemap-index button[data-domain]"),
      ].map((b) => b.getAttribute("data-domain")!);
      return {
        bad,
        fits,
        indexed,
        plot: document.querySelector(".map-svg")!.getBoundingClientRect().width,
      };
    });
    plots.push(result.plot);
    expect(result.bad, `${width}px`).toEqual([]);
    const small = Object.entries(result.fits)
      .filter(([, fit]) => fit === "key" || fit === "none")
      .map(([id]) => id)
      .sort();
    expect([...result.indexed].sort(), `${width}px index`).toEqual(small);
    // Every tile shows its count at least, or is in the index.
    expect(Object.keys(result.fits)).toHaveLength(13);
  }
  expect(
    plots.some((p) => p >= 600 && p <= 640),
    plots.join(", "),
  ).toBe(true);

  // The fit rule itself: thresholds scale with the type factor, so a tile
  // that holds its words at k = 1 can drop to a key at a larger k, never
  // the other way round, and nothing fits a tile smaller than its text.
  const fits = await page.evaluate(async () => {
    const { treemapLabelFit } = await import(
      "/src/components/CapabilityMap.tsx"
    );
    const text = {
      nameWidth: 90,
      countWidth: 40,
      keyWidth: 20,
      unitWidth: 120,
    };
    const order = ["none", "key", "count", "full"];
    const tiles = [
      { w: 400, h: 300 },
      { w: 170, h: 120 },
      { w: 130, h: 80 },
      { w: 60, h: 40 },
      { w: 20, h: 20 },
    ];
    return tiles.map((tile) => {
      const at = [1, 1.15, 1.3, 1.6].map((k) => treemapLabelFit(tile, text, k));
      return {
        at,
        monotone: at.every(
          (fit, i) => i === 0 || order.indexOf(fit) <= order.indexOf(at[i - 1]),
        ),
      };
    });
  });
  expect(fits[0].at[0]).toBe("full");
  expect(fits[4].at[0]).toBe("none");
  expect(
    fits.every((f) => f.monotone),
    JSON.stringify(fits),
  ).toBe(true);

  // Entries are real buttons with words and units; pointing at one outlines its tile.
  await resize(page, 1440);
  const entry = page.locator(".treemap-index button").first();
  await expect(entry).toHaveText(/^.+ · \d+ primary records?$/);
  const id = await entry.getAttribute("data-domain");
  await entry.hover();
  const tile = page.locator(`.treemap-group[data-domain="${id}"]`);
  await expect(tile).toHaveAttribute("data-indexed", "true");
  const outline = await tile.locator(".treemap-edge").evaluate((el) => ({
    stroke: getComputedStyle(el).stroke,
    width: getComputedStyle(el).strokeWidth,
    strong: getComputedStyle(document.documentElement).getPropertyValue(
      "--text-strong",
    ),
  }));
  expect(await toSrgb(page, outline.stroke)).toEqual(
    await toSrgb(page, outline.strong),
  );
  expect(outline.width).toBe("2px");
  await entry.click();
  await expect(page).toHaveURL(new RegExp(`domain=${id}`));
});

test("distribution counts account for every record and names state what a label opens under the current filters", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openMap(page);
  const expected = await page.evaluate(async (path) => {
    const { benchmarks, domainCounts, filterBenchmarks, emptyFilters } =
      await import(path);
    const primary = domainCounts(benchmarks, true) as {
      id: string;
      count: number;
    }[];
    const assignedAll = (id: string) =>
      filterBenchmarks(benchmarks, { ...emptyFilters, domain: id }).length;
    const others = { ...emptyFilters, source: "Inspect Evals" };
    return {
      total: benchmarks.length,
      unresolved: benchmarks.filter(
        (b: { classification: { primaryDomain: string } }) =>
          !primary.some((d) => d.id === b.classification.primaryDomain),
      ).length,
      coding: {
        n: primary.find((d) => d.id === "coding")!.count,
        m: assignedAll("coding"),
      },
      efficiency: assignedAll("efficiency"),
      inspect: {
        n: filterBenchmarks(benchmarks, others).filter(
          (b: { classification: { primaryDomain: string } }) =>
            b.classification.primaryDomain === "coding",
        ).length,
        m: filterBenchmarks(benchmarks, { ...others, domain: "coding" }).length,
      },
    };
  }, CATALOG);
  expect(expected.total).toBe(527);

  // Names: primary records in the label, assigned records it opens.
  await expect(
    page.locator('.cluster-label[data-domain="coding"]'),
  ).toHaveAttribute(
    "aria-label",
    `Explore Software engineering: ${expected.coding.n} primary records; opens all ${expected.coding.m} assigned records in the catalog`,
  );
  await expect(
    page.locator('.cluster-label[data-domain="coding"] text'),
  ).toHaveText(`Coding ${expected.coding.n}`);
  // Unresolved records have no capability: their label opens the very
  // records it counts, never "assigned" ones.
  await expect(
    page.locator('.cluster-label[data-domain="unresolved"]'),
  ).toHaveAttribute(
    "aria-label",
    `Explore Unresolved identity: ${expected.unresolved} primary records; opens these ${expected.unresolved} records in the catalog`,
  );
  // Capabilities without a primary record are named in words, one short
  // item each under a title, not one run-on line.
  const zero = page.locator(".map-zero");
  await expect(zero.locator(".zero-primary-title")).toHaveText(
    "No primary record in this snapshot",
  );
  await expect(
    zero.getByRole("list", { name: "No primary record in this snapshot" }),
  ).toHaveCount(1);
  await expect(zero.locator("li")).toHaveText([
    `Efficiency & systems: 0 primary · ${expected.efficiency} assigned`,
    "Robotics & embodiment: no records in this snapshot",
  ]);

  // The distribution rows sum to the records in view, Unresolved included.
  await page
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  const rows = page.locator(".mini-domain-bars .mini-row");
  await expect(rows).toHaveCount(13);
  const counts = await page
    .locator(".mini-domain-bars .mini-row-count")
    .allTextContents();
  expect(counts.every((c) => /^\d+ primary$/.test(c))).toBe(true);
  expect(counts.reduce((sum, c) => sum + parseInt(c, 10), 0)).toBe(527);
  const unresolved = rows.filter({ hasText: "Unresolved" });
  await expect(unresolved.locator(".mini-row-count")).toHaveText(
    `${expected.unresolved} primary`,
  );
  await expect(unresolved).toContainText("no capability assigned");
  await expect(unresolved).toHaveAttribute(
    "aria-label",
    `Unresolved identity: ${expected.unresolved} primary records, no capability assigned. Explore these ${expected.unresolved} records.`,
  );
  await expect(
    page.getByRole("button", {
      name: `Software engineering: ${expected.coding.n} primary records. Explore all ${expected.coding.m} assigned records.`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".mini-domain-zero li")).toHaveText([
    `Efficiency & systems: 0 primary · ${expected.efficiency} assigned`,
    "Robotics & embodiment: no records in this snapshot",
  ]);

  // Under another filter the name says which assigned records it opens, and does.
  await page.goto("/?view=explore&map=network&source=Inspect+Evals");
  const label = page.locator('.cluster-label[data-domain="coding"]');
  await expect(label).toHaveAttribute(
    "aria-label",
    `Explore Software engineering: ${expected.inspect.n} primary records in view; opens the ${expected.inspect.m} assigned records that match your other filters in the catalog`,
  );
  // Every capability on the zero list is named by its full label, and the
  // ones the filter emptied share one item.
  await expect(page.locator(".map-zero .zero-primary-title")).toHaveText(
    "No primary record in view",
  );
  const zeroItems = await page.locator(".map-zero li").allTextContents();
  const labels = await page.evaluate(async () => {
    const { domains } = await import("/src/data/ontology.ts");
    return (domains as { label: string }[]).map((d) => d.label);
  });
  const absent = zeroItems.filter((item) =>
    item.startsWith("No records in view: "),
  );
  expect(absent, zeroItems.join(" | ")).toHaveLength(1);
  for (const name of absent[0].slice("No records in view: ".length).split(", "))
    expect(labels, `zero list: ${name}`).toContain(name);
  for (const item of zeroItems.filter((i) => !absent.includes(i)))
    expect(
      labels.some((name) => item.startsWith(`${name}: `)),
      `zero list: ${item}`,
    ).toBe(true);
  // The items sit on a column grid, so every item's rule starts at a
  // column's edge however long its words, and the item naming the emptied
  // capabilities together takes a whole row.
  const grid = await page
    .locator(".map-zero .zero-primary-list")
    .evaluate((list) => {
      const box = list.getBoundingClientRect();
      const style = getComputedStyle(list);
      const widths = style.gridTemplateColumns.split(" ").map(parseFloat);
      const gap = parseFloat(style.columnGap) || 0;
      const starts = widths.map((_, i) =>
        widths.slice(0, i).reduce((sum, w) => sum + w + gap, 0),
      );
      return {
        columns: widths.length,
        width: box.width,
        items: [...list.children].map((li) => {
          const r = li.getBoundingClientRect();
          return {
            text: li.textContent ?? "",
            offset: r.left - box.left,
            width: r.width,
            onEdge: starts.some((s) => Math.abs(r.left - box.left - s) < 1),
          };
        }),
      };
    });
  expect(grid.columns, "zero list columns at 1440").toBeGreaterThan(1);
  for (const item of grid.items) {
    if (item.text.startsWith("No records in view: "))
      expect(item.width, item.text).toBeGreaterThan(grid.width - 1);
    else expect(item.onEdge, `${item.text} at ${item.offset}px`).toBe(true);
  }
  await label.click({ force: true });
  await expect(page.locator(".table-footer")).toContainText(
    `of ${expected.inspect.m} records`,
  );
});

test("counts name their unit and the distance caveat is always visible", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const width of [1440, 390]) {
    await openMap(page, { width, height: width < 500 ? 844 : 1000 });
    const root = page.locator(MAP);
    await expect(
      root.locator(
        ".map-controls, .map-hint, .map-coordinate, .map-tooltip, .live-point",
      ),
    ).toHaveCount(0);
    await expect(page.locator(".map-kicker-words")).toHaveText(
      "records · grouped by primary capability · label numbers count primary records",
    );
    await expect(root).not.toContainText("CATALOG RECORDS");
    await expect(page.locator("main")).not.toContainText("↳");
    for (const mode of ["network", "treemap"] as const) {
      if (mode === "treemap") await chooseMode(page, "treemap");
      const caveat = page.locator(".map-caveat");
      await caveat.scrollIntoViewIfNeeded();
      await expect(caveat).toBeVisible();
      await expect(caveat).toBeInViewport();
      await expect(caveat).toHaveText(
        mode === "network"
          ? "Position is schematic: distance does not measure similarity."
          : "One cell is one record; its position carries no meaning.",
      );
      if (mode === "treemap") {
        await expect(
          page.locator(".treemap-group .treemap-unit").first(),
        ).toHaveText(/^primary records?$/);
        // In the honeycomb a cell is one record, and the kicker says so.
        await expect(page.locator(".map-kicker-words")).toHaveText(
          "records · grouped by primary capability · one cell each, numbers count primary records",
        );
      }
    }
    // Filtered, the count says the records are the ones in view.
    await page.goto("/?view=explore&map=network&domain=coding");
    await expect(page.locator(".map-kicker-words")).toHaveText(
      "records in view · grouped by primary capability · label numbers count primary records",
    );
  }

  // An empty watchlist says what would fill it, and prints no count, plate
  // or notes about records that are not there.
  const watchlist =
    "Your watchlist is empty. Save a record with the bookmark in its inspector.";
  await page.goto("/?view=explore&map=network&savedOnly=true");
  await expect(page.locator(".map-empty-state")).toHaveText(watchlist);
  await expect(page.locator(".map-kicker-figure")).toHaveCount(0);
  // The frame closes around the sentence instead of a blank plot, and the
  // status names no selection while no plate shows one.
  const emptyFrame = await page.locator(FRAME).boundingBox();
  expect(emptyFrame!.height).toBeLessThan(240);
  await expect(page.locator(`${MAP} .map-caption [role="status"]`)).toHaveText(
    "",
  );
  // The kicker keeps its words for the figure's name, off screen.
  const words = await page.locator(".map-kicker-words").boundingBox();
  expect(words!.width).toBeLessThanOrEqual(1);
  await expect(
    page.locator(
      ".map-selection, .map-readout, .map-caveat, .map-notes .map-legend",
    ),
  ).toHaveCount(0);
  // The galaxy says it in its own empty scene, once.
  await page.goto("/?view=explore&map=galaxy&savedOnly=true");
  await expect(page.locator(`${MAP} .galaxy-scene-message`)).toContainText(
    "Your watchlist is empty",
    { timeout: 30_000 },
  );
  await expect(
    page.locator(MAP).getByText("Your watchlist is empty"),
  ).toHaveCount(1);
});

test("a selection made on load shows its edges at rest, and a new selection draws them once", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?view=explore&map=network&selected=B0125", {
    waitUntil: "commit",
  });
  // Sampling starts the moment the edge mounts, so the wait starts at the
  // navigation's commit: a loaded development server can take several
  // seconds to mount the map from there.
  await expect(page.locator(".relationship-edge")).toHaveCount(1, {
    timeout: 60_000,
  });
  const load = await sampleFrames(page, () => {
    const edges = [
      ...document.querySelectorAll(
        ".relationship-edge, .relationship-edge-reveal",
      ),
    ];
    return {
      edges: document.querySelectorAll(".relationship-edge").length,
      animations: edges.flatMap((e) => e.getAnimations()).length,
      offset: edges
        .filter((e) => e.matches(".relationship-edge-reveal"))
        .map((e) => parseFloat(getComputedStyle(e).strokeDashoffset))
        .join(","),
    };
  });
  expect(load.length).toBeGreaterThan(3);
  for (const f of load) {
    expect(f.value.edges, `t=${f.t}`).toBe(1);
    expect(f.value.animations, `t=${f.t}`).toBe(0);
    expect(f.value.offset, `t=${f.t}`).toBe("0");
  }
  await expect(page.locator(".relationship-edges")).toHaveAttribute(
    "data-drawn-at-rest",
    "true",
  );

  // A selection the reader makes draws its two edges together, once. The
  // clock starts at the draw's first frame: a development build can spend a
  // long frame rendering the new record before the draw begins.
  await settle(page, 300);
  const drawn = await sampleFrames(
    page,
    () => {
      const reveals = [
        ...document.querySelectorAll(".relationship-edge-reveal"),
      ];
      const running = reveals.flatMap((e) => e.getAnimations());
      return {
        edges: [...document.querySelectorAll(".relationship-edge")]
          .map((e) => e.getAttribute("data-domain"))
          .join(","),
        offsets: reveals.map((e) =>
          parseFloat(getComputedStyle(e).strokeDashoffset),
        ),
        durations: running.map((a) => Number(a.effect?.getTiming().duration)),
        delays: running.map((a) => Number(a.effect?.getTiming().delay)),
        names: running.map((a) => (a as CSSAnimation).animationName),
        // Null while the draw is pending its first frame.
        startTime:
          running.length && running[0].startTime !== null
            ? Number(running[0].startTime)
            : null,
        now: Number(document.timeline.currentTime),
      };
    },
    {
      for: 2000,
      trigger: () =>
        (
          document.querySelector('.map-node[data-id="B0127"]') as SVGGElement
        ).dispatchEvent(new MouseEvent("click", { bubbles: true })),
    },
  );
  const trace = drawn
    .map(
      (f) =>
        `${f.t}:${f.value.offsets.map((o) => o.toFixed(2)).join("/")}@${Math.round(f.value.now - (f.value.startTime ?? f.value.now))}`,
    )
    .join(" ");
  for (const f of drawn) {
    expect(f.value.edges, `t=${f.t}`).toBe("agents,coding");
    expect(new Set(f.value.offsets).size, `t=${f.t}: together`).toBe(1);
  }
  const start = drawn.find((f) => f.value.offsets[0] > 0);
  expect(start, `the edges draw: ${trace}`).toBeTruthy();
  // Both edges run one 200ms draw (--motion-disclose) with no delay ...
  expect(start!.value.names).toEqual(["map-edge-draw", "map-edge-draw"]);
  expect(start!.value.durations).toEqual([200, 200]);
  expect(start!.value.delays).toEqual([0, 0]);
  // ... so every frame 260ms or more after the draw started (on the
  // document timeline, which a slow development frame cannot hide) shows
  // them drawn, and once drawn they stay drawn: the draw never replays.
  // A frame that shows the draw pending (running, no start time yet) comes
  // before its start. So when no frame caught the start time (the draw ran
  // wholly between two slow frames), it began after the last pending frame,
  // and pending frames are never late.
  const pending = (f: (typeof drawn)[number]) =>
    f.value.durations.length > 0 && f.value.startTime === null;
  const lastPending = drawn.filter(pending).at(-1);
  const began =
    drawn.find((f) => f.value.startTime !== null)?.value.startTime ??
    lastPending?.value.now ??
    start!.value.now;
  const late = drawn.filter((f) => !pending(f) && f.value.now >= began + 260);
  expect(late.length, trace).toBeGreaterThan(0);
  expect(
    late.every((f) => f.value.offsets[0] === 0),
    trace,
  ).toBe(true);
  const rest = drawn.findIndex(
    (f) => f.t > start!.t && f.value.offsets[0] === 0,
  );
  expect(rest, trace).toBeGreaterThan(0);
  expect(
    drawn.slice(rest).every((f) => f.value.offsets[0] === 0),
    trace,
  ).toBe(true);

  // Reduced motion: a new selection's edges are whole on the first frame.
  await reducedMotionPass(
    page,
    async (checkpoint, mode) => {
      const id = mode === "os" ? "B0018" : "B0098";
      await page.goto("/?view=explore&map=network&selected=B0125");
      await expect(page.locator(".relationship-edge")).toHaveCount(1);
      await settle(page, 300);
      const first = await page.evaluate((id) => {
        (
          document.querySelector(`.map-node[data-id="${id}"]`) as SVGGElement
        ).dispatchEvent(new MouseEvent("click", { bubbles: true }));
        return new Promise<number[]>((resolve) =>
          requestAnimationFrame(() =>
            resolve(
              [...document.querySelectorAll(".relationship-edge-reveal")].map(
                (e) => parseFloat(getComputedStyle(e).strokeDashoffset),
              ),
            ),
          ),
        );
      }, id);
      expect(first, `${mode}: ${id}`).toEqual([0, 0]);
      await checkpoint(`${mode}: selected ${id}`);
    },
    {
      probes: [
        { selector: ".relationship-edge-reveal", kind: "attr", attr: "d" },
      ],
    },
  );
});

test("the selected record's name crosses the frame's bottom seam and one polite status announces it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openMap(page);
  const liveRegions = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role="status"], [aria-live]')]
        .map((el) => el.textContent ?? "")
        .join("␞"),
    );
  await page.locator('.map-node[data-id="B0127"]').click({ force: true });
  const plate = page.locator(".map-selection");
  await expect(plate).toHaveAttribute("data-id", "B0127");
  await expect(plate.locator(".map-selection-name")).toHaveText(
    "Terminal-Bench-Science 0.1",
  );
  await expect(plate.locator(".map-selection-meta")).toContainText(
    "benchmark · Capabilities › ",
  );
  await expect(
    plate.getByRole("button", { name: "View record", exact: true }),
  ).toBeVisible();
  // "View record" is a control at the readability control size (14px),
  // like every other control in the caption.
  await expect(plate.locator(".map-selection-open")).toHaveCSS(
    "font-size",
    "14px",
  );
  const geometry = await page.evaluate(() => {
    const name = document.querySelector(".map-selection-name")!;
    const probe = document.createElement("span");
    probe.style.fontSize = "var(--type-section)";
    name.parentElement!.append(probe);
    const section = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return {
      size: parseFloat(getComputedStyle(name).fontSize),
      section,
      plateTop: document
        .querySelector(".map-selection")!
        .getBoundingClientRect().top,
      frameBottom: document
        .querySelector(".map-figure .ontology-map")!
        .getBoundingClientRect().bottom,
    };
  });
  expect(geometry.size).toBeCloseTo(geometry.section, 1);
  expect(
    Math.abs(geometry.frameBottom - geometry.plateTop - 0.34 * geometry.size),
  ).toBeLessThanOrEqual(2);
  await expect(
    page.locator(".map-caption > p.sr-only[role='status']"),
  ).toHaveText("Selected: Terminal-Bench-Science 0.1, benchmark");
  await expect(page.locator(".map-readout")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await expect(plate).not.toHaveAttribute("role", /.+/);
  await expect(plate).not.toHaveAttribute("aria-live", /.+/);

  // Pointing at dots changes the readout only, never a live region.
  const before = await liveRegions();
  for (const id of ["B0001", "B0018", "B0098", "B0030"]) {
    await page.locator(`.map-node[data-id="${id}"]`).hover({ force: true });
    await expect(page.locator(".map-readout")).toContainText(" · ");
  }
  expect(await liveRegions()).toBe(before);

  // "View record" takes the reader to the inspector.
  await plate.getByRole("button", { name: "View record", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          document.activeElement?.closest('[aria-label="Benchmark inspector"]'),
        ),
      ),
    )
    .toBe(true);
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench-Science 0.1",
  );

  // On a phone it opens the inspector's sheet.
  await openMap(page, { width: 390, height: 844 });
  await page
    .locator(".map-selection")
    .getByRole("button", { name: "View record", exact: true })
    .click();
  await expect(page.locator("dialog[open]")).toBeVisible();
});

test("the map count rests above the frame's top rule and swaps without counting when the view changes", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openMap(page);
  const figure = page.locator(".map-kicker-figure");
  await expect(figure).toHaveAttribute("data-count", "settled");
  await expect(figure.locator('[aria-hidden="true"]')).toHaveText("527");
  const cross = await page.evaluate(() => {
    const fig = document.querySelector(".map-kicker-figure")!;
    const probe = document.createElement("span");
    probe.style.fontSize = "var(--type-figure)";
    fig.parentElement!.append(probe);
    const figureSize = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    const box = fig.getBoundingClientRect();
    const rule = document
      .querySelector(".map-figure .ontology-map")!
      .getBoundingClientRect().top;
    return {
      size: parseFloat(getComputedStyle(fig).fontSize),
      figureSize,
      top: box.top,
      bottom: box.bottom,
      rule,
    };
  });
  expect(cross.size).toBeCloseTo(cross.figureSize, 1);
  // No line runs through a figure, and it stays close to what it counts.
  expect(cross.rule - cross.bottom).toBeGreaterThanOrEqual(4);
  expect(cross.rule - cross.bottom).toBeLessThanOrEqual(0.6 * cross.size);

  // A new view swaps the number: 527, then 144, nothing between.
  const swaps = await sampleFrames(
    page,
    () =>
      document.querySelector('.map-kicker-figure [aria-hidden="true"]')
        ?.textContent ?? "",
    {
      for: 1000,
      trigger: () =>
        (
          document.querySelector(
            '.cluster-label[data-domain="coding"]',
          ) as SVGGElement
        ).dispatchEvent(new MouseEvent("click", { bubbles: true })),
    },
  );
  const seen = [...new Set(swaps.map((s) => s.value))];
  expect(
    seen.every((v) => v === "527" || v === "144"),
    seen.join(","),
  ).toBe(true);
  expect(swaps.at(-1)!.value).toBe("144");
  await expect(page.locator(".map-kicker-figure .sr-only")).toHaveText("144");

  // A mode switch fades the new plot in over --motion-disclose; nothing
  // morphs. The clock starts when the fade itself starts (a development
  // build under load can spend long frames rendering the new plot, and the
  // plot waits at the fade's first keyframe until then).
  const fade = await sampleFrames(
    page,
    () => {
      const frame = document.querySelector(".map-figure .ontology-map")!;
      const animations = frame.getAnimations();
      return {
        mode: document.querySelector(".map-figure")!.getAttribute("data-mode"),
        opacity: Number(getComputedStyle(frame).opacity),
        names: animations.map((a) => (a as CSSAnimation).animationName),
        durations: animations.map((a) =>
          Number(a.effect?.getTiming().duration),
        ),
        start: animations[0]?.startTime ?? null,
        now: Number(document.timeline.currentTime),
      };
    },
    {
      for: 1500,
      trigger: () =>
        [
          ...document.querySelectorAll<HTMLButtonElement>(
            ".map-panel .segmented-control button",
          ),
        ]
          .find((b) => b.textContent === "Honeycomb")!
          .click(),
    },
  );
  expect(fade.every((f) => f.value.mode === "treemap")).toBe(true);
  const first = fade[0];
  expect(first.value.opacity).toBeLessThan(1);
  expect(first.value.names).toEqual(["map-mode-in"]);
  expect(first.value.durations).toEqual([200]);
  // A frame showing the fade pending (running, no start time yet) comes
  // before its start: when no frame caught the start time (the fade ran
  // wholly between two slow frames), it began after the last pending one.
  const pending = (f: (typeof fade)[number]) =>
    f.value.names.length > 0 && f.value.start === null;
  const start =
    fade.find((f) => f.value.start !== null)?.value.start ??
    fade.filter(pending).at(-1)!.value.now;
  const since = (f: (typeof fade)[number]) => f.value.now - Number(start);
  const fadeTrace = fade
    .map((f) => `${Math.round(since(f))}:${f.value.opacity.toFixed(3)}`)
    .join(" ");
  expect(
    fade.filter((f) => since(f) <= 50).every((f) => f.value.opacity < 1),
    fadeTrace,
  ).toBe(true);
  const late = fade.filter((f) => !pending(f) && since(f) >= 260);
  expect(
    late.every((f) => f.value.opacity === 1),
    fadeTrace,
  ).toBe(true);
  expect(late.length, fadeTrace).toBeGreaterThan(0);
  await expect(page.locator(".map-figure")).toHaveAttribute(
    "data-mode",
    "treemap",
  );

  // The count counted on the panel's arrival only: a 2D figure mounted by a
  // switch from the galaxy shows its value at once, there and back again.
  await page.goto("/?view=explore&map=galaxy");
  await expect(page.locator(`${MAP} .galaxy-map-viewport`)).toBeVisible();
  for (const [into, back] of [
    ["Constellation", "Galaxy 3D"],
    ["Honeycomb", "Galaxy 3D"],
    ["Constellation", ""],
  ] as const) {
    const counted = await sampleFrames(
      page,
      () =>
        document.querySelector('.map-kicker-figure [aria-hidden="true"]')
          ?.textContent ?? "",
      {
        for: 1200,
        trigger: (name) =>
          [
            ...document.querySelectorAll<HTMLButtonElement>(
              ".map-panel .segmented-control button",
            ),
          ]
            .find((b) => b.textContent === name)!
            .click(),
        arg: into,
      },
    );
    const values = [...new Set(counted.map((c) => c.value).filter(Boolean))];
    expect(values, `galaxy to ${into}: ${values.join(",")}`).toEqual(["527"]);
    if (back) {
      await page
        .locator(MAP)
        .getByRole("button", { name: back, exact: true })
        .click();
      await expect(page.locator(`${MAP} .galaxy-map-viewport`)).toBeVisible();
    }
  }

  // Reduced motion: the swap and the switch are instant. (The page loads
  // under each path, as a reader who has asked for less motion would.)
  await reducedMotionPass(
    page,
    async (checkpoint, mode) => {
      await page.goto("/?view=explore&map=network");
      await expect(page.locator(".map-node")).toHaveCount(527);
      await page
        .locator(
          `.cluster-label[data-domain="${mode === "os" ? "coding" : "safety"}"]`,
        )
        .click({ force: true });
      await checkpoint(`${mode}: filtered`);
      await expect(
        page.locator('.map-kicker-figure [aria-hidden="true"]'),
      ).toHaveText(mode === "os" ? "144" : "121");
      await chooseMode(page, "treemap");
      await checkpoint(`${mode}: switched`);
      expect(
        await page
          .locator(FRAME)
          .evaluate((el) => getComputedStyle(el).opacity),
      ).toBe("1");
    },
    { probes: [{ selector: ".map-kicker-figure" }] },
  );
});

test("the catalog table fits beside the inspector on desktop, and on phones each record is a plate that fits", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openMap(page, { width: 1366 });
  const table = page.locator(".catalog-panel .table-scroll");
  for (const width of [1366, 1440, 1536, 1920]) {
    await resize(page, width);
    const fit = await table.evaluate((el) => ({
      over: el.scrollWidth - el.clientWidth,
      mask: getComputedStyle(el).maskImage,
      besideInspector:
        Math.abs(
          el.closest(".catalog-panel")!.getBoundingClientRect().top -
            document.querySelector("aside.inspector")!.getBoundingClientRect()
              .top,
        ) < 1,
    }));
    expect(fit.over, `${width}px`).toBeLessThanOrEqual(1);
    expect(fit.mask, `${width}px`).toBe("none");
    expect(
      fit.besideInspector,
      `${width}px: catalog beside the inspector`,
    ).toBe(true);
  }

  await resize(page, 375, 812);
  await table.scrollIntoViewIfNeeded();
  for (const width of [320, 375, 430]) {
    await resize(page, width, 812);
    const plates = await table.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const rows = [...el.querySelectorAll("tbody tr")].slice(0, 12);
      return {
        over: el.scrollWidth - el.clientWidth,
        outside: [...el.querySelectorAll("tbody button, thead button")].filter(
          (b) => b.getBoundingClientRect().right > box.right + 0.5,
        ).length,
        // The words of one plate never run into each other.
        crossed: rows.filter((row) => {
          const parts = [
            ...row.querySelectorAll(
              ".benchmark-name, .benchmark-description, .domain-badge, .evidence-badge, .report-count, .row-action",
            ),
          ].map((part) => part.getBoundingClientRect());
          return parts.some((a, i) =>
            parts
              .slice(i + 1)
              .some(
                (b) =>
                  a.left < b.right - 1 &&
                  b.left < a.right - 1 &&
                  a.top < b.bottom - 1 &&
                  b.top < a.bottom - 1,
              ),
          );
        }).length,
      };
    });
    expect(plates, `${width}px`).toEqual({ over: 0, outside: 0, crossed: 0 });
  }
  // Read until the panel's own arrival has faded in.
  await expect
    .poll(async () => {
      const action = await contrastOf(
        page,
        ".catalog-panel .benchmark-table tbody tr:first-child .row-action",
      );
      return action.items.length === 1 ? action.min : 0;
    })
    .toBeGreaterThanOrEqual(3);

  // The snapshot line: five derived figures, one ruled line, no cards or icons.
  await resize(page, 1440);
  const strip = page.locator(".stats-strip");
  const values = await strip.locator(".stat-value .sr-only").allTextContents();
  expect(values).toHaveLength(5);
  const derived = await page.evaluate(async (path) => {
    const { benchmarks } = await import(path);
    const { domains } = await import("/src/data/ontology.ts");
    const { atlas } = await import("/src/lib/catalog.ts");
    return [
      benchmarks.length,
      domains.length,
      atlas.stats.release_benchmark_mentions,
      atlas.platforms.length,
      atlas.stats.report_only_records,
    ].map(String);
  }, CATALOG);
  expect(values).toEqual(derived);
  expect(values).toEqual(["527", "14", "288", "27", "66"]);
  const cards = await strip.evaluate((el) =>
    [...el.querySelectorAll(".stat")].map((stat) => {
      const cs = getComputedStyle(stat);
      return {
        bg: cs.backgroundColor,
        image: cs.backgroundImage,
        border: ["top", "right", "bottom", "left"].some(
          (s) => parseFloat(cs.getPropertyValue(`border-${s}-width`)) > 0,
        ),
        icon: stat.querySelector("svg") !== null,
      };
    }),
  );
  for (const card of cards) {
    expect(card.bg).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(card.image).toBe("none");
    expect(card.border).toBe(false);
    expect(card.icon).toBe(false);
  }
});

test("amber appears only on the selected record, the pressed map mode and focus", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const allow = [".focus-ring", ".map-selected-ring"];
  for (const theme of ["dark"] as const) {
    // Report-only records fill the table page, and the selected record's row
    // is on it, so the badges and the selected row are both scanned.
    await openMap(page, { theme, query: "&evidence=report-only" });
    await page
      .locator(".benchmark-table tbody tr:first-child button.benchmark-name")
      .click();
    await expect(page.locator(".benchmark-table tr.selected-row")).toHaveCount(
      1,
    );
    await expect(
      page.locator(".benchmark-table .evidence-badge.warning").first(),
    ).toBeVisible();
    // A keyboard focus ring and the selection ring are both on screen.
    await page.locator('.map-node[tabindex="0"]').focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator(".map-rings .focus-ring")).toHaveCount(1);
    await expect(page.locator(".map-rings .map-selected-ring")).toHaveCount(1);
    for (const mode of ["network", "treemap"] as const) {
      if (mode === "treemap") {
        await chooseMode(page, "treemap");
        await page.locator('.treemap-group[tabindex="0"]').focus();
        await page.keyboard.press("ArrowRight");
      }
      for (const root of [MAP, ".catalog-panel", ".stats-strip"]) {
        const offenders = await amberScan(page, root, { allow });
        expect(
          offenders.map(
            (o) => `${o.path}${o.pseudo ?? ""} ${o.prop} ${o.value}`,
          ),
          `${theme} ${mode} ${root}`,
        ).toEqual([]);
      }
    }
    // The pressed map mode keeps the focus ring when Tab reaches it, in
    // either 2D mode, while its pill is placed.
    for (const mode of ["treemap", "network"] as const) {
      if (mode === "network") await chooseMode(page, "network");
      await page.locator(`${MAP} .segmented-control button`).first().focus();
      const steps = await focusAudit(page, { tabs: 2 });
      const pressed = mode === "network" ? "Constellation" : "Honeycomb";
      const step = steps.find((s) => s?.name === pressed);
      expect(step, `${theme} ${mode}: Tab reaches ${pressed}`).toBeTruthy();
      expect(step!.ring, `${theme} ${mode}: ${pressed} focus ring`).toBe(true);
      // The ring is the accent's, not the pressed button's own soft shadow.
      const accent = (await toSrgb(
        page,
        await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue(
            "--accent",
          ),
        ),
      ))!;
      expect(
        step!.boxShadow,
        `${theme} ${mode}: ${pressed} ring colour`,
      ).toContain(
        `rgb(${Math.round(accent.r)}, ${Math.round(accent.g)}, ${Math.round(accent.b)})`,
      );
      await expect(page.locator(`${MAP} .segmented-control`)).toHaveAttribute(
        "data-indicator",
        /placed|ready/,
      );
    }
    // The ring appears and leaves at once: the views never ease box-shadow,
    // which draws it.
    const eased = await page
      .locator(`${MAP} .segmented-control button`)
      .evaluateAll((buttons) =>
        buttons.map((b) => getComputedStyle(b).transitionProperty),
      );
    for (const property of eased)
      expect(property, `${theme}: segment transition`).not.toMatch(
        /box-shadow|\ball\b/,
      );

    // The ring the selection wears is the accent itself.
    const ring = await page
      .locator(".map-rings .map-selected-ring")
      .evaluate((el) => ({
        stroke: getComputedStyle(el).stroke,
        accent: getComputedStyle(document.documentElement).getPropertyValue(
          "--accent",
        ),
      }));
    expect(await toSrgb(page, ring.stroke)).toEqual(
      await toSrgb(page, ring.accent),
    );
  }
});
