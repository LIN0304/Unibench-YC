import { expect, test, type Page } from "@playwright/test";

const pulse = "/continuum/pulse.html?mode=home";

async function open(page: Page) {
  await page.goto(pulse);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
  await expect(page.locator("body")).toHaveClass(/pulse-enhanced/);
}

const go = (page: Page, act: number) =>
  page.evaluate((a) => (window as any).__CONTINUUM__.go(a), act);

test("the chapter navigator names every chapter and announces changes", async ({
  page,
}) => {
  await open(page);
  const index = page.locator(".side-index button");
  await expect(index).toHaveCount(8);
  await expect(page.locator(".pulse-index-name")).toHaveText([
    "Field",
    "Origins",
    "Absence",
    "Context",
    "Compare",
    "Lineage",
    "Workflow",
    "Scenario",
  ]);
  await index.nth(3).hover();
  await expect(index.nth(3).locator(".pulse-index-name")).toBeVisible();
  await expect(page.locator(".pulse-scrub-ticks i")).toHaveCount(8);
  await go(page, 3);
  await expect(page.locator("#story-scrub")).toHaveAttribute(
    "aria-valuetext",
    "Chapter 4 of 8: Context",
  );
  await expect(page.locator(".pulse-sr")).toHaveText("Chapter 4 of 8: Context");
  await expect(page.locator(".side-index button").nth(3)).toHaveAttribute(
    "aria-current",
    "true",
  );
});

test("reading mode, share link and keyboard help work from the transport", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  const read = page.getByRole("button", { name: "Read as article" });
  await read.click();
  await expect(page.locator("body")).toHaveClass(/read-mode/);
  const story = page.getByRole("button", { name: "Interactive story" });
  await expect(story).toHaveAttribute("aria-pressed", "true");
  await story.click();
  await expect(page.locator("body")).not.toHaveClass(/read-mode/);

  await page
    .getByRole("button", { name: "Copy a link to this exact view" })
    .click();
  await expect(page.locator("#toast")).toHaveText("Link to this view copied.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("#v=4&");

  const help = page.getByRole("button", { name: "Keyboard shortcuts" });
  await help.click();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#pulse-shortcuts")).toContainText(
    "Next / previous chapter",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("#pulse-shortcuts")).toBeHidden();
});

test("search offers chapter jumps and dashboard destinations", async ({
  page,
}) => {
  await open(page);
  await page.locator("#search-open").click();
  const jump = page.locator(".pulse-jump");
  await expect(jump).toBeVisible();
  await expect(jump.getByRole("link", { name: "Overview ↗" })).toHaveAttribute(
    "href",
    "/dashboard?view=dashboard",
  );
  await jump.getByRole("button", { name: "04 Compare" }).click();
  await expect(page.locator("#tool-dialog")).not.toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-act", "4");
});

test("every chapter opens its evidence in the matching dashboard workspace", async ({
  page,
}) => {
  await open(page);
  const links = page.locator(".panel .pj-open");
  await expect(links).toHaveCount(7);
  for (const href of await links.evaluateAll((all) =>
    all.map((a) => a.getAttribute("href")),
  )) {
    expect(href).toMatch(
      /^\/dashboard\?view=(models|observatory|monitor|frontier)(&|$)/,
    );
  }
  await go(page, 3);
  const cell = await page.evaluate(
    () => (window as any).__CONTINUUM__.getState().cell,
  );
  const context = page.locator(".panel.context .pj-open");
  await expect(context).toHaveAccessibleName("Open this cell in Model scores");
  await expect(context).toHaveAttribute(
    "href",
    `/dashboard?view=models&observation=${encodeURIComponent(cell)}`,
  );
  await context.click();
  await expect(page).toHaveURL(/\/dashboard\?view=models&observation=/);
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "models",
  );
});

