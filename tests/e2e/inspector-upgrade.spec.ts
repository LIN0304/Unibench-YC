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

// The record inspector: a sticky rail under the top bar from the grid's
// two-column width (1,251px), a side or bottom sheet on a tap below it,
// focus that always returns somewhere real, reported results listed one
// report and evaluation at a time, and an ontology path drawn as a list.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const SHEET = "dialog.inspector-sheet";
const ASIDE = "aside.inspector";
const rowButton = (id: string) =>
  `.benchmark-table tr[data-record-id="${id}"] button.benchmark-name`;

// The 2D map (map=network) unless a test is about the galaxy or a plain
// load: the inspector is the same in every map mode, and the software
// WebGL galaxy makes a busy test machine's frames very slow.
async function openExplore(
  page: Page,
  query = "?view=explore&map=network&selected=B0125",
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/${query}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(".benchmark-table")).toBeVisible();
  return errors;
}

/** Narrows the catalog to one record and returns its row's name button. */
async function showRow(page: Page, id: string) {
  await page
    .getByRole("textbox", { name: "Search benchmark catalog" })
    .fill(id);
  const row = page.locator(rowButton(id));
  await expect(row).toHaveCount(1);
  return row;
}

type CohortRow = {
  sourceId: string;
  benchmarkId: string;
  sourceName: string;
  publishedAt: string | null;
  benchmarkName: string;
  direction: string;
  counts: {
    numeric: number;
    notReported: number;
    plottedWithoutNumber: number;
    notApplicable: number;
  };
};
/** The page's own catalogScores module, served by Vite, asked in the page. */
const cohortsIn = (id: string) =>
  `import("/src/lib/catalogScores.ts").then((lib) => lib.catalogScoreCohorts(${JSON.stringify(id)}))`;

/** What has focus, described by the selectors a test cares about. */
const focusIs = (page: Page, selector: string) =>
  page.evaluate(
    (selector) => Boolean(document.activeElement?.matches(selector)),
    selector,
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

test("the inspector stays under the top bar and keeps its heading while its body scrolls", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = await openExplore(page);
  const aside = page.locator(ASIDE);
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await page.evaluate(() => window.scrollBy(0, 900));
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(400);
  const hitClose = () =>
    page
      .getByRole("button", { name: "Close inspector", exact: true })
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return el === top || el.contains(top);
      });
  expect(await hitClose()).toBe(true);
  await expect(page.locator(".inspector-title")).toBeInViewport();
  // Further down the catalog the rail is stuck: 12px under the top bar,
  // Close still on top, the record's name in view at the rail's top.
  // Measured once its own arrival has ended: a slide moves its box.
  await aside.evaluate((el) =>
    Promise.all(
      el.getAnimations({ subtree: true }).map((a) =>
        Number.isFinite(a.effect?.getComputedTiming().endTime)
          ? a.finished.catch(() => {})
          : null,
      ),
    ),
  );
  const stuckAt = await page.evaluate(() => {
    const aside = document.querySelector("aside.inspector")!;
    const row = aside.parentElement!.getBoundingClientRect();
    const box = aside.getBoundingClientRect();
    const bar = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--topbar-h"),
    );
    const start = box.top + window.scrollY - (bar + 12);
    const end = row.bottom + window.scrollY - box.height - (bar + 12);
    return Math.round(start + Math.max(0, (end - start) / 2));
  });
  await page.evaluate((y) => window.scrollTo(0, y), stuckAt);
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBe(stuckAt);
  expect(await hitClose()).toBe(true);
  const layout = await page.evaluate(() => {
    const bar = document.querySelector(".topbar")!.getBoundingClientRect();
    const a = document
      .querySelector("aside.inspector")!
      .getBoundingClientRect();
    const title = document
      .querySelector(".inspector-title")!
      .getBoundingClientRect();
    return { bar: bar.bottom, aside: a.top, asideBottom: a.bottom, title };
  });
  expect(Math.abs(layout.aside - (layout.bar + 12))).toBeLessThanOrEqual(1.5);
  expect(layout.title.top).toBeGreaterThanOrEqual(layout.bar);
  expect(layout.title.bottom).toBeLessThanOrEqual(layout.asideBottom);
  await expect(page.locator(".inspector-title")).toBeInViewport();

  // Its own body scrolls under a heading that stays at its top.
  await aside.evaluate((el) => {
    el.scrollTop = 700;
  });
  await expect
    .poll(() => aside.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(300);
  const heading = await page.evaluate(() => {
    const a = document
      .querySelector("aside.inspector")!
      .getBoundingClientRect();
    const h = document
      .querySelector("aside.inspector .inspector-heading")!
      .getBoundingClientRect();
    return { aside: a.top, heading: h.top };
  });
  expect(Math.abs(heading.heading - heading.aside)).toBeLessThanOrEqual(1.5);
  expect(await hitClose()).toBe(true);

  // The compare tray's reserved height comes off the rail's own height.
  const heights = await page.evaluate(() => {
    const aside = document.querySelector<HTMLElement>("aside.inspector")!;
    const before = parseFloat(getComputedStyle(aside).maxHeight);
    document.documentElement.style.setProperty("--tray-h", "80px");
    const after = parseFloat(getComputedStyle(aside).maxHeight);
    document.documentElement.style.removeProperty("--tray-h");
    const bar = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--topbar-h"),
    );
    return { before, after, inner: window.innerHeight, bar };
  });
  expect(heights.before).toBeCloseTo(heights.inner - heights.bar - 24, 0);
  expect(heights.after).toBeCloseTo(heights.before - 80, 0);

  // To the very end of the page: the rail's body shortens as its grid's end
  // rises, so the heading and Close stay 12px under the top bar instead of
  // riding up under it with the grid, and Tab from the catalog's last
  // control lands on a Close in plain view.
  for (const [width, height] of [
    [1440, 1000],
    [1280, 800],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await aside.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect
      .poll(() => rail(page).then((r) => Math.round(r.top - r.bar)), {
        message: `${width} rail top at the page end`,
      })
      .toBe(12);
    const end = await rail(page);
    expect(end.atEnd, `${width} scrolled to the end`).toBe(true);
    expect(end.bottom).toBeLessThanOrEqual(end.gridEnd + 0.5);
    expect(end.hit, `${width} Close on top at the page end`).toBe(true);
    // The control before the rail in the tab order, then Tab.
    await page.evaluate(() => {
      const aside = document.querySelector("aside.inspector")!;
      const before = [
        ...aside.parentElement!.querySelectorAll<HTMLElement>(
          "button, a[href], summary, input, select, [tabindex]:not([tabindex='-1'])",
        ),
      ].filter(
        (el) =>
          !aside.contains(el) &&
          el.compareDocumentPosition(aside) &
            Node.DOCUMENT_POSITION_FOLLOWING &&
          el.checkVisibility() &&
          !(el as HTMLButtonElement).disabled,
      );
      before.at(-1)!.focus();
    });
    await page.keyboard.press("Tab");
    const tabbed = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const r = el.getBoundingClientRect();
      const bar = document.querySelector(".topbar")!.getBoundingClientRect();
      const top = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2,
      );
      return {
        name: el.getAttribute("aria-label"),
        clear: r.top >= bar.bottom,
        onTop: el === top || el.contains(top),
        ring: el.matches(":focus-visible"),
      };
    });
    expect(tabbed, `${width} Tab into the rail`).toEqual({
      name: "Close inspector",
      clear: true,
      onTop: true,
      ring: true,
    });
  }
  expect(errors).toEqual([]);
});

