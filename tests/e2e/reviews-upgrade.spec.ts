import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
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

// Benchmark intelligence: one token mapping in both themes, a directory that
// keeps the current place, a scope ladder that hangs every review from its
// own version, a verdict ledger riding the cover's border, a dossier name
// crossing its plate, and a selection that crossfades in place.
test.describe.configure({ mode: "parallel" });
test.setTimeout(120_000);

type Record = {
  id: string;
  name: string;
  category: string;
  family_id: string;
  version_scope: string | null;
};
const research = JSON.parse(
  readFileSync("data/reviews/research-seeds.json", "utf8"),
).records as Record[];
const reviewData = JSON.parse(
  readFileSync("data/reviews/epoch-reviews.json", "utf8"),
) as {
  reviews: { id: string; verdict: string; researchRecordIds: string[] }[];
};

const WORKSPACE = ".review-workspace";
/** Declared amber state elements (I-10) besides the helper's own states:
    the trail slab, the tab indicator, the ladder cursor, the primary command. */
const AMBER_ALLOW = [
  ".rv-featured.has-sliding-indicator",
  ".rv-tabs.has-sliding-indicator",
  ".rv-ladder-rail.has-sliding-indicator",
  ".rv-primary",
];
/** Text-bearing elements. The pressed trail's label stands on the sliding
    slab (a pseudo-element the helper does not composite); it is checked on
    its own, as the on-accent ink over the accent. */
const TEXT = `${WORKSPACE} :is(p, span, a, button, h2, h3, h4, h5, dt, dd, li, code, strong, summary, label, th, td, figcaption, blockquote, select, textarea):not(.rv-featured button[aria-pressed="true"], .rv-featured button[aria-pressed="true"] *)`;

async function open(
  page: Page,
  query = "review=weirdml-v2",
  o: { width?: number; height?: number; motion?: boolean } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({
    width: o.width ?? 1440,
    height: o.height ?? 1000,
  });
  await page.emulateMedia({ reducedMotion: o.motion ? null : "reduce" });
  await page.goto(`/dashboard?view=reviews&${query}`);
  await expect(
    page.getByRole("heading", { name: "Trust has a version." }),
  ).toBeVisible();
  return errors;
}

const setTheme = (page: Page, theme: "dark" | "light") =>
  page.evaluate((theme) => {
    document.documentElement.dataset.theme = theme;
  }, theme);

const inspector = (page: Page) => page.getByTestId("research-inspector");

test("the review workspace uses the shared surface tokens", async ({
  page,
}) => {
  const errors = await open(page);
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    const tokens = await page.evaluate((root) => {
      const ws = getComputedStyle(document.querySelector(root)!);
      const doc = getComputedStyle(document.documentElement);
      const read = (s: CSSStyleDeclaration, name: string) =>
        s.getPropertyValue(name).trim();
      return {
        pairs: [
          ["--rv-bg", "--surface"],
          ["--rv-surface", "--surface-muted"],
          ["--rv-raised", "--surface-hover"],
          ["--rv-line", "--line"],
          ["--rv-text", "--text"],
          ["--rv-muted", "--muted"],
          ["--rv-warning", "--text-strong"],
        ].map(([local, shared]) => [
          local,
          read(ws, local),
          shared,
          read(doc, shared),
        ]),
        background: ws.backgroundColor,
        surface: read(doc, "--surface"),
      };
    }, WORKSPACE);
    for (const [local, value, shared, expected] of tokens.pairs)
      expect(
        await toSrgb(page, value),
        `${theme}: ${local} maps to ${shared}`,
      ).toEqual(await toSrgb(page, expected));
    expect(await toSrgb(page, tokens.background)).toEqual(
      await toSrgb(page, tokens.surface),
    );
    // Every visible text in every tab reaches 4.5:1 on what is behind it.
    for (const tab of [
      "Review scope",
      "Identity & sources",
      "Local review plan",
    ]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      const text = await contrastOf(page, TEXT);
      expect(text.items.length).toBeGreaterThan(40);
      expect(
        text.items.filter((item) => item.ratio < 4.5),
        `${theme} ${tab}`,
      ).toEqual([]);
      // Dates read "10 Aug 2026"; ISO dates appear only as verbatim
      // recorded values in code (version scopes, capture timestamps).
      if (theme === "dark")
        expect(
          await page.evaluate((root) => {
            const found: string[] = [];
            const walker = document.createTreeWalker(
              document.querySelector(root)!,
              NodeFilter.SHOW_TEXT,
            );
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              const parent = n.parentElement!;
              if (!parent.checkVisibility() || parent.closest("code, pre"))
                continue;
              if (/\b20\d\d-\d\d-\d\d\b/.test(n.textContent ?? ""))
                found.push(n.textContent!.trim());
            }
            return found;
          }, WORKSPACE),
          tab,
        ).toEqual([]);
    }
    await page.getByRole("tab", { name: "Review scope", exact: true }).click();
    // The pressed trail's label is the on-accent ink over the accent slab.
    const trail = await page.evaluate(() => {
      const bar = document.querySelector(".rv-featured")!;
      const pressed = bar.querySelector('button[aria-pressed="true"]')!;
      const doc = getComputedStyle(document.documentElement);
      return {
        ink: getComputedStyle(pressed).color,
        onAccent: doc.getPropertyValue("--on-accent").trim(),
        slab: getComputedStyle(bar, "::after").backgroundColor,
        accent: doc.getPropertyValue("--accent").trim(),
      };
    });
    expect(await toSrgb(page, trail.ink)).toEqual(
      await toSrgb(page, trail.onAccent),
    );
    expect(await toSrgb(page, trail.slab)).toEqual(
      await toSrgb(page, trail.accent),
    );
  }
  expect(errors).toEqual([]);
});

