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
  toSrgb,
} from "./helpers/audit";

// The Journal's evidence, upgraded: covers that never cut a cell, the
// roundup's release dateline on a count head that contains its data, each
// kind of cell without a number kept apart in words and marks, a labelled
// report matrix with a keyboard table of every cell, best results readable
// on phones, typographic article covers, a post's title travelling into its
// heading, and amber kept for place, selection, progress and the primary
// action.
test.describe.configure({ mode: "parallel" });
test.setTimeout(90_000);

const INDEX = "/dashboard?view=journal";
const ROUNDUP = "/dashboard?view=journal&post=frontier-release-roundup";
const ASTRA =
  "/dashboard?view=journal&post=digest-openai-gpt-6-astra-2026-09-03";
const GEMINI =
  "/dashboard?view=journal&post=digest-gemini-3-8-flash-flash-cyber";
const NEMOTRON = "/dashboard?view=journal&post=digest-nvidia-nemotron-3-ultra";
const GROK = "/dashboard?view=journal&post=digest-grok-4-6";
const QWEN = "/dashboard?view=journal&post=digest-qwen3-8-max-0902";
const ESSAY = "/dashboard?view=journal&post=how-to-read-a-benchmark-score";
const DOC = "/dashboard?view=journal&post=a-language-for-every-capability";

async function open(
  page: Page,
  url: string,
  { width = 1440, height = 1000, still = true } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  if (still) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return errors;
}

/**
 * Lay the open page out again at another width, back at its top, and let
 * every ResizeObserver (figures and covers measure their frames) settle.
 */
async function resizeTo(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setTimeout(done, 100)),
        ),
      ),
  );
}

/** The dashboard's theme lives on <html>. */
const setTheme = (page: Page, theme: "dark" | "light") =>
  page.evaluate((theme) => {
    document.documentElement.dataset.theme = theme;
  }, theme);

/**
 * Every evidence mark drawn in a cover or figure, checked against every
 * clipping box above it (an SVG viewport, any overflow that is not
 * visible): a cell partly outside is cut, wholly outside is hidden.
 */
const coverCrop = (page: Page) =>
  page.evaluate(() => {
    const marks = [
      ...document.querySelectorAll<Element>(
        [
          ".jr .jr-cover-report .jr-cover-cell",
          ".jr .jr-cover-thumb rect",
          ".jr .release-dateline .jr-dl-bar",
          ".jr .release-dateline .jr-dl-marks .ev-mark",
        ].join(", "),
      ),
    ];
    const clipped = (el: Element) => {
      if (el instanceof SVGSVGElement) return true;
      if (!(el instanceof HTMLElement)) return false;
      const cs = getComputedStyle(el);
      return cs.overflowX !== "visible" || cs.overflowY !== "visible";
    };
    let cut = 0;
    let hidden = 0;
    const where: string[] = [];
    for (const mark of marks) {
      const r = mark.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      for (
        let a = mark.parentElement as Element | null;
        a && a !== document.body;
        a = a.parentElement
      ) {
        if (!clipped(a)) continue;
        const c = a.getBoundingClientRect();
        const inside =
          r.left >= c.left - 0.5 &&
          r.right <= c.right + 0.5 &&
          r.top >= c.top - 0.5 &&
          r.bottom <= c.bottom + 0.5;
        if (inside) continue;
        const outside =
          r.right <= c.left ||
          r.left >= c.right ||
          r.bottom <= c.top ||
          r.top >= c.bottom;
        if (outside) hidden++;
        else cut++;
        where.push(
          `${(mark.closest("[class*='jr-']") as HTMLElement | null)?.className}`,
        );
        break;
      }
    }
    return { marks: marks.length, cut, hidden, where: where.slice(0, 5) };
  });

/**
 * Every line of every word printed on a typographic cover, checked against
 * the cover's box: a cover prints a word whole or not at all, so no line
 * may reach past its edge (a cut label is a Law 1 failure even when no
 * cell is involved).
 */
const coverWords = (page: Page) =>
  page.evaluate(() => {
    const cut: string[] = [];
    let lines = 0;
    for (const cover of document.querySelectorAll<HTMLElement>(
      ".jr .jr-cover-type, .ov-post-art .jr-cover-type",
    )) {
      const c = cover.getBoundingClientRect();
      if (!c.width || !c.height) continue;
      for (const el of cover.querySelectorAll<HTMLElement>(
        ".jr-cover-word, .jr-cover-line",
      )) {
        if (!el.getClientRects().length) continue;
        const range = document.createRange();
        range.selectNodeContents(el);
        for (const r of range.getClientRects()) {
          if (r.width < 1) continue;
          lines++;
          if (
            r.left < c.left - 0.5 ||
            r.right > c.right + 0.5 ||
            r.top < c.top - 0.5 ||
            r.bottom > c.bottom + 0.5
          )
            cut.push(
              `${cover.closest("[data-post], a")?.textContent?.slice(0, 40)} "${el.textContent}" ${Math.round(c.width)}×${Math.round(c.height)}`,
            );
        }
      }
    }
    return { lines, cut };
  });

/**
 * Stylesheet rules that move or scale a Journal card, cover or mark on
 * hover. A figure chip's card is a disclosure that grows out of its chip
 * (pinned by overview-journal-motion.spec.ts), not a hover lift.
 */
const hoverTransforms = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
          if (
            /\.jr-/.test(rule.selectorText) &&
            /:hover/.test(rule.selectorText) &&
            !/\.jr-fig-card\s*$/.test(rule.selectorText) &&
            (rule.style.transform ||
              rule.style.translate ||
              rule.style.scale ||
              rule.style.rotate)
          )
            found.push(rule.selectorText);
        } else if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of document.styleSheets)
      try {
        walk(sheet.cssRules);
      } catch {
        /* A cross-origin sheet has no rules to read. */
      }
    return found;
  });

