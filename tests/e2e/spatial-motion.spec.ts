import { expect, test, type Page } from "@playwright/test";

// Motion in the spatial catalog (Taste motion contract): the dashboard's
// Motion switch stops canvas and WebGL loops as the system setting does; each
// mode switch moves one indicator; a different record crossfades instead of
// morphing; compared columns keep their record identity when one leaves, and
// the table is in its final state at once; a report keeps its colour.

const motionSwitch = (page: Page) =>
  page.getByRole("button", { name: "Reduce motion", exact: true });

/** True once the group's indicator sits on its pressed button. */
const indicatorOnPressed = (page: Page, selector: string) =>
  page.locator(selector).evaluate((root) => {
    const pressed = root.querySelector('button[aria-pressed="true"]');
    if (!pressed || (root as HTMLElement).dataset.indicator !== "ready")
      return false;
    const box = pressed.getBoundingClientRect();
    const frame = root.getBoundingClientRect();
    const after = getComputedStyle(root, "::after");
    const x = new DOMMatrix(after.transform).m41;
    const expected = box.left - frame.left - root.clientLeft + root.scrollLeft;
    return (
      Math.abs(x - expected) < 1.5 &&
      Math.abs(parseFloat(after.width) - box.width) < 1.5
    );
  });

test("the Motion switch stops the observatory rotation and strata replay while open", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?view=observatory");
  const canvas = page.locator(".obs-canvas");
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute("data-motion", "running");
  await motionSwitch(page).click();
  await expect(canvas).toHaveAttribute("data-motion", "paused");
  await expect(page.locator(".obs-pause")).toBeDisabled();
  const frame = await canvas.getAttribute("data-frame");
  await page.waitForTimeout(300);
  expect(await canvas.getAttribute("data-frame")).toBe(frame);
  await expect(
    page.getByRole("button", { name: "Replay publications", exact: true }),
  ).toBeDisabled();
  await motionSwitch(page).click();
  await expect(canvas).toHaveAttribute("data-motion", "running");
});

test("the Motion switch ends a running galaxy orbit and turns the lab's motion off", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?view=explore");
  const scene = page.getByTestId("galaxy-scene");
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-state", "ready");
  const orbit = page.getByRole("button", {
    name: "Start auto-orbit",
    exact: true,
  });
  await orbit.click();
  await expect(scene).toHaveAttribute("data-auto-orbit", "true");
  await motionSwitch(page).click();
  await expect(scene).toHaveAttribute("data-auto-orbit", "false");
  await expect(scene).toHaveAttribute("data-reduced-motion", "true");
  await expect(orbit).toBeDisabled();

  await page.goto("/?view=frontier");
  await expect(page.getByTestId("frontier-lab")).toHaveAttribute(
    "data-motion",
    "false",
  );
  await expect(
    page.getByRole("checkbox", { name: "Scroll motion", exact: true }),
  ).not.toBeChecked();
});

test("each mode switch moves one indicator to the pressed choice", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const groups: [string, string, string][] = [
    ["/?view=observatory", ".obs-layout-tabs", "Matrix"],
    ["/?view=explore", ".map-panel .segmented-control", "Treemap"],
    ["/?view=releases", ".release-chart-panel .segmented-control", "Matrix"],
  ];
  for (const [url, selector, choice] of groups) {
    await page.goto(url);
    const group = page.locator(selector);
    await group.scrollIntoViewIfNeeded();
    await expect
      .poll(() => indicatorOnPressed(page, selector), { timeout: 10_000 })
      .toBe(true);
    await group.getByRole("button", { name: choice, exact: true }).click();
    await expect(
      group.getByRole("button", { name: choice, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() => indicatorOnPressed(page, selector), { timeout: 10_000 })
      .toBe(true);
    // The pressed button hands its own fill to the indicator.
    expect(
      await group
        .locator('button[aria-pressed="true"]')
        .evaluate((button) => getComputedStyle(button).backgroundColor),
    ).toBe("rgba(0, 0, 0, 0)");
  }
});

test("another record crossfades into the inspector, which opens from its seam", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?view=explore&map=treemap");
  const record = page.locator(".inspector-record");
  await expect(record).toHaveAttribute("data-arrival", "open");
  const first = await page.locator(".inspector-title").textContent();
  await page
    .locator(".benchmark-table tbody tr")
    .nth(2)
    .locator("button.benchmark-name")
    .click();
  await expect(page.locator(".inspector-title")).not.toHaveText(first!);
  await expect(page.locator(".inspector-title")).toHaveCount(1);
  await expect(record).toHaveAttribute("data-arrival", "swap");
  await expect(record).toHaveCSS("animation-name", "inspector-swap");
  await page
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  await expect(record).toHaveCount(0);
  await page
    .locator(".benchmark-table tbody tr")
    .nth(1)
    .locator("button.benchmark-name")
    .click();
  await expect(record).toHaveAttribute("data-arrival", "open");
  await expect(record).toHaveCSS("animation-name", "inspector-disclose");
  await motionSwitch(page).click();
  await page
    .locator(".benchmark-table tbody tr")
    .nth(3)
    .locator("button.benchmark-name")
    .click();
  await expect(record).toHaveAttribute("data-arrival", "swap");
  await expect(record).toHaveCSS("animation-name", "none");
});

