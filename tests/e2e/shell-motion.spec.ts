import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Shell and overlay motion (command palette, dialogs, breadcrumb). Motion
// explains a change and never stands in for it: the selected result, the
// closed state and focus are correct at once; the glide only follows them.

const highlight = (page: Page) =>
  page.locator(".palette-results").evaluate((list) => {
    const option = list.querySelector('[aria-selected="true"]')!;
    const top =
      option.getBoundingClientRect().top -
      list.getBoundingClientRect().top +
      list.scrollTop;
    const drawn = new DOMMatrixReadOnly(
      getComputedStyle(list, "::after").transform,
    ).m42;
    return {
      gap: Math.abs(top - drawn),
      state: list.getAttribute("data-indicator"),
    };
  });

test("one highlight follows the palette's selection and stays on its row", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard?view=dashboard");
  const trigger = page
    .locator(".topbar")
    .getByRole("button", { name: "Search everything", exact: true });
  await trigger.click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await expect(palette.locator(".palette-results")).toHaveAttribute(
    "data-indicator",
    /placed|ready/,
  );

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  // The option itself is selected at once; the highlight glides after it.
  await expect(palette.getByRole("option").nth(2)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect.poll(async () => (await highlight(page)).gap).toBeLessThan(1);
  // Only one selection is drawn: the option hands its own fill over.
  await expect(palette.getByRole("option").nth(2)).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );

  // A new query selects its first result; the highlight lands on it.
  await input.pressSequentially("op");
  await expect(palette.getByRole("option").first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect.poll(async () => (await highlight(page)).gap).toBeLessThan(1);

  // Closing hands focus back without waiting for any exit.
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(palette).toBeHidden();
});

test("a new query keeps rows by identity and arrives top-down within a capped stagger", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard?view=dashboard");
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Search everything", exact: true })
    .click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.fill("o");
  await expect(page.locator(".palette-results")).toHaveAttribute(
    "data-indicator",
    "ready",
  );
  // Let the first query's rows settle, so this frame shows only the next one.
  await expect
    .poll(() =>
      page
        .locator(".palette-results")
        .evaluate((list) => list.getAnimations({ subtree: true }).length),
    )
    .toBe(0);

  // Type the next letter and read the list in the frame it changes: rows
  // that stay start exactly where they were on screen, and arriving rows
  // are staggered top-down, capped, and only while they can be seen.
  const frame = await page.evaluate(async () => {
    const list = document.querySelector<HTMLElement>(".palette-results")!;
    const field = document.querySelector<HTMLInputElement>(
      ".palette-search input",
    )!;
    const top = list.getBoundingClientRect().top;
    const onScreen = () =>
      new Map(
        [...list.querySelectorAll<HTMLElement>("[data-row]")].map((row) => [
          row.dataset.row!,
          row.querySelector(".palette-item-body")!.getBoundingClientRect().top -
            top,
        ]),
      );
    const before = onScreen();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(field, "op");
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
    const animations = list.getAnimations({ subtree: true });
    animations.forEach((animation) => {
      animation.pause();
      animation.currentTime = 0;
    });
    const after = onScreen();
    const jumps = [...after].filter(
      ([key, y]) =>
        before.has(key) &&
        y < list.clientHeight &&
        Math.abs(before.get(key)! - y) > 1,
    ).length;
    // In reading order, row by row.
    const delays = [
      ...list.querySelectorAll<HTMLElement>("[data-row]"),
    ].flatMap((row) =>
      row
        .getAnimations()
        .filter((animation) => animation.id === "palette-enter")
        .map((animation) => Number(animation.effect!.getTiming().delay)),
    );
    const belowFold = [
      ...list.querySelectorAll<HTMLElement>("[data-row]"),
    ].filter(
      (row) =>
        row.offsetTop >= list.clientHeight &&
        row
          .getAnimations()
          .some((animation) => animation.id === "palette-enter"),
    ).length;
    animations.forEach((animation) => animation.finish());
    return {
      jumps,
      delays,
      belowFold,
      kept: [...after.keys()].filter((key) => before.has(key)).length,
    };
  });
  expect(frame.kept).toBeGreaterThan(0);
  expect(frame.jumps).toBe(0);
  expect(frame.delays.length).toBeGreaterThan(0);
  expect(frame.delays).toEqual([...frame.delays].sort((a, b) => a - b));
  expect(Math.max(...frame.delays)).toBeLessThanOrEqual(7 * 18);
  expect(frame.belowFold).toBe(0);
  await expect(palette.getByRole("option").first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect.poll(async () => (await highlight(page)).gap).toBeLessThan(1);
});

test("a closing dialog never blocks the page behind it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard?view=dashboard");
  // The page renders just after load; its shortcuts work once it is there.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Help & shortcuts" });
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  // The surface is gone at once (its content may already be swapping) and
  // the fading backdrop lets the next click through. The backdrop keeps its
  // own visibility, so its fade is not hidden along with the surface.
  await expect(help).toBeHidden();
  expect(
    await page
      .locator("dialog.native-dialog")
      .evaluate((node) => getComputedStyle(node, "::backdrop").visibility),
  ).toBe("visible");
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Search everything", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Command palette" }),
  ).toBeVisible();
});

for (const source of ["system", "switch"] as const) {
  test(`with reduced motion (${source}) overlays open, select and close still`, async ({
    page,
  }) => {
    if (source === "system")
      await page.emulateMedia({ reducedMotion: "reduce" });
    else
      await page.addInitScript(() =>
        localStorage.setItem("unibench-motion", "reduced"),
      );
    await page.goto("/dashboard?view=dashboard");
    await page
      .locator(".topbar")
      .getByRole("button", { name: "Search everything", exact: true })
      .click();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toHaveCSS("opacity", "1");
    await page.keyboard.press("ArrowDown");
    await palette.getByRole("combobox").pressSequentially("op");
    expect((await highlight(page)).gap).toBeLessThan(1);
    const running = await page.evaluate(
      () =>
        document
          .querySelector("dialog.palette")!
          .getAnimations({ subtree: true })
          .filter((animation) => animation.playState === "running").length,
    );
    expect(running).toBe(0);
    await page.keyboard.press("Escape");
    // Closed at once: no exit keeps it on screen.
    expect(
      await page
        .locator("dialog.palette")
        .evaluate((node) => getComputedStyle(node).display),
    ).toBe("none");
  });
}

test("the current page label is strong in every shell and travels with page changes", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  const current = page.locator(".brand-crumb-current");
  await expect(current).toHaveText("Overview");
  await expect(current).toHaveCSS("view-transition-name", "crumb-current");
  const strong = await current.evaluate((node) => getComputedStyle(node).color);
  await page.locator('.rail-button[aria-label="Benchmark catalog"]').click();
  await expect(current).toHaveText("Benchmark catalog");
  await expect(current).toHaveCSS("color", strong);
});
