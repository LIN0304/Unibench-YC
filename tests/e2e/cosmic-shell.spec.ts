import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { amberScan, cursorShape, overlaps, weightAudit } from "./helpers/audit";

// The cosmic shell (docs/COSMIC.md; SPEC §8 U1, acceptance 1-8): the page
// title's decode never touches its text, the ambient chrome is finite and
// the page is still at rest, the ticker repeats real values only, the
// command palette's gauge counts what it shows, and the cursor (cream) is
// only ever the current place, with a shape.

const rail = (page: Page) =>
  page.getByRole("navigation", { name: "Workspace navigation", exact: true });

/**
 * Samples the page title every 16ms from the click on `act` until the new
 * title has shown for `ms` (a view can take a while to mount on a busy
 * machine, and no timer fires while it does).
 */
async function sampleTitle(page: Page, act: string, ms: number) {
  return page.evaluate(
    async ({ act, ms }) => {
      const samples: {
        text: string;
        inner: string;
        label: string | null;
        frame: string | null;
        after: string;
      }[] = [];
      const read = () => {
        const h1 = document.querySelector<HTMLElement>("h1.page-title")!;
        samples.push({
          text: h1.textContent ?? "",
          inner: h1.innerText,
          label: h1.getAttribute("aria-label"),
          frame: h1.getAttribute("data-decode-frame"),
          after: getComputedStyle(h1, "::after").content,
        });
      };
      const timer = setInterval(read, 16);
      if (act)
        document
          .querySelector<HTMLElement>(`.rail-button[aria-label="${act}"]`)!
          .click();
      read();
      const before = samples[0].text;
      const begun = performance.now();
      let shown = act ? 0 : begun;
      await new Promise<void>((resolve) => {
        const wait = () => {
          const now = performance.now();
          const text =
            document.querySelector("h1.page-title")?.textContent ?? "";
          if (!shown && text !== before) shown = now;
          // Past `ms`, keep sampling while a decode is still on screen
          // (it starts with the view's effects, which a busy thread runs
          // late), and stop 200ms after it ends.
          const decoding = document
            .querySelector("h1.page-title")
            ?.hasAttribute("data-decode-frame");
          if (decoding) shown = Math.max(shown, now - ms + 200);
          if ((shown && now - shown >= ms) || now - begun > 8000) resolve();
          else setTimeout(wait, 16);
        };
        wait();
      });
      clearInterval(timer);
      read();
      return samples;
    },
    { act, ms },
  );
}

test("the page title decodes on a view's first visit only, and its text and name never change", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator("h1.page-title")).toHaveText("Overview");
  // Let the arrival decode of Overview finish.
  await expect(page.locator("h1.page-title")).not.toHaveAttribute(
    "data-decode-frame",
    /./,
  );

  // First visit to the catalog: the overlay plays, the text holds.
  const first = await sampleTitle(page, "Benchmark catalog", 900);
  const title = "Frontier intelligence, mapped.";
  // Sampling slows while the new view mounts; a dozen readings span it.
  const after = first.filter((s) => s.text === title);
  expect(after.length).toBeGreaterThan(8);
  for (const s of after) {
    expect(s.text).toBe(title);
    expect(s.inner).toBe(title);
    expect(s.label).toBe(title);
    // ::after shows a frame only while one is set.
    if (s.frame) expect(s.after).toContain(s.frame.slice(0, 4));
    else expect(s.after).toBe("none");
  }
  // At most 14 distinct frames (640ms at a 48ms tick).
  const framed = after.filter((s) => s.frame);
  const frames = new Set(framed.map((s) => s.frame));
  expect(frames.size).toBeGreaterThan(1);
  expect(frames.size).toBeLessThanOrEqual(14);
  // A frame is the title's length, with its spaces and punctuation kept.
  for (const s of framed) {
    expect(s.frame!.length).toBe(title.length);
    expect(s.frame!.replace(/[A-Za-z0-9#*=<>_]/g, "a")).toBe(
      title.replace(/[A-Za-z0-9]/g, "a"),
    );
  }
  expect(after.at(-1)!.frame).toBeNull();
  expect(after.at(-1)!.after).toBe("none");

  // Back to Overview, already seen this session: no decode at all.
  const second = await sampleTitle(page, "Overview", 900);
  expect(second.filter((s) => s.text === "Overview").length).toBeGreaterThan(8);
  expect(second.every((s) => s.frame === null && s.after === "none")).toBe(
    true,
  );
});