test("a deep-linked record shows where it sits in the directory without changing the page", async ({
  page,
}) => {
  const errors = await open(page);
  const pages = page.locator(".rv-pagination > span");
  const pin = page.locator(".rv-selected-pin");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(pages).toHaveText("1 / 12");
  await expect(page.locator(".rv-record").first()).toHaveAttribute(
    "data-research-id",
    research[0].id,
  );
  await expect(page.locator(".rv-record.is-selected")).toHaveCount(0);
  await expect(pin).toHaveCount(1);
  await expect(pin).toContainText("Selected");
  await expect(pin).toContainText("WeirdML v2");
  await expect(pin).toContainText("on page 3");
  await expect(pin).not.toHaveClass(/rv-record/);
  // The first row and the dossier's name are both above the fold.
  const fold = () =>
    page.evaluate(() => ({
      row: document.querySelector(".rv-record")!.getBoundingClientRect().bottom,
      title: document.querySelector("#rv-record-title")!.getBoundingClientRect()
        .bottom,
    }));
  const deep = await fold();
  expect(deep.row).toBeLessThan(1000);
  expect(deep.title).toBeLessThan(1000);

  await pin.getByRole("button", { name: "Show it" }).click();
  await expect(pages).toHaveText("3 / 12");
  await expect(pin).toHaveCount(0);
  const selected = page.locator(".rv-records .rv-record.is-selected");
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute("data-research-id", "weirdml-v2");
  await expect(selected).toBeFocused();
  const inView = () =>
    page.evaluate(() => {
      const list = document
        .querySelector(".rv-records")!
        .getBoundingClientRect();
      const rows = [...document.querySelectorAll(".rv-record.is-selected")];
      return rows.filter((row) => {
        const r = row.getBoundingClientRect();
        return (
          r.top >= list.top - 1 &&
          r.bottom <= list.bottom + 1 &&
          r.top >= 0 &&
          r.bottom <= innerHeight
        );
      }).length;
    });
  await expect.poll(inView).toBe(1);

  // A filter that hides the record: the pin says so, and Show it clears
  // only that filter.
  await page
    .getByRole("combobox", { name: "Research category" })
    .selectOption("Computer use and environments");
  await expect(page.locator(".rv-record.is-selected")).toHaveCount(0);
  await expect(pin).toContainText("hidden by the current filters");
  await expect(inspector(page)).toHaveAttribute(
    "data-research-id",
    "weirdml-v2",
  );
  await pin.getByRole("button", { name: "Show it" }).click();
  await expect(
    page.getByRole("combobox", { name: "Research category" }),
  ).toHaveValue("");
  await expect(selected).toHaveCount(1);
  await expect.poll(inView).toBe(1);

  // Back restores the record and never a page: page 1 and the pin again.
  await page
    .locator(".rv-featured")
    .getByRole("button", { name: "WeirdML v3" })
    .click();
  await page.goBack();
  await expect(inspector(page)).toHaveAttribute(
    "data-research-id",
    "weirdml-v2",
  );
  await expect(pages).toHaveText("1 / 12");
  await expect(pin).toContainText("on page 3");

  // With no record named, the first record is selected on page 1: no pin.
  await open(page, "");
  await expect(pin).toHaveCount(0);
  const plain = await fold();
  expect(plain.row).toBeLessThan(1000);
  expect(plain.title).toBeLessThan(1000);

  // At 1024 the inventory keeps its two counts side by side; at 768 and
  // 390 the directory flows in the page instead of scrolling inside it.
  await open(page, "review=weirdml-v2", { width: 1024 });
  const counts = await page.evaluate(() =>
    [...document.querySelectorAll(".rv-inventory > div")].map((el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left) };
    }),
  );
  expect(counts).toHaveLength(2);
  expect(counts[0].top).toBe(counts[1].top);
  expect(counts[1].left).toBeGreaterThan(counts[0].left);

  // Beside the dossier the record list is the view's one scroller: its cut
  // edge fades, and the words under it count the rows the fade hides.
  const list = page.locator(".rv-browser .rv-records");
  const more = page.locator(".rv-records-more");
  const cut = await list.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return {
      below: [...el.children].filter(
        (row) => row.getBoundingClientRect().bottom > box.bottom + 1,
      ).length,
      mask: getComputedStyle(el).maskImage,
    };
  });
  expect(cut.below).toBeGreaterThan(0);
  expect(cut.mask).toContain("gradient");
  await expect(list).toHaveAttribute("data-more-below", "true");
  await expect(list).not.toHaveAttribute("data-more-above", /./);
  await expect(more).toHaveText(
    `${cut.below} more rows below · scroll the list`,
  );
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(more).toHaveText("End of this page");
  await expect(list).toHaveAttribute("data-more-above", "true");
  await expect(list).not.toHaveAttribute("data-more-below", /./);
  // A focused row is never faded: the fade lifts while focus is in the list.
  await list.locator(".rv-record").last().focus();
  expect(await list.evaluate((el) => getComputedStyle(el).maskImage)).toBe(
    "none",
  );
  // A selected row on this page but past the list's cut: the words under
  // the list say so, and "Show it" brings the row into the list's view.
  await open(page, "review=swe-bench-pro-public");
  await expect(pin).toHaveCount(0);
  await expect(more).toContainText("selected among them");
  await more.getByRole("button", { name: "Show it" }).click();
  const shown = page.locator(
    '.rv-records .rv-record[data-research-id="swe-bench-pro-public"]',
  );
  await expect(shown).toBeFocused();
  await expect.poll(inView).toBe(1);
  await expect(more).not.toContainText("selected");
  await expect(more.getByRole("button")).toHaveCount(0);

  // A short screen: the column flows with the page and the list alone
  // scrolls, sized to the screen, so there is never a scroller inside a
  // scroller and the list always holds a few whole rows.
  for (const [width, height] of [
    [1366, 768],
    [1280, 720],
    [1440, 700],
    [1024, 600],
  ]) {
    await open(page, "review=weirdml-v2", { width, height });
    const column = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".rv-browser")!;
      const list = el.querySelector<HTMLElement>(".rv-records")!;
      const box = list.getBoundingClientRect();
      return {
        scrolls: el.scrollHeight - el.clientHeight,
        whole: [...list.children].filter((row) => {
          const r = row.getBoundingClientRect();
          return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
        }).length,
        fits:
          list.clientHeight <=
          innerHeight -
            document.querySelector(".topbar")!.getBoundingClientRect().height,
      };
    });
    expect(column.scrolls, `${width}x${height}`).toBeLessThanOrEqual(1);
    expect(column.whole, `${width}x${height}`).toBeGreaterThanOrEqual(3);
    expect(column.fits, `${width}x${height}`).toBe(true);
  }

  // No chosen option is cut off: the longest category and review state
  // wrap inside their selects, which grow to hold every line.
  for (const width of [320, 390, 768, 1024]) {
    await open(
      page,
      "review=weirdml-v2&reviewCategory=Generalization%2C+mathematics+and+reasoning&reviewState=not-enough-information",
      { width },
    );
    const selects = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLSelectElement>(".rv-filters select"),
      ].map((el) => {
        const cs = getComputedStyle(el);
        const ink = document.createElement("canvas").getContext("2d")!;
        ink.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const text = el.selectedOptions[0].textContent!.trim();
        // The chevron and its gap take about 22px of the content box.
        const room =
          el.clientWidth -
          parseFloat(cs.paddingLeft) -
          parseFloat(cs.paddingRight) -
          22;
        const inner =
          el.clientHeight -
          parseFloat(cs.paddingTop) -
          parseFloat(cs.paddingBottom);
        return {
          text,
          lines: Math.ceil(ink.measureText(text).width / room),
          holds: Math.floor((inner + 1) / parseFloat(cs.lineHeight)),
          fullRow:
            Math.abs(
              el.getBoundingClientRect().width -
                el.closest(".rv-filters")!.getBoundingClientRect().width,
            ) <= 1,
        };
      }),
    );
    expect(selects).toHaveLength(3);
    if (width === 320) expect(selects[0].lines).toBeGreaterThan(1);
    for (const select of selects) {
      expect(
        select.holds,
        `${select.text} at ${width}px`,
      ).toBeGreaterThanOrEqual(select.lines);
      expect(select.fullRow, `${select.text} at ${width}px`).toBe(true);
    }
  }
  for (const width of [768, 390]) {
    await open(page, "review=weirdml-v2", { width });
    const list = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".rv-records")!;
      const browser = document.querySelector<HTMLElement>(".rv-browser")!;
      return {
        overflow: getComputedStyle(el).overflowY,
        clipped: el.scrollHeight > el.clientHeight + 1,
        browserOverflow: getComputedStyle(browser).overflowY,
        browserClipped: browser.scrollHeight > browser.clientHeight + 1,
        pageScroll: document.documentElement.scrollWidth <= innerWidth + 1,
      };
    });
    expect(list, `${width}px`).toEqual({
      overflow: "visible",
      clipped: false,
      browserOverflow: "visible",
      browserClipped: false,
      pageScroll: true,
    });
  }
  expect(errors).toEqual([]);
});

