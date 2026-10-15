import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  amberScan,
  contrastOf,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// The Comparison lab and the compare tray: side-by-side plates whose names
// stand on the table's top rule, a legend that draws exactly the table's
// marks, report cohorts counted per record, a presence chart on a count
// head that contains its data, a phone form with keyed columns, marks that
// arrive with their panel, removals that move only what moved, and a tray
// that reserves its own height.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const LAB = ".comparison-view";
const THREE = ["B0125", "B0007", "B0168"];
const FOUR = ["B0070", "B0125", "B0007", "B0001"];
const SIX = ["B0125", "B0007", "B0168", "B0474", "B0070", "B0435"];

/** Replaces the compared records and reloads the lab at a width. */
async function relab(page: Page, ids: string[], width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.evaluate(
    (ids) => localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
    ids,
  );
  await page.reload();
  await expect(
    page.locator(".comparison-membership-table thead th[data-column]"),
  ).toHaveCount(ids.length);
  await expect(page.locator(LAB)).toHaveAttribute(
    "data-layout",
    /^(plates|keyed)$/,
  );
}

/**
 * How the lab fits: its layout, how far the table and the page scroll
 * sideways, each plate name's line count (plates), and the distinct tops
 * of the plates' remove buttons.
 */
const fitOf = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector<HTMLElement>(".comparison-view")!;
    const frame = document.querySelector(".comparison-matrix-scroll")!;
    const shown = (el: Element) => el.getClientRects().length > 0;
    const lines = [...document.querySelectorAll(".cl-plate > .cl-plate-name")]
      .filter(shown)
      .map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set(
          [...range.getClientRects()].map((r) => Math.round(r.top)),
        ).size;
      });
    const removeTops = [
      ...new Set(
        [...document.querySelectorAll("thead .cl-plate > .cl-remove")]
          .filter(shown)
          .map((el) => Math.round(el.getBoundingClientRect().top)),
      ),
    ];
    const cohortHeights = [
      ...document.querySelectorAll(".comparison-view .cl-cohort"),
    ]
      .filter(shown)
      .map((el) => el.getBoundingClientRect().height);
    const removes = [
      ...document.querySelectorAll(".comparison-view [data-remove]"),
    ]
      .filter(shown)
      .map((el) => el.getBoundingClientRect())
      .map((r) => ({ left: r.left, right: r.right }));
    return {
      layout: view.dataset.layout,
      lab: view.clientWidth,
      table: frame.scrollWidth - frame.clientWidth,
      page: document.documentElement.scrollWidth - innerWidth,
      lines,
      removeTops,
      cohortHeights,
      removes,
      view: innerWidth,
    };
  });

/** Seeds the compared records once per test (a reload keeps what the page stored). */
async function seed(page: Page, ids: string[]) {
  await page.addInitScript((ids) => {
    if (sessionStorage.getItem("compare-lab-seeded")) return;
    sessionStorage.setItem("compare-lab-seeded", "1");
    localStorage.setItem("unibench-comparison", JSON.stringify(ids));
  }, ids);
}

async function openLab(page: Page, ids: string[], width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height: 1000 });
  await seed(page, ids);
  await page.goto("/?view=compare");
  await expect(
    page.locator(".comparison-membership-table thead th[data-column]"),
  ).toHaveCount(ids.length);
  return errors;
}

async function openCatalog(page: Page, ids: string[], width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height: 900 });
  await seed(page, ids);
  await page.goto("/?view=explore&map=network");
  await expect(page.locator(".benchmark-table")).toBeVisible();
  return errors;
}

const setTheme = (page: Page, theme: "dark" | "light") =>
  page.evaluate((theme) => {
    if (theme === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
  }, theme);

/** Brings every block of the lab in (each waits to scroll in) and lets its arrival end. */
async function arriveAll(page: Page) {
  for (const block of await page.locator(`${LAB} > *`).all())
    await block.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelectorAll(".comparison-view .reveal-pending").length +
          document
            .querySelector(".comparison-view")!
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === "running").length,
      ),
    )
    .toBe(0);
}

/** The record names as the lab lists them, in column order. */
const names = (page: Page) =>
  page
    .locator(".comparison-membership-table thead th[data-column]")
    .evaluateAll((cells) =>
      cells.map((cell) => cell.querySelector(".cl-key-name")!.textContent!),
    );

/** Marks every element that holds its own visible text, for contrast checks. */
const markText = (page: Page, root: string) =>
  page.evaluate((root) => {
    for (const el of document.querySelectorAll(`${root} *`)) {
      el.removeAttribute("data-audit-text");
      if (el.closest(".sr-only")) continue;
      const own = [...el.childNodes].some(
        (n) => n.nodeType === 3 && (n.textContent ?? "").trim(),
      );
      if (own) el.setAttribute("data-audit-text", "");
    }
  }, root);

/** The x and y a glide starts from, read from its first transform keyframe. */
const offsetOf = (keyframe: string): [number, number] => {
  const both = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(keyframe);
  if (both) return [Number(both[1]), Number(both[2])];
  const one = /translate([XY])\((-?[\d.]+)px\)/.exec(keyframe);
  if (!one) return [NaN, NaN];
  return one[1] === "X" ? [Number(one[2]), 0] : [0, Number(one[2])];
};

/** Marks and controls the overlap audit keeps apart from every text. */
const MARKS = [
  "button",
  "input",
  "summary",
  ".membership-mark",
  ".membership-dash",
  ".mention-bar",
  ".mention-rule",
  ".mention-zero",
  ".cl-legend i",
  ".mention-legend i",
  ".comparison-domain-marker",
].join(", ");

test("on a phone every compared record is named with its own remove button and nothing scrolls sideways", async ({
  page,
}) => {
  const errors = await openLab(page, THREE, 390);
  const recorded = await names(page);
  expect(recorded).toHaveLength(3);
  const audit = async (ids: number) => {
    const shown = await names(page);
    expect(shown).toHaveLength(ids);
    for (const [index, name] of shown.entries()) {
      // Each record has its own plate: its number, its name (the inspect
      // button) and its remove button, all inside the screen.
      const plate = page.locator(".comparison-plates > li").nth(index);
      await expect(plate.locator(".cl-key")).toHaveText(String(index + 1));
      for (const button of [
        page.getByRole("button", {
          name: `Inspect ${name} in the catalog`,
          exact: true,
        }),
        page.getByRole("button", {
          name: `Remove ${name} from comparison`,
          exact: true,
        }),
      ]) {
        await expect(button).toBeVisible();
        const box = (await button.boundingBox())!;
        expect(box.x, name).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, name).toBeLessThanOrEqual(390);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
      }
      // The plate reads top to bottom: name, kind and source, reported
      // results, then the record's details.
      const stack = await plate.evaluate((li) =>
        [
          ".cl-plate-name",
          ".cl-plate-meta",
          ".cl-plate-cohorts",
          "details",
        ].map((selector) => {
          const r = li.querySelector(selector)!.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        }),
      );
      for (let i = 1; i < stack.length; i += 1)
        expect(stack[i].top, `${name} part ${i}`).toBeGreaterThanOrEqual(
          stack[i - 1].bottom - 1,
        );
      // The column carries the same number, and the name for assistive
      // technology.
      await expect(
        page
          .locator(".comparison-membership-table thead th[data-column]")
          .nth(index)
          .locator(".cl-key"),
      ).toHaveText(String(index + 1));
    }
    const fit = await page.evaluate(() => {
      const scroller = document.querySelector(".comparison-matrix-scroll")!;
      const clipped = [
        ...document.querySelectorAll<HTMLElement>(
          ".comparison-view :is(th, td, .cl-phone-plate, .mention-row-name)",
        ),
      ]
        .filter((el) => el.getClientRects().length > 0)
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent!.slice(0, 40));
      return {
        page: document.documentElement.scrollWidth,
        view: innerWidth,
        table: scroller.scrollWidth - scroller.clientWidth,
        clipped,
      };
    });
    expect(fit.page).toBeLessThanOrEqual(fit.view + 1);
    // Every record is on screen side by side: the table does not scroll.
    expect(fit.table).toBeLessThanOrEqual(1);
    expect(fit.clipped).toEqual([]);
    await arriveAll(page);
    expect(await targets(page, LAB)).toEqual([]);
    expect(await textFloor(page, LAB)).toEqual([]);
  };
  await audit(3);

  // Six records, the lab's limit, still fit a 358px lab.
  await page.evaluate(
    (ids) => localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
    SIX,
  );
  await page.reload();
  await expect(
    page.locator(".comparison-membership-table thead th[data-column]"),
  ).toHaveCount(6);
  const lab = await page.locator(LAB).boundingBox();
  expect(lab!.width).toBeLessThanOrEqual(358.5);
  await audit(6);
  // Record details keep the metadata the table no longer shows.
  const details = page
    .locator(".comparison-plates > li")
    .first()
    .locator("details");
  await details.locator("summary").click();
  await expect(details).toContainText("Classification status");
  await expect(details).toContainText("Specific capabilities");
  await expect(page.locator(".comparison-metadata-row").first()).toBeHidden();
  // A plate's tab order follows what is drawn: its name, then the remove
  // button beside it at the top right, then its reported results.
  const first = page.locator(".comparison-plates > li").first();
  await first.locator(".cl-plate-name").focus();
  await page.keyboard.press("Tab");
  await expect(first.locator(".cl-remove")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(first.locator(".cl-cohort")).toBeFocused();
  // Wrapped words end a line on their dot; no line starts with one.
  for (const text of await page
    .locator(`${LAB} :is(.cl-head-words, .cl-plate-meta)`)
    .allTextContents()) {
    expect(text, text).not.toMatch(/ ·/);
    expect(text, text).toMatch(/\u00a0· /);
  }
  // The table frame never scrolls, so it is not a tab stop and its name
  // says nothing about scrolling.
  const frame = page.locator(".comparison-matrix-scroll");
  await expect(frame).toHaveAttribute(
    "aria-label",
    "Capability membership table",
  );
  await expect(frame).not.toHaveAttribute("tabindex", /.*/);
  expect(errors).toEqual([]);
});

