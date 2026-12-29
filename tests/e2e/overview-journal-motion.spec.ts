import { expect, test, type Locator, type Page } from "@playwright/test";

// Motion contracts for the Overview and the Journal (Taste motion grammar):
// a change of measure regrows bars from zero instead of morphing lengths,
// one indicator travels per selection group, a disclosure opens from its
// seam and reverses mid-way, filtered cards keep their identity, and under
// reduced motion every one of these simply applies.

const latestResults = (page: Page) =>
  page.getByRole("region", { name: "Latest results", exact: true });

/** The indicator sits on the selected item (both in the group's own frame). */
const indicatorOffset = (group: Locator, selector: string) =>
  group.evaluate((node, selector) => {
    const item = node.querySelector(selector)!;
    const frame = node.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    const x = box.left - frame.left - node.clientLeft + node.scrollLeft;
    const y = box.top - frame.top - node.clientTop + node.scrollTop;
    const style = (node as HTMLElement).style;
    return Math.max(
      Math.abs(parseFloat(style.getPropertyValue("--indicator-x")) - x),
      Math.abs(parseFloat(style.getPropertyValue("--indicator-y")) - y),
    );
  }, selector);

test("a new evaluation regrows its bars from zero while one pill travels to it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard?view=dashboard");
  const results = latestResults(page);
  const chips = results.locator(".ov-chips");
  await expect(chips).toHaveAttribute("data-indicator", "ready");
  await expect(chips.locator('.ov-chip[aria-pressed="true"]')).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );

  // Bars are keyed by measure: right after the switch every bar is a new
  // mark growing from its zero line, not an old bar stretching.
  const regrowing = await page.evaluate(
    () =>
      new Promise<{ bars: number; fresh: number; widthTransitions: number }>(
        (resolve) => {
          const chip = document.querySelectorAll<HTMLElement>(".ov-chip")[1];
          chip.click();
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const bars = [...document.querySelectorAll(".ov-track i")];
              resolve({
                bars: bars.length,
                fresh: bars.filter((bar) =>
                  bar
                    .getAnimations()
                    .some(
                      (a) =>
                        (a as CSSAnimation).animationName === "ov-grow-x" &&
                        Number(a.currentTime) < 300,
                    ),
                ).length,
                widthTransitions: bars.filter((bar) =>
                  bar
                    .getAnimations()
                    .some(
                      (a) =>
                        (a as CSSTransition).transitionProperty === "width",
                    ),
                ).length,
              });
            }),
          );
        },
      ),
  );
  expect(regrowing.bars).toBeGreaterThan(1);
  expect(regrowing.fresh).toBe(regrowing.bars);
  expect(regrowing.widthTransitions).toBe(0);

  await expect
    .poll(() => indicatorOffset(chips, '.ov-chip[aria-pressed="true"]'))
    .toBeLessThan(1);
  // Rows are identified by model configuration, never by rank.
  const ids = await results
    .locator(".ov-rows > [data-flip]")
    .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-flip")));
  expect(new Set(ids).size).toBe(ids.length);
});

test("the report feed opens from its seam and a second press reverses it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  const items = page.locator(".ov-feed-item");
  const toggle = page.locator(".ov-feed-toggle");
  await expect(items.filter({ visible: true })).toHaveCount(6);
  await toggle.scrollIntoViewIfNeeded();
  const closed = await page
    .locator(".ov-feed-more")
    .evaluate((n) => n.getBoundingClientRect().height);

  // Press, then press again part-way through: the seam turns back from
  // where it is (or from fully open, on a slow machine) instead of
  // snapping shut. The second press waits, frame by frame, until the seam
  // has visibly started to open, not for a fixed time: on a loaded machine
  // a timer can fire before the first press has drawn a single frame. The
  // height is then read in the frame that draws the second press, once it
  // is committed: a reversal only lasts as long as the way already opened
  // (a few pixels reverse in ~10ms), so any later frame may find it closed.
  const seam = await page.evaluate(
    (closed) =>
      new Promise<{
        opened: number;
        afterReverse: number;
        closing: boolean;
      } | null>((resolve) => {
        const button = document.querySelector<HTMLElement>(".ov-feed-toggle")!;
        const more = document.querySelector(".ov-feed-more")!;
        const height = () => more.getBoundingClientRect().height;
        const deadline = performance.now() + 5000;
        button.click();
        const opening = () => {
          const opened = height();
          if (opened > closed + 1) {
            button.click();
            // React commits the press in a microtask queued by the click;
            // these run after it and before this frame is drawn.
            queueMicrotask(() =>
              queueMicrotask(() =>
                resolve({
                  opened,
                  afterReverse: height(),
                  closing: !more.classList.contains("is-open"),
                }),
              ),
            );
          } else if (performance.now() > deadline) resolve(null);
          else requestAnimationFrame(opening);
        };
        requestAnimationFrame(opening);
      }),
    closed,
  );
  expect(seam, "the seam never started to open").not.toBeNull();
  expect(seam!.closing, "the second press was committed").toBe(true);
  expect(
    seam!.afterReverse,
    `reversing from ${seam!.opened}px open`,
  ).toBeGreaterThan(closed + 1);
  // It turns back from where it was drawn, not from fully open or closed.
  expect(Math.abs(seam!.afterReverse - seam!.opened)).toBeLessThan(1.5);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".ov-feed-more")).toHaveCSS("visibility", "hidden");
  await expect(items.filter({ visible: true })).toHaveCount(6);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(items.filter({ visible: true })).toHaveCount(
    await items.count(),
  );
});