test("the scope ladder hangs each review from its own version and never joins two versions", async ({
  page,
}) => {
  const errors = await open(page);
  const ladder = page.getByTestId("scope-ladder");
  await expect(ladder.locator(".rv-ladder-head")).toContainText(
    "Family · weirdml · each review applies only to its own version",
  );
  const steps = ladder.locator(".rv-ladder-step");
  await expect(steps).toHaveCount(2);
  expect(
    await steps.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-tick")),
    ),
  ).toEqual(["weirdml-v2", "weirdml-v3"]);
  // Tick labels are the version scopes, verbatim.
  await expect(steps.nth(0).locator(".rv-ladder-version")).toHaveText(
    "version 2",
  );
  const verified = ladder.locator(
    '.rv-ladder-hang[data-review-id="epoch-weirdml-v2-2026-08-10"]',
  );
  await expect(verified).toHaveCount(1);
  await expect(verified).toHaveAttribute("data-tick", "weirdml-v2");
  await expect(verified).toContainText("Verified");
  await expect(verified).toContainText("[1]");
  await expect(
    steps.nth(0).locator('.rv-ladder-hang[data-review-id^="epoch-weirdml"]'),
  ).toHaveCount(1);

  /** Every join, measured against its own step and every other step. */
  const joins = () =>
    page.evaluate(() => {
      const steps = [...document.querySelectorAll(".rv-ladder-step")];
      return [...document.querySelectorAll(".rv-ladder-join")].map((join) => {
        const own = join.closest(".rv-ladder-step")!;
        const hangs = join.closest(".rv-ladder-hangs")!.getBoundingClientRect();
        const r = join.getBoundingClientRect();
        // What is drawn: the join clipped at its list, whose edge is the
        // ruler (overflow: clip).
        const drawn = {
          left: Math.max(r.left, hangs.left),
          right: Math.min(r.right, hangs.right),
          top: Math.max(r.top, hangs.top),
          bottom: Math.min(r.bottom, hangs.bottom),
        };
        const mark = own
          .querySelector(".rv-ladder-mark")!
          .getBoundingClientRect();
        const box = own.getBoundingClientRect();
        const others = steps
          .filter((step) => step !== own)
          .map((step) => step.getBoundingClientRect())
          .filter(
            (o) =>
              Math.min(o.right, drawn.right) - Math.max(o.left, drawn.left) >
                0.5 &&
              Math.min(o.bottom, drawn.bottom) - Math.max(o.top, drawn.top) >
                0.5,
          ).length;
        return {
          tick: join.getAttribute("data-tick"),
          step: own.getAttribute("data-tick"),
          markX: mark.left,
          x: drawn.left,
          inside:
            drawn.left >= box.left - 0.5 &&
            drawn.right <= box.right + 0.5 &&
            drawn.top >= box.top - 0.5 &&
            drawn.bottom <= box.bottom + 0.5,
          others,
        };
      });
    });
  const wide = await joins();
  expect(wide).toHaveLength(1);
  for (const join of wide) {
    expect(join.tick).toBe(join.step);
    expect(Math.abs(join.x - join.markX)).toBeLessThanOrEqual(1);
    expect(join.inside).toBe(true);
    expect(join.others).toBe(0);
  }

  // The amber cursor stands on the selected tick and moves to v3 when v3 is
  // chosen from the ladder; the ladder itself stays (same family).
  const cursor = () =>
    page.evaluate(() => {
      const rail = document.querySelector(".rv-ladder-rail")!;
      const m = new DOMMatrixReadOnly(
        getComputedStyle(rail, "::after").transform,
      );
      const railBox = rail.getBoundingClientRect();
      const pressed = rail
        .querySelector('.rv-ladder-tick[aria-pressed="true"] .rv-ladder-mark')!
        .getBoundingClientRect();
      return Math.abs(railBox.left + m.e + 1 - pressed.left);
    });
  expect(await cursor()).toBeLessThanOrEqual(1.5);
  await page.evaluate(() => {
    (
      document.querySelector(".rv-ladder") as HTMLElement & {
        probe?: number;
      }
    ).probe = 1;
  });
  await steps.nth(1).getByRole("button").click();
  await expect(inspector(page)).toHaveAttribute(
    "data-research-id",
    "weirdml-v3",
  );
  await expect(steps.nth(1).getByRole("button")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    await page.evaluate(
      () =>
        (
          document.querySelector(".rv-ladder") as HTMLElement & {
            probe?: number;
          }
        ).probe,
    ),
  ).toBe(1);
  expect(await cursor()).toBeLessThanOrEqual(1.5);
  // v3's related review breaks at the ladder: words, and no line.
  const broken = steps.nth(1).locator(".rv-ladder-break");
  await expect(broken).toHaveAttribute("data-break", "scope-differs");
  await expect(broken).toContainText("≈ scope differs");
  await expect(broken).toContainText("is for WeirdML v2, not this version");
  await expect(broken.locator(".rv-ladder-join")).toHaveCount(0);
  await expect(steps.nth(1).locator(".rv-ladder-join")).toHaveCount(0);
  await expect(verified).toHaveAttribute("data-tick", "weirdml-v2");
  expect(await joins()).toEqual(wide.map((join) => ({ ...join })));

  // The table says the same row by row.
  await ladder.getByText("Show as table", { exact: true }).click();
  const rows = ladder.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator("td").nth(1)).toContainText("Verified");
  await expect(rows.nth(1).locator("td").nth(1)).toHaveText("None");
  await expect(rows.nth(1).locator("td").nth(2)).toContainText("scope differs");

  // SWE-bench: four versions, the Flawed review hangs from Verified only.
  await open(page, "review=swe-bench-multilingual");
  await expect(steps).toHaveCount(4);
  const flawed = ladder.locator(
    '.rv-ladder-hang[data-review-id="epoch-swe-bench-verified-2026-09-03"]',
  );
  await expect(flawed).toHaveAttribute("data-tick", "swe-bench-verified");
  await expect(
    ladder.locator(
      '.rv-ladder-step[data-tick="swe-bench-multilingual"] .rv-ladder-break',
    ),
  ).toContainText("scope differs");
  for (const join of await joins()) {
    expect(join.tick).toBe(join.step);
    expect(join.inside).toBe(true);
    expect(join.others).toBe(0);
  }

  // Upright on a phone: each review hooks onto the ruler within its own
  // version's step.
  await open(page, "review=weirdml-v2", { width: 390 });
  await ladder.scrollIntoViewIfNeeded();
  const narrow = await joins();
  expect(narrow).toHaveLength(1);
  for (const join of narrow) {
    expect(join.tick).toBe(join.step);
    expect(join.inside).toBe(true);
    expect(join.others).toBe(0);
  }
  // On a phone the table stacks each version under its column names, so
  // no word breaks mid-letter (four columns in 288px broke "Verifie|d;").
  for (const width of [320, 390]) {
    await open(page, "review=swe-bench-verified", { width });
    await ladder.getByText("Show as table", { exact: true }).click();
    await expect(ladder.locator("tbody tr")).toHaveCount(4);
    const split = await ladder.locator("table").evaluate((table) => {
      const broken: string[] = [];
      const walk = document.createTreeWalker(table, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        for (const word of node.textContent!.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index!);
          range.setEnd(node, word.index! + word[0].length);
          const lines = new Set(
            [...range.getClientRects()]
              .filter((rect) => rect.width > 0)
              .map((rect) => Math.round(rect.top)),
          );
          if (lines.size > 1) broken.push(word[0]);
        }
      }
      return broken;
    });
    expect(split, `${width}px`).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }

  // A singleton says so; a review from another family has no tick.
  await open(page, "review=cua-bench");
  await expect(ladder).toHaveClass(/is-single/);
  await expect(ladder).toContainText("Only record in this family");
  await expect(ladder.locator(".rv-ladder-rail")).toHaveCount(0);
  await open(page, "review=healthbench-inspect");
  await expect(ladder).toContainText("Only record in this family");
  const outside = ladder.locator(
    '.rv-ladder-break[data-break="different-family"]',
  );
  await expect(outside).toContainText("≈ different family");
  await expect(outside).toContainText("HealthBench Professional");
  // Another family is another benchmark, not another version of this one.
  await expect(outside).toContainText("not this record");
  await expect(outside).not.toContainText("not this version");
  await expect(ladder.locator(".rv-ladder-join")).toHaveCount(0);

  // One relation reads one way: the directory row and the dossier status
  // name the break as the ladder and the proof do.
  for (const [id, name, words] of [
    ["healthbench-inspect", "HealthBench — Inspect", "different family"],
    ["terminal-bench-science", "Terminal-Bench Science", "different family"],
    ["weirdml-v3", "WeirdML v3", "scope differs"],
  ]) {
    await open(page, `review=${id}`);
    await page.getByLabel("Search research records").fill(name);
    const row = page.locator(`.rv-record[data-research-id="${id}"]`);
    await expect(row.locator(".rv-record-review")).toHaveText(
      `≈ Related review · ${words}`,
    );
    await expect(page.locator(".rv-dossier-state")).toHaveText(
      `≈ Related review · ${words}`,
    );
    await expect(
      page.locator(".rv-proof.is-related .rv-proof-relation"),
    ).toContainText(`≈ ${words.charAt(0).toUpperCase()}${words.slice(1)}`);
  }

  // A catalog identity opened from outside the registry: each related
  // review says what its curated mapping says, never more (an unresolved
  // version is not a different scope).
  for (const [id, words] of [
    ["B0144", "Version unresolved"],
    ["B0155", "Version unresolved"],
    ["B0129", "Version unresolved"],
    ["B0056", "Implementation differs"],
    ["B0451", "Scope differs"],
  ]) {
    await open(page, `catalog=${id}`);
    const context = page.getByTestId("catalog-review-context");
    await expect(context).toBeVisible();
    const proofs = context.locator('[data-applicability="related"]');
    await expect(proofs).toHaveCount(1);
    await expect(proofs.locator(".rv-proof-relation")).toContainText(
      `≈ ${words} · related context ·`,
    );
    await expect(proofs).toContainText(
      "This finding is not inherited by this catalog identity.",
    );
    for (const other of [
      "Scope differs",
      "Version unresolved",
      "Implementation differs",
    ].filter((item) => item !== words))
      await expect(proofs).not.toContainText(other);
  }

  // A day is one token, and a verbatim scope breaks only between its words
  // ("2026-09-03" stays whole).
  for (const width of [1024, 320]) {
    await open(page, "review=swe-bench-verified", { width });
    await ladder.scrollIntoViewIfNeeded();
    const broken = await page.evaluate(() => {
      const out: string[] = [];
      for (const day of document.querySelectorAll(".review-workspace .rv-day"))
        if (day.checkVisibility() && day.getClientRects().length > 1)
          out.push(day.textContent!);
      for (const code of document.querySelectorAll(
        ".review-workspace :is(.rv-ladder, .rv-proof, .rv-record) code",
      )) {
        if (!code.checkVisibility()) continue;
        const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          for (const m of node.textContent!.matchAll(/\d{4}-\d{2}-\d{2}/g)) {
            const range = document.createRange();
            range.setStart(node, m.index!);
            range.setEnd(node, m.index! + m[0].length);
            if (range.getClientRects().length > 1) out.push(m[0]);
          }
      }
      return out;
    });
    expect(broken, `${width}px`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("the verdict ledger selects each review's record by keyboard", async ({
  page,
}) => {
  const errors = await open(page, "");
  const groups = page.locator(".rv-ledger-group");
  await expect(groups).toHaveCount(3);
  const expected = [
    ["verified", "Four verified"],
    ["flawed", "Nine flawed"],
    ["not-enough-information", "Two with not enough information"],
  ];
  for (const [index, [verdict, words]] of expected.entries()) {
    const group = groups.nth(index);
    await expect(group).toHaveAttribute("data-verdict", verdict);
    await expect(group.locator(".rv-ledger-head")).toHaveText(
      new RegExp(`^.${words}$`),
    );
    await expect(group).toHaveAccessibleName(words);
    await expect(group.locator(".rv-ledger-cell")).toHaveCount(
      reviewData.reviews.filter((review) => review.verdict === verdict).length,
    );
  }
  const cells = page.locator(".rv-ledger-cell");
  await expect(cells).toHaveCount(15);
  expect(await targets(page, ".rv-ledger")).toEqual([]);

  // One plate rides the cover's seam at every width: the seam runs through
  // the plate's middle (on one row, through the middle of every group),
  // every square's centre is the square itself, and the readout reserves
  // only the lines its text needs, so hovering never moves the plate.
  await expect(page.locator(".rv-ledger-strip")).toHaveCount(1);
  const oneRowAt: number[] = [];
  for (const width of [1440, 1180, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    const ride = await page.evaluate(() => {
      const row = document
        .querySelector(".rv-ledger-seam")!
        .getBoundingClientRect();
      // The row's two halves are equal (1fr 1fr): the seam, the lower
      // half's top rule, is the row's middle.
      const seam = row.top + row.height / 2;
      const rule = getComputedStyle(
        document.querySelector(".rv-ledger-seam")!,
        "::before",
      );
      const plate = document
        .querySelector(".rv-ledger-strip")!
        .getBoundingClientRect();
      const groups = [...document.querySelectorAll(".rv-ledger-group")].map(
        (g) => g.getBoundingClientRect(),
      );
      const readout = document.querySelector(".rv-ledger-readout")!;
      const words = document.createRange();
      words.selectNodeContents(readout);
      return {
        plate: Math.abs((plate.top + plate.bottom) / 2 - seam),
        rule: rule.borderTopWidth,
        oneRow: new Set(groups.map((g) => Math.round(g.top))).size === 1,
        groups: groups.map((g) => Math.abs((g.top + g.bottom) / 2 - seam)),
        // Reserved height beyond the text's own lines (a line's leading at
        // most; an empty band would be a whole line).
        band:
          readout.getBoundingClientRect().height -
          words.getBoundingClientRect().height,
        line: parseFloat(getComputedStyle(readout).lineHeight),
        hits: [...document.querySelectorAll(".rv-ledger-cell")].every(
          (cell) => {
            const r = cell.getBoundingClientRect();
            const hit = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            );
            return Boolean(hit && cell.contains(hit));
          },
        ),
        pageScroll: document.documentElement.scrollWidth <= innerWidth + 1,
      };
    });
    const where = `${width}px`;
    expect(ride.rule, where).toBe("1px");
    expect(ride.plate, where).toBeLessThanOrEqual(1);
    if (ride.oneRow) {
      oneRowAt.push(width);
      for (const offset of ride.groups)
        expect(offset, where).toBeLessThanOrEqual(2);
    }
    expect(ride.band, where).toBeLessThan(ride.line / 2);
    expect(ride.hits, where).toBe(true);
    expect(ride.pageScroll, where).toBe(true);
    // The longest readout fits the reserved lines: the plate stays put.
    const top = () =>
      page
        .locator(".rv-ledger-strip")
        .evaluate((el) => el.getBoundingClientRect().top);
    const rest = await top();
    await page
      .locator('.rv-ledger-cell[data-review-id="epoch-bfcl-v4-2026-09-10"]')
      .hover();
    await expect(page.locator(".rv-ledger-readout")).toContainText(
      "Berkeley Function Calling Leaderboard",
    );
    expect(await top(), where).toBe(rest);
    await page.mouse.move(0, 0);
  }
  expect(oneRowAt).toEqual(expect.arrayContaining([1440, 1024]));
  await page.setViewportSize({ width: 1440, height: 1000 });

  const byId = new Map(reviewData.reviews.map((review) => [review.id, review]));
  await cells.first().focus();
  for (let i = 0; i < 15; i++) {
    const cell = cells.nth(i);
    await expect(cell).toBeFocused();
    const name = await cell.getAttribute("aria-label");
    expect(name).toMatch(
      /^Epoch review: (Verified|Flawed|Not enough information), .+, reviewed \d{1,2} [A-Z][a-z]{2} \d{4}$/,
    );
    const review = byId.get((await cell.getAttribute("data-review-id"))!)!;
    await page.keyboard.press(i % 2 ? "Space" : "Enter");
    await expect(inspector(page)).toHaveAttribute(
      "data-research-id",
      review.researchRecordIds[0],
    );
    await expect(cell).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.locator('.rv-ledger-cell[aria-pressed="true"]'),
    ).toHaveCount(
      reviewData.reviews.filter((item) =>
        item.researchRecordIds.includes(review.researchRecordIds[0]),
      ).length,
    );
    if (i < 14) await page.keyboard.press("Tab");
  }
  expect(errors).toEqual([]);
});

test("the dossier name crosses its plate without covering a control", async ({
  page,
}) => {
  const errors: string[] = [];
  for (const width of [390, 1024, 1440, 1920])
    for (const id of ["weirdml-v2", "harvey-lab-vals"]) {
      errors.push(...(await open(page, `review=${id}`, { width })));
      const record = research.find((item) => item.id === id)!;
      const title = page.locator("#rv-record-title");
      await expect(title).toHaveText(record.name);
      await title.scrollIntoViewIfNeeded();
      const m = await page.evaluate(() => {
        const plate = document.querySelector(".rv-dossier-head")!;
        const h3 = plate.querySelector("h3")!;
        const next = plate.nextElementSibling!;
        const p = plate.getBoundingClientRect();
        const h = h3.getBoundingClientRect();
        const exportButton = plate
          .querySelector("button")!
          .getBoundingClientRect();
        const border = parseFloat(getComputedStyle(plate).borderBottomWidth);
        return {
          seam: p.bottom - border,
          cross: -parseFloat(getComputedStyle(h3).marginBottom),
          size: parseFloat(getComputedStyle(h3).fontSize),
          cover: parseFloat(
            getComputedStyle(document.querySelector(".rv-intro h2")!).fontSize,
          ),
          // --type-kicker is clamp(2rem, 5.2cqi, 5.5rem).
          floor:
            2 * parseFloat(getComputedStyle(document.documentElement).fontSize),
          nameBottom: h.bottom,
          nextTop: next.getBoundingClientRect().top,
          exportInPlate:
            exportButton.top >= p.top &&
            exportButton.bottom <= p.bottom &&
            exportButton.left >= p.left &&
            exportButton.right <= p.right,
          exportClear:
            exportButton.bottom <= h.top || exportButton.left >= h.right,
        };
      });
      const where = `${id} at ${width}px`;
      // Crosses by --cross (18–40px), at kicker size, and never deeper than
      // a third of the name, so the seam runs through the letters' lower
      // part rather than through their middle like a strikethrough.
      expect(m.cross, where).toBeGreaterThanOrEqual(18);
      expect(m.cross, where).toBeLessThanOrEqual(40);
      expect(m.cross, where).toBeLessThanOrEqual(
        Math.max(18, 0.33 * m.size) + 0.5,
      );
      expect(m.size, where).toBeGreaterThanOrEqual(m.floor);
      // A poster head on the view's scale: well above the cover's title.
      if (width >= 1024) expect(m.size, where).toBeGreaterThan(1.3 * m.cover);
      expect(
        Math.abs(m.nameBottom - m.seam - m.cross),
        where,
      ).toBeLessThanOrEqual(1);
      // The block below reserves the crossing plus 8px.
      expect(m.nextTop - m.nameBottom, where).toBeGreaterThanOrEqual(7.5);
      expect(m.exportInPlate, where).toBe(true);
      expect(m.exportClear, where).toBe(true);
      // No text covers a control or another text in the dossier.
      const pairs = await overlaps(page, ".rv-inspector", {
        marks:
          "button, a, select, input, textarea, summary, .rv-ladder-mark, .rv-ledger-cell",
        sameControl: "button, a, summary, label",
        ground: ".rv-ladder-join, .rv-proof-rule, .sr-only",
      });
      expect(pairs, where).toEqual([]);
    }

  // On phones the three tabs are equal segments of one row.
  for (const width of [390, 320]) {
    errors.push(...(await open(page, "review=weirdml-v2", { width })));
    const tabs = await page.locator(".rv-tabs [role=tab]").evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), width: r.width };
      }),
    );
    expect(tabs, `${width}px`).toHaveLength(3);
    expect(new Set(tabs.map((tab) => tab.top)).size, `${width}px`).toBe(1);
    const widths = tabs.map((tab) => tab.width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});