test("no cover crops an evidence cell at any width, at rest or hovered", async ({
  page,
}) => {
  test.setTimeout(360_000);
  // Each page loads once and is laid out again at every width (covers
  // measure their frames as they resize), then pointed at, card by card.
  for (const url of [
    INDEX,
    ROUNDUP,
    ASTRA,
    "/dashboard?view=journal&post=digest-deepseek-v4-1-flash-2026-09-10",
  ]) {
    await open(page, url, { width: 320 });
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
      await resizeTo(page, width);
      const rest = await coverCrop(page);
      expect(rest.marks, `${width} ${url}`).toBeGreaterThan(0);
      expect(
        [rest.cut, rest.hidden],
        `${width} ${url} at rest ${rest.where}`,
      ).toEqual([0, 0]);
      // A typographic cover's words are whole, at every width: the Qwen
      // digest's "No score table" thumb included.
      const words = await coverWords(page);
      expect(words.cut, `${width} ${url}`).toEqual([]);
      if (url === INDEX) {
        expect(words.lines).toBeGreaterThan(0);
        // Every cover settled on a step, and the large ones keep their
        // headline at display size (a short, wide brief may drop its line).
        const fits = await page
          .locator(".jr .jr-cover-type")
          .evaluateAll((covers) =>
            covers.map((c) => [
              (c as HTMLElement).dataset.fit ?? "",
              Math.round(c.getBoundingClientRect().width),
            ]),
          );
        for (const [fit, w] of fits) {
          expect(fit, `${width}: a ${w}px cover`).toMatch(
            /^(full|tight|word|wrap|bare)$/,
          );
          if (Number(w) >= 200)
            expect(fit, `${width}: a ${w}px cover`).toMatch(/^(full|tight)$/);
        }
      }
      // Hover every kind of card that holds a cover.
      for (const card of [".jr-featured", ".jr-brief", ".jr-card", ".jr-row"]) {
        const first = page.locator(card).first();
        if (!(await first.count())) continue;
        await first.scrollIntoViewIfNeeded();
        await first.hover();
        const hovered = await coverCrop(page);
        expect(
          [hovered.cut, hovered.hidden],
          `${width} ${url} hovering ${card} ${hovered.where}`,
        ).toEqual([0, 0]);
        const moved = await page.locator(".jr svg, .jr .jr-cover").evaluateAll(
          (els) =>
            els.filter((el) => {
              const cs = getComputedStyle(el);
              return (
                cs.transform !== "none" ||
                (cs.scale !== "none" && cs.scale !== "1")
              );
            }).length,
        );
        expect(moved, `${width} ${url} ${card}`).toBe(0);
      }
    }
  }
  // And no Journal rule moves or scales anything on hover.
  expect(await hoverTransforms(page)).toEqual([]);
});

test("typographic covers print their words whole or not at all", async ({
  page,
}) => {
  // The Journal's own covers are checked at every width with the crops
  // above; the Overview's Journal card shows the same covers, and a news
  // post's cover names it a changelog, never an essay.
  await open(page, INDEX);
  await expect(
    page.locator(".jr-brief .jr-cover-type .jr-cover-line"),
  ).toHaveText(["Changelog"]);
  for (const width of [390, 1440]) {
    await open(page, "/dashboard?view=overview", { width });
    await page.locator(".ov-post-art").first().scrollIntoViewIfNeeded();
    const words = await coverWords(page);
    expect(words.lines, `overview ${width}`).toBeGreaterThan(0);
    expect(words.cut, `overview ${width}`).toEqual([]);
  }
});