/** The rail's box against the top bar, its grid's end and the compare tray. */
const rail = (page: Page) =>
  page.evaluate(() => {
    const aside = document.querySelector("aside.inspector")!;
    const box = aside.getBoundingClientRect();
    const close = aside
      .querySelector(".inspector-close")!
      .getBoundingClientRect();
    const hit = document.elementFromPoint(
      close.left + close.width / 2,
      close.top + close.height / 2,
    );
    const tray = document.querySelector(".compare-tray");
    return {
      top: box.top,
      bottom: box.bottom,
      bar: document.querySelector(".topbar")!.getBoundingClientRect().bottom,
      gridEnd: aside.parentElement!.getBoundingClientRect().bottom,
      trayTop: tray ? tray.getBoundingClientRect().top : null,
      hit: Boolean(hit?.closest(".inspector-close")),
      atEnd:
        Math.abs(
          window.scrollY -
            (document.documentElement.scrollHeight - window.innerHeight),
        ) < 2,
    };
  });

test("the rail ends 12px above the compare tray, whose offset its height leaves out", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors = await openExplore(page);
  const aside = page.locator(ASIDE);
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  // Three records collected: the tray docks at the foot of the viewport.
  await aside.getByRole("button", { name: "Compare", exact: true }).click();
  for (const id of ["B0007", "B0010"]) {
    const row = await showRow(page, id);
    await row.click();
    await expect(aside.locator(".inspector-id-number")).toHaveText(id);
    await aside.getByRole("button", { name: "Compare", exact: true }).click();
  }
  await page
    .getByRole("textbox", { name: "Search benchmark catalog" })
    .fill("");
  const tray = page.locator(".compare-tray");
  await expect(tray).toBeVisible();
  await expect
    .poll(() => tray.evaluate((el) => el.getAnimations().length))
    .toBe(0);
  for (const y of [1500, Number.MAX_SAFE_INTEGER]) {
    await page.evaluate(
      (y) =>
        window.scrollTo(0, Math.min(y, document.documentElement.scrollHeight)),
      y,
    );
    await expect
      .poll(() => rail(page).then((r) => Math.round(r.top - r.bar)))
      .toBe(12);
    await expect
      .poll(() => rail(page).then((r) => Math.round(r.trayTop! - r.bottom)))
      .toBeGreaterThanOrEqual(12);
    const r = await rail(page);
    expect(r.bottom).toBeLessThanOrEqual(r.gridEnd + 0.5);
    expect(r.hit).toBe(true);
  }
  expect(errors).toEqual([]);
});

test("closing or pressing Escape returns focus to the record that opened it, or to a focusable fallback", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = await openExplore(page);
  const close = page.getByRole("button", {
    name: "Close inspector",
    exact: true,
  });

  // Close returns to the row that selected the record.
  let row = await showRow(page, "B0007");
  await row.click();
  await expect(page.locator(".inspector-title")).toHaveText(
    "SWE-bench Pro — Public",
  );
  await close.click();
  await expect(page.locator(ASIDE + ":not(.overview-inspector)")).toHaveCount(
    0,
  );
  expect(await focusIs(page, rowButton("B0007"))).toBe(true);

  // Escape inside the aside does the same.
  row = await showRow(page, "B0010");
  await row.click();
  await expect(page.locator(".inspector-title")).toHaveText(/Humanity/);
  await page.locator(".inspector-title").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".inspector-title")).toHaveCount(0);
  expect(await focusIs(page, rowButton("B0010"))).toBe(true);

  // A dot on the map is an invoker too: Escape returns to it.
  await page
    .getByRole("textbox", { name: "Search benchmark catalog" })
    .fill("");
  const dot = page.locator('.map-node[aria-label="Inspect GDPval-AA v2"]');
  await dot.click({ force: true });
  await expect(page.locator(".inspector-title")).toHaveText("GDPval-AA v2");
  await page.locator(".inspector-title").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".inspector-title")).toHaveCount(0);
  expect(
    await focusIs(page, '.map-node[aria-label="Inspect GDPval-AA v2"]'),
  ).toBe(true);

  // The row that opened it is filtered out: focus falls back, never to body.
  row = await showRow(page, "B0007");
  await row.click();
  await expect(page.locator(".inspector-title")).toHaveText(
    "SWE-bench Pro — Public",
  );
  await page
    .getByRole("textbox", { name: "Search benchmark catalog" })
    .fill("B0125");
  await expect(page.locator(rowButton("B0007"))).toHaveCount(0);
  await close.click();
  const landed = await page.evaluate(() => {
    const el = document.activeElement;
    return {
      body: el === document.body || el === null,
      fallback: Boolean(
        el?.matches(
          '.map-node[tabindex="0"], .galaxy-canvas[tabindex="0"], .catalog-panel .panel-title',
        ),
      ),
    };
  });
  expect(landed).toEqual({ body: false, fallback: true });
  expect(errors).toEqual([]);
});

