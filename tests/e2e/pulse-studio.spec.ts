import { expect, test, type Frame, type Page } from "@playwright/test";

// Pulse studio is Frontier Pulse inside the dashboard (?mode=workspace). These
// cases pin what makes it one workspace rather than a second site under the
// dashboard: one bar of chapters and story tools, one global search, dialogs
// that belong to the whole page, chapters that clear both bars at every size,
// and motion that runs only when motion is allowed.

type Size = { width: number; height: number };
const desktop: Size = { width: 1440, height: 900 };

async function frameOf(page: Page): Promise<Frame> {
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  return frame;
}
async function studio(
  page: Page,
  size: Size = desktop,
  motion: "reduce" | "no-preference" = "reduce",
) {
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: motion });
  await page.goto("/dashboard?view=continuum");
  const frame = await frameOf(page);
  await expect(frame.locator("body")).toHaveClass(/pulse-in-workspace/);
  return frame;
}
async function chapter(frame: Frame, act: number) {
  await frame.evaluate((value) => (window as any).__CONTINUUM__.go(value), act);
  await expect(frame.locator("body")).toHaveAttribute("data-act", String(act));
}

test("the chapter stepper sits in the studio bar and follows the story", async ({
  page,
}) => {
  const frame = await studio(page);
  const steps = frame.locator(".side-index button");
  await expect(steps).toHaveCount(8);
  const layout = await frame.evaluate(() => {
    const bar = document.querySelector(".masthead")!.getBoundingClientRect();
    const tools = document
      .querySelector(".masthead nav")!
      .getBoundingClientRect();
    const boxes = [...document.querySelectorAll(".side-index button")].map(
      (b) => b.getBoundingClientRect(),
    );
    return {
      inBar: boxes.every((b) => b.top >= bar.top && b.bottom <= bar.bottom),
      clearOfTools: Math.max(...boxes.map((b) => b.right)) < tools.left,
    };
  });
  expect(layout).toEqual({ inBar: true, clearOfTools: true });

  await steps.nth(4).click();
  await expect(frame.locator("body")).toHaveAttribute("data-act", "4");
  await expect(steps.nth(4)).toHaveAttribute("aria-current", "true");
  await expect(steps.nth(4).locator(".pulse-index-name")).toBeVisible();
  await expect(steps.nth(4).locator(".pulse-index-name")).toHaveText("Compare");
  await expect(steps.nth(3).locator(".pulse-index-name")).toBeHidden();
  await expect(frame.locator(".side-index button.is-past")).toHaveCount(4);

  // One search here, scoped to the story; Scenario is a chapter, not a tool.
  await expect(frame.locator("#search-open")).toContainText("Find evidence");
  await expect(frame.locator("#search-open kbd")).toHaveText("/");
  await expect(frame.locator(".masthead .nav-scenario")).toBeHidden();
});

test("⌘K in the studio is the dashboard's search everything; / finds evidence in the story", async ({
  page,
}) => {
  const frame = await studio(page);
  await frame.locator("#notebook-open").focus();
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await expect(frame.locator("#tool-dialog")).not.toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).not.toBeVisible();

  await frame.locator("#notebook-open").focus();
  await page.keyboard.press("/");
  await expect(frame.locator("#tool-dialog")).toBeVisible();
  await expect(frame.locator("#dialog-kind")).toHaveAttribute(
    "data-kind",
    "search",
  );
  await expect(frame.locator("#dialog-kind")).toHaveText(
    "Pulse studio · Search",
  );
  await expect(frame.locator("#search-input")).toBeFocused();
});

test("a chapter chosen in search everything opens in place inside the studio", async ({
  page,
}) => {
  const frame = await studio(page);
  await page
    .getByRole("button", { name: "Search everything", exact: true })
    .click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("Beyond the leaderboard");
  await expect(palette.getByRole("option").first()).toContainText(
    "Beyond the leaderboard",
  );
  await page.keyboard.press("Enter");
  await expect(palette).not.toBeVisible();
  await expect(frame.locator("body")).toHaveAttribute("data-act", "4");
  expect(new URL(page.url()).pathname).toBe("/dashboard");
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "continuum",
  );
});

test("a story dialog dims the dashboard chrome, and a click there closes it", async ({
  page,
}) => {
  const frame = await studio(page);
  const shell = page.locator(".app-shell");
  await frame.locator("#notebook-open").click();
  await expect(frame.locator("#tool-dialog")).toBeVisible();
  await expect(frame.locator("#dialog-kind")).toHaveText(
    "Pulse studio · Notebook",
  );
  await expect(shell).toHaveClass(/pulse-dialog-open/);
  const veil = await page
    .locator(".icon-rail")
    .evaluate((rail) => getComputedStyle(rail, "::after").backgroundColor);
  expect(veil).not.toBe("rgba(0, 0, 0, 0)");

  // The rail is behind the backdrop: a click there closes the dialog and
  // does not navigate.
  const rail = (await page.locator(".icon-rail").boundingBox())!;
  await page.mouse.click(rail.x + rail.width / 2, rail.y + rail.height / 2);
  await expect(frame.locator("#tool-dialog")).not.toBeVisible();
  await expect(shell).not.toHaveClass(/pulse-dialog-open/);
  await expect(shell).toHaveAttribute("data-workspace", "continuum");
});