/**
 * Wherever the lab cannot give every record a 140px plate with its name in
 * two lines, it names the records on keyed plates instead: the table never
 * scrolls sideways and no remove button leaves the screen. A wide keyed lab
 * keeps the break: each plate's name stands across its plate's seam.
 */
async function fitCase(
  page: Page,
  width: number,
  ids: readonly string[],
  layout: "keyed" | "plates",
) {
  await relab(page, [...ids], width);
  const fit = await fitOf(page);
  const where = `${width}px × ${ids.length}`;
  expect(fit.layout, where).toBe(layout);
  expect(fit.table, where).toBeLessThanOrEqual(1);
  expect(fit.page, where).toBeLessThanOrEqual(1);
  expect(fit.removes, where).toHaveLength(ids.length);
  for (const box of fit.removes) {
    expect(box.left, where).toBeGreaterThanOrEqual(0);
    expect(box.right, where).toBeLessThanOrEqual(fit.view);
  }
  if (layout === "keyed") {
    await expect(page.locator(".comparison-plates")).toBeVisible();
    await expect(
      page.locator(".mention-row-name .cl-key").first(),
    ).toBeVisible();
    if (fit.lab >= 700) {
      const seams = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".cl-phone-plate")].map(
          (plate) => {
            // The seam's depth, resolved by laying out a probe that tall.
            const probe = document.createElement("i");
            probe.style.cssText =
              "position:absolute;height:var(--cl-seam);width:0";
            plate.append(probe);
            const seam =
              plate.getBoundingClientRect().top +
              probe.getBoundingClientRect().height;
            probe.remove();
            const range = document.createRange();
            range.selectNodeContents(plate.querySelector(".cl-plate-name")!);
            const line = range.getClientRects()[0];
            const meta = plate
              .querySelector(".cl-plate-meta")!
              .getBoundingClientRect();
            return {
              above: seam - line.top,
              below: line.bottom - seam,
              meta: meta.top - seam,
            };
          },
        ),
      );
      const cross = await page.evaluate(() =>
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue(
            "--cross-label",
          ),
        ),
      );
      expect(seams, where).toHaveLength(ids.length);
      for (const seam of seams) {
        // The capitals start --cross-label above the seam (the line box
        // 0.26em higher still); the plate's other parts sit under it.
        expect(seam.above, where).toBeGreaterThan(cross + 2);
        expect(seam.above, where).toBeLessThan(cross + 6);
        expect(seam.below, where).toBeGreaterThan(0);
        expect(seam.meta, where).toBeGreaterThanOrEqual(0);
      }
    }
  } else {
    // Plates: every name in at most two lines, the remove buttons on one
    // line, each reported-results button on one line.
    expect(fit.lines, where).toHaveLength(ids.length);
    expect(Math.max(...fit.lines), where).toBeLessThanOrEqual(2);
    expect(fit.removeTops, where).toHaveLength(1);
    expect(Math.max(...fit.cohortHeights), where).toBeLessThanOrEqual(30);
  }
  await arriveAll(page);
  expect(await targets(page, LAB), where).toEqual([]);
  expect(await textFloor(page, LAB), where).toEqual([]);
  // No text over a mark, a control or another text, keyed plate names on
  // their seams included.
  if (width >= 1024 && ids.length === 6)
    for (const region of [".comparison-membership", ".comparison-mentions"]) {
      await page.locator(`${LAB} ${region}`).scrollIntoViewIfNeeded();
      expect(
        await overlaps(page, LAB, {
          marks: MARKS,
          sameControl: "label",
          ground: ".comparison-exit-layer",
        }),
        `${where} ${region}`,
      ).toEqual([]);
    }
}

test("crowded labs from 320 to 1024px keep every record on screen, keyed or on plates, with no sideways scroll", async ({
  page,
}) => {
  const errors = await openLab(page, THREE, 390);
  for (const [width, ids, layout] of [
    [320, SIX, "keyed"],
    [768, FOUR, "keyed"],
    [900, SIX, "keyed"],
    [1024, SIX, "keyed"],
    [1024, FOUR, "plates"],
  ] as const)
    await fitCase(page, width, ids, layout);
  await page.setViewportSize({ width: 320, height: 1000 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test("wide labs from 1440 to 1920px keep every record on screen, keyed or on plates, with no sideways scroll", async ({
  page,
}) => {
  const errors = await openLab(page, THREE, 1440);
  for (const [width, ids, layout] of [
    [1440, SIX, "keyed"],
    [1440, FOUR, "plates"],
    [1920, SIX, "plates"],
  ] as const)
    await fitCase(page, width, ids, layout);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test("plate names hang over the table rule without covering a control", async ({
  page,
}) => {
  const errors = await openLab(page, THREE, 1440);
  // A3: the section kicker is set at figure size and is never larger than
  // the page's h1, so it never reads as a second display title; its first
  // line's baseline sits --cross-figure (0.34em) under the lab's top seam,
  // so the seam runs through its letters. As on the Model Card, the seam is
  // where two grounds meet: the page's above, the lab's band below.
  const kickerAt = () =>
    page.evaluate(() => {
      const heading = document.querySelector(".comparison-heading")!;
      const rule =
        heading.getBoundingClientRect().top +
        parseFloat(getComputedStyle(heading, "::before").top);
      const band = getComputedStyle(heading, "::after");
      const h2 = document.querySelector<HTMLElement>(".cl-kicker")!;
      const range = document.createRange();
      range.selectNodeContents(h2);
      const line = range.getClientRects()[0];
      const size = parseFloat(getComputedStyle(h2).fontSize);
      const probe = document.createElement("span");
      probe.style.fontSize = "var(--type-figure)";
      heading.append(probe);
      const figure = parseFloat(getComputedStyle(probe).fontSize);
      probe.remove();
      // Inter's baseline sits 0.863em into a line box at line-height 1.
      const baseline = h2.getBoundingClientRect().top + 0.863 * size;
      return {
        size,
        figure,
        title: parseFloat(
          getComputedStyle(document.querySelector(".page-title")!).fontSize,
        ),
        crossing: baseline - rule,
        through: line.top < rule && rule < line.bottom,
        bandTop:
          heading.getBoundingClientRect().top + parseFloat(band.top) - rule,
        twoGrounds:
          band.backgroundColor !==
            getComputedStyle(document.body).backgroundColor &&
          band.backgroundColor !== "rgba(0, 0, 0, 0)",
      };
    });
  const kickerHolds = async (width: number) => {
    // The title's size reaches the lab through a resize observer.
    await expect
      .poll(async () => {
        const k = await kickerAt();
        return Math.abs(k.size - Math.min(k.figure, k.title)) < 0.05;
      }, `${width}px kicker at min(figure, h1)`)
      .toBe(true);
    const kicker = await kickerAt();
    expect(kicker.size, `${width}px`).toBeLessThanOrEqual(kicker.title + 0.01);
    expect(kicker.through, `${width}px`).toBe(true);
    expect(kicker.bandTop, `${width}px`).toBeCloseTo(0, 0);
    expect(kicker.twoGrounds, `${width}px`).toBe(true);
    expect(
      Math.abs(kicker.crossing - 0.34 * kicker.size),
      `${width}px ${JSON.stringify(kicker)}`,
    ).toBeLessThan(1);
  };
  // The widest pages, where figure size would pass the h1, first.
  for (const width of [1920, 1600]) {
    await page.setViewportSize({ width, height: 1000 });
    await kickerHolds(width);
  }
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.mouse.move(0, 0);
    await arriveAll(page);
    await kickerHolds(width);
    const layout = await page.locator(LAB).getAttribute("data-layout");
    // Three records get plates wherever the lab is 700px or wider.
    expect(layout).toBe(width > 700 ? "plates" : "keyed");
    if (layout === "plates") {
      // Each name's first line crosses the table's top rule: its line box
      // starts above the rule by --cross-label plus Inter's space over the
      // capitals, and the rest of the plate sits under the rule.
      const crossings = await page.evaluate(() => {
        const table = document.querySelector(".comparison-membership-table")!;
        const rule = table
          .querySelector("thead th")!
          .getBoundingClientRect().top;
        const cross = parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue(
            "--cross-label",
          ),
        );
        return [...table.querySelectorAll<HTMLElement>("thead .cl-plate")].map(
          (plate) => {
            const name = plate.querySelector(".cl-plate-name")!;
            const range = document.createRange();
            range.selectNodeContents(name);
            const first = range.getClientRects()[0];
            const remove = plate
              .querySelector(".cl-remove")!
              .getBoundingClientRect();
            const meta = plate
              .querySelector(".cl-plate-meta")!
              .getBoundingClientRect();
            return {
              above: rule - first.top,
              below: first.bottom - rule,
              cross,
              removeTop: remove.top - rule,
              metaTop: meta.top - rule,
            };
          },
        );
      });
      expect(crossings).toHaveLength(3);
      for (const c of crossings) {
        // 15px at line-height 1.25: the capitals start 0.26em below the
        // line box, so the line box starts cross + 3.9px above the rule.
        expect(c.above).toBeGreaterThan(c.cross + 2);
        expect(c.above).toBeLessThan(c.cross + 6);
        expect(c.below).toBeGreaterThan(0);
        expect(c.removeTop).toBeGreaterThanOrEqual(0);
        expect(c.metaTop).toBeGreaterThanOrEqual(0);
      }
      // The table reserves the crossing plus 8px of ground above its rule,
      // and the kicker's capitals clear the page header by at least 8px.
      const reserve = await page.evaluate(() => {
        const table = document.querySelector<HTMLElement>(
          ".comparison-membership-table",
        )!;
        const kicker = document
          .querySelector(".cl-kicker")!
          .getBoundingClientRect();
        const header = document
          .querySelector(".page-header")!
          .getBoundingClientRect();
        return {
          margin: parseFloat(getComputedStyle(table).marginTop),
          cross: parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue(
              "--cross-label",
            ),
          ),
          kickerGap: kicker.top - header.bottom,
        };
      });
      expect(reserve.margin).toBeCloseTo(reserve.cross + 8, 0);
      expect(reserve.kickerGap).toBeGreaterThanOrEqual(8);
    }
    // No text covers a mark, a control or another text anywhere in the
    // lab, the hanging names included; each region is measured on screen.
    for (const region of [
      ".comparison-heading",
      ".comparison-membership",
      ".comparison-mentions",
    ]) {
      await page.locator(`${LAB} ${region}`).scrollIntoViewIfNeeded();
      expect(
        await overlaps(page, LAB, {
          marks: MARKS,
          sameControl: "label",
          ground: ".comparison-exit-layer",
        }),
        `${width}px ${region}`,
      ).toEqual([]);
    }
    expect(await textFloor(page, LAB)).toEqual([]);
    expect(await targets(page, LAB)).toEqual([]);
  }
  // The name is the way into the record's inspector, named for it.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", {
      name: "Inspect SWE-bench Pro — Public in the catalog",
      exact: true,
    })
    .click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "explore",
  );
  await expect(page.locator("#inspector-title")).toHaveText(
    "SWE-bench Pro — Public",
  );
  expect(errors).toEqual([]);
});