for (const [width, side] of [
  [390, "bottom"],
  [720, "side"],
  [1024, "side"],
  [1200, "side"],
] as const) {
  test(`a tap below the two-column width opens a side or bottom sheet, and a page load never does (${width}px)`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    const errors = await openExplore(page, "?view=explore");
    await page.waitForTimeout(700);
    await expect(page.locator(`${SHEET}[open]`)).toHaveCount(0);
    await expect(page.locator("dialog[open]")).toHaveCount(0);

    const row = await showRow(page, "B0007");
    await row.click();
    const sheet = page.locator(`${SHEET}[open]`);
    await expect(sheet).toHaveCount(1);
    await expect(sheet).toHaveAttribute("data-side", side);
    await expect(sheet).toHaveAttribute("aria-labelledby", "inspector-title");
    await expect(page.locator("#inspector-title")).toBeFocused();
    await expect(sheet.locator("#inspector-title")).toHaveText(
      "SWE-bench Pro — Public",
    );
    // The aside keeps its name and says where the record is; the record is
    // never on the page twice.
    await expect(page.locator(`${ASIDE} .inspector-placeholder`)).toHaveText(
      "Record open in a sheet",
    );
    await expect(page.locator(ASIDE)).toHaveAttribute(
      "aria-label",
      "Benchmark inspector",
    );
    await expect(page.locator("#inspector-title")).toHaveCount(1);
    // Measured at rest, once the slide has finished.
    await expect
      .poll(() => sheet.evaluate((d) => d.getAnimations().length))
      .toBe(0);
    const box = await sheet.boundingBox();
    if (side === "side") {
      expect(box!.x + box!.width).toBeCloseTo(width, 0);
      // The Model Card's widths: 44vw, 60vw on a narrow tablet, 420px at most.
      expect(box!.width).toBeCloseTo(
        Math.min(420, width * (width <= 760 ? 0.6 : 0.44)),
        0,
      );
    } else {
      expect(box!.y + box!.height).toBeCloseTo(900, 0);
      expect(box!.height).toBeLessThanOrEqual(900 * 0.72 + 1);
    }

    await page.keyboard.press("Escape");
    await expect(page.locator(SHEET)).toHaveCount(0);
    expect(await focusIs(page, rowButton("B0007"))).toBe(true);
    await expect(page).toHaveURL(/selected=B0007/);
    await expect(page.locator(`${ASIDE} .inspector-title`)).toHaveText(
      "SWE-bench Pro — Public",
    );

    // The inline aside's Close deselects and unmounts the inspector; the
    // next row tapped, another record, mounts it and opens the sheet.
    await page
      .locator(ASIDE)
      .getByRole("button", { name: "Close inspector", exact: true })
      .click();
    await expect(page.locator(".inspector-title")).toHaveCount(0);
    const other = await showRow(page, "B0010");
    await other.click();
    await expect(sheet).toHaveCount(1);
    await expect(sheet).toHaveAttribute("data-side", side);
    await expect(sheet.locator("#inspector-title")).toHaveText(
      "Humanity's Last Exam — Full",
    );
    await expect(page.locator("#inspector-title")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(SHEET)).toHaveCount(0);
    expect(await focusIs(page, rowButton("B0010"))).toBe(true);
    await expect(page).toHaveURL(/selected=B0010/);

    // A fresh load keeps its selection inline and opens nothing.
    await page.reload();
    await expect(page.locator(".benchmark-table")).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("a galaxy planet tap on a phone selects without opening a sheet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?view=explore&map=galaxy&selected=B0125");
  const scene = page.getByTestId("galaxy-scene");
  await expect(scene).toBeVisible();
  await scene.scrollIntoViewIfNeeded();
  // The real scene, as galaxy.spec requires: a planet tap is only a tap on
  // a drawn planet.
  await expect(scene).toHaveAttribute("data-state", "ready");
  await page
    .getByRole("button", { name: "Focus selected planet", exact: true })
    .click();
  await expect
    .poll(async () => Number(await scene.getAttribute("data-selected-x")))
    .toBeGreaterThan(0);
  const bounds = await scene.locator("canvas").boundingBox();
  await page.mouse.click(
    bounds!.x + Number(await scene.getAttribute("data-selected-x")),
    bounds!.y + Number(await scene.getAttribute("data-selected-y")),
  );
  await expect(scene).toHaveAttribute("data-last-picked", "B0125");
  await page.waitForTimeout(700);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // The accessible planet selector changes the record, and opens nothing.
  await page.getByLabel("Choose a benchmark planet").selectOption("B0007");
  await expect(page.locator(".inspector-title")).toHaveText(
    "SWE-bench Pro — Public",
  );
  await page.waitForTimeout(700);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("closing the sheet keeps the selection and the next tap opens it again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const errors = await openExplore(page, "?view=explore&map=network");
  const row = await showRow(page, "B0007");
  await row.click();
  const sheet = page.locator(`${SHEET}[open]`);
  await expect(sheet).toHaveCount(1);

  // The sheet's Close hides it and keeps the record selected.
  await sheet
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  await expect(page.locator(SHEET)).toHaveCount(0);
  await expect(page).toHaveURL(/selected=B0007/);
  await expect(page.locator(`${ASIDE} .inspector-title`)).toHaveText(
    "SWE-bench Pro — Public",
  );
  expect(await focusIs(page, rowButton("B0007"))).toBe(true);

  // Tapping the selected record again shows it again.
  await row.click();
  await expect(sheet).toHaveCount(1);
  // A tap on the backdrop hides it too, selection kept.
  await page.mouse.click(195, 20);
  await expect(page.locator(SHEET)).toHaveCount(0);
  await expect(page).toHaveURL(/selected=B0007/);

  // The inline aside's Close deselects; the next row tap mounts the
  // inspector and opens the sheet.
  await page
    .locator(ASIDE)
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  await expect(page.locator(".inspector-title")).toHaveCount(0);
  await expect(page).not.toHaveURL(/selected=B0007/);
  await row.click();
  await expect(sheet).toHaveCount(1);
  await expect(page.locator("#inspector-title")).toBeFocused();
  await expect(sheet.locator("#inspector-title")).toHaveText(
    "SWE-bench Pro — Public",
  );
  expect(errors).toEqual([]);
});

test("the sheet slides in, and reduced motion opens and closes it at once with focus returned", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // The 2D map keeps the busy test machine's frames short; the sheet is
  // the same in every map mode.
  const errors = await openExplore(page, "?view=explore&map=network");
  await showRow(page, "B0007");

  // Every frame after the tap: the sheet starts off its side, slides on the
  // enter ease, and rests at zero with no animation left on it.
  const samples = await sampleFrames(
    page,
    () => {
      const d = document.querySelector("dialog.inspector-sheet");
      if (!d) return null;
      const slide = d
        .getAnimations()
        .find((a) =>
          (a as CSSAnimation).animationName?.startsWith("inspector-sheet"),
        );
      return {
        translate: getComputedStyle(d).translate,
        clock: slide ? Number(slide.currentTime) : null,
      };
    },
    {
      for: 900,
      trigger: () =>
        document
          .querySelector<HTMLElement>(
            '.benchmark-table tr[data-record-id="B0007"] button.benchmark-name',
          )!
          .click(),
    },
  );
  // The offset in px ("none", "0px", "37px", "0px 1.5%" of the 420px sheet).
  const offset = (v: string) =>
    v === "none"
      ? 0
      : Math.max(
          ...[...v.matchAll(/(-?[\d.]+)(px|%)/g)].map(
            ([, n, unit]) => Math.abs(Number(n)) * (unit === "%" ? 4.2 : 1),
          ),
        );
  const shown = samples.filter((s) => s.value !== null);
  expect(shown.length).toBeGreaterThan(1);
  expect(offset(shown[0].value!.translate)).toBeGreaterThan(0);
  // Measured on the slide's own clock, so a slow frame cannot fake it.
  for (const s of shown)
    if (s.value!.clock !== null && s.value!.clock >= 380)
      expect(offset(s.value!.translate)).toBeLessThan(0.5);
  const rest = shown.at(-1)!.value!;
  expect(rest.clock).toBeNull();
  expect(offset(rest.translate)).toBeLessThan(0.5);

  // Leaving slides it out and closes on the timer; focus returns.
  await page.keyboard.press("Escape");
  await expect(page.locator(SHEET)).toHaveCount(0);
  expect(await focusIs(page, rowButton("B0007"))).toBe(true);

  // The slide itself, sought frame by frame on its own timeline: off its
  // side at 60ms, in place by 380ms, 340ms on the enter ease.
  const slide = await page.evaluate(async (selector) => {
    document.querySelector<HTMLElement>(selector)!.click();
    // The sheet mounts within a few frames of the click.
    const sheet = () =>
      document.querySelector<HTMLDialogElement>("dialog.inspector-sheet");
    for (let frame = 0; frame < 4 && !(frame && sheet()); frame += 1)
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    const d = sheet()!;
    const a = d
      .getAnimations()
      .find((a) =>
        (a as CSSAnimation).animationName?.startsWith("inspector-sheet"),
      ) as CSSAnimation | undefined;
    if (!a) return null;
    a.pause();
    const at = (ms: number) => {
      a.currentTime = ms;
      return getComputedStyle(d).translate;
    };
    const out = {
      name: a.animationName,
      duration: getComputedStyle(d).animationDuration,
      easing: getComputedStyle(d).animationTimingFunction,
      at0: at(0),
      at60: at(60),
      at380: at(380),
    };
    a.finish();
    return out;
  }, rowButton("B0007"));
  expect(slide).not.toBeNull();
  expect(slide!.name).toBe("inspector-sheet-side");
  expect(slide!.duration).toBe("0.34s");
  expect(slide!.easing).toBe("cubic-bezier(0.05, 0.7, 0.1, 1)");
  expect(offset(slide!.at0)).toBeGreaterThan(400);
  expect(offset(slide!.at60)).toBeGreaterThan(0);
  expect(offset(slide!.at380)).toBe(0);
  // Escape, then a request to open again before the exit's timer ends
  // (the map's "View record" contract): the latest wins, and it ends open.
  const reopened = await page.evaluate(async () => {
    document
      .querySelector("dialog.inspector-sheet")!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    // React commits a key's update in a microtask; the exit's timer is
    // 200ms, so the request below lands inside the exit, however slow the
    // machine's frames are.
    await Promise.resolve();
    await Promise.resolve();
    const leaving = document
      .querySelector("dialog.inspector-sheet[open]")
      ?.hasAttribute("data-leaving");
    // The request cancels the exit's timer as it lands.
    window.dispatchEvent(
      new CustomEvent("unibench:open-inspector", { detail: {} }),
    );
    return { leaving };
  });
  expect(reopened).toEqual({ leaving: true });
  await expect(page.locator(`${SHEET}[open]:not([data-leaving])`)).toHaveCount(
    1,
  );
  await page.waitForTimeout(400);
  await expect(page.locator(`${SHEET}[open]`)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(SHEET)).toHaveCount(0);

  // Reduced motion, by the system query and by the Motion switch: the sheet
  // is in place on its first frame, and gone the frame after Escape.
  await reducedMotionPass(
    page,
    async (checkpoint, mode) => {
      const id = mode === "os" ? "B0010" : "B0070";
      await page.goto("/?view=explore&map=network");
      await expect(page.locator(".benchmark-table")).toBeVisible();
      await showRow(page, id);
      // Read on the first frame the dialog is open (React renders the tap
      // in its own task, which a loaded machine can push past one frame).
      const first = await page.evaluate(async (selector) => {
        document.querySelector<HTMLElement>(selector)!.click();
        let d: HTMLDialogElement | null = null;
        for (let i = 0; i < 120 && !d?.open; i++) {
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          d = document.querySelector<HTMLDialogElement>(
            "dialog.inspector-sheet",
          );
        }
        return {
          open: d?.open ?? false,
          translate: d ? getComputedStyle(d).translate : "absent",
          animations: d ? d.getAnimations().length : -1,
          focus: document.activeElement?.id,
        };
      }, rowButton(id));
      expect(first).toEqual({
        open: true,
        translate: "none",
        animations: 0,
        focus: "inspector-title",
      });
      await checkpoint("opened");
      await page.keyboard.press("Escape");
      const after = await page.evaluate(async (selector) => {
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const d = document.querySelector<HTMLDialogElement>(
          "dialog.inspector-sheet",
        );
        return {
          open: d?.open ?? false,
          returned: Boolean(document.activeElement?.matches(selector)),
        };
      }, rowButton(id));
      expect(after).toEqual({ open: false, returned: true });
      await checkpoint("closed", { closed: "dialog.inspector-sheet" });
    },
    { probes: [{ selector: ".inspector-cohort-counts" }] },
  );
  expect(errors).toEqual([]);
});