test("the release dateline shows every release, the undated bin and the ones with nothing imported", async ({
  page,
}) => {
  const errors = await open(page, ROUNDUP);
  const figure = page.locator('.release-dateline[data-variant="banner"]');
  await expect(figure).toHaveAttribute("aria-hidden", "true");
  const slots = figure.locator(".jr-dl-slot");
  await expect(slots).toHaveCount(26);
  await expect(figure).toHaveAttribute("data-releases", "26");
  await expect(figure).toHaveAttribute("data-undated", "5");

  // Ten releases with nothing imported: a hollow mark, no bar.
  const none = figure.locator('.jr-dl-slot[data-state="none"]');
  await expect(none).toHaveCount(10);
  for (const slot of await none.all()) {
    await expect(slot.locator(".jr-dl-bar")).toHaveCount(0);
    // An outline of its own state: no cell exists, so nothing that tallies
    // marks by kind may count it as a cell the report left out.
    await expect(slot.locator('.ev-mark[data-state="none-yet"]')).toHaveCount(
      1,
    );
  }
  await expect(
    figure.locator('.ev-mark[data-state="not-reported"]'),
  ).toHaveCount(0);
  // HY4 Preview imported two cells, both points the Gemini report plotted
  // without a number: its own dashed mark and its own words, never "none".
  const hy4 = figure.locator('.jr-dl-slot[data-release="hy4-preview"]');
  await expect(hy4).toHaveAttribute("data-state", "cells-only");
  await expect(hy4.locator(".jr-dl-bar")).toHaveCount(0);
  await expect(
    hy4.locator('.ev-mark[data-state="unlabeled-chart-point"]'),
  ).toHaveCount(1);
  await expect(figure.locator(".jr-dl-bar")).toHaveCount(15);
  // Five undated releases wait apart, after the break, never on the ruler.
  await expect(figure.locator(".jr-dl-slot:not([data-dated])")).toHaveCount(5);
  await expect(figure.locator(".jr-dl-bin-label")).toHaveText("Undated · 5");
  await expect(figure.locator(".jr-dl-break")).toHaveText("≈");
  const order = await figure.locator(".jr-dl-slot").evaluateAll((slots) =>
    slots.map((s) => ({
      x: s.getBoundingClientRect().left,
      dated: s.hasAttribute("data-dated"),
    })),
  );
  const firstUndated = order.findIndex((s) => !s.dated);
  expect(order.slice(firstUndated).every((s) => !s.dated)).toBe(true);
  expect(
    order.every((s, i) => i === 0 || s.x > order[i - 1].x),
    "slots in date order",
  ).toBe(true);

  // The caption names each kind of "no number" apart.
  const caption = figure.locator(".jr-dl-caption");
  await expect(caption).toContainText("none yet · 10 releases");
  await expect(caption).toContainText(
    "HY4 Preview: 2 plotted without a number",
  );
  await expect(caption).toContainText("numeric results imported · 15 releases");

  // Its equivalent, the release list, says the same release by release.
  const list = page.locator(".jr-release");
  await expect(list).toHaveCount(26);
  await expect(list.filter({ hasText: "No imported scores yet" })).toHaveCount(
    10,
  );
  await expect(
    page.locator('.jr-release[data-release="hy4-preview"]'),
  ).toContainText("2 plotted without a number · no numeric result");
  const facts = page.locator(".jr-roundup .jr-facts");
  await expect(facts).toContainText("With numeric results15");
  await expect(facts).toContainText("Cells but no number1");
  await expect(facts).toContainText("Nothing imported yet10");
  await expect(facts).toContainText("Date not confirmed5");
  // A grouped release names the identity its button opens beside its total.
  await expect(
    page.getByRole("button", {
      name: /^36 numeric across 9 configurations, 20 for DeepSeek V4\.1 Flash\. Open DeepSeek V4\.1 Flash in Model scores$/,
    }),
  ).toContainText(
    "36 numeric across 9 configurations (20 for DeepSeek V4.1 Flash)",
  );

  // Its total never reads as one identity's: the entry lists each of the
  // nine configurations with its own count (the release's own 20, each
  // harness its own 2), every name opening its own card; the slot's
  // pointer title and the caption say the same, and no more.
  const deepseek = page.locator(
    '.jr-release[data-release="deepseek-v4-1-flash"]',
  );
  const configs = deepseek.locator(".jr-release-configs");
  await expect(configs.locator("summary")).toHaveText(
    "9 configurations, each its own count",
  );
  await configs.locator("summary").click();
  const rows = configs.locator("li");
  await expect(rows).toHaveCount(9);
  await expect(rows.first()).toHaveText(
    /^DeepSeek V4\.1 Flash model card\s*20 numeric$/,
  );
  for (const row of (await rows.all()).slice(1)) {
    await expect(row).toContainText(
      /^DeepSeek V4\.1 Flash · .+ model card\s*2 numeric$/,
    );
    await expect(row.locator("a.mc-link")).toHaveAttribute(
      "href",
      /model=deepseek-v4-1-flash-harness-/,
    );
  }
  await expect(
    figure.locator('.jr-dl-slot[data-release="deepseek-v4-1-flash"]'),
  ).toHaveAttribute(
    "title",
    "DeepSeek V4.1 Flash · 10 Sep 2026 · 36 numeric results across 9 configurations, 20 for DeepSeek V4.1 Flash",
  );
  await expect(caption).toContainText(
    "a release that groups several lists each configuration’s own count in its entry",
  );
  await expect(caption).toContainText(
    "the list below holds the same releases in words, each numbered as its slot, and is the way to each one",
  );

  // Dates that trace a release are the house's one format (I-4).
  await expect(
    page.locator(
      '.jr-release[data-release="deepseek-v4-1-flash"] .jr-release-meta',
    ),
  ).toContainText("10 Sep 2026 · Source checked 12 Sep 2026");

  // Its evidence wraps inside a capped column: a release's name and notes
  // keep a reading measure at every desktop width, the longest grouped
  // pill included, and no phrase is cut or pushed out of its pill.
  for (const width of [1024, 1440, 1920]) {
    await resizeTo(page, width);
    const entries = await page.locator(".jr-release").evaluateAll((items) =>
      items.map((li) => {
        const main = li.querySelector(".jr-release-main")!;
        const pill = li.querySelector<HTMLElement>(".jr-release-evidence");
        return {
          id: (li as HTMLElement).dataset.release,
          main: main.getBoundingClientRect().width,
          entry: li.getBoundingClientRect().width,
          spill: pill ? pill.scrollWidth - pill.clientWidth : 0,
        };
      }),
    );
    for (const e of entries) {
      expect(e.main, `${width} ${e.id}`).toBeGreaterThanOrEqual(
        Math.min(360, e.entry * 0.45),
      );
      expect(e.spill, `${width} ${e.id}`).toBeLessThanOrEqual(1);
    }
  }
  // The ruler, ground, runs on through the margin the centred article
  // leaves, to the main column's content edge (the page gutter), and no
  // further: nothing scrolls sideways.
  for (const width of [1440, 1920]) {
    await resizeTo(page, width);
    const bleed = await figure.evaluate((fig) => {
      const line = fig.querySelector<HTMLElement>(".jr-dl-bleed")!;
      const main = fig.closest("main")!;
      const gutter =
        main.getBoundingClientRect().left +
        main.clientLeft +
        parseFloat(getComputedStyle(main).paddingLeft);
      return {
        start: line.getBoundingClientRect().left,
        gutter,
        figure: fig.getBoundingClientRect().left,
        scroll:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      };
    });
    expect(
      Math.abs(bleed.start - bleed.gutter),
      `${width}`,
    ).toBeLessThanOrEqual(1);
    if (width === 1920) expect(bleed.figure - bleed.start).toBeGreaterThan(40);
    expect(bleed.scroll).toBeLessThanOrEqual(0);
  }
  await resizeTo(page, 1440);

  // Pointing at an entry outlines its slot in text ink.
  await page.locator('.jr-release[data-release="kimi-k3"] h3').hover();
  await expect(
    figure.locator('.jr-dl-slot[data-release="kimi-k3"]'),
  ).toHaveAttribute("data-hovered", "");
  const outline = await figure
    .locator('.jr-dl-slot[data-release="kimi-k3"]')
    .evaluate((el) => getComputedStyle(el).outlineColor);
  const strong = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--text-strong")
      .trim(),
  );
  expect(await toSrgb(page, outline)).toEqual(await toSrgb(page, strong));

  // The lead story draws the same 26 slots.
  await open(page, INDEX);
  await expect(page.locator(".jr-featured .jr-dl-slot")).toHaveCount(26);
  expect(errors).toEqual([]);
});

/**
 * I-1's words for arithmetic across cohorts, found in a digest's figures
 * outside verbatim benchmark names ([data-verbatim]), code and pre: a
 * report's own evaluation may be named "… average cost …", the Journal
 * never computes one.
 */
const averagingWords = (page: Page) =>
  page.evaluate(() => {
    const re =
      /\b(average|avg|mean|median|percentile|composite|overall score|combined score|total score|index score)\b/i;
    const found: string[] = [];
    for (const root of document.querySelectorAll(
      ".jr-article-head, .jr-digest, .jr-matrix",
    )) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest("[data-verbatim], code, pre")) continue;
        if (re.test(n.textContent ?? ""))
          found.push((n.textContent ?? "").trim().slice(0, 80));
      }
    }
    return found;
  });

test("digests keep each missing kind apart in words and marks", async ({
  page,
}) => {
  await open(page, GEMINI);
  const head = page.locator(".jr-article-head");
  const facts = page.locator(".jr-facts");
  await expect(head).toContainText("111 numeric · 60 plotted without a number");
  await expect(facts).toContainText("60 plotted without a number");
  expect(await head.textContent()).not.toMatch(/missing/i);
  expect(await facts.textContent()).not.toMatch(/missing/i);
  await expect(
    facts.locator(
      'dd[data-kind="unlabeled-chart-point"] .ev-mark[data-state="unlabeled-chart-point"]',
    ),
  ).toHaveCount(1);
  // Its matrix draws those 60 cells dashed, never hollow.
  const grid = page.locator(".jr-mx-grid");
  await expect(
    grid.locator('.ev-mark[data-state="unlabeled-chart-point"]'),
  ).toHaveCount(60);
  await expect(grid.locator('.ev-mark[data-state="not-reported"]')).toHaveCount(
    0,
  );

  await open(page, NEMOTRON);
  await expect(page.locator(".jr-article-head")).toContainText(
    "26 numeric · 2 not applicable",
  );
  await expect(
    page.locator('.jr-mx-grid .ev-mark[data-state="not-applicable"]'),
  ).toHaveCount(2);
  await open(page, GROK);
  // One cell, one word: never "1 cells".
  await expect(page.locator(".jr-article-head")).toContainText(
    "39 numeric · 1 not reported",
  );

  await open(page, ASTRA);
  const astra = page.locator(".jr-facts");
  for (const n of ["240", "149", "91 not reported"])
    await expect(astra).toContainText(n);

  // Evaluations named with "average" keep their names verbatim; nothing
  // else in a digest's figures speaks of averages (I-1).
  for (const url of [
    GEMINI,
    "/dashboard?view=journal&post=digest-deepseek-v4-1-flash-2026-09-10",
  ]) {
    await open(page, url);
    await page.locator(".jr-matrix-more summary").click();
    await expect(page.locator("table.jr-matrix-table")).toHaveCount(1);
    expect(await averagingWords(page), url).toEqual([]);
  }
});