test("the legend draws exactly the assigned and not-assigned marks, both readable in both themes", async ({
  page,
}) => {
  const errors = await openLab(page, THREE, 1440);
  const legend = page.locator(`${LAB} .cl-legend`);
  await expect(legend.locator("i")).toHaveCount(2);
  await expect(legend.locator("i.membership-mark")).toHaveCount(1);
  await expect(legend.locator("i.membership-dash")).toHaveCount(1);
  // The table draws only these two marks, one per cell, and the legend's
  // are the same marks: same size, same stroke.
  const shapes = await page.evaluate(() => {
    const shape = (el: Element) => {
      const cs = getComputedStyle(el);
      return [
        cs.width,
        cs.height,
        cs.borderTopWidth,
        cs.borderLeftWidth,
        cs.borderRadius,
      ].join(" ");
    };
    const cells = [
      ...document.querySelectorAll(
        ".comparison-membership-table .membership-indicator",
      ),
    ];
    return {
      cells: cells.length,
      marksPerCell: cells.map((c) => c.querySelectorAll("i").length),
      presentMatches: cells.every(
        (c) =>
          c.classList.contains("present") ===
          Boolean(c.querySelector(":scope > .membership-mark")),
      ),
      assigned: [
        ...new Set(
          [
            ...document.querySelectorAll(
              ".comparison-membership-table .membership-mark",
            ),
          ].map(shape),
        ),
      ],
      dash: [
        ...new Set(
          [
            ...document.querySelectorAll(
              ".comparison-membership-table .membership-dash",
            ),
          ].map(shape),
        ),
      ],
      legendAssigned: shape(
        document.querySelector(".cl-legend .membership-mark")!,
      ),
      legendDash: shape(document.querySelector(".cl-legend .membership-dash")!),
    };
  });
  expect(shapes.cells).toBe(3 * 3);
  expect(shapes.marksPerCell.every((n) => n === 1)).toBe(true);
  expect(shapes.presentMatches).toBe(true);
  expect(shapes.assigned).toEqual([shapes.legendAssigned]);
  expect(shapes.dash).toEqual([shapes.legendDash]);
  expect(shapes.legendAssigned).toBe("14px 14px 7px 7px 2px");
  expect(shapes.legendDash).toMatch(/^12px 1(\.5)?px 1(\.5)?px 0px/);

  await arriveAll(page);
  for (const theme of ["dark", "light"] as const) {
    await setTheme(page, theme);
    await page.mouse.move(0, 0);
    // Marks and informative lines at 3:1 against the ground behind them:
    // the assigned squares on their tinted cells, the dashes, the presence
    // bars, rules and zero ticks, and every legend swatch.
    for (const selector of [
      `${LAB} .comparison-membership-table .membership-mark`,
      `${LAB} .membership-dash`,
      `${LAB} .cl-legend i`,
      `${LAB} .mention-legend i`,
      `${LAB} :is(.mention-bar, .mention-rule, .mention-zero)`,
    ]) {
      const result = await contrastOf(page, selector, { part: "border" });
      expect(result.items.length, selector).toBeGreaterThan(0);
      expect(
        result.min,
        `${theme} ${selector} ${JSON.stringify(result.items.filter((i) => i.ratio < 3).slice(0, 3))}`,
      ).toBeGreaterThanOrEqual(3);
    }
    await markText(page, LAB);
    const text = await contrastOf(page, `${LAB} [data-audit-text]`);
    expect(text.items.length).toBeGreaterThan(40);
    expect(
      text.min,
      `${theme} text ${JSON.stringify(text.items.filter((i) => i.ratio < 4.5).slice(0, 3))}`,
    ).toBeGreaterThanOrEqual(4.5);
    // Amber marks only the current place, a selection, the primary action
    // or focus: never a mark, a count, a legend or a name. The All domains
    // checkbox may carry it while checked.
    const allDomains = page.getByRole("checkbox", {
      name: "All domains",
      exact: true,
    });
    await allDomains.check();
    expect(
      await amberScan(page, LAB, {
        allow: ".comparison-toggle input:checked",
      }),
      theme,
    ).toEqual([]);
    await allDomains.uncheck();
  }
  expect(errors).toEqual([]);
});

test("score cohorts are counted per record, never pooled, and unmapped records say so", async ({
  page,
}) => {
  const ids = ["B0125", "B0007", "B0435"];
  const errors = await openLab(page, ids, 1440);
  // The page's own catalogScores module, served by Vite, counts each
  // record's cohorts; the row prints exactly that count per record.
  const expected = (await page.evaluate(
    `import("/src/lib/catalogScores.ts").then((lib) => ({
      counts: ${JSON.stringify(ids)}.map((id) => lib.catalogScoreCohortCount(id)),
      mapping: lib.catalogMappingCoverage(),
    }))`,
  )) as { counts: number[]; mapping: { linked: number; total: number } };
  expect(expected.counts).toEqual([4, 1, 0]);
  const row = page.locator(".comparison-cohort-row");
  await expect(row.locator("th")).toContainText(
    "Reported results in this snapshot",
  );
  await expect(row.locator("th")).toContainText(
    `links ${expected.mapping.linked} of ${expected.mapping.total} evaluations`,
  );
  await expect(row.locator("td")).toHaveText([
    "4 report cohorts",
    "1 report cohort",
    "None mapped",
  ]);
  // One count per record: no cell or line adds cohorts across records, and
  // nothing on the lab averages, ranks or pools.
  const text = await page.locator(LAB).innerText();
  expect(text).not.toMatch(/\b5 report cohorts\b/);
  expect(text).not.toMatch(
    /\b(average|avg|mean|median|percentile|composite|overall score|combined score|total score|index score)\b/i,
  );
  expect(text).not.toMatch(/None imported|no results/i);
  // Dates are printed as days, never ISO.
  expect(text).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
  await expect(page.locator(LAB)).toContainText("Source catalog · 6 Sep 2026");

  // The CSV carries the same per-record count, and says none_mapped.
  const csv = async () => {
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Export comparison", exact: true })
      .click();
    return readFile((await (await download).path())!, "utf8");
  };
  const three = (await csv()).split("\r\n");
  expect(three[0]).toContain('"score_cohorts"');
  const column = three[0].split(",").indexOf('"score_cohorts"');
  const byRecord = new Map(
    three.slice(1).map((line) => [line.split(",")[0], line.split(",")[column]]),
  );
  expect(byRecord.get('"B0125"')).toBe('"4"');
  expect(byRecord.get('"B0007"')).toBe('"1"');
  expect(byRecord.get('"B0435"')).toBe('"none_mapped"');
  await page
    .getByRole("button", {
      name: "Remove CharXiv from comparison",
      exact: true,
    })
    .click();
  const two = (await csv()).split("\r\n");
  expect(two).toHaveLength(29);
  expect(two[0]).toContain('"score_cohorts"');

  // "None mapped" leads to the record's inspector, which states how far
  // the mapping reaches instead of claiming there are no results.
  await page.evaluate(() =>
    localStorage.setItem("unibench-comparison", JSON.stringify(["B0435"])),
  );
  await page.reload();
  await page
    .getByRole("button", {
      name: "None mapped for CharXiv: inspect in the catalog",
      exact: true,
    })
    .click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "explore",
  );
  await expect(page.locator("#inspector-title")).toHaveText("CharXiv");
  await expect(page.locator("aside.inspector")).toContainText(
    `links ${expected.mapping.linked} of ${expected.mapping.total} evaluations`,
  );
  expect(errors).toEqual([]);
});