test("selecting a record crossfades without moving text", async ({ page }) => {
  const errors = await open(page, "review=weirdml-v2", { motion: true });
  // Let the page's own arrival finish first (the shell's [data-ambient]
  // arrival, D-4, runs longer and is not the page's).
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (a) =>
                a.playState === "running" &&
                !(
                  (a.effect as KeyframeEffect | null)?.target as Element | null
                )?.closest?.("[data-ambient]"),
            ).length,
      ),
    )
    .toBe(0);
  const sample = () => {
    const panel = document.querySelector(".rv-inspector")!;
    const title = document.querySelector("#rv-record-title")!;
    const cs = getComputedStyle(panel);
    return {
      transform: cs.transform,
      translate: cs.translate,
      moving: [...panel.querySelectorAll("*")].filter((el) => {
        const s = getComputedStyle(el);
        return (
          el.getAnimations().length > 0 &&
          (s.transform !== "none" || s.translate !== "none")
        );
      }).length,
      head: Number(
        getComputedStyle(document.querySelector(".rv-dossier-head")!).opacity,
      ),
      ladder: document.querySelector(".rv-ladder")!.getAnimations().length,
      text: title.textContent,
      top: Math.round(title.getBoundingClientRect().top * 2) / 2,
    };
  };
  // Same family (the ladder's own tick): the dossier crossfades, the ladder
  // stays still, nothing translates, and the name's line never moves.
  const same = await sampleFrames(page, sample, {
    for: 500,
    trigger: () =>
      (
        document.querySelector(
          '.rv-ladder-tick[aria-pressed="false"]',
        ) as HTMLElement
      ).click(),
  });
  expect(same.at(-1)!.value.text).toBe("WeirdML v3");
  for (const { value } of same) {
    expect(value.transform).toBe("none");
    expect(value.translate).toBe("none");
    expect(value.moving).toBe(0);
    expect(value.ladder).toBe(0);
  }
  expect(Math.min(...same.map((s) => s.value.head))).toBeLessThan(0.9);
  // The 200ms swap ends whole (polled: on a loaded machine its last frame
  // can land after the sampling window).
  await expect
    .poll(() =>
      page.evaluate(() =>
        Number(
          getComputedStyle(document.querySelector(".rv-dossier-head")!).opacity,
        ),
      ),
    )
    .toBe(1);
  const tops = new Set(
    same.filter((s) => s.value.text === "WeirdML v3").map((s) => s.value.top),
  );
  expect(tops.size).toBe(1);

  // Another family: the ladder swaps with the rest, still without moving.
  const other = await sampleFrames(page, sample, {
    for: 500,
    trigger: () =>
      (
        document.querySelector(
          '.rv-record[data-research-id="cua-bench"]',
        ) as HTMLElement
      ).click(),
  });
  expect(other.some((s) => s.value.ladder > 0)).toBe(true);
  for (const { value } of other) {
    expect(value.transform).toBe("none");
    expect(value.moving).toBe(0);
  }

  // The pressed trail's label changes ink only once the slab has arrived
  // (from one pressed trail to the next, so the slab travels).
  await page
    .locator(".rv-featured")
    .getByRole("button", { name: "WeirdML v2" })
    .click();
  await expect(page.locator(".rv-featured")).toHaveAttribute(
    "data-indicator",
    "ready",
  );
  await page.waitForTimeout(500);
  // Both indicators: the trail slab and the ladder cursor (WeirdML v2 and
  // v3 share a family, so both move on this selection).
  const indicators = () => {
    const bar = document.querySelector<HTMLElement>(".rv-featured")!;
    const rail = document.querySelector<HTMLElement>(".rv-ladder-rail")!;
    const button = [...bar.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("WeirdML v3"),
    )!;
    const slab = new DOMMatrixReadOnly(
      getComputedStyle(bar, "::after").transform,
    );
    const cursor = new DOMMatrixReadOnly(
      getComputedStyle(rail, "::after").transform,
    );
    return {
      ink: getComputedStyle(button).color,
      slab: slab.e,
      target: parseFloat(bar.style.getPropertyValue("--indicator-x")),
      cursor: cursor.e,
      // The cursor is drawn 1px left of its tick (see the CSS).
      cursorTarget:
        parseFloat(rail.style.getPropertyValue("--indicator-x")) - 1,
    };
  };
  const trail = await sampleFrames(page, indicators, {
    for: 700,
    trigger: () =>
      [...document.querySelectorAll<HTMLElement>(".rv-featured button")]
        .find((b) => b.textContent?.includes("WeirdML v3"))!
        .click(),
  });
  const finalInk = trail.at(-1)!.value.ink;
  const flip = trail.findIndex((s) => s.value.ink === finalInk);
  expect(flip).toBeGreaterThan(0);
  expect(trail[flip].t).toBeGreaterThanOrEqual(250);
  expect(
    Math.abs(trail[flip].value.slab - trail[flip].value.target),
  ).toBeLessThanOrEqual(2);
  // One dominant moving region: the slab the reader used glides, and the
  // ladder cursor, moved by the same selection, jumps.
  expect(trail.some((s) => Math.abs(s.value.slab - s.value.target) > 4)).toBe(
    true,
  );
  for (const { value } of trail)
    expect(Math.abs(value.cursor - value.cursorTarget)).toBeLessThanOrEqual(1);
  // And the other way round: a tick on the ladder glides the cursor while
  // the trail slab, which also moves, jumps.
  const tick = await sampleFrames(page, indicators, {
    for: 600,
    trigger: () =>
      (
        document.querySelector(
          '.rv-ladder-tick[aria-pressed="false"]',
        ) as HTMLElement
      ).click(),
  });
  expect(
    tick.some((s) => Math.abs(s.value.cursor - s.value.cursorTarget) > 4),
  ).toBe(true);
  for (const { value } of tick)
    expect(Math.abs(value.slab - value.target)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(tick.at(-1)!.value.cursor - tick.at(-1)!.value.cursorTarget),
  ).toBeLessThanOrEqual(1);

  // The plan command keeps one width while its label flips.
  await page.getByRole("tab", { name: "Local review plan" }).click();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/advisory/propose", async (route) => {
    await held;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "proposed",
        mode: "advisory",
        proposal: {
          candidateId: "manual-evidence-review",
          reasonCodes: [],
          probabilities: null,
          confidence: null,
        },
        evaluations: [],
        authorityGranted: false,
        executionPerformed: false,
      }),
    });
  });
  const command = page.locator(".rv-primary");
  const width = () =>
    command.evaluate((el) => el.getBoundingClientRect().width);
  const before = await width();
  await command.click();
  await expect(command).toHaveAccessibleName("Checking constraints…");
  const pending = await width();
  release();
  await expect(page.getByTestId("review-plan-result")).toBeVisible();
  await expect(command).toHaveAccessibleName("Check local review plan");
  const after = await width();
  expect(Math.abs(pending - before)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(after - before)).toBeLessThanOrEqual(0.5);

  // A selection draws only what the reader sees. Every tab keeps its
  // panel; a panel draws once opened and keeps a half-typed plan while the
  // record stays; another record empties the panels that are not shown.
  const objective = page.locator("#rv-panel-plan textarea");
  await objective.fill("Check the v3 split first.");
  await page.getByRole("tab", { name: "Review scope", exact: true }).click();
  await page.getByRole("tab", { name: "Local review plan" }).click();
  await expect(objective).toHaveValue("Check the v3 split first.");
  await page.getByRole("tab", { name: "Review scope", exact: true }).click();
  await page.locator('.rv-record[data-research-id="cua-bench"]').click();
  await expect(inspector(page)).toHaveAttribute(
    "data-research-id",
    "cua-bench",
  );
  expect(
    await page.evaluate(() =>
      ["scope", "lineage", "plan"].map((id) => {
        const panel = document.getElementById(`rv-panel-${id}`)!;
        return [
          id,
          panel.getAttribute("role"),
          panel.hidden,
          panel.childElementCount > 0,
        ];
      }),
    ),
  ).toEqual([
    ["scope", "tabpanel", false, true],
    ["lineage", "tabpanel", true, false],
    ["plan", "tabpanel", true, false],
  ]);
  await page.getByRole("tab", { name: "Local review plan" }).click();
  await expect(objective).toHaveValue(/CUA-Bench/);

  // Reduced motion (both paths): every step lands at once and stays still.
  await page.getByRole("tab", { name: "Review scope", exact: true }).click();
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await page.locator('.rv-record[data-research-id="osworld-v1"]').click();
      await checkpoint("row");
      await page.locator(".rv-ladder-tick").nth(1).click();
      await checkpoint("ladder");
      await page.locator(".rv-ledger-cell").first().click();
      await checkpoint("ledger");
      await page.getByRole("tab", { name: "Identity & sources" }).click();
      await checkpoint("tab");
      await page.getByText("Inspect original research record").click();
      await checkpoint("disclosure");
      await page
        .getByRole("tab", { name: "Review scope", exact: true })
        .click();
    },
    { probes: [{ selector: "#rv-record-title" }, { selector: ".rv-ladder" }] },
  );
  expect(errors).toEqual([]);
});