test("the report matrix labels every row and column and has a table equivalent", async ({
  page,
}) => {
  const errors = await open(page, ASTRA);
  const matrix = page.locator("figure.jr-matrix");
  await expect(matrix).toHaveCount(1);
  // Rows: every model named, in the digest's order, each a card link.
  const names = matrix.locator(".jr-mx-name a.mc-link");
  await expect(names).toHaveCount(8);
  const chips = await page
    .locator(".jr-model-chips a.jr-chip-link")
    .allTextContents();
  expect(
    (await names.allTextContents()).map((n) => n.replace(/ model card$/, "")),
  ).toEqual(chips.map((n) => n.replace(/ model card$/, "")));
  await expect(names.first()).toHaveAccessibleName("GPT-6 Astra model card");

  // Columns: every cell sits under exactly one capability label.
  const coverage = await matrix.evaluate((figure) => {
    const labels = [...figure.querySelectorAll(".jr-mx-group")].map((g) =>
      g.getBoundingClientRect(),
    );
    const cells = [...figure.querySelectorAll(".jr-mx-cell")];
    const columns = new Set<number>();
    let unlabelled = 0;
    for (const cell of cells) {
      const r = cell.getBoundingClientRect();
      const x = (r.left + r.right) / 2;
      columns.add(Math.round(x));
      if (labels.filter((l) => x > l.left && x < l.right).length !== 1)
        unlabelled++;
    }
    return { labels: labels.length, columns: columns.size, unlabelled };
  });
  expect(coverage.columns).toBe(40);
  expect(coverage.unlabelled).toBe(0);
  expect(coverage.labels).toBe(10);

  // Every column is numbered over its own cells, and no two numbers touch.
  const heads = await matrix.evaluate((figure) => {
    const nums = [...figure.querySelectorAll<HTMLElement>(".jr-mx-num")];
    const boxes = nums.map((n) => {
      const range = document.createRange();
      range.selectNodeContents(n);
      return range.getBoundingClientRect();
    });
    let off = 0;
    for (const [i, n] of nums.entries()) {
      const x = (boxes[i].left + boxes[i].right) / 2;
      for (const cell of figure.querySelectorAll<HTMLElement>(
        `.jr-mx-cell[data-number="${n.dataset.number}"]`,
      )) {
        const r = cell.getBoundingClientRect();
        if (Math.abs((r.left + r.right) / 2 - x) > 1) off++;
      }
    }
    let touching = 0;
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (
          a.left < b.right &&
          b.left < a.right &&
          a.top < b.bottom &&
          b.top < a.bottom
        )
          touching++;
      }
    return { texts: nums.map((n) => n.textContent), off, touching };
  });
  expect(heads.texts).toEqual(
    Array.from({ length: 40 }, (_, i) => String(i + 1)),
  );
  expect(heads.off).toBe(0);
  expect(heads.touching).toBe(0);
  // The key names every number, verbatim, open on a wide page.
  const key = matrix.locator("details.jr-mx-key");
  await expect(key).toHaveAttribute("open", "");
  await expect(key.locator("summary")).toHaveText("Columns · 40 evaluations");
  const keyed = await key
    .locator(".jr-mx-key-group li")
    .evaluateAll((items) =>
      items.map((li) => [
        li.querySelector(".jr-mx-key-n")?.textContent,
        li.querySelector("[data-verbatim]")?.textContent,
      ]),
    );
  expect(keyed.map(([n]) => n)).toEqual(heads.texts);
  // Pointing at a cell names its column by number too.
  const pointed = matrix.locator(".jr-mx-grid .jr-mx-cell").first();
  await pointed.hover();
  const number = (await pointed.getAttribute("data-number"))!;
  await expect(
    matrix.locator(`.jr-mx-num[data-number="${number}"]`),
  ).toHaveAttribute("data-hot", "");
  await expect(matrix.locator(".jr-mx-readout")).toContainText(
    `${number} ${keyed[Number(number) - 1][1]}`,
  );

  // Its cells, kind by kind, are the digest's facts.
  const grid = matrix.locator(".jr-mx-grid");
  await expect(grid.locator('.ev-mark[data-state="numeric"]')).toHaveCount(149);
  await expect(grid.locator('.ev-mark[data-state="not-reported"]')).toHaveCount(
    91,
  );
  await expect(matrix.locator(".jr-mx-legend")).toContainText("149 numeric");
  await expect(matrix.locator(".jr-mx-legend")).toContainText(
    "91 not reported",
  );
  // The caption is below the figure, never laid over its cells.
  const [gridBox, captionBox] = await Promise.all([
    matrix.locator(".jr-matrix-scroll").boundingBox(),
    matrix.locator("figcaption").boundingBox(),
  ]);
  expect(captionBox!.y).toBeGreaterThanOrEqual(gridBox!.y + gridBox!.height);

  // The table equivalent: one row per evaluation, one column per model,
  // a link for each of the report's 240 cells. It is built when opened;
  // closed, no hidden link weighs on the page.
  await expect(matrix.locator("table.jr-matrix-table")).toHaveCount(0);
  await matrix.getByText("Every cell as a table").click();
  const table = matrix.locator("table.jr-matrix-table");
  await expect(table.locator('tbody th[scope="row"]')).toHaveCount(40);
  await expect(table.locator('thead th[scope="col"]')).toHaveCount(9);
  await expect(table.locator("td a.mc-link")).toHaveCount(240);
  await expect(table.locator("td.jr-mx-none")).toHaveCount(80);
  // Its rows are the key's columns, in the same order, by the same names.
  expect(
    await table.locator("tbody th [data-verbatim]").allTextContents(),
  ).toEqual(keyed.map(([, name]) => name));
  // A pair with no cell is a stated blank, in words a reader can see,
  // and never the words of a cell the report left unreported.
  await expect(table.locator("td.jr-mx-none").first()).toHaveText(
    "No cell in this report",
  );
  for (const theme of ["dark", "light"] as const) {
    await setTheme(page, theme);
    const blanks = await contrastOf(page, "td.jr-mx-none");
    expect(blanks.items.length, theme).toBeGreaterThan(0);
    expect(blanks.min, theme).toBeGreaterThanOrEqual(4.5);
  }
  await setTheme(page, "dark");
  // Not a best-results table: that one still has its 40 rows.
  await expect(page.locator(".jr-digest .jr-table tbody tr")).toHaveCount(40);

  // A report with no score table has no matrix, and says so.
  await open(page, QWEN);
  await expect(page.locator(".jr-matrix")).toHaveCount(0);
  await expect(page.locator(".jr-digest")).toContainText(
    "contains no score table",
  );
  expect(errors).toEqual([]);
});