/*
 * I-1 and I-4 over the inspector as it stands, every disclosure open.
 * Pooled words: exempt are code, pre, [data-verbatim] (benchmark names and
 * the source catalog's own category and qualifications, as it wrote them)
 * and the ontology's own labels ("Composite index" names a kind of record;
 * it is never a figure). ISO dates: only code and pre are exempt; a note's
 * day prints through formatDay like every other date.
 */
async function traceScan(page: Page, root = "aside.inspector") {
  return page.evaluate(async (root) => {
    const served = "/src/data/ontology.ts";
    const ontology = (await import(
      served
    )) as typeof import("../../src/data/ontology");
    const labels = new Set<string>([
      ...ontology.domains.flatMap((d) => [
        d.label,
        d.shortLabel,
        ...d.children.map((c) => c.label),
      ]),
      ...ontology.ontologyFacets.flatMap((f) => [
        f.label,
        ...f.values.map((v) => v.label),
      ]),
    ]);
    const words =
      /\b(average|avg|mean|median|percentile|composite|overall score|combined score|total score|index score)\b/i;
    const el = document.querySelector(root)!;
    for (const d of el.querySelectorAll("details")) d.open = true;
    const pooled: string[] = [];
    const dates: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent ?? "";
      const parent = n.parentElement;
      if (!parent) continue;
      if (/\b20\d\d-\d\d-\d\d\b/.test(text) && !parent.closest("code, pre"))
        dates.push(text.trim());
      if (
        words.test(text) &&
        !parent.closest("[data-verbatim], code, pre") &&
        !text
          .split(/,\s*/)
          .every((part) => !words.test(part) || labels.has(part.trim()))
      )
        pooled.push(text.trim());
    }
    return { pooled, dates };
  }, root);
}