test("marks start with their panel's arrival and end with it, never overshooting", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openCatalog(page, THREE, 1440);
  await expect(
    page.getByRole("button", { name: "Compare selected", exact: true }),
  ).toBeVisible();
  type Frame = {
    revealIn: boolean;
    panel: { start: number | null; delay: number } | null;
    marks: {
      name: string;
      start: number | null;
      delay: number;
      end: number;
      easing: string;
      scale: number;
      opacity: number;
    }[];
    counts: string;
  };
  const frames = await sampleFrames<Frame | null>(
    page,
    () => {
      const panel = document.querySelector(".comparison-membership");
      if (!panel) return null;
      const arrival = panel
        .getAnimations()
        .find((a) => "animationName" in a) as CSSAnimation | undefined;
      const marks = [
        ...document.querySelectorAll(".membership-indicator.present"),
      ].flatMap((mark) =>
        mark.getAnimations().map((a) => {
          const timing = a.effect!.getComputedTiming();
          const cs = getComputedStyle(mark);
          return {
            name: (a as CSSAnimation).animationName,
            start: a.startTime === null ? null : Number(a.startTime),
            delay: Number(timing.delay),
            end: Number(timing.endTime),
            easing: cs.animationTimingFunction,
            scale: cs.scale === "none" ? 1 : parseFloat(cs.scale),
            opacity: parseFloat(cs.opacity),
          };
        }),
      );
      return {
        revealIn: panel.classList.contains("reveal-in"),
        panel: arrival
          ? {
              start:
                arrival.startTime === null ? null : Number(arrival.startTime),
              delay: Number(arrival.effect!.getComputedTiming().delay),
            }
          : null,
        marks,
        counts: [...document.querySelectorAll(".mention-track b")]
          .map((b) => b.textContent)
          .join(","),
      };
    },
    {
      every: 16,
      for: 2200,
      trigger: () =>
        document
          .querySelector<HTMLElement>(".compare-tray .button.primary")!
          .click(),
    },
  );
  const seen = frames.map((f) => f.value).filter((v): v is Frame => Boolean(v));
  expect(seen.length).toBeGreaterThan(3);
  // No mark animates before its panel has begun its own arrival.
  expect(seen.filter((f) => !f.revealIn && f.marks.length)).toEqual([]);
  const animated = seen.filter((f) => f.marks.length && f.panel);
  expect(animated.length).toBeGreaterThan(0);
  const withStart = animated.find(
    (f) => f.panel!.start !== null && f.marks.every((m) => m.start !== null),
  );
  expect(withStart).toBeTruthy();
  const panel = withStart!.panel!;
  for (const mark of withStart!.marks) {
    expect(mark.name).toBe("cl-mark-in");
    // Each mark starts 200ms into its panel's arrival, or later by its row…
    expect(mark.delay).toBeGreaterThanOrEqual(panel.delay + 200 - 0.5);
    // …and has settled by the end of the panel's own 640ms arrival.
    expect(mark.start! + mark.end).toBeLessThanOrEqual(
      panel.start! + panel.delay + 640 + 1,
    );
    // The standard ease, never the spring.
    expect(mark.easing).toBe("cubic-bezier(0.2, 0, 0, 1)");
  }
  // Never larger or more opaque than at rest, in any frame.
  for (const frame of seen)
    for (const mark of frame.marks) {
      expect(mark.scale).toBeLessThanOrEqual(1.0001);
      expect(mark.opacity).toBeLessThanOrEqual(1);
    }
  // Counts never count or roll: each frame prints the final counts.
  const counts = seen.map((f) => f.counts).filter(Boolean);
  expect(new Set(counts).size).toBe(1);
  // The keyframes themselves hold no overshoot.
  const keyframes = await page.evaluate(() => {
    const rules = [...document.styleSheets].flatMap((sheet) => {
      try {
        return [...sheet.cssRules];
      } catch {
        return [];
      }
    });
    const rule = rules.find(
      (r) => r instanceof CSSKeyframesRule && r.name === "cl-mark-in",
    ) as CSSKeyframesRule | undefined;
    return rule ? rule.cssText : "";
  });
  expect(keyframes).toContain("scale: 0.9");
  expect(keyframes).not.toMatch(/scale:\s*1\.\d/);
  // Once the panel has played, the marks rest (no replay on a remount).
  await expect(page.locator(".comparison-membership")).toHaveAttribute(
    "data-grown",
    "",
  );
  await page
    .getByRole("checkbox", { name: "All domains", exact: true })
    .check();
  expect(
    await page.evaluate(
      () =>
        document
          .querySelector(".comparison-membership")!
          .getAnimations({ subtree: true })
          .filter((a) => "animationName" in a && a.playState === "running")
          .length,
    ),
  ).toBe(0);
  expect(errors).toEqual([]);
});

test("removing a record crossfades only moved columns, keeps focus on a neighbour and leaves a neutral footprint", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openLab(
    page,
    ["B0070", "B0125", "B0007", "B0001"],
    1440,
  );
  // Record which cells take data-reflow, and keep a still copy of each
  // footprint (it lives for the ack beat only) for the amber scan.
  // On the first frame of the glide, also read where each column is drawn:
  // its box moved by the glide and narrowed by its clip.
  await page.evaluate(() => {
    const log = {
      reflow: new Set<string>(),
      grow: new Set<string>(),
      footprints: 0,
      drawn: null as null | { id: string; left: number; right: number }[],
    };
    (window as Window & { removal?: typeof log }).removal = log;
    const layer = document.querySelector(".comparison-exit-layer")!;
    const drawn = () =>
      [...document.querySelectorAll<HTMLElement>("thead th[data-column]")].map(
        (th) => {
          const box = th.getBoundingClientRect();
          const inset = /inset\(([^)]*)\)/.exec(getComputedStyle(th).clipPath);
          const right = inset ? parseFloat(inset[1].split(" ")[1]) : 0;
          return {
            id: th.dataset.column!,
            left: box.left,
            right: box.right - Math.max(0, right),
          };
        },
      );
    new MutationObserver((records) => {
      for (const record of records) {
        const el = record.target as HTMLElement;
        if (record.type === "attributes" && el.hasAttribute("data-reflow"))
          log.reflow.add(el.dataset.column!);
        if (record.type === "attributes" && el.hasAttribute("data-grow")) {
          log.grow.add(el.dataset.column!);
          if (!log.drawn) {
            log.drawn = [];
            requestAnimationFrame(() => (log.drawn = drawn()));
          }
        }
        for (const node of record.addedNodes)
          if (
            node instanceof HTMLElement &&
            node.classList.contains("comparison-column-exit") &&
            !("probe" in node.dataset)
          ) {
            log.footprints += 1;
            const copy = node.cloneNode() as HTMLElement;
            copy.dataset.probe = "copy";
            copy.style.animation = "none";
            layer.append(copy);
          }
      }
    }).observe(document.querySelector(".comparison-view")!, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-reflow", "data-grow"],
    });
  });
  const remove = page.getByRole("button", {
    name: "Remove Terminal-Bench 4.0 from comparison",
    exact: true,
  });
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".comparison-membership-table thead th[data-column]"),
  ).toHaveCount(3);
  // Focus stays on the neighbour that took the column's place.
  await expect(
    page.getByRole("button", {
      name: "Remove SWE-bench Pro — Public from comparison",
      exact: true,
    }),
  ).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as Window & { removal?: { drawn: unknown[] | null } })
            .removal!.drawn?.length ?? 0,
      ),
    )
    .toBe(3);
  const log = await page.evaluate(() => {
    const removal = (
      window as Window & {
        removal?: {
          reflow: Set<string>;
          grow: Set<string>;
          footprints: number;
          drawn: { id: string; left: number; right: number }[];
        };
      }
    ).removal!;
    return {
      reflow: [...removal.reflow].sort(),
      grow: [...removal.grow].sort(),
      footprints: removal.footprints,
      drawn: removal.drawn,
    };
  });
  // Only the columns that moved crossfade; the one left of the removed
  // column, and the domain column, stay still.
  expect(log.reflow).toEqual(["B0001", "B0007"]);
  expect(log.footprints).toBe(1);
  // The moved columns, already at their new width, are drawn inside boxes
  // running from their old edges to their new ones: side by side they meet
  // edge to edge, and neither reaches over the other's name or button.
  expect(log.grow).toEqual(["B0001", "B0007"]);
  for (let i = 1; i < log.drawn.length; i += 1)
    expect(
      log.drawn[i - 1].right,
      JSON.stringify(log.drawn),
    ).toBeLessThanOrEqual(log.drawn[i].left + 1);
  // The footprint is neutral: no amber, no near-amber, and aria-hidden.
  await expect(page.locator(".comparison-column-exit[data-probe]")).toHaveCount(
    1,
  );
  expect(await amberScan(page, ".comparison-exit-layer")).toEqual([]);
  await expect(page.locator(".comparison-exit-layer")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await page
    .locator(".comparison-column-exit[data-probe]")
    .evaluate((el) => el.remove());
  // It leaves on its timer, and the crossfade marks with it.
  await expect(page.locator(".comparison-column-exit")).toHaveCount(0);
  await expect(page.locator("[data-reflow]")).toHaveCount(0);

  // Removing the rest one by one: focus is never lost to the page body,
  // and the last removal lands on the empty lab's heading.
  for (let left = 3; left > 0; left -= 1) {
    await page.keyboard.press("Enter");
    if (left > 1)
      await expect(
        page.locator(".comparison-membership-table thead th[data-column]"),
      ).toHaveCount(left - 1);
    const focused = await page.evaluate(() => ({
      body: document.activeElement === document.body,
      remove: Boolean(document.activeElement?.matches("[data-remove]")),
      empty: Boolean(document.activeElement?.matches(".comparison-empty h2")),
    }));
    expect(focused.body).toBe(false);
    expect(left > 1 ? focused.remove : focused.empty).toBe(true);
  }
  await expect(page.locator(".comparison-empty h2")).toBeFocused();

  expect(errors).toEqual([]);
});