test("best results show their value on phones without sideways scrolling", async ({
  page,
}) => {
  for (const width of [320, 390]) {
    await open(page, ASTRA, { width });
    const table = page.locator(".jr-best-table");
    await expect(table.locator("tbody tr")).toHaveCount(40);
    const audit = await table.evaluate((frame) => {
      const box = frame.getBoundingClientRect();
      const values = [...frame.querySelectorAll(".jr-best-value")];
      return {
        page: document.documentElement.scrollWidth - innerWidth,
        scroll: frame.scrollWidth - frame.clientWidth,
        scrolled: frame.scrollLeft,
        outside: values.filter((v) => {
          const r = v.getBoundingClientRect();
          const x = (r.left + r.right) / 2;
          return x < box.left || x > box.right || r.width === 0;
        }).length,
        values: values.length,
      };
    });
    expect(audit.values).toBe(40);
    // Stacked, the frame does not scroll, so it is no keyboard stop.
    await expect(table).not.toHaveAttribute("tabindex", /.*/);
    await expect(table).not.toHaveAttribute("role", /.*/);
    expect(audit.outside, `${width}`).toBe(0);
    expect(audit.scroll, `${width}`).toBeLessThanOrEqual(1);
    expect(audit.scrolled).toBe(0);
    expect(audit.page, `${width}`).toBeLessThanOrEqual(1);
    // "57.9% · GPT-6 Astra": the value and who reported it, in one line.
    const row = table
      .locator("tbody tr")
      .filter({ hasText: "Terminal-Bench 4.0" });
    const [value, who] = await Promise.all([
      row.locator(".jr-best-value").boundingBox(),
      row.locator(".jr-best-link").first().boundingBox(),
    ]);
    expect(
      Math.abs(value!.y + value!.height / 2 - (who!.y + who!.height / 2)),
    ).toBeLessThan(6);
    await expect(row.locator(".jr-best-value")).toHaveText("57.9%");
  }
});

test("article covers draw no cells", async ({ page }) => {
  await open(page, INDEX);
  const filters = page.getByRole("group", { name: "Filter posts by category" });
  for (const category of [/^Methodology/, /^Guides/, /^Data/, /^Design/]) {
    await filters.getByRole("button", { name: category }).click();
    const cards = page.locator(".jr-card");
    expect(await cards.count()).toBeGreaterThan(0);
    const drawn = await page
      .locator(".jr-card-art")
      .evaluateAll((arts) =>
        arts.map(
          (art) =>
            art.querySelectorAll("rect, line, circle, path, .ev-mark").length,
        ),
      );
    expect(
      drawn.every((n) => n === 0),
      String(category),
    ).toBe(true);
    await expect(page.locator(".jr-card-art .jr-cover-type")).toHaveCount(
      await cards.count(),
    );
  }
  // An article's own page draws no figure of cells either.
  await open(page, DOC);
  await expect(
    page.locator(".jr-article .jr-matrix, .jr-article .release-dateline"),
  ).toHaveCount(0);
  await expect(page.locator(".jr-article .jr-cover")).toHaveCount(0);
});

test("a post title travels into the article heading, and reduced motion opens it at once", async ({
  page,
}) => {
  await open(page, INDEX, { still: false });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    const w = window as unknown as { __shared: string[] };
    w.__shared = [];
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => unknown;
    };
    const start = doc.startViewTransition?.bind(document);
    if (!start) return;
    doc.startViewTransition = (cb: () => void) => {
      for (const el of document.querySelectorAll<HTMLElement>(
        "[data-post-title]",
      ))
        if (el.style.viewTransitionName === "page-title")
          w.__shared.push(el.textContent ?? "");
      return start(cb);
    };
  });
  const card = page
    .locator(".jr-step")
    .filter({ hasText: "How to read a benchmark score" });
  const title = (await card.locator("[data-post-title]").textContent())!;
  await card.locator("[data-post-title]").click();
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(title);
  await expect(heading).toBeFocused();
  expect(
    await page.evaluate(
      () => (window as unknown as { __shared: string[] }).__shared,
    ),
  ).toEqual([title]);

  // Reduced motion: no transition, the heading is there and focused at once.
  await reducedMotionPass(page, async (checkpoint) => {
    await page.goto(INDEX);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await checkpoint("index");
    await page.evaluate(() => {
      const w = window as unknown as { __transitions: number };
      w.__transitions = 0;
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => unknown;
      };
      const start = doc.startViewTransition?.bind(document);
      if (start)
        doc.startViewTransition = (cb: () => void) => {
          w.__transitions++;
          return start(cb);
        };
    });
    await page.locator(".jr-card [data-post-title]").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    expect(
      await page.evaluate(
        () => (window as unknown as { __transitions: number }).__transitions,
      ),
    ).toBe(0);
    await checkpoint("article");
  });
});