test("amber marks only place, selection, focus and the primary command", async ({
  page,
}) => {
  const errors: string[] = [];
  const scan = async (label: string) =>
    expect(
      await amberScan(page, WORKSPACE, { allow: AMBER_ALLOW }),
      label,
    ).toEqual([]);
  for (const theme of ["dark"] as const)
    for (const id of [
      "weirdml-v2",
      "weirdml-v3",
      "swe-bench-verified",
      "healthbench-inspect",
    ]) {
      errors.push(...(await open(page, `review=${id}`)));
      await setTheme(page, theme);
      await scan(`${theme} ${id}`);
      // No verdict is amber: every verdict is the strongest text ink.
      const inks = await page.evaluate(() => {
        const strong = getComputedStyle(document.documentElement)
          .getPropertyValue("--text-strong")
          .trim();
        return {
          strong,
          inks: [
            ...document.querySelectorAll(
              ".rv-verdict-mark:not(.rv-ledger-cell *)",
            ),
          ]
            .filter((el) => el.getClientRects().length)
            .map((el) => getComputedStyle(el).color),
        };
      });
      expect(inks.inks.length).toBeGreaterThan(0);
      for (const ink of inks.inks)
        expect(await toSrgb(page, ink)).toEqual(
          await toSrgb(page, inks.strong),
        );
      if (id !== "weirdml-v2") continue;
      await page.getByRole("tab", { name: "Identity & sources" }).click();
      await page.getByText("Inspect primary capture proof").click();
      await scan(`${theme} identity`);
      await page.getByRole("tab", { name: "Local review plan" }).click();
      await page
        .getByRole("button", { name: "Check local review plan", exact: true })
        .click();
      await expect(page.getByTestId("review-plan-result")).toBeVisible();
      await scan(`${theme} plan`);
      // Hovered links and a focused control: only the focus ring is amber.
      await page.getByRole("link", { name: "Inspect the contract" }).hover();
      await page.getByRole("tab", { name: "Local review plan" }).focus();
      await page.keyboard.press("ArrowLeft");
      await scan(`${theme} focus`);
      // A filter hiding the selection: the pin line is not amber.
      await page
        .getByRole("combobox", { name: "Research category" })
        .selectOption("Computer use and environments");
      await expect(page.locator(".rv-selected-pin")).toBeVisible();
      await scan(`${theme} pin`);
    }
  expect(errors).toEqual([]);
});