test("under reduced motion the title never decodes and the shell's ambient chrome stands still", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=explore");
  await expect(page.locator(".app-shell")).toBeVisible();
  const samples = await sampleTitle(page, "", 700);
  expect(samples.every((s) => s.frame === null)).toBe(true);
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

test("the title cursor blinks three times on arrival and then holds lit", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard?view=sources");
  const cursor = page.locator("h1.page-title .cs-title-cursor");
  await expect(cursor).toHaveAttribute("aria-hidden", "true");
  const running = () =>
    cursor.evaluate(
      (el) =>
        el.getAnimations().filter((a) => a.playState === "running").length,
    );
  expect(await running()).toBe(1);
  const start = Date.now();
  await page.waitForTimeout(Math.max(0, 5200 - (Date.now() - start)));
  expect(await running()).toBe(0);
  await expect(cursor).toHaveCSS("opacity", "1");
  // The heading's own text is unchanged by its cursor.
  await expect(page.locator("h1.page-title")).toHaveText(
    "Intelligence starts at the source.",
  );
});

for (const view of ["dashboard", "explore", "live"])
  test(`${view}: at rest no infinite animation runs and every ambient effect has ended`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator("h1.page-title")).toBeVisible();
    // The arrival window: navScan, the cursor blink and the ticker sheen
    // are running now, and all of them are finite.
    const ambient = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) =>
          ((a.effect as KeyframeEffect).target as Element | null)?.closest?.(
            "[data-ambient]",
          ),
        )
        .map((a) => a.effect!.getComputedTiming().iterations),
    );
    expect(ambient.length).toBeGreaterThan(0);
    expect(ambient.every((n) => Number.isFinite(n))).toBe(true);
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

test("the ticker repeats the status pill and the real scroll progress, and steps aside", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  const ticker = page.locator(".cs-ticker");
  await expect(ticker).toBeVisible();
  await expect(ticker).toHaveAttribute("aria-hidden", "true");
  const words = () =>
    ticker.evaluate((el) => getComputedStyle(el, "::before").content);
  expect(await words()).not.toMatch(/LIVE|AGENT_STATE|SCENE_\d|T\+\d/i);
  // Its date is the status pill's, printed the chrome's way ("06 Sep").
  const pill = (await page.locator(".status-pill").textContent())!;
  const date = /\d{1,2} [A-Z][a-z]{2} \d{4}/.exec(pill)![0];
  expect(await words()).toContain(date.padStart(11, "0"));
  expect(await words()).toContain("Overview");
  // P is the page's real scroll progress, within two points.
  for (const fraction of [0.37, 0.8, 0]) {
    await page.evaluate((f) => {
      window.scrollTo(
        0,
        (document.documentElement.scrollHeight - innerHeight) * f,
      );
    }, fraction);
    await expect
      .poll(async () => {
        const shown = Number(await ticker.getAttribute("data-p"));
        const real = await page.evaluate(
          () =>
            (100 * scrollY) /
            (document.documentElement.scrollHeight - innerHeight),
        );
        return Math.abs(shown - real);
      })
      .toBeLessThanOrEqual(2);
  }
  // Hidden while a dialog is open.
  await page.keyboard.press("?");
  await expect(
    page.getByRole("dialog", { name: "Help & shortcuts" }),
  ).toBeVisible();
  await expect(ticker).toBeHidden();
  await page.keyboard.press("Escape");
  // Back once the dialog closes (a scroll keeps it up past the arrival).
  await page.mouse.wheel(0, 80);
  await expect(ticker).toBeVisible();
  // Hidden below 1,100px.
  await page.setViewportSize({ width: 1099, height: 900 });
  await expect(ticker).toBeHidden();
});

test("at rest the ticker steps down and covers no words; the reader's scroll brings it back", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator(".app-shell")).toBeVisible();
  const ticker = page.locator(".cs-ticker");
  // Up on arrival, down once the page rests (4.6 s).
  await expect(ticker).toBeVisible();
  await expect(ticker).toBeHidden({ timeout: 8_000 });
  // At rest no line of the page sits under it (SPEC §9.2 overlaps).
  // (Only ticker-over-text pairs: the page's own words are other units'.)
  const covered = (
    await overlaps(page, "body", {
      marks: ".cs-ticker",
      texts: ".main-content *",
    })
  ).filter((pair) => pair.a.kind === "mark");
  expect(covered).toEqual([]);
  // The reader's own scroll wakes it, and it steps down 1.6 s after. The
  // sidebar keeps its own wheel, so the pointer rests on the page.
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, 500);
  await expect(ticker).toBeVisible();
  await expect.poll(() => ticker.getAttribute("data-p")).not.toBe("000");
  await expect(ticker).toBeHidden({ timeout: 4_000 });
});

