import { expect, test, type Page } from "@playwright/test";

test.use({
  baseURL: process.env.ATLAS_TEST_BASE_URL || "http://127.0.0.1:4317",
});

async function auditType(page: Page) {
  return page.evaluate(() => {
    const isVisibleText = (element: Element) => {
      if (element.closest(".sr-only, .skip-link")) return false;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        style.visibility !== "hidden" &&
        [...element.childNodes].some(
          (node) =>
            node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        )
      );
    };
    const text = [...document.querySelectorAll("body *")].filter(isVisibleText);
    const smallText = text.flatMap((element) => {
      const size = parseFloat(getComputedStyle(element).fontSize);
      return size < 12
        ? [
            {
              element: `${element.tagName}.${element.getAttribute("class") || ""}`,
              size,
              text: element.textContent?.trim().slice(0, 70),
            },
          ]
        : [];
    });
    const smallControls = [
      ...document.querySelectorAll("button, input, select, textarea"),
    ].flatMap((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1 || element.closest(".sr-only"))
        return [];
      if (element instanceof HTMLButtonElement && !element.textContent?.trim())
        return [];
      const size = parseFloat(getComputedStyle(element).fontSize);
      return size < 14
        ? [
            {
              element: `${element.tagName}.${element.getAttribute("class") || ""}`,
              size,
              text: element.textContent?.trim().slice(0, 70),
            },
          ]
        : [];
    });
    return {
      smallText,
      smallControls,
      body: parseFloat(getComputedStyle(document.body).fontSize),
      heading: parseFloat(
        getComputedStyle(document.querySelector("h1")!).fontSize,
      ),
      viewport: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
    };
  });
}

