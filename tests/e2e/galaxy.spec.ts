import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { classifyBenchmark } from "../../src/data/classify";
import type { RawBenchmark } from "../../src/lib/catalog";

const catalog = JSON.parse(
  readFileSync(new URL("../../data/raw/atlas.json", import.meta.url), "utf8"),
) as { benchmarks: RawBenchmark[] };
const primaryGroups = new Set(
  catalog.benchmarks.map((record) => classifyBenchmark(record).primaryDomain),
).size;

async function openGalaxy(page: Page, query = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/?view=explore${query}`);
  const scene = page.getByTestId("galaxy-scene");
  await expect(scene).toBeVisible();
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-state", "ready");
  await expect
    .poll(async () => Number(await scene.getAttribute("data-render-count")))
    .toBeGreaterThan(0);
  return { scene, errors };
}

test("default universe renders all 527 real benchmark planets with a nonblank WebGL frame", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { scene, errors } = await openGalaxy(page);
  await expect(
    page.getByRole("button", { name: "Galaxy 3D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(scene).toHaveAttribute("data-count", "527");
  const canvas = scene.locator("canvas");
  const geometry = await canvas.evaluate((element) => {
    const context = (element as HTMLCanvasElement).getContext("webgl2");
    return {
      realContext: Boolean(context),
      width: context?.drawingBufferWidth ?? 0,
      height: context?.drawingBufferHeight ?? 0,
    };
  });
  expect(geometry.realContext).toBe(true);
  expect(geometry.width).toBeGreaterThan(200);
  expect(geometry.height).toBeGreaterThan(200);
  const pixels = await canvas.screenshot();
  const colorCount = await page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const sample = document.createElement("canvas");
    sample.width = 256;
    sample.height = 160;
    const context = sample.getContext("2d")!;
    context.drawImage(image, 0, 0, sample.width, sample.height);
    const rgba = context.getImageData(0, 0, sample.width, sample.height).data;
    const colors = new Set<string>();
    for (let index = 0; index < rgba.length; index += 4)
      colors.add(
        `${rgba[index] >> 4},${rgba[index + 1] >> 4},${rgba[index + 2] >> 4}`,
      );
    return colors.size;
  }, pixels.toString("base64"));
  expect(
    colorCount,
    "The rendered scene must contain visible galaxy geometry, not a blank canvas",
  ).toBeGreaterThan(30);
  await expect(
    page
      .getByLabel("Choose a benchmark planet")
      .locator('option:not([value=""])'),
  ).toHaveCount(527);
  expect(errors).toEqual([]);
});

test("galaxy catalog filtering preserves record parity, empty state and recovery", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page);
  const search = page.getByRole("textbox", {
    name: "Search benchmark catalog",
  });
  await search.fill("B0125");
  await expect(scene).toHaveAttribute("data-count", "1");
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(1);
  await expect(
    page
      .getByLabel("Choose a benchmark planet")
      .locator('option:not([value=""])'),
  ).toHaveCount(1);
  await search.fill("no-such-galaxy-record-987654321");
  await expect(scene).toHaveAttribute("data-count", "0");
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "No matching benchmarks", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await expect(scene).toHaveAttribute("data-count", "527");
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(12);
  await page.getByLabel("Choose a benchmark planet").selectOption("B0125");
  await expect(scene).toHaveAttribute("data-camera", "focus");
  await page.getByLabel("Choose a star system").selectOption("coding");
  await expect(scene).toHaveAttribute("data-camera", "overview");
  await expect(scene).toHaveAttribute("data-selected", "B0125");
  const codingCount = catalog.benchmarks.filter((record) =>
    classifyBenchmark(record).domains.includes("coding"),
  ).length;
  await expect(scene).toHaveAttribute("data-count", String(codingCount));
  await expect(page.getByTestId("galaxy-selected-detail")).toContainText(
    "Agents",
  );
  await expect(page).toHaveURL(/domain=coding/);
  expect(errors).toEqual([]);
});

test("the accessible planet selector opens exact evidence and restores the selected record from its URL", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page);
  const selector = page.getByLabel("Choose a benchmark planet");
  await selector.focus();
  await selector.selectOption("B0125");
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await expect(scene).toHaveAttribute("data-selected", "B0125");
  await expect(page).toHaveURL(/selected=B0125/);
  await page.reload();
  await expect(scene).toHaveAttribute("data-state", "ready");
  await expect(selector).toHaveValue("B0125");
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await page.getByLabel("Search galaxy records").fill("Terminal-Bench 4.0");
  const options = await selector
    .locator('option:not([value=""])')
    .allTextContents();
  expect(options.length).toBeGreaterThan(0);
  expect(options.every((option) => option.includes("Terminal-Bench 4.0"))).toBe(
    true,
  );
  expect(errors).toEqual([]);
});

test("galaxy, constellation and treemap modes preserve selection and survive refresh", async ({
  page,
}) => {
  const { scene } = await openGalaxy(page, "&map=galaxy&selected=B0125");
  await page
    .getByRole("button", { name: "Constellation", exact: true })
    .click();
  await expect(page).toHaveURL(/map=network/);
  await expect(page.locator(".map-node")).toHaveCount(527);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Constellation", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Treemap", exact: true }).click();
  await expect(page).toHaveURL(/map=treemap/);
  await expect(page.locator(".treemap-group")).toHaveCount(primaryGroups);
  await page.getByRole("button", { name: "Galaxy 3D", exact: true }).click();
  await expect(page).toHaveURL(/map=galaxy/);
  await expect(scene).toHaveAttribute("data-state", "ready");
  await expect(scene).toHaveAttribute("data-selected", "B0125");
  await page.reload();
  await expect(scene).toHaveAttribute("data-state", "ready");
});

test("a single search result can be explicitly chosen when it differs from the current planet", async ({
  page,
}) => {
  const { scene } = await openGalaxy(page, "&selected=B0001");
  const previous = await page.locator(".inspector-title").textContent();
  await page.getByLabel("Search galaxy records").fill("B0125");
  const selector = page.getByLabel("Choose a benchmark planet");
  await expect(selector.locator('option:not([value=""])')).toHaveCount(1);
  await expect(selector).toHaveValue("");
  await expect(page.locator(".inspector-title")).toHaveText(previous!);
  await selector.selectOption("B0125");
  await expect(scene).toHaveAttribute("data-selected", "B0125");
  await expect(scene).toHaveAttribute("data-camera", "focus");
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await expect(page).toHaveURL(/selected=B0125/);
});

test("Record details exits galaxy fullscreen and focuses the existing record inspector", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { scene, errors } = await openGalaxy(page, "&selected=B0125");
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await page
      .getByRole("button", { name: "Expand galaxy fullscreen", exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.fullscreenElement?.getAttribute("data-testid"),
        ),
      )
      .toBe("galaxy-scene");
    await expect(scene).toBeVisible();
  }
  await page
    .getByRole("button", { name: "Record details", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
  const inspector = page.getByRole("complementary", {
    name: "Benchmark inspector",
  });
  await expect(inspector).toBeFocused();
  await expect(inspector).toBeInViewport();
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await expect(page).toHaveURL(/selected=B0125/);
  expect(errors).toEqual([]);
});

test("real planet raycasting, orbit dragging, zoom and reset update the rendered camera", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { scene, errors } = await openGalaxy(page, "&selected=B0125");
  const canvas = scene.locator("canvas");
  const beforeFocus = Number(await scene.getAttribute("data-render-count"));
  await page.getByRole("button", { name: /^Focus planet/ }).click();
  await expect(scene).toHaveAttribute("data-camera", "focus");
  await expect
    .poll(async () => Number(await scene.getAttribute("data-render-count")))
    .toBeGreaterThan(beforeFocus);
  await expect
    .poll(async () => Number(await scene.getAttribute("data-selected-x")))
    .toBeGreaterThan(0);
  const bounds = await canvas.boundingBox();
  const point = {
    x: bounds!.x + Number(await scene.getAttribute("data-selected-x")),
    y: bounds!.y + Number(await scene.getAttribute("data-selected-y")),
  };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 75, point.y + 25, { steps: 8 });
  await page.mouse.move(point.x, point.y, { steps: 8 });
  await page.mouse.up();
  await expect(scene).not.toHaveAttribute("data-last-picked", /.+/);
  await expect(scene).toHaveAttribute("data-selected", "B0125");
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(scene).not.toHaveAttribute("data-last-picked", /.+/);
  const target = {
    x: bounds!.x + Number(await scene.getAttribute("data-selected-x")),
    y: bounds!.y + Number(await scene.getAttribute("data-selected-y")),
  };
  await page.mouse.click(target.x, target.y);
  await expect(scene).toHaveAttribute("data-last-picked", "B0125");
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  const beforeOrbit = await scene.getAttribute("data-camera-position");
  await page.mouse.move(bounds!.x + 45, bounds!.y + bounds!.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(
    bounds!.x + 145,
    bounds!.y + bounds!.height * 0.6 - 35,
    { steps: 12 },
  );
  await page.mouse.up();
  await expect(scene).toHaveAttribute("data-camera", "orbit");
  await expect(scene).not.toHaveAttribute("data-camera-position", beforeOrbit!);
  await expect(scene).toHaveAttribute("data-selected", "B0125");
  const beforeReset = Number(await scene.getAttribute("data-render-count"));
  await page
    .getByRole("button", { name: "Overview: reset galaxy view", exact: true })
    .click();
  await expect(scene).toHaveAttribute("data-camera", "overview");
  await expect
    .poll(async () => Number(await scene.getAttribute("data-render-count")))
    .toBeGreaterThan(beforeReset);
  const overview = await scene.getAttribute("data-camera-position");
  await page
    .getByRole("button", { name: "Zoom into galaxy", exact: true })
    .click();
  await expect(scene).not.toHaveAttribute("data-camera-position", overview!);
  await page
    .getByRole("button", { name: "Overview: reset galaxy view", exact: true })
    .click();
  await expect(scene).toHaveAttribute("data-camera-position", overview!);
  expect(errors).toEqual([]);
});

test("reduced motion stops automatic rendering while manual camera controls remain usable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { scene } = await openGalaxy(page);
  const auto = page.getByRole("button", {
    name: "Start auto-orbit",
    exact: true,
  });
  await expect(auto).toBeDisabled();
  const stable = await scene.getAttribute("data-camera-position");
  const first = Number(await scene.getAttribute("data-render-count"));
  await page.waitForTimeout(400);
  expect(
    Number(await scene.getAttribute("data-render-count")) - first,
  ).toBeLessThanOrEqual(1);
  await expect(scene).toHaveAttribute("data-camera-position", stable!);
  await page
    .getByRole("button", { name: "Zoom into galaxy", exact: true })
    .click();
  await expect(scene).not.toHaveAttribute("data-camera-position", stable!);
  const keyboardCamera = page.getByRole("group", {
    name: "Galaxy camera controls",
    exact: true,
  });
  await keyboardCamera.focus();
  await page.keyboard.press("Home");
  await expect(scene).toHaveAttribute("data-camera-position", stable!);
  await page.keyboard.press("ArrowRight");
  await expect(scene).not.toHaveAttribute("data-camera-position", stable!);
  await expect(keyboardCamera).toBeFocused();
});

test("requested auto-orbit moves the real camera and suspends rendering when the galaxy is offscreen", async ({
  page,
}) => {
  const { scene } = await openGalaxy(page);
  const before = await scene.getAttribute("data-camera-position");
  await page
    .getByRole("button", { name: "Start auto-orbit", exact: true })
    .click();
  await expect(scene).toHaveAttribute("data-auto-orbit", "true");
  await expect(scene).not.toHaveAttribute("data-camera-position", before!);
  await page.locator(".benchmark-table").scrollIntoViewIfNeeded();
  await expect(scene.locator("canvas")).not.toBeInViewport();
  await page.waitForTimeout(150);
  const paused = Number(await scene.getAttribute("data-render-count"));
  await page.waitForTimeout(350);
  expect(
    Number(await scene.getAttribute("data-render-count")) - paused,
  ).toBeLessThanOrEqual(1);
  await scene.locator("canvas").scrollIntoViewIfNeeded();
  await expect
    .poll(async () => Number(await scene.getAttribute("data-render-count")))
    .toBeGreaterThan(paused);
  await page
    .getByRole("button", { name: "Pause auto-orbit", exact: true })
    .click();
  await expect(scene).toHaveAttribute("data-auto-orbit", "false");
});

test("unresolved-domain filtering retains all five records without fabricating a capability", async ({
  page,
}) => {
  const { scene } = await openGalaxy(page, "&domain=unresolved");
  await expect(scene).toHaveAttribute("data-count", "5");
  const actual = await page
    .getByLabel("Choose a benchmark planet")
    .locator('option:not([value=""])')
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value).sort(),
    );
  expect(actual).toEqual(["B0068", "B0511", "B0517", "B0520", "B0525"]);
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(5);
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`galaxy controls and canvas stay readable and within the viewport at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { scene, errors } = await openGalaxy(page);
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }));
    expect(sizes.document).toBeLessThanOrEqual(sizes.viewport + 1);
    expect(sizes.body).toBeLessThanOrEqual(sizes.viewport + 1);
    const canvas = await scene.locator("canvas").boundingBox();
    expect(canvas!.width).toBeGreaterThan(150);
    expect(canvas!.height).toBeGreaterThan(250);
    expect(canvas!.x).toBeGreaterThanOrEqual(0);
    expect(canvas!.x + canvas!.width).toBeLessThanOrEqual(width + 1);
    await expect(scene).toHaveAttribute("data-camera", "overview");
    await expect(scene).toHaveAttribute("data-planets-in-view", "527");
    const bounds = JSON.parse(
      (await scene.getAttribute("data-planet-bounds"))!,
    ) as {
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
    };
    expect(Object.values(bounds).every(Number.isFinite)).toBe(true);
    expect(bounds.minX).toBeGreaterThanOrEqual(0);
    expect(bounds.minY).toBeGreaterThanOrEqual(0);
    expect(bounds.maxX).toBeLessThanOrEqual(canvas!.width);
    expect(bounds.maxY).toBeLessThanOrEqual(canvas!.height);
    await expect(page.getByLabel("Choose a benchmark planet")).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: "Overview: reset galaxy view",
        exact: true,
      }),
    ).toBeVisible();
    if (width === 375 || width === 1440)
      await page.screenshot({
        path: `test-results/galaxy-${width}.png`,
        animations: "disabled",
        fullPage: false,
      });
    expect(errors).toEqual([]);
  });
}