test("removing a compared record is final at once while the others glide by record id", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(
        "unibench-comparison",
        JSON.stringify(["B0070", "B0125", "B0007", "B0001"]),
      );
    }
    // Record every column move the page asks for, so the checks do not
    // depend on catching a 340ms animation mid-flight.
    const moves: string[] = [];
    (window as Window & { columnMoves: string[] }).columnMoves = moves;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (this instanceof HTMLElement && this.dataset.column)
        moves.push(`${this.dataset.column}:${JSON.stringify(keyframes)}`);
      return animate.call(this, keyframes, options);
    };
  });
  const moves = () =>
    page.evaluate(
      () => (window as Window & { columnMoves: string[] }).columnMoves,
    );
  await page.goto("/?view=compare");
  const headers = page.locator(".comparison-membership-table thead th");
  await expect(headers).toHaveCount(5);
  await page
    .getByRole("button", {
      name: "Remove Terminal-Bench 4.0 from comparison",
      exact: true,
    })
    .click();
  // The destination is immediate: the column is gone from the table.
  await expect(headers).toHaveCount(4);
  await expect(page.locator(".comparison-membership-table")).not.toContainText(
    "Terminal-Bench 4.0",
  );
  // Keyboard focus lands on the neighbour that took the column's place.
  await expect(
    page.getByRole("button", {
      name: "Remove SWE-bench Pro — Public from comparison",
      exact: true,
    }),
  ).toBeFocused();
  // Columns to the right moved as whole columns; the one on the left stayed.
  const moved = await moves();
  expect(moved.some((move) => move.startsWith("B0007:"))).toBe(true);
  expect(moved.some((move) => move.startsWith("B0001:"))).toBe(true);
  expect(moved.some((move) => move.startsWith("B0070:"))).toBe(false);
  // The removed column's footprint is presentation only and goes away.
  await expect(
    page.locator(".comparison-exit-layer[aria-hidden='true']"),
  ).toHaveCount(1);
  await expect(page.locator(".comparison-column-exit")).toHaveCount(0);

  await motionSwitch(page).click();
  const before = (await moves()).length;
  await page
    .getByRole("button", {
      name: "Remove GDPval-AA v2 from comparison",
      exact: true,
    })
    .click();
  await expect(headers).toHaveCount(3);
  expect((await moves()).length).toBe(before);
  await expect(page.locator(".comparison-column-exit")).toHaveCount(0);
});

test("a report keeps its colour when another report is deselected", async ({
  page,
}) => {
  await page.goto("/?view=releases");
  const legend = () =>
    page
      .locator(".release-chart-legend > span")
      .evaluateAll((items) =>
        Object.fromEntries(
          items.map((item) => [
            item.textContent!.trim(),
            getComputedStyle(item.querySelector("i")!).backgroundColor,
          ]),
        ),
      );
  await expect(page.locator(".release-chart-legend > span")).toHaveCount(3);
  const before = await legend();
  const [first, ...rest] = Object.keys(before);
  await page
    .locator(".release-selector")
    .getByRole("button", { name: first, exact: true })
    .click();
  await expect(page.locator(".release-chart-legend > span")).toHaveCount(2);
  const after = await legend();
  for (const name of rest) expect(after[name]).toBe(before[name]);
});

test("after a resize, a removal glides each column from where it is drawn", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(
        "unibench-comparison",
        JSON.stringify(["B0070", "B0125", "B0007", "B0001"]),
      );
    }
    const moves: [string, string][] = [];
    (window as Window & { columnStarts: [string, string][] }).columnStarts =
      moves;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (
        this instanceof HTMLTableCellElement &&
        this.matches("th[data-column]")
      )
        moves.push([
          this.dataset.column!,
          JSON.stringify((keyframes as Keyframe[])[0]),
        ]);
      return animate.call(this, keyframes, options);
    };
  });
  await page.goto("/?view=compare");
  const headers = page.locator(".comparison-membership-table thead th");
  await expect(headers).toHaveCount(5);
  const lefts = () =>
    page.evaluate(() => {
      const table = document.querySelector(".comparison-membership-table")!;
      const at = table.getBoundingClientRect().left;
      return Object.fromEntries(
        [...table.querySelectorAll<HTMLElement>("thead th[data-column]")].map(
          (th) => [th.dataset.column!, th.getBoundingClientRect().left - at],
        ),
      );
    });
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.waitForTimeout(400);
  const drawn = await lefts();
  await page
    .getByRole("button", {
      name: "Remove Terminal-Bench 4.0 from comparison",
      exact: true,
    })
    .click();
  await expect(headers).toHaveCount(4);
  await page.waitForTimeout(700);
  const laid = await lefts();
  const starts = await page.evaluate(
    () =>
      (window as Window & { columnStarts: [string, string][] }).columnStarts,
  );
  const moved = starts.filter(([id]) => id in laid && id in drawn);
  expect(moved.length).toBeGreaterThan(0);
  for (const [id, frame] of moved) {
    const offset = Number(/translateX\((-?[\d.]+)px\)/.exec(frame)?.[1] ?? NaN);
    // The glide starts where the column was drawn at the new width.
    expect(Math.abs(offset - (drawn[id] - laid[id])), id).toBeLessThan(2);
  }
});