/** Waits until nothing in the lab is animating. */
const stillLab = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .querySelector(".comparison-view")!
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === "running").length,
      ),
    )
    .toBe(0);

/** What the first frame after a removal draws (see removeAndRead). */
type FirstFrame = {
  drawn: { id: string; left: number; right: number }[];
  cut: number;
  focus: string | null;
  hitsItself: boolean;
  underFootprint: string[];
  grow: string[];
  reflow: string[];
  swap: string[];
  plateGlides: number;
  plateOverlaps: string[];
  plateOpacity: number;
  plateFades: string[];
  keys: { id: string; text: string; rekeyed: boolean }[];
};

/**
 * Removes a record with its drawn remove button and reads the first frame
 * of what follows: where each column is drawn (moved by its glide, trimmed
 * by its clip); how far any text or control of a column held to its
 * neighbour is drawn past that column's visible edge; whether the focused
 * button is what a pointer at its centre would hit; any text drawn under a
 * removed column's footprint; and, for keyed plates, any glide, any two
 * plates drawn over each other, and the faintest plate.
 */
const removeAndRead = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<FirstFrame>((resolve) => {
        const shown = (el: Element) => el.getClientRects().length > 0;
        [
          ...document.querySelectorAll<HTMLElement>(
            `.comparison-view [data-remove="${id}"]`,
          ),
        ]
          .find(shown)!
          .click();
        requestAnimationFrame(() => {
          const inset = (el: Element) => {
            const m = /inset\(([^)]*)\)/.exec(getComputedStyle(el).clipPath);
            if (!m) return 0;
            const v = m[1].trim().split(/\s+/).map(parseFloat);
            return Math.max(0, v.length === 1 ? v[0] : v[1]);
          };
          const drawn = [
            ...document.querySelectorAll<HTMLElement>("thead th[data-column]"),
          ]
            .filter(shown)
            .map((th) => {
              const box = th.getBoundingClientRect();
              return {
                id: th.dataset.column!,
                left: box.left,
                right: box.right - inset(th),
              };
            });
          const texts = (root: Element) => {
            const rects: { rect: DOMRect; node: Text }[] = [];
            const walker = document.createTreeWalker(
              root,
              NodeFilter.SHOW_TEXT,
            );
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              if (
                !n.textContent?.trim() ||
                n.parentElement?.closest(".sr-only")
              )
                continue;
              const range = document.createRange();
              range.selectNodeContents(n);
              for (const rect of range.getClientRects())
                if (rect.width) rects.push({ rect, node: n as Text });
            }
            return rects;
          };
          let cut = 0;
          for (const cell of document.querySelectorAll<HTMLElement>(
            "[data-column][data-grow]",
          )) {
            if (!shown(cell)) continue;
            const edge = cell.getBoundingClientRect().right - inset(cell);
            for (const { rect } of texts(cell))
              cut = Math.max(cut, rect.right - edge);
            for (const control of cell.querySelectorAll("button"))
              cut = Math.max(cut, control.getBoundingClientRect().right - edge);
          }
          const focused = document.activeElement as HTMLElement;
          const box = focused.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          );
          const underFootprint: string[] = [];
          const table = document.querySelector(".comparison-membership-table")!;
          for (const footprint of document.querySelectorAll<HTMLElement>(
            ".comparison-column-exit",
          )) {
            const f = footprint.getBoundingClientRect();
            for (const { rect, node } of texts(table)) {
              const x = Math.max(rect.left, f.left) + 1;
              const y = rect.top + rect.height / 2;
              if (
                x > Math.min(rect.right, f.right) ||
                y < f.top ||
                y > f.bottom
              )
                continue;
              if (y < 70 || y > innerHeight) continue;
              const stack = document.elementsFromPoint(x, y);
              const at = stack.indexOf(footprint);
              const own = stack.indexOf(node.parentElement!);
              if (at >= 0 && own >= 0 && at < own)
                underFootprint.push(node.textContent!.trim());
            }
          }
          const plates = [
            ...document.querySelectorAll<HTMLElement>(".cl-phone-plate"),
          ].filter(shown);
          const boxes = plates.map((li) => li.getBoundingClientRect());
          const plateOverlaps: string[] = [];
          boxes.forEach((a, i) =>
            boxes.slice(i + 1).forEach((b, j) => {
              const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (w > 1 && h > 1)
                plateOverlaps.push(
                  `${plates[i].dataset.flip} ${plates[i + 1 + j].dataset.flip}`,
                );
            }),
          );
          const ids = (selector: string, key: string) => [
            ...new Set(
              [...document.querySelectorAll<HTMLElement>(selector)].map(
                (el) => el.dataset[key]!,
              ),
            ),
          ];
          resolve({
            drawn,
            cut,
            focus: focused.getAttribute("aria-label"),
            hitsItself: !!hit && (hit === focused || focused.contains(hit)),
            underFootprint,
            grow: ids("[data-grow]", "column").sort(),
            reflow: ids("[data-reflow]", "column").sort(),
            swap: ids(".cl-phone-plate[data-swap]", "flip").sort(),
            plateGlides: plates
              .flatMap((li) => li.getAnimations())
              .filter((a) => !("animationName" in a)).length,
            plateOverlaps,
            plateOpacity: Math.min(
              1,
              ...plates.map((li) => Number(getComputedStyle(li).opacity)),
            ),
            plateFades: plates
              .filter((li) =>
                li
                  .getAnimations()
                  .some(
                    (a) => (a as CSSAnimation).animationName === "cl-reflow",
                  ),
              )
              .map((li) => li.dataset.flip!)
              .sort(),
            keys: plates.map((li) => {
              const key = li.querySelector<HTMLElement>(".cl-key")!;
              return {
                id: li.dataset.flip!,
                text: key.textContent!,
                rekeyed: key.hasAttribute("data-rekey"),
              };
            }),
          });
        });
      }),
    id,
  );

/** Each column ends at or before the next one's drawn left edge. */
const edgeToEdge = (drawn: FirstFrame["drawn"]) => {
  for (let i = 1; i < drawn.length; i += 1)
    expect(drawn[i - 1].right, JSON.stringify(drawn)).toBeLessThanOrEqual(
      drawn[i].left + 1,
    );
};

/** The table's frame says it scrolls only when it does, and fades no edge it need not. */
const frameAtRest = (page: Page) =>
  page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>(
      ".comparison-matrix-scroll",
    )!;
    return {
      overflow: frame.scrollWidth - frame.clientWidth,
      tabindex: frame.getAttribute("tabindex"),
      label: frame.getAttribute("aria-label"),
      mask: getComputedStyle(frame).maskImage,
    };
  });

