import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { amberScan, cursorShape, weightAudit } from "./helpers/audit";
import { railButton } from "./helpers/rail";

// The cosmic shell (docs/COSMIC.md; SPEC §8 U1, acceptance 1-8): the page
// title can be read from the first frame, the ambient chrome is finite and
// the page is still at rest, a header is a title and a sentence with nothing
// drawn around them, the command palette's gauge counts what it shows, and
// the cursor (cream) is only ever the current place, with a shape.

const rail = (page: Page) =>
  page.getByRole("navigation", { name: "Workspace navigation", exact: true });

test("a page's title can be read from the first frame, whatever brought it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Every frame from the document's first paint on: the title is its own
  // words in its own ink, with nothing painted over them.
  await page.addInitScript(() => {
    const seen = ((window as any).__titles = [] as string[]);
    const read = () => {
      const h1 = document.querySelector<HTMLElement>("h1.page-title");
      if (h1) {
        const ink = getComputedStyle(h1);
        const over = ["::before", "::after"].map(
          (pseudo) => getComputedStyle(h1, pseudo).content,
        );
        const state = JSON.stringify([
          h1.innerText,
          h1.getAttribute("aria-label"),
          ink.webkitTextFillColor,
          over,
        ]);
        if (seen.at(-1) !== state) seen.push(state);
      }
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  });
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator("h1.page-title")).toHaveText("Overview");
  const title = "Frontier intelligence, mapped.";
  await (
    await railButton(page, "Benchmark catalog")
  ).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator("h1.page-title")).toHaveText(title);
  await page.waitForTimeout(900);
  const seen = await page.evaluate(() =>
    ((window as any).__titles as string[]).map((s) => JSON.parse(s)),
  );
  const words = new Set(["Overview", title]);
  for (const [text, label, ink, over] of seen) {
    expect(words).toContain(text);
    expect(label ?? text).toBe(text);
    expect(ink).toBe("rgb(250, 247, 244)");
    expect(over).toEqual(["none", "none"]);
  }
  expect(seen.at(-1)[0]).toBe(title);
});

test("under reduced motion the shell's ambient chrome stands still", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=explore");
  await expect(page.locator(".app-shell")).toBeVisible();
  const running = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === "running" &&
            (a.effect as KeyframeEffect).target instanceof Element &&
            ((a.effect as KeyframeEffect).target as Element).closest(
              "[data-ambient], .topbar, .icon-rail, .page-header, .cs-ticker",
            ),
        ).length,
  );
  expect(running).toBe(0);
});

test("a page's title is plain words in one typeface, with nothing drawn on it", async ({
  page,
}) => {
  await page.goto("/dashboard?view=sources");
  const title = page.locator("h1.page-title");
  await expect(title).toHaveText("Intelligence starts at the source.");
  await expect(title).toHaveCSS("font-family", /^"Newsreader Display"/);
  await expect(title).toHaveCSS("text-transform", "none");
  await expect(title.locator("[aria-hidden], svg, i")).toHaveCount(0);
});

for (const view of ["dashboard", "explore", "live"])
  test(`${view}: at rest no infinite animation runs and every ambient effect has ended`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator("h1.page-title")).toBeVisible();
    // The arrival: what is drawn for its own sake is on the overview only,
    // and whatever runs now, there or elsewhere, has an end.
    const arrival = await page.evaluate(() =>
      document.getAnimations().map((a) => ({
        ambient: !!(
          (a.effect as KeyframeEffect).target as Element | null
        )?.closest?.("[data-ambient]"),
        finite: Number.isFinite(a.effect!.getComputedTiming().iterations),
      })),
    );
    expect(arrival.some((a) => a.ambient)).toBe(view === "dashboard");
    expect(arrival.filter((a) => !a.finite)).toEqual([]);
    await page.waitForTimeout(15_000);
    const state = await page.evaluate(() => {
      const running = document
        .getAnimations()
        .filter((a) => a.playState === "running");
      const describe = (a: Animation) => {
        const target = (a.effect as KeyframeEffect).target as Element | null;
        return `${(a as CSSAnimation).animationName ?? a.id} on ${target?.className}`;
      };
      return {
        infinite: running
          .filter((a) => a.effect!.getComputedTiming().iterations === Infinity)
          .map(describe),
        ambient: running
          .filter((a) =>
            ((a.effect as KeyframeEffect).target as Element | null)?.closest?.(
              "[data-ambient]",
            ),
          )
          .map(describe),
      };
    });
    expect(state).toEqual({ infinite: [], ambient: [] });
  });