for (const size of [
  desktop,
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test(`every chapter clears the studio bar and the transport at ${size.width}px`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const frame = await studio(page, size);
    const targets: [number, string][] = [
      [0, ".pj-cta"],
      [0, ".hero-stats b"],
      [1, '.section-baseline [data-open="sources"]'],
      [2, '.filter-row [data-kind="numeric"]'],
      [3, "#save-context"],
      [4, '.chart-bottom [data-open="cohort"]'],
      [5, "#follow-trace"],
      [6, "#run-play"],
    ];
    for (const [act, selector] of targets) {
      await chapter(frame, act);
      const target = frame.locator(`.panel.active ${selector}`).first();
      await expect(target).toBeVisible();
      const place = await target.evaluate((element) => {
        // A short phone scrolls some chapters inside themselves; a target
        // below the transport there is reached by scrolling its chapter.
        const panel = element.closest<HTMLElement>(".panel")!;
        const floor = document
          .querySelector(".transport")!
          .getBoundingClientRect().top;
        const below = element.getBoundingClientRect().bottom - floor;
        if (below > 0 && /auto|scroll/.test(getComputedStyle(panel).overflowY))
          panel.scrollTop += below + 8;
        const box = element.getBoundingClientRect();
        const clear = (other: DOMRect) =>
          box.right <= other.left ||
          box.left >= other.right ||
          box.bottom <= other.top ||
          box.top >= other.bottom;
        const hit = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        return {
          clearOfBar: clear(
            document.querySelector(".masthead")!.getBoundingClientRect(),
          ),
          clearOfTransport: clear(
            document.querySelector(".transport")!.getBoundingClientRect(),
          ),
          uncovered: hit === element || element.contains(hit),
        };
      });
      expect(place, `${selector} in chapter ${act}`).toEqual({
        clearOfBar: true,
        clearOfTransport: true,
        uncovered: true,
      });
    }
    // The field reads downwards: the headline, the lenses, the release rail.
    if (size.width > 760) {
      await chapter(frame, 0);
      const field = await frame.evaluate(() => {
        const title = document
          .querySelector(".hero-title")!
          .getBoundingClientRect();
        const rail = document
          .querySelector(".frontier-rail")!
          .getBoundingClientRect();
        const lenses = document
          .querySelector(".hero-coordinate")!
          .getBoundingClientRect();
        return {
          lenses: title.bottom <= lenses.top,
          rail: lenses.bottom <= rail.top,
        };
      });
      expect(field).toEqual({ lenses: true, rail: true });
    }
  });
}

test("segmented controls slide one thumb to the pressed choice", async ({
  page,
}) => {
  const frame = await studio(page);
  await chapter(frame, 4);
  const group = frame.locator(".panel.active .segmented");
  await expect(group).toHaveClass(/pj-seg-on/);
  const spectrum = group.getByRole("button", { name: "Spectrum" });
  await spectrum.click();
  await expect(spectrum).toHaveAttribute("aria-pressed", "true");
  const thumb = await group.evaluate((element) => {
    const pressed = element.querySelector<HTMLElement>(
      ':scope > [aria-pressed="true"]',
    )!;
    return {
      x: element.style.getPropertyValue("--pj-thumb-x"),
      width: element.style.getPropertyValue("--pj-thumb-w"),
      expected: [`${pressed.offsetLeft}px`, `${pressed.offsetWidth}px`],
    };
  });
  expect([thumb.x, thumb.width]).toEqual(thumb.expected);
  // The thumb carries the fill; the pressed button itself stays clear.
  await expect(spectrum).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("studio motion runs only when motion is allowed", async ({ page }) => {
  for (const [motion, expected] of [
    ["no-preference", ["pj-name-in", "pj-dialog-in"]],
    ["reduce", ["none", "none"]],
  ] as const) {
    const frame = await studio(page, desktop, motion);
    await expect(frame.locator("body")).toHaveAttribute(
      "data-pj-motion",
      motion === "reduce" ? "off" : "on",
    );
    await frame.locator('.side-index [data-go="2"]').click();
    await expect(
      frame.locator('.side-index [data-go="2"] .pulse-index-name'),
    ).toHaveCSS("animation-name", expected[0]);
    await frame.locator("#notebook-open").click();
    await expect(frame.locator("#tool-dialog")).toHaveCSS(
      "animation-name",
      expected[1],
    );
    await frame.locator("#dialog-close").click();
    await expect(frame.locator("#tool-dialog")).not.toBeVisible();
  }
});

test("story dialogs on the home page are named for Frontier Pulse, never a codename", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pulse/studio");
  const frame = await frameOf(page);
  await frame.locator("#frontier-open").click();
  await expect(frame.locator("#dialog-kind")).toHaveAttribute(
    "data-kind",
    "frontier",
  );
  await expect(frame.locator("#dialog-kind")).toHaveText(
    "Frontier Pulse · Frontier registry",
  );
  await expect(frame.locator("#tool-dialog")).not.toContainText("CONTINUUM");
});