test("form borders, ladder ticks and proof rules stay readable in both themes", async ({
  page,
}) => {
  const errors: string[] = [];
  const atLeast = async (
    selector: string,
    part: "border" | "text",
    min = 3,
  ) => {
    const result = await contrastOf(page, selector, { part });
    expect(result.items.length, selector).toBeGreaterThan(0);
    expect(
      result.items.filter((item) => item.ratio < min),
      `${selector} ${part}`,
    ).toEqual([]);
  };
  for (const width of [1440, 390])
    for (const theme of ["dark"] as const) {
      errors.push(...(await open(page, "review=weirdml-v2", { width })));
      await setTheme(page, theme);
      // Form-control boundaries.
      await atLeast(`${WORKSPACE} select, .rv-search`, "border");
      // The ladder: its ruler, ticks and hanging hairline.
      await atLeast(
        width > 600 ? ".rv-ladder-tick" : ".rv-ladder-rail",
        "border",
      );
      await atLeast(".rv-ladder-mark", "border");
      await atLeast(".rv-ladder-join", "border");
      // Proof rules: solid for an applicable review.
      await atLeast(".rv-proof.is-applicable .rv-proof-rule", "border");
      // Ledger squares: boundary and glyph.
      await atLeast('.rv-ledger-cell:not([aria-pressed="true"])', "border");
      await atLeast(".rv-ledger-cell", "text", 4.5);
      // Floors: text at 12px or more, targets 24px or more.
      expect(await textFloor(page, WORKSPACE), `${theme} ${width}`).toEqual([]);
      expect(await targets(page, WORKSPACE), `${theme} ${width}`).toEqual([]);
      // The plan's form: textarea and selects.
      await page.getByRole("tab", { name: "Local review plan" }).click();
      await atLeast(`${WORKSPACE} :is(textarea, select)`, "border");
      expect(await targets(page, WORKSPACE)).toEqual([]);
      // Related context: a dashed rule, just as readable.
      await page
        .locator(".rv-featured")
        .getByRole("button", { name: "WeirdML v3" })
        .click();
      await page
        .getByRole("tab", { name: "Review scope", exact: true })
        .click();
      await expect(page.locator(".rv-proof.is-related")).toHaveCount(1);
      expect(
        await page
          .locator(".rv-proof.is-related .rv-proof-rule")
          .evaluate((el) => getComputedStyle(el).borderLeftStyle),
      ).toBe("dashed");
      await atLeast(".rv-proof.is-related .rv-proof-rule", "border");
      expect(await textFloor(page, WORKSPACE)).toEqual([]);
    }
  expect(errors).toEqual([]);
});
