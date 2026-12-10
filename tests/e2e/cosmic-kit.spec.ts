import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { amberScan, cursorShape } from "./helpers/audit";

// The cosmic kit (docs/COSMIC.md; SPEC §8 U1) on its dev-only fixture page,
// /dashboard?view=dashboard&csKit=1 (U19 removes it). Each piece is checked
// for what it promises a reader: frame lines that never wrap and never
// speak, count meters snapped to whole cells with their words beside them,
// numerals with an exact twin, a reticle that is the cursor, and section
// rails that move focus.

const open = async (page: Page) => {
  await page.goto("/dashboard?view=dashboard&csKit=1");
  await expect(page.getByTestId("cs-kit")).toBeVisible();
};

test("a frame line never wraps at 320px and never reaches text or the accessibility tree", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  const frames = page.getByTestId("kit-frame").locator(".cs-frame");
  await expect(frames).toHaveCount(2);
  for (const frame of await frames.all()) {
    const box = await frame.evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
      height: el.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(el).lineHeight),
      text: el.textContent,
      before: getComputedStyle(el, "::before").content,
    }));
    expect(box.scroll).toBeLessThanOrEqual(box.client);
    // One line: no wrap, however long the label.
    expect(box.height).toBeLessThanOrEqual(box.lineHeight + 1);
    expect(box.text).toBe("");
    // The line is drawn, from the real label, with empty alternative text.
    expect(box.before).toContain("+--[ ");
    expect(box.before).toMatch(/\/ ""$/);
  }
  const tree = await page.getByTestId("kit-frame").ariaSnapshot();
  expect(tree).not.toMatch(/KIT|\+--\[|Kit ::/);
  expect(tree).toContain("Frame lines: 527 records.");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("an LCD meter of 12 of 36 fills whole 4px cells and prints its words; an unknown value draws no meter", async ({
  page,
}) => {
  await open(page);
  const meters = page.getByTestId("kit-lcd").locator(".cs-lcd-meter");
  await expect(meters).toHaveCount(3);
  const twelve = meters.nth(0);
  await expect(twelve).toHaveAttribute("data-single-series", "");
  await expect(twelve).toHaveAttribute("data-count", "");
  await expect(twelve.locator(".cs-lcd-words")).toHaveText("12 of 36 dated");
  await expect(twelve.locator(".cs-lcd-words")).toBeVisible();
  const widths = await twelve.locator(".cs-lcd").evaluate((track) => ({
    track: track.getBoundingClientRect().width,
    lit: track.querySelector("i")!.getBoundingClientRect().width,
    hidden: track.getAttribute("aria-hidden"),
  }));
  expect(widths.hidden).toBe("true");
  expect(widths.track % 4).toBe(0);
  expect(widths.lit % 4).toBe(0);
  expect(widths.lit).toBeGreaterThan(0);
  expect(widths.lit).toBeLessThan(widths.track);
  // A zero is a zero: the tick, and the words say "0".
  await expect(meters.nth(1).locator(".cs-lcd[data-zero]")).toHaveCount(1);
  await expect(meters.nth(1)).toContainText("0 of 36");
  // Unknown never draws; the words say why.
  await expect(meters.nth(2).locator(".cs-lcd")).toHaveCount(0);
  await expect(meters.nth(2)).toHaveText("Not counted: no dates checked");
});

test("a pixel numeral is decoration with an exact twin; a number too wide for it prints as text", async ({
  page,
}) => {
  await open(page);
  const numerals = page.getByTestId("kit-numeral");
  const grids = numerals.locator(".cs-pixel-numeral");
  await expect(grids).toHaveCount(2);
  for (const grid of await grids.all())
    await expect(grid).toHaveAttribute("aria-hidden", "true");
  await expect(numerals.locator(".cs-sr")).toHaveText(["7", "42"]);
  // 07: two 5 x 7 digits and a blank column, 11 x 7 cells, the zero ghosted.
  expect(await grids.nth(0).locator("i").count()).toBe(77);
  expect(await grids.nth(0).locator("i[data-ghost]").count()).toBeGreaterThan(
    0,
  );
  await expect(numerals.locator(".cs-pixel-numeral-text")).toHaveText(
    "123,456",
  );
});

test("the target-lock reticle is the cursor: it closes on a hovered or focused mark and leaves with it", async ({
  page,
}) => {
  await open(page);
  const frame = page.getByTestId("kit-lock");
  const target = frame.getByRole("button", { name: "Lock target" });
  await expect(frame.locator("[data-cursor]")).toHaveCount(0);
  await target.focus();
  const reticle = frame.locator("[data-cursor]");
  await expect(reticle).toHaveCount(1);
  await expect(reticle).toHaveAttribute("aria-hidden", "true");
  // It encloses the mark it locks on.
  await expect
    .poll(async () => {
      const [a, b] = await Promise.all([
        reticle.boundingBox(),
        target.boundingBox(),
      ]);
      return (
        a!.x <= b!.x &&
        a!.y <= b!.y &&
        a!.x + a!.width >= b!.x + b!.width &&
        a!.y + a!.height >= b!.y + b!.height
      );
    })
    .toBe(true);
  expect(await cursorShape(page, '[data-testid="kit-lock"]')).toEqual([]);
  expect(await amberScan(page, '[data-testid="kit-lock"]')).toEqual([]);
  await target.blur();
  await expect(reticle).toHaveCount(0);
});

test("an empty state names its reason after a prompt and offers one action", async ({
  page,
}) => {
  await open(page);
  const empty = page.getByTestId("kit-empty").locator(".cs-empty").first();
  await expect(empty.locator(".cs-prompt")).toHaveText(
    "No benchmark matches 'xyz'. Cleared 0 times.",
  );
  await empty.getByRole("button", { name: "Clear filters" }).click();
  await expect(empty.locator(".cs-prompt")).toContainText("Cleared 1 times.");
  // The loading panel says what loads, in words, for everyone.
  await expect(page.getByTestId("kit-empty").getByRole("status")).toHaveText(
    /Loading Benchmark graph/,
  );
});

test("a section rail fills with real progress and moves focus to the section's heading", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const rail = page.getByRole("navigation", { name: "Kit sections" });
  const cells = rail.getByRole("link");
  await expect(cells).toHaveCount(2);
  await cells.nth(1).click();
  const heading = page.getByRole("heading", { name: "Kit two" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(cells.nth(1)).toHaveAttribute("aria-current", "location");
  // The first section is read through: its cell is full; the cell of the
  // section in view is the cursor and carries a shape.
  await expect
    .poll(() =>
      cells
        .nth(0)
        .evaluate((a) =>
          Number(getComputedStyle(a).getPropertyValue("--fill")),
        ),
    )
    .toBe(1);
  expect(await cursorShape(page, '[data-testid="kit-sections"]')).toEqual([]);
});

test("a section heading's progress underline follows the scroll both ways", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const heading = page.getByRole("heading", { name: "Kit two" });
  const progress = () =>
    heading.evaluate((h) =>
      Number(getComputedStyle(h).getPropertyValue("--p")),
    );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.wheel(0, 1);
  await expect.poll(progress).toBeLessThan(1);
  const top = await progress();
  await heading.evaluate((h) =>
    window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 200),
  );
  await expect.poll(progress).toBeGreaterThan(top);
  const deeper = await progress();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(progress).toBeLessThan(deeper);
});