for (const width of [320, 375, 768, 1440, 1920]) {
  test(`overview typography is readable without page overflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/?view=explore");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("galaxy-scene")).toHaveAttribute(
      "data-count",
      "527",
    );
    const audit = await auditType(page);
    expect(audit.smallText).toEqual([]);
    expect(audit.smallControls).toEqual([]);
    expect(audit.body).toBeGreaterThanOrEqual(14);
    expect(audit.heading).toBeGreaterThanOrEqual(width <= 1100 ? 28 : 36);
    expect(audit.documentWidth).toBeLessThanOrEqual(audit.viewport + 1);
    if (width === 375 || width === 1440)
      await page.screenshot({
        path: `test-results/readability-${width}.png`,
        animations: "disabled",
        fullPage: false,
      });
  });
}

for (const width of [375, 1440]) {
  test(`secondary workspaces preserve font floors and bounded scrolling at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    for (const view of ["ontology", "releases", "sources", "evidence"]) {
      await page.goto(`/?view=${view}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const audit = await auditType(page);
      expect(
        audit.smallText,
        `${view}: body labels must remain at least 12px`,
      ).toEqual([]);
      expect(
        audit.smallControls,
        `${view}: controls must remain at least 14px`,
      ).toEqual([]);
      expect(
        audit.documentWidth,
        `${view}: overflow stays within the chart or table`,
      ).toBeLessThanOrEqual(audit.viewport + 1);
    }
  });
}

test("comparison typography remains readable for multiple selected benchmarks", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "unibench-comparison",
      JSON.stringify(["B0125", "B0007", "B0168"]),
    ),
  );
  await page.goto("/?view=compare");
  await expect(
    page.locator(".comparison-membership-table thead th"),
  ).toHaveCount(4);
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const audit = await auditType(page);
    expect(audit.smallText).toEqual([]);
    expect(audit.smallControls).toEqual([]);
    expect(audit.documentWidth).toBeLessThanOrEqual(audit.viewport + 1);
  }
});

test("SVG labels retain a readable physical size and mobile tables scroll internally", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 1000 });
  await page.goto("/?view=explore&map=network");
  await expect(page.locator(".map-svg .map-label").first()).toBeVisible();
  const labels = await page
    .locator(".map-svg .map-label")
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const matrix = (node as SVGGraphicsElement).getScreenCTM()!;
        return (
          parseFloat(getComputedStyle(node).fontSize) *
          Math.hypot(matrix.a, matrix.b)
        );
      }),
    );
  expect(labels.length).toBeGreaterThan(10);
  expect(Math.min(...labels)).toBeGreaterThanOrEqual(12);
  const scroll = await page.locator(".table-scroll").evaluate((element) => ({
    scroll: element.scrollWidth,
    client: element.clientWidth,
    overflow: getComputedStyle(element).overflowX,
  }));
  expect(scroll.scroll).toBeGreaterThan(scroll.client);
  expect(scroll.overflow).toBe("auto");
  await page.locator(".table-scroll").evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect(
    page.getByRole("button", {
      name: "Inspect details for Humanity's Last Exam — Full",
      exact: true,
    }),
  ).toBeVisible();
});

test("larger typography does not disable reduced-motion preferences or search", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=explore");
  // The dashboard mounts after its bundle loads; shortcuts exist from then.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("/");
  const search = page.getByRole("textbox", {
    name: "Search benchmark catalog",
  });
  await expect(search).toBeFocused();
  await search.fill("B0125");
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(1);
  const motion = await page.locator(".workspace-grid").evaluate((element) => ({
    animation: getComputedStyle(element).animationName,
    transition: getComputedStyle(element).transitionDuration,
  }));
  expect(motion.animation).toBe("none");
  expect(parseFloat(motion.transition)).toBe(0);
});

for (const width of [320, 375, 768, 1440, 1920]) {
  test(`model observatory preserves readable type and bounded 3D layout at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?view=models");
    await expect(page.locator(".model-workspace")).toBeVisible();
    await page
      .locator(".segmented-control")
      .getByRole("button", { name: "3D", exact: true })
      .click();
    const stage = page.getByTestId("score-stage");
    await stage.scrollIntoViewIfNeeded();
    await expect(stage).toBeVisible();
    const supportsWebGL = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2");
      const supported = Boolean(context);
      context?.getExtension("WEBGL_lose_context")?.loseContext();
      return supported;
    });
    if (supportsWebGL) {
      await expect(stage.locator("canvas")).toBeVisible();
      const geometry = await stage.locator("canvas").evaluate((element) => {
        const canvas = element as HTMLCanvasElement;
        return {
          width: canvas.width,
          height: canvas.height,
          context: Boolean(canvas.getContext("webgl2")),
        };
      });
      expect(geometry.context).toBe(true);
      expect(geometry.width).toBeGreaterThan(200);
      expect(geometry.height).toBeGreaterThan(200);
    } else {
      await expect(page.locator(".webgl-fallback")).toBeVisible();
      test.info().annotations.push({
        type: "webgl",
        description: "Browser lacks WebGL2; verified the explicit fallback.",
      });
    }
    const audit = await auditType(page);
    expect(audit.smallText).toEqual([]);
    expect(audit.smallControls).toEqual([]);
    expect(audit.body).toBeGreaterThanOrEqual(14);
    expect(audit.documentWidth).toBeLessThanOrEqual(audit.viewport + 1);
    await expect(page.locator(".stage-key button").first()).toBeVisible();
    if (width === 375 || width === 1440) {
      await page.screenshot({
        path: `test-results/models-stage-${width}.png`,
        animations: "disabled",
        fullPage: false,
      });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `test-results/models-overview-${width}.png`,
        animations: "disabled",
        fullPage: false,
      });
    }
  });
}

for (const width of [375, 1440]) {
  test(`model directory, score ledger and exact bars stay readable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/?view=models");
    await page.getByRole("button", { name: "Bars", exact: true }).click();
    await expect(page.locator(".exact-score-bars")).toBeVisible();
    for (const view of ["bars", "All models", "Every score"]) {
      if (view !== "bars")
        await page
          .locator(".model-workspace-tabs button")
          .filter({ hasText: view })
          .click();
      const audit = await auditType(page);
      expect(audit.smallText, `${view}: metadata floor`).toEqual([]);
      expect(audit.smallControls, `${view}: controls floor`).toEqual([]);
      expect(
        audit.documentWidth,
        `${view}: bounded scrolling`,
      ).toBeLessThanOrEqual(audit.viewport + 1);
    }
    if (width === 375) {
      const scroll = await page
        .locator(".score-ledger-scroll")
        .evaluate((element) => ({
          scroll: element.scrollWidth,
          client: element.clientWidth,
          overflow: getComputedStyle(element).overflowX,
        }));
      expect(scroll.scroll).toBeGreaterThan(scroll.client);
      expect(scroll.overflow).toBe("auto");
    }
  });
}