test("amber marks only place, selection, progress and the primary action", async ({
  page,
}) => {
  test.setTimeout(360_000);
  // The declared state elements: the filter group's travelling indicator
  // (the pressed chip), the contents rail's travelling marker (the current
  // section), and the reading progress bar (the reader's place).
  const allow = [
    ".jr-filters.has-sliding-indicator",
    ".jr-toc ol.has-sliding-indicator",
    ".jr-progress",
    ".jr-progress i",
  ];
  // Each page loads once and is scanned in both themes.
  for (const url of [INDEX, ROUNDUP, ASTRA, GEMINI, ESSAY, DOC]) {
    await open(page, url);
    for (const theme of ["dark", "light"] as const) {
      await setTheme(page, theme);
      for (const y of [0, 1600, 4000]) {
        await page.evaluate((y) => window.scrollTo(0, y), y);
        // Provider inks are scanned like any other colour: none of them
        // sits in amber's window, so none needs an excuse.
        const offenders = await amberScan(page, ".jr", { allow });
        expect(
          offenders.map(
            (o) => `${o.path}${o.pseudo ?? ""} ${o.prop} ${o.value}`,
          ),
          `${theme} ${url} at ${y}`,
        ).toEqual([]);
      }
    }
  }

  // Reading progress ends in the accent itself, at least 3:1 on the light
  // top bar, at every point of the bar.
  await open(page, ESSAY);
  await setTheme(page, "light");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = await page
    .locator(".jr-progress i")
    .evaluate(
      (el) =>
        getComputedStyle(el).backgroundImage +
        "|" +
        getComputedStyle(el).backgroundColor,
    );
  expect(bar.split("|")[0]).toBe("none");
  const ink = (await toSrgb(page, bar.split("|")[1]))!;
  const topbar = await page.evaluate(() => {
    const bar = document.querySelector(
      ".topbar, .top-bar, header",
    ) as HTMLElement;
    let el: HTMLElement | null = bar;
    while (el) {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) return bg;
      el = el.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  });
  const ground = (await toSrgb(page, topbar))!;
  const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
    const f = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const [a, b] = [lum(ink), lum(ground)].sort((x, y) => y - x);
  expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(3);
});

test("pointing at a link or focusing a control draws no amber beyond the focus ring", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const allow = [
    ".jr-filters.has-sliding-indicator",
    ".jr-toc ol.has-sliding-indicator",
    ".jr-progress",
    ".jr-progress i",
  ];
  // Pointing at a link is neither place, selection nor the primary action:
  // the card links in the matrix, the best results, the chips and the
  // roundup underline in their own ink, never amber.
  for (const [url, links] of [
    [ASTRA, [".jr-mx-name-link", "a.jr-best-link", "a.jr-chip-link"]],
    [
      ROUNDUP,
      [
        "a.jr-release-card",
        "a.jr-release-source",
        ".jr-release-configs > summary",
        "a.jr-release-config",
      ],
    ],
  ] as const) {
    await open(page, url);
    // A grouped release's configurations, opened, so their links show.
    if (url === ROUNDUP)
      await page.locator(".jr-release-configs > summary").first().click();
    for (const theme of ["dark", "light"] as const) {
      await setTheme(page, theme);
      for (const selector of links) {
        const link = page.locator(selector).first();
        await link.scrollIntoViewIfNeeded();
        await link.hover();
        const offenders = await amberScan(page, ".jr", { allow });
        expect(
          offenders.map(
            (o) => `${o.path}${o.pseudo ?? ""} ${o.prop} ${o.value}`,
          ),
          `${theme} ${url} hovering ${selector}`,
        ).toEqual([]);
      }
    }
  }

  // Keyboard focus rings are amber on the focused control itself, never on
  // a box around it: the search field and a model chip.
  await open(page, INDEX);
  await page.getByRole("searchbox", { name: "Search the journal" }).focus();
  expect(await amberScan(page, ".jr", { allow })).toEqual([]);
  await open(page, ASTRA);
  // Reached by the keyboard, so the ring is drawn.
  await page.locator("a.jr-chip-link").nth(1).focus();
  await page.keyboard.press("Shift+Tab");
  const chip = page.locator("a.jr-chip-link").first();
  await expect(chip).toBeFocused();
  expect(await chip.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  expect(await amberScan(page, ".jr", { allow })).toEqual([]);
});