test("journal filters move one indicator and filtered cards keep their identity", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.goto("/dashboard?view=journal");
  const filters = page.getByRole("group", { name: "Filter posts by category" });
  await expect(filters).toHaveAttribute("data-indicator", "ready");
  await filters.getByRole("button", { name: /^Methodology/ }).click();
  await expect
    .poll(() => indicatorOffset(filters, 'button[aria-pressed="true"]'))
    .toBeLessThan(1);

  // Narrowing the grid: a card that stays glides from where it was.
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __glides: string[] }).__glides = log;
    const watch = (frames: number) => {
      for (const card of document.querySelectorAll<HTMLElement>(
        ".jr-grid > [data-flip]",
      ))
        if (getComputedStyle(card).translate !== "none")
          log.push(card.dataset.flip!);
      if (frames) requestAnimationFrame(() => watch(frames - 1));
    };
    watch(90);
  });
  await page
    .getByRole("searchbox", { name: "Search the journal" })
    .fill("version");
  await expect(page.locator(".jr-card")).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __glides: string[] }).__glides,
      ),
    )
    .toContain("a-review-has-a-version");
  // Nothing is left displaced once it settles.
  await expect
    .poll(() =>
      page
        .locator(".jr-grid > [data-flip]")
        .evaluateAll(
          (cards) =>
            cards.filter((c) => getComputedStyle(c).translate !== "none")
              .length,
        ),
    )
    .toBe(0);
});

test("the contents marker follows the reader and figure cards grow from their chip", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=journal&post=how-to-read-a-benchmark-score");
  await expect(page.locator(".app-shell")).toBeVisible();
  const contents = page.locator(".jr-toc ol");
  // An essay opens on its pictures; its text, with the contents, comes after.
  await expect(page.locator('[id="2-which-benchmark-exactly"]')).toBeVisible();
  await page.evaluate(() => {
    const head = document.getElementById("2-which-benchmark-exactly")!;
    window.scrollTo(0, head.getBoundingClientRect().top + scrollY - 100);
  });
  await expect(contents).toHaveAttribute("data-indicator", /placed|ready/);
  await expect
    .poll(() => indicatorOffset(contents, 'a[aria-current="location"]'))
    .toBeLessThan(1);
  await expect(page.locator(".jr-progress")).not.toHaveAttribute(
    "aria-valuenow",
    "0",
  );

  const chip = page.getByRole("link", {
    name: /^90\.6: DeepSeek V4\.1 Flash on Terminal-Bench 2\.1/,
  });
  await chip.scrollIntoViewIfNeeded();
  const card = chip.locator(".jr-fig-card");
  await chip.hover();
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS("opacity", "1");
  await page.mouse.move(4, 4);
  await expect(card).toBeHidden();
});

test("under reduced motion selections, filters and disclosures apply at once", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() =>
    localStorage.setItem("unibench-motion", "reduced"),
  );
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  // Anything still moving inside the Overview or the Journal.
  const running = () =>
    page.evaluate(
      () =>
        (
          document
            .querySelector(".ov, .jr")
            ?.getAnimations({ subtree: true }) ?? []
        ).filter((a) => a.playState === "running").length,
    );
  await latestResults(page).locator(".ov-chip").nth(1).click();
  expect(await running()).toBe(0);
  const chips = latestResults(page).locator(".ov-chips");
  expect(
    await indicatorOffset(chips, '.ov-chip[aria-pressed="true"]'),
  ).toBeLessThan(1);

  await page.goto("/dashboard?view=journal");
  const filters = page.getByRole("group", { name: "Filter posts by category" });
  await filters.getByRole("button", { name: /^Methodology/ }).click();
  await page
    .getByRole("searchbox", { name: "Search the journal" })
    .fill("version");
  await expect(page.locator(".jr-card")).toHaveCount(1);
  expect(await running()).toBe(0);
});
