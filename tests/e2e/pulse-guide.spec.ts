import { expect, test, type Frame, type Page } from "@playwright/test";

// Pulse studio's chapter guide sits beside the story (ContinuumFrame and
// PulseGuide). It follows the chapter being read, drives the story only
// through a fixed set of controls and tools, and leads on into the Journal
// and the dashboard. The story ends with the same Journal series.

type Size = { width: number; height: number };
const desktop: Size = { width: 1440, height: 900 };
const GUIDE = "unibench.pulse.guide.v1";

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
  guide?: "open" | "closed",
) {
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (guide)
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [GUIDE, guide],
    );
  await page.goto("/dashboard?view=continuum");
  return frameOf(page);
}
async function chapter(frame: Frame, act: number) {
  await frame.evaluate((value) => (window as any).__CONTINUUM__.go(value), act);
  await expect(frame.locator("body")).toHaveAttribute("data-act", String(act));
}
const boxes = (page: Page, ...selectors: string[]) =>
  Promise.all(selectors.map((s) => page.locator(s).boundingBox()));

test("the studio bar's Guide button opens a guide that follows the chapter being read", async ({
  page,
}) => {
  const frame = await studio(page);
  const toggle = frame.locator("#pj-guide");
  const guide = page.locator(".pulse-guide");
  // Closed by default below 1600px wide.
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(guide).toHaveCount(0);

  await toggle.click();
  await expect(guide).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(guide.locator("#pg-title")).toHaveText("Not a score. A system.");
  // Beside the story: the story narrows to make room, and nothing overlaps.
  const [host, story, dock] = await boxes(
    page,
    ".continuum-embedded",
    ".continuum-frame",
    ".pg-dock",
  );
  expect(Math.round(story!.width + dock!.width)).toBe(Math.round(host!.width));
  expect(Math.round(dock!.x)).toBe(Math.round(story!.x + story!.width));
  const bar = await frame.evaluate(() => {
    const steps = document
      .querySelector(".side-index")!
      .getBoundingClientRect();
    const tools = [...document.querySelectorAll(".masthead nav > *")]
      .map((n) => n.getBoundingClientRect())
      .filter((b) => b.width);
    return {
      clear: steps.right < Math.min(...tools.map((b) => b.left)),
      inside: Math.max(...tools.map((b) => b.right)) <= innerWidth,
    };
  });
  expect(bar).toEqual({ clear: true, inside: true });

  // It follows the story, wherever the chapter changes.
  await chapter(frame, 3);
  await expect(guide.locator("#pg-title")).toHaveText(
    "Look closer. Then decide.",
  );
  await expect(guide.locator(".pg-kicker")).toHaveText("03 Context");
  await expect(guide.locator('.pg-rail [aria-current="step"]')).toHaveAttribute(
    "aria-label",
    "Chapter 03: Context",
  );
  await expect(guide.locator(".pg-rail .is-past")).toHaveCount(3);
  await expect(guide.locator(".pg-figures li")).toHaveCount(2);

  // Remembered in this browser.
  await page.reload();
  const again = await frameOf(page);
  await expect(page.locator(".pulse-guide")).toBeVisible();
  await expect(again.locator("#pj-guide")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Closing hands focus back to the button that opens it.
  await page.locator(".pg-close").click();
  await expect(page.locator(".pulse-guide")).toHaveCount(0);
  await expect(again.locator("#pj-guide")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(again.locator("#pj-guide")).toBeFocused();
});

test("the guide drives the story: chapters, story controls and tools", async ({
  page,
}) => {
  const frame = await studio(page, desktop, "open");
  const guide = page.locator(".pulse-guide");
  await guide.getByRole("button", { name: "Chapter 04: Compare" }).click();
  await expect(frame.locator("body")).toHaveAttribute("data-act", "4");
  await expect(guide.locator("#pg-title")).toHaveText(
    "Beyond the leaderboard.",
  );

  await guide.getByRole("button", { name: /Draw it as a spectrum/ }).click();
  await expect(
    frame.locator('.chart-toolbar [data-chart="spectrum"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(guide.locator(".pg-status")).toHaveText(
    "Draw it as a spectrum: done in the story.",
  );

  await guide.getByRole("button", { name: "Next chapter: Lineage" }).click();
  await expect(frame.locator("body")).toHaveAttribute("data-act", "5");

  // A tool opens as a story dialog. The guide dims with the dashboard's own
  // chrome, and a click on it closes the dialog.
  await guide
    .getByRole("button", { name: /Inspect the selected cell/ })
    .click();
  await expect(frame.locator("#tool-dialog")).toBeVisible();
  await expect(frame.locator("#dialog-kind")).toHaveAttribute(
    "data-kind",
    "inspect",
  );
  await expect(page.locator(".app-shell")).toHaveClass(/pulse-dialog-open/);
  await page.locator(".pg-dock").click({ position: { x: 40, y: 240 } });
  await expect(frame.locator("#tool-dialog")).not.toBeVisible();
  await expect(page.locator(".app-shell")).not.toHaveClass(/pulse-dialog-open/);

  // Break the verifier: the simulated run stops at the gate.
  await guide.getByRole("button", { name: "Chapter 06: Workflow" }).click();
  await expect(frame.locator("body")).toHaveAttribute("data-act", "6");
  await guide.getByRole("button", { name: /Break the verifier/ }).click();
  await expect(frame.locator("#run-status")).toHaveText("BLOCKED", {
    timeout: 10_000,
  });
});

test("the guide's reading and workspace links open in place", async ({
  page,
}) => {
  const frame = await studio(page, desktop, "open");
  await chapter(frame, 6);
  const guide = page.locator(".pulse-guide");
  await guide
    .getByRole("link", {
      name: /Keep authority separate: the Workflow chapter/,
    })
    .click();
  await expect(page).toHaveURL(/view=journal&post=the-workflow-chapter/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Keep authority separate: the Workflow chapter",
    }),
  ).toBeVisible();

  // Back returns to the chapter the reader left.
  await page.goBack();
  const back = await frameOf(page);
  await expect(back.locator("body")).toHaveAttribute("data-act", "6");

  // A chapter's workspace opens on the story's own report.
  await chapter(back, 1);
  await page
    .locator(".pulse-guide")
    .getByRole("link", { name: /Open this report in Model scores/ })
    .click();
  await expect(page).toHaveURL(/view=models/);
  const params = new URL(page.url()).searchParams;
  expect(params.get("scoreTab")).toBe("ledger");
  expect(params.get("scoreSource")).toBeTruthy();
});

test("a Journal link to a chapter opens Pulse studio on that chapter", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=journal&post=the-workflow-chapter");
  await page
    .locator(".jr-prose")
    .getByRole("link", { name: "Workflow chapter" })
    .first()
    .click();
  await expect(page).toHaveURL(/view=continuum/);
  const frame = await frameOf(page);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "6");

  // An article's "Continue in UniBench" button can name a chapter too.
  await page.goto("/dashboard?view=journal&post=trace-a-number-to-its-source");
  await page.getByRole("button", { name: /Open the Lineage chapter/ }).click();
  await expect(page).toHaveURL(/view=continuum/);
  const lineage = await frameOf(page);
  await expect(lineage.locator("body")).toHaveAttribute("data-act", "5");
});