test("reported results list one row per report and evaluation with no pooled total", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = await openExplore(page);
  const expected = (await page.evaluate(cohortsIn("B0125"))) as CohortRow[];
  expect(expected).toHaveLength(4);
  const rows = page.locator(`${ASIDE} .inspector-cohort`);
  await expect(rows).toHaveCount(4);
  const monthDay = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[
      m - 1
    ];
    return `${d} ${month} ${y}`;
  };
  for (let i = 0; i < expected.length; i++) {
    const c = expected[i];
    const text = (await rows.nth(i).innerText()).replace(/\s+/g, " ");
    expect(text).toContain(c.sourceName);
    expect(text).toContain(c.publishedAt ? monthDay(c.publishedAt) : "Undated");
    expect(text).toContain(c.benchmarkName);
    expect(text).toContain(`${c.direction} is better`);
    expect(text).toContain(`${c.counts.numeric} numeric`);
    for (const [n, words] of [
      [c.counts.notReported, "not reported"],
      [c.counts.plottedWithoutNumber, "plotted without a number"],
      [c.counts.notApplicable, "not applicable"],
    ] as const)
      if (n > 0) expect(text).toContain(`${n} ${words}`);
      else expect(text).not.toContain(words);
    // A button tall enough to tap.
    const box = await rows.nth(i).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  // Four cohorts, never pooled into one figure.
  const inspector = (await page.locator(ASIDE).innerText()).replace(
    /\s+/g,
    " ",
  );
  expect(inspector).not.toContain("24 numeric");
  expect(inspector).not.toMatch(/\b(\d+) report cohorts\b/);
  expect(await traceScan(page)).toEqual({ pooled: [], dates: [] });
  await expect(page.locator(ASIDE)).toContainText("Source checked6 Sep 2026");

  // The date has its own column, level with the report's first line: a
  // long report name wraps beside it, and no line starts with a separator.
  const dates = await page.evaluate(() =>
    [...document.querySelectorAll("aside.inspector .inspector-cohort")].map(
      (row) => {
        const report = row
          .querySelector(".inspector-cohort-report")!
          .getBoundingClientRect();
        const date = row.querySelector(".inspector-cohort-date")!;
        const box = date.getBoundingClientRect();
        return {
          beside: box.left >= report.right - 0.5,
          level: Math.abs(box.top - report.top) <= 3,
          oneLine: date.getClientRects().length === 1,
          separator: /·/.test(date.textContent ?? ""),
        };
      },
    ),
  );
  expect(dates).toHaveLength(4);
  for (const d of dates)
    expect(d).toEqual({
      beside: true,
      level: true,
      oneLine: true,
      separator: false,
    });

  // Counts are values that never move: the rows' counts hold still, frame
  // by frame, while another record swaps in.
  await showRow(page, "B0451");
  const frames = await sampleFrames(
    page,
    () =>
      [...document.querySelectorAll(".inspector-cohort-counts")]
        .map((el) => el.textContent)
        .join("|"),
    {
      for: 700,
      trigger: () =>
        document
          .querySelector<HTMLElement>(
            '.benchmark-table tr[data-record-id="B0451"] button.benchmark-name',
          )!
          .click(),
    },
  );
  const settled = frames.filter((f) => f.value.split("|").length > 4);
  expect(settled.length).toBeGreaterThan(0);
  expect(new Set(settled.map((f) => f.value)).size).toBe(1);

  // Each row is named in full: the report, its date, the evaluation, the
  // unit and direction, and its own counts.
  await page.goto("/?view=explore&map=network&selected=B0125");
  const named = page.locator(`${ASIDE} .inspector-cohort`);
  await expect(named).toHaveCount(4);
  for (let i = 0; i < expected.length; i++) {
    const c = expected[i];
    const name = (
      await named.nth(i).evaluate((el) => {
        // The accessible name of a button is its text content, sr-only included.
        return el.textContent ?? "";
      })
    ).replace(/\s+/g, " ");
    expect(name).toMatch(/^Open in Model scores: /);
    for (const part of [
      c.sourceName,
      c.publishedAt ? monthDay(c.publishedAt) : "Undated",
      c.benchmarkName,
      `${c.direction} is better`,
      `${c.counts.numeric} numeric`,
    ])
      expect(name).toContain(part);
    const accessible = await named
      .nth(i)
      .evaluate((el) => el.getAttribute("aria-label") ?? el.textContent ?? "");
    expect(accessible.replace(/\s+/g, " ")).toBe(name);
    await expect(named.nth(i)).toHaveAccessibleName(
      /^Open in Model scores: .+ is better/,
    );
  }

  // A row opens that report's evaluation in Model scores, that source
  // selected.
  const target = expected[2];
  await named.nth(2).click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page).toHaveURL(
    new RegExp(`scoreSource=${encodeURIComponent(target.sourceId)}`),
  );
  await expect(page).toHaveURL(
    new RegExp(`scoreMetric=${encodeURIComponent(target.benchmarkId)}`),
  );
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an unmapped record states the mapping's reach instead of claiming no results", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = await openExplore(
    page,
    "?view=explore&map=network&selected=B0435",
  );
  const results = page.locator(`${ASIDE} .inspector-results`);
  await expect(results).toContainText(
    "No score evaluation is mapped to this record.",
  );
  await expect(results).toContainText("165 of 316 evaluations");
  await expect(results.locator(".inspector-cohort")).toHaveCount(0);
  const text = await page.locator(ASIDE).innerText();
  expect(text).not.toMatch(
    /no reported results|no results|none imported|not in the snapshot/i,
  );
  await expect(page.locator(ASIDE)).toContainText(
    "Not in the source catalog; see Reported results below",
  );
  // The same fact in the sheet on a phone.
  await page.setViewportSize({ width: 390, height: 900 });
  const row = await showRow(page, "B0435");
  await row.click();
  await expect(
    page.locator(`${SHEET}[open] .inspector-mapping-note`),
  ).toContainText(
    "The catalog mapping links 165 of 316 evaluations in the Model scores snapshot.",
  );
  expect(errors).toEqual([]);
});

