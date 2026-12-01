import { expect, test, type Page } from "@playwright/test";

async function callbackCount(page: Page) {
  return page.evaluate(
    () => (window as Window & { scoreRafCallbacks: number }).scoreRafCallbacks,
  );
}

async function expectIdle(page: Page) {
  // Idle means frame callbacks stop: a 220ms window with none at all. The
  // count is page-wide, and the shell's scroll engine eases for a few
  // frames when motion is allowed again, so the page is given up to 3s to
  // reach that window; a stage that keeps requesting frames never does.
  await expect
    .poll(
      async () => {
        const before = await callbackCount(page);
        await page.waitForTimeout(220);
        return (await callbackCount(page)) - before;
      },
      { timeout: 3_000, intervals: [120] },
    )
    .toBe(0);
}

test("the score stage stops frame callbacks when idle, hidden, offscreen and reduced, then wakes for interaction", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const audit = window as Window & { scoreRafCallbacks: number };
    audit.scoreRafCallbacks = 0;
    const requestFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      requestFrame((time) => {
        audit.scoreRafCallbacks++;
        callback(time);
      });
  });
  await page.goto("/?view=models");
  await page
    .locator(".segmented-control")
    .getByRole("button", { name: "3D", exact: true })
    .click();
  const stage = page.getByTestId("score-stage");
  await expect(stage.locator("canvas")).toBeVisible();
  await stage.scrollIntoViewIfNeeded();
  const labels = stage.locator(".projected-score-label");
  await expect(labels).toHaveCount(6);
  await expectIdle(page);

  // Selection must invalidate the resting scene even when motion is reduced.
  const next = page.locator(".stage-key > button:not(.selected)").first();
  const nextName = await next.locator("span").innerText();
  await next.click();
  await expect(page.locator(".stage-selected-score")).toContainText(
    nextName.replace(/^\d+\s*/, ""),
  );
  await expect(stage.locator(".projected-score-label.selected")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Score source evidence" }),
  ).not.toBeVisible();
  await expectIdle(page);

  const settledLabel = await labels
    .first()
    .evaluate((label) => label.style.top);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expectIdle(page);
  expect(await labels.first().evaluate((label) => label.style.top)).toBe(
    settledLabel,
  );
  await page
    .getByRole("button", { name: "Start automatic score orbit" })
    .click();
  const beforeOrbit = await callbackCount(page);
  await expect.poll(() => callbackCount(page)).toBeGreaterThan(beforeOrbit + 2);

  // Move only this chart offscreen; the page itself stays foreground and active.
  await stage.evaluate((element) => {
    element.style.transform = "translateX(-200vw)";
  });
  await expectIdle(page);
  const offscreen = await callbackCount(page);
  await stage.evaluate((element) => {
    element.style.transform = "";
  });
  await expect.poll(() => callbackCount(page)).toBeGreaterThan(offscreen + 2);

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expectIdle(page);
  const hidden = await callbackCount(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => callbackCount(page)).toBeGreaterThan(hidden + 2);

  await page
    .getByRole("button", { name: "Pause automatic score orbit" })
    .click();
  // Camera damping has a finite settle period after an explicit pause.
  await page.waitForTimeout(1300);
  await expectIdle(page);
  await page
    .getByRole("button", { name: "Start automatic score orbit" })
    .click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(
    page.getByRole("button", { name: "Start automatic score orbit" }),
  ).toBeDisabled();
  await expectIdle(page);

  // A context restored while the scene rests still needs one fresh paint.
  await stage.locator("canvas").evaluate((canvas) => {
    const audit = window as Window & { scoreLostContext: WEBGL_lose_context };
    const extension = canvas
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context");
    if (!extension) throw new Error("Context loss extension unavailable");
    audit.scoreLostContext = extension;
    return new Promise<void>((resolve) => {
      canvas.addEventListener("webglcontextlost", () => resolve(), {
        once: true,
      });
      extension.loseContext();
    });
  });
  await expectIdle(page);
  const lost = await callbackCount(page);
  await stage.locator("canvas").evaluate(
    (canvas) =>
      new Promise<void>((resolve) => {
        canvas.addEventListener("webglcontextrestored", () => resolve(), {
          once: true,
        });
        (
          window as Window & { scoreLostContext: WEBGL_lose_context }
        ).scoreLostContext.restoreContext();
      }),
  );
  await expect.poll(() => callbackCount(page)).toBeGreaterThan(lost);
  await expectIdle(page);
  await expect(stage.locator(".projected-score-label.selected")).toHaveCount(1);

  await page
    .locator(".segmented-control")
    .getByRole("button", { name: "Bars", exact: true })
    .click();
  await expect(stage).toHaveCount(0);
  await expectIdle(page);
});