test("a notice is a full-width chip on a phone", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/dashboard?view=explore");
    await page
      .getByRole("button", { name: /Export data/i })
      .first()
      .click();
    await page.getByRole("button", { name: /Spreadsheet CSV/ }).click();
    const toast = page.locator(".toast");
    await expect(toast).toBeVisible();
    const box = (await toast.boundingBox())!;
    const parts = await toast.evaluate((el) => {
      const mark = el.querySelector(":scope > svg")!.getBoundingClientRect();
      const close = el
        .querySelector(":scope > button")!
        .getBoundingClientRect();
      return { mark: mark.top, close: close.top };
    });
    if (width === 390) {
      // Between the 16px gutters, not half the screen.
      expect(Math.round(box.x)).toBe(16);
      expect(Math.round(box.width)).toBe(390 - 32);
    }
    // The check, the words and the dismiss X share one row under the frame.
    expect(Math.abs(parts.mark - parts.close)).toBeLessThan(12);
    expect(box.height).toBeLessThan(100);
  }
});

for (const width of [1099, 1024, 761, 390, 320])
  test(`at ${width}px the status pill carries the snapshot date, in sentence case`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/dashboard?view=dashboard");
    const pill = page.locator(".status-pill");
    await expect(pill, `${width}`).toBeVisible();
    const shown = await pill.evaluate((el) => (el as HTMLElement).innerText);
    expect(shown, `${width}`).toMatch(/\d{1,2} Sep \d{4}/);
    // The words stay whole for everyone, at every width.
    expect((await pill.textContent())!.replace(/\s+/g, " ").trim()).toMatch(
      /^Snapshot Through \d{1,2} [A-Z][a-z]{2} \d{4}$/,
    );
    expect(await weightAudit(page, "header.topbar"), `${width}`).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `${width}`,
    ).toBe(true);
    // The home link is a whole row to tap.
    const brand = (await page
      .getByRole("link", { name: "UniBench home" })
      .boundingBox())!;
    expect(brand.height, `${width}`).toBeGreaterThanOrEqual(36);
  });

test("Search everything: the gauge counts the options shown of every searchable item; only the selected row is cream", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  // The top bar's own button: the Overview also offers one in its hero
  // and its finale.
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Search everything", exact: true })
    .click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const gauge = palette.locator(".palette-gauge-words");
  // The menu's folders say how many entries they hold; one is Help, not a page.
  const total: number = await page.evaluate(
    `Promise.all([import("/src/lib/catalog.ts"), import("/src/lib/journal.ts"), import("/src/lib/pulse.ts"), import("/src/lib/overview.ts"), import("/src/lib/modelScores.ts"), import("/src/lib/releaseRegistry.ts")]).then(([catalog, journal, pulse, overview, scores, registry]) => catalog.benchmarks.length + journal.journalPosts.length + pulse.pulseChapters.length + overview.sourceSummaries.length + scores.openModels.length + registry.default.models.filter((m) => !m.scoreModelIds.length).length + [...document.querySelectorAll("nav.icon-rail .topic-count")].reduce((sum, el) => sum + Number(el.textContent), 0) - 1)`,
  );
  for (const query of ["", "terminal", "b0125", "zzzzqx"]) {
    await palette.getByRole("combobox").fill(query);
    const shown = await palette.getByRole("option").count();
    await expect(gauge).toHaveText(new RegExp(`^${shown}/${total}\\b`));
  }
  await palette.getByRole("combobox").fill("");
  await page.keyboard.press("ArrowDown");
  await expect(palette.getByRole("option").nth(1)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(await cursorShape(page, "dialog.palette")).toEqual([]);
  // Cream only on the selected row and the focused prompt.
  expect(await amberScan(page, "dialog.palette")).toEqual([]);
  await expect(palette.locator(".palette-group").first()).toHaveCSS(
    "text-transform",
    "none",
  );
  await expect(palette.locator(".palette-foot")).toContainText("move");
});