test("unsupported WebGL keeps the exact records and selection accessible", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      ...args: Parameters<typeof original>
    ) {
      if (String(args[0]).includes("webgl")) return null;
      return Reflect.apply(original, this, args);
    } as typeof original;
  });
  await page.goto("/?view=explore&map=galaxy");
  const scene = page.getByTestId("galaxy-scene");
  await expect(scene).toHaveAttribute("data-state", "fallback");
  await expect(scene.locator("canvas")).toHaveCount(0);
  await expect(scene).toHaveAttribute("data-count", "527");
  await page.getByLabel("Choose a benchmark planet").selectOption("B0125");
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await expect(page).toHaveURL(/selected=B0125/);
  await page.screenshot({
    path: "test-results/galaxy-fallback.png",
    animations: "disabled",
    fullPage: false,
  });
});

test("a lost WebGL context exposes a fallback and restores the real scene without losing selection", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page);
  const canvas = scene.locator("canvas");
  const before = Number(await scene.getAttribute("data-render-count"));
  const canLoseContext = await canvas.evaluate((element) => {
    const extension = (element as HTMLCanvasElement)
      .getContext("webgl2")!
      .getExtension("WEBGL_lose_context");
    (
      window as unknown as { galaxyTestContext: WEBGL_lose_context | null }
    ).galaxyTestContext = extension;
    extension?.loseContext();
    return Boolean(extension);
  });
  expect(canLoseContext).toBe(true);
  await expect(scene).toHaveAttribute("data-state", "fallback");
  await page.getByLabel("Choose a benchmark planet").selectOption("B0125");
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await page.evaluate(() => {
    (
      window as unknown as { galaxyTestContext: WEBGL_lose_context }
    ).galaxyTestContext.restoreContext();
  });
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-state", "ready");
  await expect
    .poll(async () => Number(await scene.getAttribute("data-render-count")))
    .toBeGreaterThan(before);
  await expect(scene).toHaveAttribute("data-selected", "B0125");
  await expect(canvas).toBeVisible();
  expect(errors).toEqual([]);
});