test("a notice is a full-width chip on a phone and the ticker steps aside for it", async ({
  page,
}) => {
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
    await expect(page.locator(".cs-ticker")).toBeHidden();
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
  test(`at ${width}px the status pill carries the snapshot date, in the mono face's own weights`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/dashboard?view=dashboard");
    const pill = page.locator(".status-pill");
    await expect(pill, `${width}`).toBeVisible();
    const shown = await pill.evaluate((el) => (el as HTMLElement).innerText);
    expect(shown, `${width}`).toMatch(/\d{1,2} SEP \d{4}/);
    // The words stay whole for everyone, at every width.
    expect((await pill.textContent())!.replace(/\s+/g, " ").trim()).toMatch(
      /^Snapshot Through \d{1,2} [A-Z][a-z]{2} \d{4}$/,
    );
    await expect(page.locator(".cs-ticker")).toBeHidden();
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

test("the ticker steps aside while the comparison tray holds a record", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("unibench-comparison", JSON.stringify(["B0125"])),
  );
  await page.goto("/dashboard?view=explore");
  await expect(page.locator(".compare-tray")).toBeVisible();
  await expect(page.locator(".cs-ticker")).toBeHidden();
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
  const total: number = await page.evaluate(
    `Promise.all([import("/src/lib/catalog.ts"), import("/src/lib/journal.ts"), import("/src/lib/pulse.ts"), import("/src/lib/overview.ts"), import("/src/lib/modelScores.ts"), import("/data/frontier/registry.json")]).then(([catalog, journal, pulse, overview, scores, registry]) => catalog.benchmarks.length + journal.journalPosts.length + pulse.pulseChapters.length + overview.sourceSummaries.length + scores.frontierModels.length + registry.default.models.filter((m) => !m.scoreModelIds.length).length + document.querySelectorAll("nav.icon-rail button.rail-button:not([aria-label='Keyboard shortcuts and help'])").length)`,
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
  // The group heads and footer speak the instrument's grammar.
  await expect(palette.locator(".palette-group").first()).toHaveCSS(
    "text-transform",
    "uppercase",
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
  expect(await cursorShape(page, "nav.icon-rail")).toEqual([]);
  expect(await amberScan(page, "nav.icon-rail")).toEqual([]);
  expect(await amberScan(page, "header.topbar")).toEqual([]);
  // The group heads are ember instrument labels; their text is unchanged.
  await expect(rail(page).locator(".rail-section-label").first()).toHaveText(
    "Discover",
  );
  await expect(rail(page).locator(".rail-section-label").first()).toHaveCSS(
    "text-transform",
    "uppercase",
  );
});

test("the header's frame line and trace row are drawn from real values and never speak", async ({
  page,
}) => {
  await page.goto("/dashboard?view=explore");
  const header = page.locator(".page-header");
  const content = await header.evaluate((el) => ({
    frame: getComputedStyle(el.querySelector(".page-kicker")!, "::before")
      .content,
    trace: getComputedStyle(el.querySelector(".page-trace")!, "::before")
      .content,
  }));
  // Inside frame lines a date reads "06 SEP 2026" (SPEC §2.2).
  expect(content.frame).toContain(
    "Research :: Benchmark catalog :: Snapshot · 06 Sep 2026",
  );
  expect(content.trace).toContain(
    "VIEW[08]::explore  SOURCE::data/raw/atlas.json",
  );
  for (const value of Object.values(content))
    expect(value).not.toMatch(/LIVE|AGENT_STATE|SCENE_\d|T\+\d|LOREM|XXX/);
  const tree = await header.ariaSnapshot();
  expect(tree).not.toContain("+--[");
  expect(tree).not.toContain("VIEW[");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(
    "Frontier intelligence, mapped.",
  );
});

test("at 320px the shell never scrolls sideways, the drawer opens and the ticker is hidden", async ({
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
    await expect(page.locator(".cs-ticker")).toBeHidden();
    // A long trace (a source path) ends in an ellipsis at its own column's
    // edge; it is not cut off by the screen.
    const trace = await page.locator(".page-trace").evaluate((el) => {
      const column = el.parentElement!.getBoundingClientRect();
      return {
        right: el.getBoundingClientRect().right,
        columnRight: column.right,
        overflow: getComputedStyle(el).textOverflow,
      };
    });
    expect(trace.right, view).toBeLessThanOrEqual(trace.columnRight + 0.5);
    expect(trace.overflow, view).toBe("ellipsis");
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
  test(`with reduced motion (${source}) the strain band and the fuse never move on their own`, async ({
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
    const strain = await page
      .locator(".cs-strain")
      .evaluate((el) => getComputedStyle(el).opacity);
    expect(strain).toBe("0");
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