test("every mapped record lists its own cohorts, prints its dates the page's way and pools nothing", async ({
  page,
}) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await openExplore(page);
  // Every record the score mapping reaches, every record whose own words
  // or mentions carry a pooled word or an ISO day, and the unmapped B0435.
  const ids = await page.evaluate(async () => {
    const [catalogPath, scoresPath] = [
      "/src/lib/catalog.ts",
      "/src/lib/catalogScores.ts",
    ];
    const { atlas } = (await import(
      catalogPath
    )) as typeof import("../../src/lib/catalog");
    const lib = (await import(
      scoresPath
    )) as typeof import("../../src/lib/catalogScores");
    const words =
      /\b(average|avg|mean|median|percentile|composite|overall score|combined score|total score|index score)\b/i;
    const iso = /\b20\d\d-\d\d-\d\d\b/;
    const flagged = new Set(
      atlas.crosswalk
        .filter((c) => iso.test(c.conditions_or_notes ?? ""))
        .map((c) => c.catalog_id),
    );
    return atlas.benchmarks
      .filter(
        (b) =>
          lib.catalogScoreCohorts(b.id).length > 0 ||
          flagged.has(b.id) ||
          words.test(`${b.category} ${b.notes ?? ""}`) ||
          b.id === "B0435",
      )
      .map((b) => b.id);
  });
  expect(ids.length).toBeGreaterThan(85);
  const input = page.getByRole("textbox", { name: "Search benchmark catalog" });
  const problems: { id: string; issues: string[] }[] = [];
  for (const id of ids) {
    // The catalog narrowed to the record and its row pressed, in the page:
    // a hundred records one Playwright step at a time is too slow here.
    const shown = await input.evaluate(async (input, id) => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      set.call(input, id);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const row = `.benchmark-table tr[data-record-id="${id}"] button.benchmark-name`;
      for (let i = 0; i < 600 && !document.querySelector(row); i++)
        await frame();
      document.querySelector<HTMLElement>(row)?.click();
      const current = () =>
        document.querySelector("aside.inspector .inspector-id-number")
          ?.textContent;
      for (let i = 0; i < 600 && current() !== id; i++) await frame();
      await frame();
      return current() === id;
    }, id);
    const issues: string[] = [];
    if (!shown) issues.push("record not shown");
    const scan = await traceScan(page);
    issues.push(
      ...scan.pooled.map((t) => `pooled: ${t}`),
      ...scan.dates.map((t) => `ISO: ${t}`),
    );
    const rows = await page.evaluate(async (id) => {
      const [scoresPath, layoutPath] = [
        "/src/lib/catalogScores.ts",
        "/src/lib/modelCardLayout.ts",
      ];
      const lib = (await import(
        scoresPath
      )) as typeof import("../../src/lib/catalogScores");
      const { formatDay } = (await import(
        layoutPath
      )) as typeof import("../../src/lib/modelCardLayout");
      const found = [
        ...document.querySelectorAll("aside.inspector .inspector-cohort"),
      ].map((b) => (b.textContent ?? "").replace(/\s+/g, " "));
      const out: string[] = [];
      const expected = lib.catalogScoreCohorts(id);
      if (found.length !== expected.length)
        out.push(`${found.length} rows for ${expected.length} cohorts`);
      expected.forEach((c, i) => {
        const text = found[i] ?? "";
        const parts = [
          c.sourceName,
          c.publishedAt ? formatDay(c.publishedAt) : "Undated",
          c.benchmarkName,
          `${c.direction} is better`,
          `${c.counts.numeric} numeric`,
        ];
        if (c.counts.notReported)
          parts.push(`${c.counts.notReported} not reported`);
        if (c.counts.plottedWithoutNumber)
          parts.push(
            `${c.counts.plottedWithoutNumber} plotted without a number`,
          );
        if (c.counts.notApplicable)
          parts.push(`${c.counts.notApplicable} not applicable`);
        for (const part of parts)
          if (!text.includes(part)) out.push(`row ${i} lacks "${part}"`);
      });
      const all = document.querySelector("aside.inspector")!.textContent ?? "";
      const bad = all.match(/\b(NaN|undefined|Invalid Date)\b/);
      if (bad) out.push(`prints ${bad[1]}`);
      return out;
    }, id);
    issues.push(...rows);
    if (issues.length) problems.push({ id, issues });
  }
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test("the ontology path is a three-level list with other assignments as a branch and never draws", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openExplore(page);
  const path = page.locator(`${ASIDE} ol.inspector-path`);
  await expect(path).toHaveCount(1);
  await expect(page.locator(".taxonomy-path")).toHaveCount(0);
  // No chevron between levels: the only icons are the leaves' own
  // "show records" arrows, inside their buttons.
  await expect(
    page.locator(`${ASIDE} .inspector-path svg:not(.inspector-leaf svg)`),
  ).toHaveCount(0);
  await expect(
    page.locator(`${ASIDE} .inspector-path .lucide-chevron-right`),
  ).toHaveCount(0);
  await expect(path.locator("[data-level]")).toHaveCount(3);
  await expect(path.locator('[data-level="1"]')).toContainText("Capabilities");
  await expect(
    path.locator('[data-level="2"] > .inspector-path-node'),
  ).toContainText("Agents");
  await expect(path.locator('[data-level="3"]')).toContainText(
    "Terminal & shell",
  );
  const branch = path.locator("[data-branch]");
  await expect(branch).toHaveCount(1);
  await expect(branch).toContainText("Also assigned:");
  await expect(branch).toContainText("Coding");
  await expect(branch).toContainText("Systems & performance");
  // The branch and the line leading to it are dashed; the rest is solid.
  const styles = await page.evaluate(() => {
    const q = (s: string) => document.querySelector(s)!;
    const cs = (s: string) => getComputedStyle(q(s));
    return {
      branch: cs("aside.inspector [data-branch] > .inspector-path-elbow")
        .borderLeftStyle,
      rail: cs('aside.inspector .inspector-path-rail[data-to="branch"]')
        .borderLeftStyle,
      primary: cs('aside.inspector [data-level="2"] > .inspector-path-elbow')
        .borderLeftStyle,
    };
  });
  expect(styles).toEqual({
    branch: "dashed",
    rail: "dashed",
    primary: "solid",
  });

  // Nothing on the path animates, at open or at a swap.
  const pathAnimations = () =>
    page.evaluate(
      () =>
        document.getAnimations().filter((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          return Boolean(target?.closest?.(".inspector-path"));
        }).length,
    );
  expect(await pathAnimations()).toBe(0);
  const swap = await sampleFrames(
    page,
    () =>
      document.getAnimations().filter((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        return Boolean(target?.closest?.(".inspector-path"));
      }).length,
    {
      for: 300,
      trigger: () =>
        document
          .querySelector<HTMLElement>(".benchmark-table button.benchmark-name")!
          .click(),
    },
  );
  expect(swap.every((s) => s.value === 0)).toBe(true);

  // A record with no other assignment has no branch.
  await page.goto("/?view=explore&selected=B0007");
  await expect(
    page.locator(`${ASIDE} ol.inspector-path [data-level]`),
  ).toHaveCount(3);
  await expect(
    page.locator(`${ASIDE} ol.inspector-path [data-branch]`),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});