test("the story opens and ends in the dashboard", async ({ page }) => {
  await open(page);
  const cards = page.locator(".pj-dock-card");
  await expect(cards).toHaveCount(6);
  expect(
    await cards.evaluateAll((all) =>
      all.map((a) =>
        new URL(a.getAttribute("href")!, location.origin).searchParams.get(
          "view",
        ),
      ),
    ),
  ).toEqual([
    "dashboard",
    "models",
    "frontier",
    "observatory",
    "monitor",
    "journal",
  ]);
  await page.getByRole("link", { name: "Explore the dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard\?view=dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
});

test("the journal and the dashboard share one theme", async ({ page }) => {
  await open(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(
    await page.evaluate(() => localStorage.getItem("unibench-theme-v2")),
  ).toBe("light");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(244, 245, 248)",
  );
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto(pulse);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(
    page.getByRole("button", { name: "Switch to dark theme" }),
  ).toBeVisible();
});

test("the home page shows a branded intro until the journal is ready", async ({
  page,
}) => {
  await page.goto("/");
  const intro = page.locator(".continuum-intro");
  await expect(intro).toHaveAttribute("aria-hidden", "true");
  await expect(intro).toHaveClass(/is-done/);
  await expect(intro).toBeHidden();
});

for (const width of [320, 375, 768, 1440]) {
  test(`Pulse text stays readable and bounded at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    for (const act of [0, 3, 6]) {
      await go(page, act);
      const audit = await page.evaluate(() => {
        const scope = [
          ...document.querySelectorAll(
            ".panel.active *, .masthead *, .transport *",
          ),
        ];
        const small = scope.filter((e) => {
          const r = e.getBoundingClientRect();
          const style = getComputedStyle(e);
          return (
            r.width > 1 &&
            r.height > 1 &&
            style.visibility !== "hidden" &&
            style.display !== "none" &&
            !e.closest(".pulse-sr, [aria-hidden='true']") &&
            [...e.childNodes].some(
              (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
            ) &&
            // 0px text is the reference's icon-only search button on phones.
            parseFloat(style.fontSize) > 0 &&
            parseFloat(style.fontSize) < 11
          );
        });
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          small: small
            .slice(0, 8)
            .map(
              (e) =>
                `${e.tagName}.${e.className} ${getComputedStyle(e).fontSize}`,
            ),
        };
      });
      expect(audit.overflow, `act ${act}`).toBeLessThanOrEqual(1);
      expect(audit.small, `act ${act}`).toEqual([]);
    }
  });
}

for (const size of [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
]) {
  test(`the field stacks in reading order and the transport keeps one row at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    const layout = await page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect();
      const blocks = [
        ".hero-title",
        ".hero-note",
        ".hero-coordinate",
        ".hero-stats",
        ".frontier-rail",
      ].map(box);
      const stacked = blocks.every(
        (b, i) => i === 0 || blocks[i - 1].bottom <= b.top + 0.5,
      );
      // A short phone scrolls the field inside the chapter; every control
      // must be reachable there and uncovered once scrolled into view.
      const hero = document.querySelector<HTMLElement>(".hero")!;
      const covered: string[] = [];
      for (const control of document.querySelectorAll<HTMLElement>(
        ".hero-note :is(.pj-cta, .text-link), .lens-switch button, .hero-stats .round-action, #frontier-rail > button",
      )) {
        const first = control.getBoundingClientRect();
        const rail = box(".frontier-rail");
        // Hidden on phones, or a release further along the sideways rail.
        if (
          !first.width ||
          (control.closest(".frontier-rail") &&
            (first.left < rail.left || first.right > rail.right))
        )
          continue;
        if (first.bottom > innerHeight - 80)
          hero.scrollTop += first.bottom - (innerHeight - 80);
        const r = control.getBoundingClientRect();
        const hit = document.elementFromPoint(
          Math.min(r.left + r.width / 2, innerWidth - 2),
          r.top + r.height / 2,
        );
        if (!hit || !(hit === control || control.contains(hit)))
          covered.push(control.textContent!.trim().slice(0, 30));
        hero.scrollTop = 0;
      }
      const transport = box(".transport");
      const row = [...document.querySelectorAll(".transport > *")]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      return {
        stacked,
        covered,
        oneRow: row.every(
          (r) => r.top >= transport.top - 6 && r.bottom <= transport.bottom,
        ),
        inspectOnScreen: box("#inspect-button").bottom <= innerHeight,
        overflow: document.documentElement.scrollWidth - innerWidth,
        chapter: document.body.dataset.act,
      };
    });
    expect(layout).toEqual({
      stacked: true,
      covered: [],
      oneRow: true,
      inspectOnScreen: true,
      overflow: 0,
      chapter: "0",
    });
  });
}

test("on a short phone Context and Compare scroll to every row, caption and action", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  // Scroll the chapter to its end, then check the last things a reader needs
  // sit above the transport, uncovered.
  const reach = (selectors: string[]) =>
    page.evaluate((list) => {
      const panel = document.querySelector<HTMLElement>(".panel.active")!;
      panel.scrollTop = panel.scrollHeight;
      const transport = document
        .querySelector(".transport")!
        .getBoundingClientRect();
      return list.map((selector) => {
        const element = panel.querySelector(selector)!;
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.left + Math.min(box.width / 2, 40),
          box.top + box.height / 2,
        );
        return {
          selector,
          clear: box.bottom <= transport.top,
          uncovered: !!hit && (hit === element || element.contains(hit)),
        };
      });
    }, selectors);
  const ok = (selectors: string[]) =>
    selectors.map((selector) => ({ selector, clear: true, uncovered: true }));

  await go(page, 3);
  await expect(page.locator("body")).toHaveAttribute("data-act", "3");
  const matrix = [".section-baseline button", "#matrix tbody tr:last-child"];
  expect(await reach(matrix)).toEqual(ok(matrix));
  await page.locator("#lab-show-scanner").click();
  const scanner = [
    ".section-baseline button",
    ".scan-table tbody tr:last-child th",
  ];
  expect(await reach(scanner)).toEqual(ok(scanner));

  await go(page, 4);
  await expect(page.locator("body")).toHaveAttribute("data-act", "4");
  const compare = ["#chart-caption", '.chart-bottom [data-open="cohort"]'];
  for (const view of ["Bars", "Spectrum", "Distribution"]) {
    await page.evaluate(() => {
      document.querySelector<HTMLElement>(".panel.active")!.scrollTop = 0;
    });
    await page
      .locator(".panel.active .chart-toolbar button", { hasText: view })
      .first()
      .click();
    expect(await reach(compare), view).toEqual(ok(compare));
  }
  // A full bin's count stays inside the chart instead of being clipped away.
  const counts = await page.evaluate(() => {
    const chart = document
      .querySelector("#comparison-chart")!
      .getBoundingClientRect();
    return [...document.querySelectorAll("#comparison-chart .hist-rod b")]
      .map((b) => b.getBoundingClientRect())
      .filter((b) => b.height > 0)
      .every((b) => b.top >= chart.top && b.bottom <= chart.bottom);
  });
  expect(counts).toBe(true);
});