test("the rail's current place is the only cream in the rail at rest, and it carries a shape", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=explore");
  const current = rail(page).getByRole("button", {
    name: "Benchmark catalog",
    exact: true,
  });
  await expect(current).toHaveAttribute("aria-current", "page");
  await expect(
    rail(page).locator('[aria-current]:not([aria-current="false"])'),
  ).toHaveCount(1);
  // Its shape is one light plate that the rail draws under the current
  // button (so it can slide to the next one).
  await expect
    .poll(() =>
      current.evaluate((el) => {
        const list = el.closest(".rail-navigation")!;
        const plate = getComputedStyle(list, "::after");
        const at = list.getBoundingClientRect().top - list.scrollTop;
        const top =
          at + new DOMMatrix(plate.transform).m42 + parseFloat(plate.top);
        const box = el.getBoundingClientRect();
        return {
          wide: Math.abs(parseFloat(plate.width) - box.width) < 2,
          under:
            Math.abs(top - box.top) < 2 &&
            Math.abs(parseFloat(plate.height) - box.height) < 2,
          fill: plate.backgroundColor,
          icon: getComputedStyle(el.querySelector("svg")!).color,
        };
      }),
    )
    .toEqual({
      wide: true,
      under: true,
      fill: "rgba(255, 246, 238, 0.07)",
      icon: "rgb(255, 143, 58)",
    });
  expect(await amberScan(page, "nav.icon-rail")).toEqual([]);
  expect(await amberScan(page, "header.topbar")).toEqual([]);
  const topic = rail(page).locator(".rail-section-label").first();
  await expect(topic).toHaveAccessibleName("Discover");
  await expect(topic).toHaveCSS("text-transform", "none");
});

test("a page header is its title and its sentence: nothing decorative is drawn around them", async ({
  page,
}) => {
  await page.goto("/dashboard?view=explore");
  const header = page.locator(".page-header");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(
    "Frontier intelligence, mapped.",
  );
  // No invented readout anywhere on the page (docs/COSMIC.md, T-1, T-6).
  await expect(
    page.locator(".cs-frame, .cs-trace, .cs-ticker, .page-kicker, .page-trace"),
  ).toHaveCount(0);
  const drawn = await header.evaluate((el) =>
    [el, ...el.querySelectorAll("*")].flatMap((node) =>
      ["::before", "::after"]
        .map((pseudo) => getComputedStyle(node, pseudo).content)
        .filter((content) =>
          /[a-z\d]/i.test(content.replace(/^none|normal$/, "")),
        ),
    ),
  );
  expect(drawn).toEqual([]);
  // The rule under a title never runs through it.
  const clear = await header.evaluate((el) => {
    const title = el.querySelector("h1")!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return title.top >= box.top && title.bottom <= box.bottom;
  });
  expect(clear).toBe(true);
});

test("at 320px the shell never scrolls sideways, and the drawer opens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const view of ["dashboard", "explore", "live", "lineage", "launches"]) {
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator("h1.page-title")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      view,
    ).toBe(true);
  }
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  const drawer = page.getByRole("dialog", { name: "Workspace menu" });
  await expect(drawer).toBeVisible();
  await expect(
    drawer
      .getByRole("navigation", { name: "Mobile workspaces" })
      .getByRole("button", { name: "Overview", exact: true }),
  ).toBeVisible();
  expect(await cursorShape(page, ".mobile-global-nav")).toEqual([]);
});

for (const source of ["system", "switch"] as const)
  test(`with reduced motion (${source}) the fuse never moves on its own`, async ({
    page,
  }) => {
    if (source === "system")
      await page.emulateMedia({ reducedMotion: "reduce" });
    else
      await page.addInitScript(() =>
        localStorage.setItem("unibench-motion", "reduced"),
      );
    await page.goto("/dashboard?view=dashboard");
    await expect(page.locator(".app-shell")).toBeVisible();
    await page.mouse.move(720, 450);
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(100);
    // The fuse still reads where the reader is: it is a readout.
    await expect
      .poll(() =>
        page
          .locator(".scroll-progress")
          .evaluate((el) =>
            Number(getComputedStyle(el).getPropertyValue("--scroll")),
          ),
      )
      .toBeGreaterThan(0);
  });