/*
 * The amber rule, contrast, text floor, targets and overlaps over one
 * inspector surface (the aside or the sheet), with every state amber may
 * mark switched on: Compare selected, Save pressed, the rationale open.
 */
async function auditSurface(page: Page, root: string, label: string) {
  await page.mouse.move(0, 0);
  // Measured with the surface's own scroll at its top: content scrolled
  // under the sticky heading is out of view, not overlapped by it.
  await page.evaluate((root) => {
    for (const el of document.querySelectorAll(
      `${root}, ${root} .inspector-sheet-body`,
    ))
      el.scrollTop = 0;
  }, root);
  expect(await amberScan(page, root), `${label} amber`).toEqual([]);
  await markText(page, root);
  const text = await contrastOf(page, `${root} [data-audit-text]`);
  expect(text.items.length).toBeGreaterThan(20);
  expect(
    text.min,
    `${label} text ${JSON.stringify(text.items.filter((i) => i.ratio < 4.5).slice(0, 3))}`,
  ).toBeGreaterThanOrEqual(4.5);
  const squares = await contrastOf(page, `${root} .inspector-path-square`, {
    part: "border",
  });
  expect(squares.items.length).toBeGreaterThan(1);
  expect(squares.min, `${label} squares`).toBeGreaterThanOrEqual(3);
  const lines = await contrastOf(
    page,
    `${root} :is(.inspector-path-elbow, .inspector-path-rail, .inspector-path-root)`,
    { part: "border" },
  );
  expect(lines.items.length).toBeGreaterThanOrEqual(4);
  expect(lines.min, `${label} path lines`).toBeGreaterThanOrEqual(3);
  expect(await textFloor(page, root), `${label} text floor`).toEqual([]);
  expect(await targets(page, root), `${label} targets`).toEqual([]);
  expect(
    await overlaps(page, root, {
      marks:
        ".inspector-path-square, .inspector-path-root, .entity-glyph, .ev-mark, button, a[href], summary",
      sameControl: "button, a[href], summary",
    }),
    `${label} overlaps`,
  ).toEqual([]);
}