test("where the story is narrow the guide covers it; on phones it is a sheet", async ({
  page,
}) => {
  const frame = await studio(page, { width: 1024, height: 768 });
  await frame.locator("#pj-guide").click();
  const guide = page.locator(".pulse-guide");
  await expect(guide).toBeVisible();
  await expect(guide).toBeFocused();
  await expect(page.locator(".pg-scrim")).toBeVisible();
  const [host, story] = await boxes(
    page,
    ".continuum-embedded",
    ".continuum-frame",
  );
  expect(story!.width).toBe(host!.width);
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await frame.locator("#pj-guide").click();
  await expect(guide).toBeVisible();
  const [sheetHost, sheet] = await boxes(
    page,
    ".continuum-embedded",
    ".pg-dock",
  );
  expect(Math.round(sheet!.x)).toBe(Math.round(sheetHost!.x));
  expect(Math.round(sheet!.width)).toBe(Math.round(sheetHost!.width));
  expect(Math.round(sheet!.y + sheet!.height)).toBe(
    Math.round(sheetHost!.y + sheetHost!.height),
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  // A tap on the story beside the sheet closes the guide.
  await page.locator(".pg-scrim").click({ position: { x: 20, y: 20 } });
  await expect(guide).toHaveCount(0);
});

test("guide motion runs only when motion is allowed", async ({ page }) => {
  const frame = await studio(page, desktop, "open");
  const first = page.locator(".pg-body > *").first();
  await expect(first).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await chapter(frame, 2);
  await expect(page.locator("#pg-title")).toHaveText(
    "Read between the numbers.",
  );
  await expect(page.locator(".pg-body > *").first()).toHaveCSS(
    "animation-name",
    "pg-in",
  );
  // The control a guide action pressed rings, so the reader can see it.
  await page
    .locator(".pulse-guide")
    .getByRole("button", { name: /Highlight numeric cells/ })
    .click();
  const numeric = frame.locator('.filter-row [data-kind="numeric"]');
  await expect(numeric).toHaveAttribute("aria-pressed", "true");
  await expect(numeric).toHaveClass(/pj-guided/);
  await expect(numeric).toHaveCSS("animation-name", "pj-guided");
});

for (const route of ["/pulse/studio", "/dashboard?view=continuum"]) {
  test(`the story at ${route} ends with the Journal's Inside Frontier Pulse series`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(route);
    const frame = await frameOf(page);
    const cards = frame.locator(".panel.horizon .pj-series-card");
    await expect(cards).toHaveCount(9);
    await expect(frame.locator(".pj-series .pj-dock-head p")).toContainText(
      "A nine-part guide in the Journal",
    );
    await expect(cards.first()).toHaveAttribute(
      "href",
      "/dashboard?view=journal&post=a-guided-tour-of-frontier-pulse",
    );
    await expect(cards.first()).toHaveAttribute("target", "_top");
    if (route !== "/pulse/studio") return;
    // From the home page, a part opens in the Journal.
    await chapter(frame, 7);
    await cards.nth(1).scrollIntoViewIfNeeded();
    await cards.nth(1).click();
    await expect(page).toHaveURL(/post=the-field-chapter/);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "One mark, one original cell: the Field chapter",
      }),
    ).toBeVisible();
  });
}