test("every report-matrix cell is reachable by keyboard as a model card link", async ({
  page,
}) => {
  await open(page, ASTRA);
  const matrix = page.locator("figure.jr-matrix");
  const summary = matrix.locator(".jr-matrix-more > summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  const links = matrix.locator("table.jr-matrix-table td a.mc-link");
  await expect(links).toHaveCount(240);
  // Every link names model, evaluation and the cell as reported.
  const names = await links.evaluateAll((links) =>
    links.map((link) => {
      const text = [...link.childNodes]
        .map((n) =>
          n instanceof HTMLElement && n.getAttribute("aria-hidden") === "true"
            ? ""
            : n.textContent,
        )
        .join("");
      return text.replace(/\s+/g, " ").trim();
    }),
  );
  for (const name of names)
    expect(name).toMatch(/^.+, .+: .+\. Open in the model card$/);
  await expect(links.first()).toHaveAccessibleName(
    /^GPT-6 Astra, .+: .+\. Open in the model card$/,
  );
  // On phones the evaluation column and the model row stay put while the
  // cells scroll under them: a focused cell is always brought wholly into
  // the clear area beside and below them, never left under either or as a
  // sliver at the far edge, forwards and back.
  for (const width of [320, 390]) {
    await resizeTo(page, width);
    await summary.focus();
    const hidden: string[] = [];
    let seen = 0;
    for (const key of [
      ...Array(70).fill("Tab"),
      ...Array(12).fill("Shift+Tab"),
    ]) {
      await page.keyboard.press(key);
      const r = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a?.matches("table.jr-matrix-table td a.mc-link")) return null;
        const scroller = a.closest<HTMLElement>(".jr-matrix-table-scroll")!;
        const box = a.getBoundingClientRect();
        const th = a
          .closest("tr")!
          .querySelector("th")!
          .getBoundingClientRect();
        const head = a
          .closest("table")!
          .querySelector("thead")!
          .getBoundingClientRect();
        const frame = scroller.getBoundingClientRect();
        const right = frame.left + scroller.clientLeft + scroller.clientWidth;
        const bottom = frame.top + scroller.clientTop + scroller.clientHeight;
        return {
          name: a.textContent?.replace(/\s+/g, " ").slice(0, 50),
          clear:
            box.left >= th.right - 0.5 &&
            box.top >= head.bottom - 0.5 &&
            box.right <= right + 0.5 &&
            box.bottom <= bottom + 0.5,
          columnWidth: th.width,
        };
      });
      if (!r) continue;
      seen++;
      if (!r.clear) hidden.push(`${width} ${r.name}`);
      // The sticky column is narrowed on phones, so cells show beside it.
      expect(r.columnWidth).toBeLessThanOrEqual(130);
    }
    expect(seen, `${width}`).toBeGreaterThan(60);
    expect(hidden).toEqual([]);
  }
  await resizeTo(page, 1440);

  // Tab from the disclosure reaches the table region, then a cell link.
  await summary.focus();
  let reached = "";
  for (let i = 0; i < 6 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(() => {
      const el = document.activeElement;
      return el?.matches("table.jr-matrix-table td a.mc-link")
        ? (el.getAttribute("href") ?? "")
        : "";
    });
  }
  expect(reached).toMatch(/mcObs=/);
  const observation = new URL(reached, "http://x").searchParams.get("mcObs")!;
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/view=model/);
  await expect(page).toHaveURL(
    new RegExp(
      `mcObs=${encodeURIComponent(observation).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
    ),
  );
});

test("the release dateline's head contains its largest count", async ({
  page,
}) => {
  for (const [url, figure] of [
    [ROUNDUP, '.release-dateline[data-variant="banner"]'],
    [INDEX, ".jr-featured .release-dateline"],
  ] as const)
    for (const width of [390, 1440]) {
      await open(page, url, { width });
      const head = await page.locator(figure).evaluate((fig) => {
        const head = fig.querySelector<HTMLElement>(".jr-dl-head")!;
        const counts = [
          ...fig.querySelectorAll<HTMLElement>(".jr-dl-slot"),
        ].map((s) => Number(s.dataset.count));
        const ticks = [...head.querySelectorAll(".jr-dl-tick")].map((t) =>
          Number(t.textContent),
        );
        const baseline = head.querySelector<HTMLElement>(
          ".jr-dl-grid[data-zero]",
        )!;
        const zeroY = baseline.getBoundingClientRect().top;
        const band = fig.querySelector<HTMLElement>(".jr-dl-slot")!;
        const lane = band.getBoundingClientRect().height;
        const bars = [...fig.querySelectorAll<HTMLElement>(".jr-dl-slot")]
          .filter((s) => s.querySelector(".jr-dl-bar"))
          .map((s) => ({
            count: Number(s.dataset.count),
            height: s.querySelector(".jr-dl-bar")!.getBoundingClientRect()
              .height,
            bottom: s.querySelector(".jr-dl-bar")!.getBoundingClientRect()
              .bottom,
          }));
        return {
          max: Number(head.dataset.scaleMax),
          direction: head.dataset.direction,
          words: head.querySelector(".jr-dl-words")!.textContent,
          largest: Math.max(...counts),
          ticks,
          lane,
          zeroY,
          bars,
        };
      });
      // On a phone the ruler's labels are release numbers, so a row of
      // months, each at its first day, keeps the ruler reading as time.
      // On a desktop the row joins wherever one label has had to gather
      // more than a fortnight of releases (the lead's "28 Aug – 18 Sep").
      const months = page.locator(`${figure} .jr-dl-month`);
      const gathers = await page
        .locator(`${figure} .jr-dl-label:not(.jr-dl-month, .jr-dl-bin-label)`)
        .evaluateAll((labels) =>
          labels.some((label) => {
            const m =
              /^(\d+) ?([A-Z][a-z]{2})? ?[–-] ?(\d+) ([A-Z][a-z]{2})$/.exec(
                (label.textContent ?? "").replace(/\s+/g, " ").trim(),
              );
            if (!m) return false;
            const month = (name: string) =>
              ["Jun", "Jul", "Aug", "Sep"].indexOf(name);
            const first = new Date(2026, month(m[2] ?? m[4]) + 5, +m[1]);
            const last = new Date(2026, month(m[4]) + 5, +m[3]);
            return (last.getTime() - first.getTime()) / 86_400_000 > 14;
          }),
        );
      if (width < 520 || gathers) {
        await expect(months).toHaveText(["Jun", "Jul", "Aug", "Sep"]);
        await expect(page.locator(`${figure} .jr-dl-mtick`)).toHaveCount(4);
      } else await expect(months).toHaveCount(0);
      if (figure.startsWith(".jr-featured") && width === 1440)
        expect(gathers, "the desktop lead places its slots in months").toBe(
          true,
        );
      expect(head.direction).toBe("count");
      expect(head.words?.replace(/\s+/g, " ")).toMatch(
        /numeric results · ?a count, not a ranking/,
      );
      expect(head.words).not.toMatch(/better/);
      expect(head.largest).toBe(78);
      expect(head.max).toBeGreaterThanOrEqual(head.largest);
      expect(head.ticks.at(-1)).toBe(head.max);
      expect(head.ticks.every(Number.isInteger)).toBe(true);
      // Each bar: its height over the lane is its count over the scale.
      for (const bar of head.bars) {
        expect(
          Math.abs(bar.height - (bar.count / head.max) * head.lane),
          `${url} ${width} ${bar.count}`,
        ).toBeLessThanOrEqual(1);
        expect(Math.abs(bar.bottom - head.zeroY)).toBeLessThanOrEqual(1.5);
      }
      // Beside the briefs the lead stands as tall as their column, and its
      // spare height goes to the bars, not to an empty band under the
      // story: the story's last line sits at the card's padding.
      if (figure.startsWith(".jr-featured") && width === 1440) {
        const lead = () =>
          page.locator(".jr-front").evaluate((front) => {
            const card = front.querySelector<HTMLElement>(".jr-featured")!;
            const read = card.querySelector<HTMLElement>(".jr-read")!;
            const briefs = front.querySelector<HTMLElement>(".jr-briefs")!;
            return {
              spare: Math.round(
                card.getBoundingClientRect().bottom -
                  read.getBoundingClientRect().bottom,
              ),
              even:
                Math.abs(
                  card.getBoundingClientRect().height -
                    briefs.getBoundingClientRect().height,
                ) <= 1,
              band: card
                .querySelector<HTMLElement>(".jr-dl-slot")!
                .getBoundingClientRect().height,
            };
          });
        await expect
          .poll(async () => (await lead()).spare, { timeout: 10_000 })
          .toBeLessThanOrEqual(48);
        const settled = await lead();
        expect(settled.even).toBe(true);
        expect(settled.band).toBeGreaterThan(80);
      }
    }
});

test("narrow pages disclose their contents and move focus to the section", async ({
  page,
}) => {
  await open(page, ESSAY, { width: 390 });
  await expect(
    page.getByRole("complementary", { name: "On this page" }),
  ).toHaveCount(0);
  const compact = page.locator("details.jr-toc-compact");
  await expect(compact).toBeVisible();
  await expect(compact.locator("summary")).toContainText(
    /On this page · \d+ sections/,
  );
  await compact.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(compact).toHaveAttribute("open", "");
  const entry = compact.getByRole("link").nth(1);
  const name = (await entry.textContent())!.trim();
  await entry.focus();
  await page.keyboard.press("Enter");
  const section = page.getByRole("heading", { level: 2, name, exact: true });
  await expect(section).toBeFocused();
  await expect(compact).not.toHaveAttribute("open", "");
  // The focused heading is below the sticky top bar.
  const [top, bar] = await Promise.all([
    section.evaluate((el) => el.getBoundingClientRect().top),
    page.evaluate(() =>
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--topbar-h",
        ),
      ),
    ),
  ]);
  expect(top).toBeGreaterThanOrEqual(bar);

  // At 1440 only the rail exists.
  await open(page, ESSAY, { width: 1440 });
  await expect(
    page.getByRole("complementary", { name: "On this page" }),
  ).toBeVisible();
  await expect(page.locator("details.jr-toc-compact")).toBeHidden();
});

test("marks, words and controls keep their floors at 390 and 1440 in both themes", async ({
  page,
}) => {
  test.setTimeout(300_000);
  // Each page loads once and is laid out again at each width.
  for (const url of [INDEX, ROUNDUP, ASTRA, ESSAY]) {
    await open(page, url, { width: 390 });
    // A grouped release's own counts, opened, are measured with the rest.
    if (url === ROUNDUP)
      await page.locator(".jr-release-configs > summary").first().click();
    for (const width of [390, 1440]) {
      await resizeTo(page, width);
      // Figures below the fold are measured where they are drawn.
      for (const theme of ["dark", "light"] as const) {
        await setTheme(page, theme);
        const pairs = await overlaps(page, ".jr", {
          marks:
            ".jr-dl-bar, .jr-dl-marks .ev-mark, .jr-mx-cell .ev-mark, .jr-cover-report, .jr-cover-thumb, .jr-dl-slot",
          sameControl: "a, button, summary, label",
        });
        expect(
          pairs.map(
            (p) =>
              `${p.a.path} "${p.a.text ?? ""}" × ${p.b.path} "${p.b.text ?? ""}"`,
          ),
          `${width} ${theme} ${url}`,
        ).toEqual([]);
        expect(await textFloor(page, ".jr"), `${width} ${url}`).toEqual([]);
        expect(await targets(page, ".jr"), `${width} ${url}`).toEqual([]);
        const words = await contrastOf(
          page,
          ".jr-dl-words, .jr-dl-tick, .jr-dl-label, .jr-dl-caption span, .jr-mx-group, .jr-mx-num, .jr-mx-name a, .jr-mx-readout, .jr-mx-legend span, .jr-mx-key summary, .jr-mx-key-label, .jr-mx-key-group li, .jr-mx-key-n, .jr-facts dd, .jr-facts-kind, .jr-release-meta, .jr-release-evidence, .jr-release-configs summary, .jr-release-config, .jr-release-config-n, .jr-best-value, .jr-cover-word, .jr-cover-line, .jr-kicker, .jr-step-state",
        );
        expect(
          words.min,
          `${width} ${theme} ${url} ${JSON.stringify(words.items.filter((i) => i.ratio < 4.5).slice(0, 3))}`,
        ).toBeGreaterThanOrEqual(4.5);
        // Informative lines: the ruler and its ticks, the leaders (the
        // only link from a slot to its date), the label brackets, the
        // Undated bin, the month ticks and every mark's outline.
        const lines = await contrastOf(
          page,
          ".jr-dl-ruler, .jr-dl-rtick, .jr-dl-leader, .jr-dl-bracket, .jr-dl-bin, .jr-dl-mtick, .jr-mx-cell .ev-mark rect, .jr-dl-marks .ev-mark rect",
          { part: "stroke" },
        );
        if (url === ROUNDUP || url === INDEX)
          expect(
            lines.items.filter((i) => /jr-dl-leader/.test(i.path)).length,
            `${width} ${url} leaders measured`,
          ).toBeGreaterThan(0);
        if (lines.items.length)
          expect(
            lines.min,
            `${width} ${theme} ${url} ${JSON.stringify(lines.items.filter((i) => i.ratio < 3).slice(0, 3))}`,
          ).toBeGreaterThanOrEqual(3);
      }
      await setTheme(page, "dark");
    }
  }
});

test("reduced motion leaves every figure drawn and no value moving", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      for (const url of [INDEX, ROUNDUP, ASTRA]) {
        await page.goto(url);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const drawn = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>(".jr-dl-bar")].every(
            (bar) => {
              const cs = getComputedStyle(bar);
              return (
                (cs.scale === "none" || cs.scale === "1") &&
                bar.getAnimations().length === 0 &&
                bar.getBoundingClientRect().height > 0
              );
            },
          ),
        );
        expect(drawn, url).toBe(true);
        await checkpoint(url);
      }
      // Filtering applies at once; new cards do not fade.
      await page.goto(INDEX);
      await page
        .getByRole("group", { name: "Filter posts by category" })
        .getByRole("button", { name: /^Report digests/ })
        .click();
      await expect(page.locator(".jr-grid > li.jr-enter")).toHaveCount(0);
      await checkpoint("filtered");
    },
    { probes: [{ selector: ".jr-best-value, .jr-facts dd", kind: "text" }] },
  );

  // With motion, the dateline's bars grow once, together, from the
  // baseline, on the standard curve; values never change while they do.
  // Every animation that starts on a bar is recorded from the first frame,
  // so a page that loads slowly cannot hide the arrival, and a page where
  // no bar animates at all fails.
  await page.addInitScript(() => {
    const w = window as unknown as { __bars: string[] };
    w.__bars = [];
    document.addEventListener(
      "animationstart",
      (event) => {
        const bar = event.target as Element;
        if (bar instanceof Element && bar.matches(".jr-dl-bar"))
          w.__bars.push(
            `${event.animationName}|${getComputedStyle(bar).animationTimingFunction}`,
          );
      },
      true,
    );
  });
  await open(page, ROUNDUP, { still: false });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(ROUNDUP);
  const bars = () =>
    page.evaluate(() => (window as unknown as { __bars: string[] }).__bars);
  await expect
    .poll(async () => (await bars()).length, { timeout: 20_000 })
    .toBeGreaterThan(0);
  for (const s of new Set(await bars()))
    expect(s).toMatch(/^mo-grow-y\|cubic-bezier\(0\.2, 0, 0, 1\)$/);
  // Once grown, the bars rest: none animates again.
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll(".jr-dl-bar")].every(
            (bar) => bar.getAnimations().length === 0,
          ),
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
  const values = await sampleFrames(
    page,
    () =>
      [...document.querySelectorAll(".jr-release-evidence, .jr-facts dd")]
        .map((el) => el.textContent)
        .join("|"),
    { every: 16, for: 600 },
  );
  expect(new Set(values.map((v) => v.value)).size).toBe(1);
  // Filtered grids: at most eight new cards fade, opacity only.
  await page.goto(INDEX);
  await page
    .getByRole("group", { name: "Filter posts by category" })
    .getByRole("button", { name: /^Report digests/ })
    .click();
  const entering = await page.locator(".jr-grid > li.jr-enter").count();
  expect(entering).toBeGreaterThan(0);
  expect(entering).toBeLessThanOrEqual(8);
});