/** Turns on every state amber may mark in the inspector. */
async function pressStates(page: Page, root: string) {
  const surface = page.locator(root);
  await surface.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(
    surface.getByRole("button", { name: "In comparison" }),
  ).toHaveClass(/is-selected/);
  await surface.getByRole("button", { name: "Save to watchlist" }).click();
  await expect(
    surface.getByRole("button", { name: "Remove from watchlist" }),
  ).toHaveAttribute("aria-pressed", "true");
  await surface.locator(".inspector-why > summary").click();
  await expect(surface.locator(".inspector-why")).toHaveAttribute("open", "");
  // A report mention open, so its "Explore report" is measured too.
  await surface.locator(".mention-detail > summary").first().click();
  await expect(
    surface.getByRole("button", { name: "Explore report" }).first(),
  ).toBeVisible();
}

for (const theme of ["dark"] as const) {
  test(`amber marks only selection, focus and the primary action in the inspector (${theme}, rail and inline aside)`, async ({
    page,
  }) => {
    // Seven page loads, each scanned in full: the file's 60s default is for
    // single-view tests.
    test.setTimeout(240_000);
    await page.addInitScript((theme) => {
      try {
        localStorage.setItem("unibench-theme-v2", theme);
        localStorage.setItem("unibench-theme", theme);
      } catch {
        /* The attribute check below still holds. */
      }
    }, theme);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // The rail at 1440 and the inline aside at 390, on the 2D map.
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/?view=explore&map=network&selected=B0125");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator(`${ASIDE} .inspector-title`)).toHaveText(
        "Terminal-Bench 4.0",
      );
      await page.locator(ASIDE).scrollIntoViewIfNeeded();
      await pressStates(page, ASIDE);
      await auditSurface(page, ASIDE, `${theme} ${width}`);
      // Filtered out of the catalog, the record says so in neutral words,
      // and "Show in catalog" is a full-size target.
      await page
        .getByRole("textbox", { name: "Search benchmark catalog" })
        .fill("B0007");
      await expect(
        page.locator(`${ASIDE} .inspector-scope-note`),
      ).toBeVisible();
      expect(await amberScan(page, ASIDE), `${theme} ${width} note`).toEqual(
        [],
      );
      expect(await targets(page, ASIDE), `${theme} ${width} note`).toEqual([]);
      await page
        .getByRole("textbox", { name: "Search benchmark catalog" })
        .fill("");
      // Undo the pressed states so the next width starts clean.
      await page
        .locator(ASIDE)
        .getByRole("button", { name: "In comparison" })
        .click();
      await page
        .locator(ASIDE)
        .getByRole("button", { name: "Remove from watchlist" })
        .click();
    }
    // The page never scrolls sideways, rail or inline.
    for (const width of [320, 390, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        )
        .toBeLessThanOrEqual(1);
    }
    expect(errors).toEqual([]);
  });

  test(`amber marks only selection, focus and the primary action in the inspector (${theme}, sheet)`, async ({
    page,
  }) => {
    await page.addInitScript((theme) => {
      try {
        localStorage.setItem("unibench-theme-v2", theme);
        localStorage.setItem("unibench-theme", theme);
      } catch {
        /* The attribute check below still holds. */
      }
    }, theme);
    for (const [width, side] of [
      [390, "bottom"],
      [1024, "side"],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      const errors = await openExplore(page, "?view=explore&map=network");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const row = await showRow(page, "B0125");
      await row.click();
      const sheet = page.locator(`${SHEET}[open]`);
      await expect(sheet).toHaveAttribute("data-side", side);
      await expect
        .poll(() => sheet.evaluate((d) => d.getAnimations().length))
        .toBe(0);
      await pressStates(page, SHEET);
      await auditSurface(page, SHEET, `${theme} sheet ${width}`);
      // The sheet sits inside the viewport: nothing of it is cropped.
      const box = await sheet.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(-0.5);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
      expect(box!.y + box!.height).toBeLessThanOrEqual(900 + 0.5);
      // Undo the pressed states so the next width starts clean.
      await sheet.getByRole("button", { name: "In comparison" }).click();
      await sheet
        .getByRole("button", { name: "Remove from watchlist" })
        .click();
      await page.keyboard.press("Escape");
      await expect(page.locator(SHEET)).toHaveCount(0);
      expect(errors).toEqual([]);
    }
  });
}