test("removing the last record holds each widened column to its neighbour, so nothing is cut or covered and the focused button stays whole", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openLab(page, FOUR, 1440);
  await arriveAll(page);
  await page.locator(".comparison-membership-table").scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await stillLab(page);
  // The columns before the last one widen and move right; the first one
  // widens where it stands. Each is held to the column drawn beside it
  // (the first one included, which has no glide of its own), and its
  // content is laid out inside what is drawn: nothing is cut, nothing is
  // drawn over a neighbour or under the footprint, and the remove button
  // that takes focus is whole and on top at its own centre.
  const frame = await removeAndRead(page, "B0001");
  expect(frame.focus).toBe("Remove SWE-bench Pro — Public from comparison");
  expect(frame.hitsItself).toBe(true);
  expect(frame.reflow).toEqual(["B0007", "B0125"]);
  expect(frame.grow).toEqual(["B0070", "B0125"]);
  edgeToEdge(frame.drawn);
  expect(frame.cut).toBeLessThanOrEqual(0.5);
  expect(frame.underFootprint).toEqual([]);
  await stillLab(page);
  await expect(
    page.locator("[data-grow], [data-reflow], [data-gliding]"),
  ).toHaveCount(0);
  // Back at rest the frame has nothing to scroll and says so.
  expect(await frameAtRest(page)).toEqual({
    overflow: 0,
    tabindex: null,
    label: "Capability membership table",
    mask: "none",
  });
  // A removal from the middle: the columns after it widen as they slide
  // left, and the last one, still drawn at its old place, never makes the
  // frame scroll on the way.
  const middle = await removeAndRead(page, "B0125");
  expect(middle.focus).toBe("Remove SWE-bench Pro — Public from comparison");
  expect(middle.hitsItself).toBe(true);
  expect(middle.grow).toEqual(["B0007"]);
  edgeToEdge(middle.drawn);
  expect(middle.cut).toBeLessThanOrEqual(0.5);
  expect(middle.underFootprint).toEqual([]);
  await stillLab(page);
  expect(await frameAtRest(page)).toEqual({
    overflow: 0,
    tabindex: null,
    label: "Capability membership table",
    mask: "none",
  });
  expect(errors).toEqual([]);
});

test("removing a record on a phone glides the plates after it up and crossfades only the column that moved", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openLab(page, THREE, 390);
  // On a phone the records are keyed plates. Removing the second one: the
  // plates after it glide up by one plate into its place and the first
  // stays still; in the keyed table the domain column takes the freed
  // width, so the first column is the one that moves (and crossfades) and
  // the columns after the removed one stay where they are.
  await relab(page, FOUR, 390);
  await expect(page.locator(LAB)).toHaveAttribute("data-layout", "keyed");
  await page.locator(".cl-phone-plate").nth(1).scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .querySelector(".comparison-view")!
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === "running").length,
      ),
    )
    .toBe(0);
  const phone = await page.evaluate(
    () =>
      new Promise<{
        plates: Record<string, string[]>;
        heads: Record<string, string[]>;
        reflow: string[];
        rising: boolean;
        clip: string;
      }>((resolve) => {
        const reflow = new Set<string>();
        new MutationObserver((records) => {
          for (const record of records) {
            const el = record.target as HTMLElement;
            if (el.hasAttribute("data-reflow")) reflow.add(el.dataset.column!);
          }
        }).observe(document.querySelector(".comparison-view")!, {
          subtree: true,
          attributes: true,
          attributeFilter: ["data-reflow"],
        });
        const glides = (el: Element) =>
          el
            .getAnimations()
            .filter((a) => a.playState === "running" && !("animationName" in a))
            .map((a) =>
              String(
                (a.effect as KeyframeEffect).getKeyframes()[0].transform ?? "",
              ),
            );
        const list = document.querySelector<HTMLElement>(".comparison-plates")!;
        document
          .querySelector<HTMLElement>('.cl-phone-plate [data-remove="B0125"]')!
          .click();
        const read = () => {
          const plates = [
            ...document.querySelectorAll<HTMLElement>(".cl-phone-plate"),
          ];
          if (plates.length !== 3) return requestAnimationFrame(read);
          resolve({
            plates: Object.fromEntries(
              plates.map((li) => [li.dataset.flip!, glides(li)]),
            ),
            heads: Object.fromEntries(
              [
                ...document.querySelectorAll<HTMLElement>(
                  "thead th[data-column]",
                ),
              ].map((th) => [th.dataset.column!, glides(th)]),
            ),
            reflow: [...reflow].sort(),
            // The list is drawn inside its own box while its plates rise,
            // so the last one never covers the table's head under it.
            rising: list.hasAttribute("data-rising"),
            clip: getComputedStyle(list).clipPath,
          });
        };
        requestAnimationFrame(read);
      }),
  );
  expect(phone.plates.B0070).toEqual([]);
  for (const id of ["B0007", "B0001"]) {
    expect(phone.plates[id], id).toHaveLength(1);
    // Straight up by one plate's height, never a trip from elsewhere.
    const [dx, dy] = offsetOf(phone.plates[id][0]);
    expect(Math.abs(dx), id).toBeLessThan(1);
    expect(dy, id).toBeGreaterThan(60);
    expect(dy, id).toBeLessThan(200);
    expect(phone.heads[id], id).toEqual([]);
  }
  expect(phone.heads.B0070).toHaveLength(1);
  expect(Math.abs(offsetOf(phone.heads.B0070[0])[0])).toBeLessThanOrEqual(41);
  expect(phone.reflow).toEqual(["B0070"]);
  expect(phone.rising).toBe(true);
  expect(phone.clip).toMatch(/^inset\(-48px -48px 0px/);
  await expect(page.locator("[data-rising]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("removing a record from a crowded wide lab crossfades each plate in its slot, renumbers its key and keeps the columns edge to edge", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openLab(page, SIX, 1024);
  await expect(page.locator(LAB)).toHaveAttribute("data-layout", "keyed");
  await arriveAll(page);
  await page.locator(".comparison-plates").scrollIntoViewIfNeeded();
  await stillLab(page);
  // Removing the first record from a grid of two: every slot after it now
  // holds another record. A plate travelling to its new slot would cross
  // the plates beside it (a plate rising a row passes over the ones sliding
  // along it), so instead each slot crossfades in place from .4, the swap
  // verb: no plate is ever drawn over another, none is hidden, and the
  // focused remove button is whole from the first frame.
  const frame = await removeAndRead(page, "B0125");
  expect(frame.plateGlides).toBe(0);
  expect(frame.plateOverlaps).toEqual([]);
  expect(frame.plateOpacity).toBeGreaterThanOrEqual(0.4 - 0.01);
  const after = ["B0007", "B0070", "B0168", "B0435", "B0474"];
  expect(frame.swap).toEqual(after);
  expect(frame.plateFades).toEqual(after);
  // Every plate was renumbered: its key is new and crossfades with it.
  expect(frame.keys.map((k) => k.text)).toEqual(["1", "2", "3", "4", "5"]);
  for (const key of frame.keys) expect(key.rekeyed, key.id).toBe(true);
  expect(frame.focus).toBe("Remove SWE-bench Pro — Public from comparison");
  expect(frame.hitsItself).toBe(true);
  // In the keyed table every column moved and widened: each is held to the
  // column drawn beside it, so they meet edge to edge, and nothing in them
  // is cut or drawn under the footprint.
  expect(frame.grow).toEqual(after);
  edgeToEdge(frame.drawn);
  expect(frame.cut).toBeLessThanOrEqual(0.5);
  expect(frame.underFootprint).toEqual([]);
  await stillLab(page);
  await expect(
    page.locator("[data-rekey], [data-grow], [data-reflow], [data-swap]"),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a removal that changes the layout fades the new arrangement in instead of gliding", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openLab(page, SIX, 1440);
  await expect(page.locator(LAB)).toHaveAttribute("data-layout", "keyed");
  await arriveAll(page);
  await page.locator(".comparison-membership").scrollIntoViewIfNeeded();
  await stillLab(page);
  // Six records at 1440 are keyed; five fit on column plates. No column or
  // plate keeps a place it had, so nothing glides, no footprint marks a
  // place that is gone, and the plates and the table fade in where they are.
  const after = await page.evaluate(
    () =>
      new Promise<{
        layout: string;
        glides: number;
        footprints: number;
        relayout: boolean;
        fading: string[];
        focused: string | null;
      }>((resolve) => {
        document
          .querySelector<HTMLElement>('.cl-phone-plate [data-remove="B0007"]')!
          .click();
        requestAnimationFrame(() => {
          const panel = document.querySelector<HTMLElement>(
            ".comparison-membership",
          )!;
          resolve({
            layout:
              document.querySelector<HTMLElement>(".comparison-view")!.dataset
                .layout!,
            glides: [
              ...panel.querySelectorAll("[data-column], .cl-phone-plate"),
            ]
              .flatMap((el) => el.getAnimations())
              .filter(
                (a) => !("animationName" in a) && a.playState === "running",
              ).length,
            footprints: document.querySelectorAll(".comparison-column-exit")
              .length,
            relayout: panel.hasAttribute("data-relayout"),
            fading: [
              ...panel.querySelectorAll<HTMLElement>(
                ".comparison-matrix-scroll",
              ),
            ]
              .flatMap((el) => el.getAnimations())
              .map((a) => (a as CSSAnimation).animationName),
            focused: document.activeElement?.getAttribute("aria-label") ?? null,
          });
        });
      }),
  );
  expect(after).toEqual({
    layout: "plates",
    glides: 0,
    footprints: 0,
    relayout: true,
    fading: ["cl-relayout"],
    focused: "Remove DesignArena — Overall Frontend from comparison",
  });
  await stillLab(page);
  await expect(page.locator("[data-relayout]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the tray reserves its own height so the page end stays reachable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openCatalog(page, THREE, 1440);
  const tray = page.locator(".compare-tray");
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(tray).toBeVisible();
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect
      .poll(() =>
        page.evaluate(() => {
          const main = document.querySelector(".main-content")!;
          const trayBox = document
            .querySelector(".compare-tray")!
            .getBoundingClientRect();
          const reserved = parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue(
              "--tray-h",
            ),
          );
          const footer = document
            .querySelector(".workspace-footer")!
            .getBoundingClientRect();
          const hit = document.elementFromPoint(
            footer.left + footer.width / 2,
            footer.top + footer.height / 2,
          );
          return {
            reservesTray: reserved === Math.ceil(trayBox.height),
            padding:
              parseFloat(getComputedStyle(main).paddingBottom) ===
              reserved + 24,
            footer: Boolean(hit?.closest(".workspace-footer")),
          };
        }),
      )
      .toEqual({ reservesTray: true, padding: true, footer: true });
    expect(await targets(page, ".compare-tray")).toEqual([]);
    expect(await textFloor(page, ".compare-tray")).toEqual([]);
    // The tray's Compare selected is the catalog view's one amber primary;
    // its words read at 4.5:1 in both themes.
    for (const theme of ["dark", "light"] as const) {
      await setTheme(page, theme);
      await page.mouse.move(0, 0);
      expect(
        await amberScan(page, ".compare-tray", {
          allow: ".compare-tray .button.primary",
        }),
        `${width}px ${theme}`,
      ).toEqual([]);
      await markText(page, ".compare-tray");
      const text = await contrastOf(page, ".compare-tray [data-audit-text]");
      expect(
        text.min,
        `${width}px ${theme} ${JSON.stringify(text.items.filter((i) => i.ratio < 4.5).slice(0, 3))}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    await setTheme(page, "dark");
    const primaries = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".button.primary")]
        .filter((el) => el.checkVisibility())
        .map((el) => el.textContent!.trim()),
    );
    expect(primaries).toEqual(["Compare selected"]);
  }

  expect(errors).toEqual([]);
});

test("on a phone the tray is one row that discloses its records, and it rises and lowers with a slide", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openCatalog(page, THREE, 390);
  const tray = page.locator(".compare-tray");
  await expect(tray).toBeVisible();
  // A phone shows one 56px row; the records open above it on request and
  // the reservation follows the tray's height.
  await page.setViewportSize({ width: 390, height: 900 });
  const toggle = page.getByRole("button", {
    name: "Show selected records",
    exact: true,
  });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const chips = page.locator(".compare-tray-chips");
  await expect(chips).toBeHidden();
  const row = await page.locator(".compare-tray-row").boundingBox();
  expect(row!.height).toBeLessThanOrEqual(57);
  for (const name of ["Clear", "Compare selected"])
    await expect(tray.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(toggle).toHaveAttribute(
    "aria-controls",
    (await chips.getAttribute("id"))!,
  );
  const closed = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(chips).toBeVisible();
  for (const name of [
    "Terminal-Bench 4.0",
    "SWE-bench Pro — Public",
    "DesignArena — Overall Frontend",
  ]) {
    const chip = tray.getByRole("button", {
      name: `Remove ${name} from comparison`,
      exact: true,
    });
    await expect(chip).toBeInViewport({ ratio: 1 });
  }
  await expect
    .poll(() =>
      page.evaluate(() => {
        const box = document
          .querySelector(".compare-tray")!
          .getBoundingClientRect();
        return (
          getComputedStyle(document.documentElement).getPropertyValue(
            "--tray-h",
          ) === `${Math.ceil(box.height)}px`
        );
      }),
    )
    .toBe(true);
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
    ),
  ).not.toBe(closed);
  // Chip dots draw the domain ink through .ev-ink.
  const dots = await page
    .locator(".compare-item .legend-dot")
    .evaluateAll((els) =>
      els.map(
        (el) =>
          el.classList.contains("ev-ink") &&
          getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)",
      ),
    );
  expect(dots).toEqual([true, true, true]);
  // A chip removed from the keyboard hands focus to the next chip.
  await tray
    .getByRole("button", {
      name: "Remove Terminal-Bench 4.0 from comparison",
      exact: true,
    })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    tray.getByRole("button", {
      name: "Remove SWE-bench Pro — Public from comparison",
      exact: true,
    }),
  ).toBeFocused();
  await toggle.click();
  await expect(chips).toBeHidden();

  // Clearing lowers the tray away and leaves focus on the page's title;
  // with nothing to reserve, --tray-h is 0.
  await tray.getByRole("button", { name: "Clear", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(tray).toHaveCount(0);
  await expect(page.locator(".page-title")).toBeFocused();
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
    ),
  ).toBe("0px");
  // The first record collected raises it again from the bottom edge: a
  // slide, nothing else.
  await page
    .getByRole("textbox", { name: "Search benchmark catalog" })
    .fill("B0125");
  const risen = page.waitForFunction(() => {
    const el = document.querySelector(".compare-tray");
    if (el?.getAttribute("data-state") !== "enter") return null;
    const rise = el.getAnimations()[0];
    if (!rise) return null;
    return (rise.effect as KeyframeEffect).getKeyframes().map((frame) =>
      Object.keys(frame)
        .filter(
          (key) =>
            !["offset", "computedOffset", "easing", "composite"].includes(key),
        )
        .join(","),
    );
  });
  await page
    .getByRole("checkbox", { name: "Compare Terminal-Bench 4.0", exact: true })
    .check();
  const properties = (await (await risen).jsonValue()) as string[];
  expect(properties.length).toBeGreaterThan(0);
  expect(properties.every((keys) => keys === "translate")).toBe(true);
  await expect(tray).toHaveAttribute("data-state", "rest");

  // Collecting a record re-renders the whole page; when a long task holds
  // the slide's first frame back past the tray's timer, the tray still
  // rises: it rests only once its slide has played.
  await tray.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(tray).toHaveCount(0);
  const late = await page.evaluate(
    () =>
      new Promise<{ restAfter: number; played: number }>((resolve) => {
        const box = [
          ...document.querySelectorAll<HTMLInputElement>(
            'input[type="checkbox"]',
          ),
        ].find(
          (input) =>
            input.getAttribute("aria-label") === "Compare Terminal-Bench 4.0",
        )!;
        box.click();
        // Once the page has rendered the new record (React flushes in a
        // microtask), a long task longer than the slide holds back the
        // first frame.
        queueMicrotask(() => {
          const until = performance.now() + 450;
          while (performance.now() < until) {
            /* busy */
          }
          let firstFrame = 0;
          let played = 0;
          requestAnimationFrame(() => (firstFrame = performance.now()));
          const tray = document.querySelector<HTMLElement>(".compare-tray")!;
          const watch = () => {
            const rise = tray
              .getAnimations()
              .find((a) => (a as CSSAnimation).animationName === "ct-enter");
            if (rise) played = Math.max(played, Number(rise.currentTime) || 0);
            if (tray.dataset.state === "rest")
              resolve({ restAfter: performance.now() - firstFrame, played });
            else requestAnimationFrame(watch);
          };
          requestAnimationFrame(watch);
        });
      }),
  );
  expect(late.restAfter).toBeGreaterThan(250);
  expect(late.played).toBeGreaterThan(200);

  expect(errors).toEqual([]);
});

test("instrument views that show the tray reserve its height over their own foot; a view without a tray keeps its own", async ({
  page,
}) => {
  const errors = await openCatalog(page, THREE, 1024);
  const tray = page.locator(".compare-tray");
  await expect(tray).toBeVisible();
  // The instrument views that show the tray reserve it too, over their own
  // foot; a view without a tray keeps its own foot and reserves nothing.
  const pageEnd = () =>
    page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const main = document.querySelector(".main-content")!;
      const footer = document
        .querySelector(".workspace-footer")!
        .getBoundingClientRect();
      const hit = document.elementFromPoint(
        footer.left + footer.width / 2,
        footer.top + footer.height / 2,
      );
      return {
        reserved: getComputedStyle(document.documentElement).getPropertyValue(
          "--tray-h",
        ),
        padding: getComputedStyle(main).paddingBottom,
        footer: Boolean(hit?.closest(".workspace-footer")),
        marked: document.documentElement.hasAttribute("data-compare-tray"),
      };
    });
  await page.setViewportSize({ width: 1024, height: 900 });
  for (const view of ["reviews", "journal", "observatory"]) {
    await page.goto(`/?view=${view}`);
    await expect(tray).toBeVisible();
    await expect
      .poll(
        async () => {
          const end = await pageEnd();
          return (
            end.marked &&
            end.footer &&
            parseFloat(end.padding) === parseFloat(end.reserved) + 24
          );
        },
        { message: view, timeout: 15_000 },
      )
      .toBe(true);
  }
  await page.goto("/?view=compare");
  await expect(page.locator(LAB)).toBeVisible();
  const bare = await pageEnd();
  expect(bare.marked).toBe(false);
  expect(bare.reserved).toBe("0px");
  expect(parseFloat(bare.padding)).toBeGreaterThanOrEqual(28);

  expect(errors).toEqual([]);
});

test("a wide tray keeps its records beside the label, on a line of their own, or folded, so no tablet gives the tray a third of its screen", async ({
  page,
}) => {
  const errors = await openCatalog(page, SIX, 1024);
  const tray = page.locator(".compare-tray");
  const chips = page.locator(".compare-tray-chips");
  const toggle = page.getByRole("button", {
    name: "Show selected records",
    exact: true,
  });
  // Six records on a tablet would stack the chips three lines deep, and no
  // full-width line holds them either: the tray folds to one row, like a
  // phone's, and discloses them on request, each named in full.
  await expect(tray).toBeVisible();
  await expect(tray).toHaveAttribute("data-fold", "");
  expect((await tray.boundingBox())!.height).toBeLessThanOrEqual(64);
  await expect(chips).toBeHidden();
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(chips).toBeVisible();
  const opened = await page.evaluate(() => ({
    reserved: getComputedStyle(document.documentElement).getPropertyValue(
      "--tray-h",
    ),
    height: Math.ceil(
      document.querySelector(".compare-tray")!.getBoundingClientRect().height,
    ),
    cut: [
      ...document.querySelectorAll<HTMLElement>(
        ".compare-item, .compare-item-name",
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent),
  }));
  expect(opened.cut).toEqual([]);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
      ),
    )
    .toBe(`${opened.height}px`);
  for (const chip of await tray.locator(".compare-item button").all())
    await expect(chip).toBeInViewport({ ratio: 1 });
  expect(await targets(page, ".compare-tray")).toEqual([]);
  // Three records at 1280 would need three lines beside the label, but one
  // full-width line holds them: they take that line above the row, every
  // name in sight, with no disclosure.
  await page.evaluate(
    (ids) => localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
    THREE,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  await expect(tray).toBeVisible();
  await expect(tray).toHaveAttribute("data-stack", "");
  await expect(tray).not.toHaveAttribute("data-fold", "");
  await expect(chips).toBeVisible();
  await expect(toggle).toBeHidden();
  const stacked = await page.evaluate(() => {
    const tray = document
      .querySelector(".compare-tray")!
      .getBoundingClientRect();
    const items = [...document.querySelectorAll(".compare-item")].map((el) =>
      el.getBoundingClientRect(),
    );
    const row = document
      .querySelector(".compare-tray .button.primary")!
      .getBoundingClientRect();
    return {
      lines: new Set(items.map((r) => Math.round(r.top))).size,
      inside: items.every(
        (r) => r.left >= tray.left && r.right <= tray.right + 0.5,
      ),
      above: items.every((r) => r.bottom <= row.top),
      height: tray.height,
    };
  });
  expect(stacked).toMatchObject({ lines: 1, inside: true, above: true });
  expect(stacked.height).toBeLessThanOrEqual(112);
  expect(await targets(page, ".compare-tray")).toEqual([]);
  // Where two lines beside the label hold them (Benchmark intelligence at
  // 1440), the records stay in the row.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?view=reviews");
  await expect(tray).toBeVisible();
  await expect(tray).not.toHaveAttribute("data-fold", "");
  await expect(tray).not.toHaveAttribute("data-stack", "");
  await expect(chips).toBeVisible();
  expect((await tray.boundingBox())!.height).toBeLessThanOrEqual(100);
  expect(errors).toEqual([]);
});

test("the presence chart's head contains its largest count", async ({
  page,
}) => {
  const errors = await openLab(
    page,
    ["B0125", "B0168", "B0070", "B0435"],
    1440,
  );
  const measure = () =>
    page.evaluate(() => {
      const head = document.querySelector<HTMLElement>(
        ".mention-chart .ev-head",
      )!;
      const tracks = [
        ...document.querySelectorAll<HTMLElement>(".mention-track"),
      ];
      const lane = tracks[0].getBoundingClientRect();
      const max = Number(head.dataset.scaleMax);
      const labels = [...head.querySelectorAll(".ev-head-label")].map((l) =>
        Number(l.textContent!.replace(/,/g, "")),
      );
      const ticks = [
        ...head.querySelectorAll<HTMLElement>(".ev-head-tick"),
      ].map((tick) => ({
        value: Number(tick.textContent!.replace(/,/g, "")),
        x: tick.getBoundingClientRect().left,
      }));
      return {
        max,
        words: head.querySelector(".ev-head-words")!.textContent,
        direction: head.dataset.direction,
        lastLabel: labels.at(-1),
        tickOffsets: ticks.map((t) =>
          Math.abs(t.x - (lane.left + (t.value / max) * lane.width)),
        ),
        rows: tracks.map((track) => {
          const count = Number(track.dataset.count);
          const box = track.getBoundingClientRect();
          const mark = track.querySelector(".mention-bar, .mention-rule");
          return {
            count,
            lane: box.width,
            laneLeft: box.left,
            bar: mark ? mark.getBoundingClientRect().width : 0,
            barLeft: mark ? mark.getBoundingClientRect().left : box.left,
            zero: Boolean(track.querySelector(".mention-zero")),
            label: track.querySelector("b")!.textContent,
          };
        }),
      };
    });
  const check = async () => {
    const m = await measure();
    const largest = Math.max(...m.rows.map((r) => r.count));
    expect(m.max).toBeGreaterThanOrEqual(largest);
    expect(m.lastLabel).toBe(m.max);
    expect(m.words).toBe("count · not a ranking");
    expect(m.words).not.toMatch(/better/);
    expect(m.direction).toBe("count");
    for (const offset of m.tickOffsets) expect(offset).toBeLessThanOrEqual(1);
    for (const row of m.rows) {
      expect(row.label).toBe(String(row.count));
      // A true zero is a tick and a printed 0, never a bar.
      expect(row.zero).toBe(row.count === 0);
      expect(Math.abs(row.barLeft - row.laneLeft)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(row.bar - (row.count / m.max) * row.lane),
      ).toBeLessThanOrEqual(1);
    }
    return m;
  };
  // Measured at rest: the chart's panel has arrived and its bars have
  // grown (a bar mid-grow is drawn scaled).
  const settled = () => arriveAll(page);
  await settled();
  const first = await check();
  expect(first.max).toBe(8);
  // Removing the record with the largest count re-scales the head, and the
  // bars are drawn on the new scale.
  await page
    .getByRole("button", {
      name: "Remove GDPval-AA v2 from comparison",
      exact: true,
    })
    .click();
  await expect(page.locator(".mention-chart .ev-head")).toHaveAttribute(
    "data-scale-max",
    "5",
  );
  await settled();
  await check();
  await expect(page.locator(".mention-chart")).toHaveAccessibleName(
    /^Report presence, a count, not a ranking\. .*CharXiv: 5 mentions in 3 distinct reports/,
  );
  expect(errors).toEqual([]);
});

test("reduced motion shows the final lab at once and removes the tray immediately", async ({
  page,
}) => {
  const errors = await openCatalog(page, THREE, 1440);
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await page.evaluate(
        (ids) =>
          localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
        THREE,
      );
      await page.goto("/?view=explore&map=network");
      await page
        .getByRole("button", { name: "Compare selected", exact: true })
        .click();
      await expect(page.locator(".comparison-membership")).toBeVisible();
      await checkpoint("arrive");
      // Final at once: every mark at rest, no block waiting.
      expect(
        await page.evaluate(() => ({
          marks: [
            ...document.querySelectorAll(".membership-indicator.present"),
          ].every((m) => getComputedStyle(m).opacity === "1"),
          pending: document.querySelectorAll(".reveal-pending").length,
        })),
      ).toEqual({ marks: true, pending: 0 });
      await page
        .getByRole("button", {
          name: "Remove Terminal-Bench 4.0 from comparison",
          exact: true,
        })
        .click();
      await checkpoint("remove");
      expect(
        await page.evaluate(() => ({
          footprints: document.querySelectorAll(".comparison-column-exit")
            .length,
          reflow: document.querySelectorAll("[data-reflow]").length,
        })),
      ).toEqual({ footprints: 0, reflow: 0 });
    },
    { probes: [{ selector: ".mention-track b" }] },
  );
  expect(errors).toEqual([]);
});

test("reduced motion removes the last tray record and the last lab record in the same frame", async ({
  page,
}) => {
  const errors = await openCatalog(page, THREE, 1440);
  await reducedMotionPass(page, async (checkpoint) => {
    // The last record out of the tray takes the tray with it, in the
    // same frame.
    await page.evaluate(
      (ids) => localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
      THREE,
    );
    await page.goto("/?view=explore&map=network");
    await expect(page.locator(".compare-tray")).toBeVisible();
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    expect(
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              resolve({
                tray: document.querySelectorAll(".compare-tray").length,
                reserved: getComputedStyle(
                  document.documentElement,
                ).getPropertyValue("--tray-h"),
              }),
            ),
          ),
      ),
    ).toEqual({ tray: 0, reserved: "0px" });
    await checkpoint("tray cleared");
    // And the last record out of the lab leaves no footprint.
    await page.evaluate(() =>
      localStorage.setItem("unibench-comparison", JSON.stringify(["B0125"])),
    );
    await page.goto("/?view=compare");
    await page
      .getByRole("button", {
        name: "Remove Terminal-Bench 4.0 from comparison",
        exact: true,
      })
      .click();
    expect(
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              resolve({
                footprints: document.querySelectorAll(".comparison-column-exit")
                  .length,
                empty:
                  document.activeElement?.matches(".comparison-empty h2") ??
                  false,
              }),
            ),
          ),
      ),
    ).toEqual({ footprints: 0, empty: true });
    await checkpoint("lab emptied");
  });
  expect(errors).toEqual([]);
});
