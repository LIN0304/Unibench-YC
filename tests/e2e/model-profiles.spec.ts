import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { fixtureHeld } from "../score-fixture";

const datasets = readdirSync("data/scores")
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(`data/scores/${name}`, "utf8")));
// What the page draws: every cell of the models the public can use.
for (const dataset of datasets)
  dataset.observations = dataset.observations.filter(
    (row: { modelId: string }) => !fixtureHeld.has(row.modelId),
  );
const source = "openai-gpt-6-astra-2026-09-03";
const observations = datasets
  .flatMap((dataset) => dataset.observations)
  .filter((row) => row.sourceId === source);
const metrics = new Map(
  datasets
    .flatMap((dataset) => dataset.benchmarks)
    .map((metric) => [metric.id, metric]),
);
const models = new Map(
  datasets
    .flatMap((dataset) => dataset.models)
    .map((model) => [model.id, model]),
);

async function renderedProfileContrast(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d")!;
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const blend = (color: number[], background: number[], opacity = 1) => {
      const alpha = (color[3] / 255) * opacity;
      return [
        ...background
          .slice(0, 3)
          .map((v, i) => color[i] * alpha + v * (1 - alpha)),
        255,
      ];
    };
    const background = (node: Element) => {
      const ancestors: Element[] = [];
      for (
        let current = node.parentElement;
        current;
        current = current.parentElement
      )
        ancestors.unshift(current);
      return ancestors.reduce(
        (result, ancestor) =>
          blend(rgba(getComputedStyle(ancestor).backgroundColor), result),
        [255, 255, 255, 255],
      );
    };
    const luminance = (color: number[]) =>
      color
        .slice(0, 3)
        .map((value) => value / 255)
        .map((value) =>
          value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
        )
        .reduce(
          (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
          0,
        );
    const contrast = (a: number[], b: number[]) => {
      const light = luminance(a),
        dark = luminance(b);
      return (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
    };
    const measure = (node: Element, color: string, back = background(node)) => {
      let opacity = 1;
      for (
        let current: Element | null = node;
        current;
        current = current.parentElement
      )
        opacity *= Number(getComputedStyle(current).opacity);
      return contrast(blend(rgba(color), back, opacity), back);
    };
    const marks = [
      ...document.querySelectorAll(".profile-thread, .profile-point"),
    ]
      .filter((node) => node.tagName !== "path" || node.getAttribute("d"))
      .map((node) => {
        const style = getComputedStyle(node);
        const back = background(node);
        const axis = document.querySelector(".profile-focus-axis")!;
        const axisStyle = getComputedStyle(axis);
        const axisBack = blend(
          rgba(axisStyle.fill),
          back,
          Number(axisStyle.opacity),
        );
        return {
          selected: node.parentElement!.classList.contains("focused"),
          kind: node.tagName,
          color: style.stroke,
          stroke: Math.min(
            measure(node, style.stroke, back),
            measure(node, style.stroke, axisBack),
          ),
          fill: node.matches(".focused .profile-point")
            ? Math.min(
                measure(node, style.fill, back),
                measure(node, style.fill, axisBack),
              )
            : null,
        };
      });
    const matrix = [...document.querySelectorAll(".source-map-cell > i")].map(
      (node) => {
        // Each is a honeycomb cell cut from one colour, whole or as its outline.
        const color = getComputedStyle(node).backgroundColor;
        return {
          kind: node.parentElement!.className,
          contrast: measure(node, color),
        };
      },
    );
    return { marks, matrix };
  });
}

// The light half of this test went with the light theme (cosmic redesign,
// U0); the dark half stays, now over every provider's ink, because the
// cosmic palette retuned Mistral, Xiaomi and Tencent.
test("provider strokes, markers, and matrix glyphs retain contrast on the dark ground for every provider", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/?view=models&scoreSource=${source}`);
  await page.getByRole("button", { name: "Profiles", exact: true }).click();
  await page.mouse.move(0, 0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const dark = await renderedProfileContrast(page);
  const darkSelected = dark.marks.filter((mark) => mark.selected);
  expect(darkSelected.length).toBeGreaterThan(1);
  expect(
    Math.min(...darkSelected.map((mark) => mark.stroke)),
  ).toBeGreaterThanOrEqual(3);
  const representatives = new Map<string, (typeof observations)[number]>();
  for (const row of datasets.flatMap((dataset) => dataset.observations)) {
    const provider = models.get(row.modelId).provider;
    if (row.value !== null && !representatives.has(provider))
      representatives.set(provider, row);
  }
  expect(representatives.size).toBeGreaterThan(10);
  for (const [provider, row] of representatives) {
    await page
      .getByLabel("Score source report", { exact: true })
      .selectOption(row.sourceId);
    await page
      .getByLabel("Score evaluation", { exact: true })
      .selectOption(row.benchmarkId);
    await page
      .getByLabel("Profile model", { exact: true })
      .selectOption(row.modelId);
    await expect(
      page.locator(".profile-model.focused").getByRole("button", {
        name: `${models.get(row.modelId).name}, ${metrics.get(row.benchmarkId).name}: ${row.displayValue}; inspect evidence`,
        exact: true,
      }),
    ).toBeAttached();
    const result = await renderedProfileContrast(page);
    expect(
      result.marks.some((mark) => mark.selected && mark.kind === "circle"),
      provider,
    ).toBe(true);
    // On the dark ground the unselected threads are context, dimmed as they
    // were before the redesign (also under 3:1 at 71f1918); the selected
    // provider's thread, markers and fills carry the reading.
    expect(
      result.marks.filter(
        (mark) =>
          mark.selected &&
          (mark.stroke < 3 || (mark.fill !== null && mark.fill < 3)),
      ),
      `${provider}: selected SVG marks against the dark ground and the highlighted axis`,
    ).toEqual([]);
    // The absent-combination dot stays a quiet placeholder on the dark
    // ground (2.2:1 at 71f1918 too); reported cells must read at 3:1.
    expect(
      result.matrix.filter(
        (mark) => !mark.kind.includes("absent") && mark.contrast < 3,
      ),
      `${provider}: numeric outlines and nonnumeric glyphs`,
    ).toEqual([]);
  }
  await page
    .getByLabel("Score source report", { exact: true })
    .selectOption(source);
  const restored = await renderedProfileContrast(page);
  expect(new Set(restored.marks.map((mark) => mark.color))).toEqual(
    new Set(dark.marks.map((mark) => mark.color)),
  );
});

test("the full report matrix preserves every original observation and separates absent combinations", async ({
  page,
}) => {
  const allRows = datasets.flatMap((dataset) => dataset.observations);
  const sources = [...new Set(allRows.map((row) => row.sourceId))];
  await page.goto(`/?view=models&scoreSource=${source}`);
  await page.getByRole("button", { name: "Profiles", exact: true }).click();
  for (const sourceId of sources) {
    await page
      .getByLabel("Score source report", { exact: true })
      .selectOption(sourceId);
    const expectedRows = allRows.filter((row) => row.sourceId === sourceId);
    const cells = page.locator(".source-map-cell[data-observation-id]");
    await expect(cells).toHaveCount(expectedRows.length);
    const actual = await cells.evaluateAll((nodes) =>
      nodes.map((node) => ({
        id: node.getAttribute("data-observation-id"),
        label: node.getAttribute("aria-label"),
        numeric: node.getAttribute("data-numeric"),
      })),
    );
    expect(new Set(actual.map((row) => row.id)).size).toBe(expectedRows.length);
    for (const row of expectedRows)
      expect(actual).toContainEqual({
        id: row.id,
        label: `${models.get(row.modelId).name}, ${metrics.get(row.benchmarkId).name}: ${row.displayValue}; focus evaluation`,
        numeric: String(row.value !== null),
      });
    const combinations =
      new Set(expectedRows.map((row) => row.modelId)).size *
      new Set(expectedRows.map((row) => row.benchmarkId)).size;
    await expect(page.locator(".source-map-cell.absent")).toHaveCount(
      combinations - expectedRows.length,
    );
  }
});

test("matrix keyboard focus links model, evaluation window, original label, and dossier", async ({
  page,
}) => {
  await page.goto(`/?view=models&scoreSource=${source}`);
  await page.getByRole("button", { name: "Profiles", exact: true }).click();
  const initial = page.locator('.source-map-cell[tabindex="0"]');
  await expect(initial).toHaveCount(1);
  await initial.focus();
  const focusAxis = page.locator(".profile-focus-axis");
  const firstTransform = await focusAxis.getAttribute("style");
  await page.keyboard.press("ArrowRight");
  await expect(focusAxis).not.toHaveAttribute("style", firstTransform!);
  await page.keyboard.press("End");
  const end = page.locator(".source-map-cell:focus");
  const endId = await end.getAttribute("data-observation-id");
  const row = observations.find((observation) => observation.id === endId)!;
  await expect(
    page.getByLabel("Score evaluation", { exact: true }),
  ).toHaveValue(row.benchmarkId);
  await expect(page.getByLabel("Profile model", { exact: true })).toHaveValue(
    row.modelId,
  );
  await expect(page.getByTestId("profile-readout")).toContainText(
    row.displayValue,
  );
  await expect(page.locator(".model-focus-current")).toContainText(
    metrics.get(row.benchmarkId).name,
  );
  await expect(page.locator(".profile-matrix thead")).toContainText(
    metrics.get(row.benchmarkId).name,
  );
  await page.keyboard.press("ArrowDown");
  const nextModel = await page
    .locator(".source-map-cell:focus")
    .getAttribute("data-model-id");
  expect(nextModel).not.toBe(row.modelId);
  await expect(page.getByLabel("Profile model", { exact: true })).toHaveValue(
    nextModel!,
  );
  await page.keyboard.press("Home");
  await expect(
    page.getByRole("button", {
      name: "Previous profile evaluations",
      exact: true,
    }),
  ).toBeDisabled();
  const noNumber = observations.find(
    (observation) => observation.value === null,
  )!;
  await page
    .locator(`.source-map-cell[data-observation-id="${noNumber.id}"]`)
    .focus();
  await expect(
    page.getByTestId("profile-readout").locator("strong"),
  ).toHaveText(noNumber.displayValue);
  await expect(page.locator('.source-map-cell[tabindex="0"]')).toHaveCount(1);
  await page
    .getByRole("button", {
      name: `Inspect focused source value: ${noNumber.displayValue}`,
      exact: true,
    })
    .click();
  await expect(
    page
      .locator(".score-evidence-facts > div")
      .filter({ has: page.getByText("Original source cell", { exact: true }) })
      .locator("dd"),
  ).toHaveText(noNumber.displayValue);
});

for (const width of [320, 375])
  test(`Profiles shows real data in the first mobile viewport at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/?view=models&scoreSource=${source}`);
    await page.getByRole("button", { name: "Profiles", exact: true }).click();
    const first = page.locator(".source-map-cell[data-observation-id]").first();
    await expect(first).toBeVisible();
    // Counted from the panel's own heading: the page above it has grown, and
    // where the browser stops scrolling for the button is chance.
    const heading = page.getByRole("heading", { name: "Source profiles" });
    const [top, bottom] = [
      await heading.evaluate((el) => el.getBoundingClientRect().top + scrollY),
      await first.evaluate((el) => el.getBoundingClientRect().bottom + scrollY),
    ];
    const bar = 62;
    expect(bottom - top).toBeGreaterThan(0);
    expect(bottom - top).toBeLessThan(800 - bar);
    expect(
      await first
        .locator("i")
        .evaluate((node) => getComputedStyle(node).transitionDuration),
    ).toBe("0s");
    await expect(page.locator(".profile-focus-axis")).toHaveCSS(
      "transition-duration",
      "0s",
    );
    await expect(
      page.locator(".source-map-cell[data-observation-id]"),
    ).toHaveCount(observations.length);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.locator(".profile-scroll").scrollIntoViewIfNeeded();
    const rail = page.locator(".profile-focus-rail");
    await expect(rail).toBeVisible();
    const railBounds = await rail.boundingBox();
    expect(railBounds!.y).toBeGreaterThanOrEqual(0);
    expect(railBounds!.y + railBounds!.height).toBeLessThan(900);
    await page.evaluate(() => scrollBy(0, 300));
    await expect.poll(async () => (await rail.boundingBox())!.y).toBe(0);
    await expect(
      page.getByLabel("Profile model", { exact: true }),
    ).toBeVisible();
    const evaluation = page.getByLabel("Score evaluation", { exact: true });
    const sixth = await evaluation
      .locator("option")
      .nth(5)
      .getAttribute("value");
    const scrollBefore = await page.evaluate(() => scrollY);
    await evaluation.selectOption(sixth!);
    await expect
      .poll(() =>
        page.locator(".profile-scroll").evaluate((node) => node.scrollLeft),
      )
      .toBeGreaterThan(200);
    const axis = await page.locator(".profile-focus-axis").boundingBox();
    expect(axis!.x).toBeGreaterThan(0);
    expect(axis!.x + axis!.width).toBeLessThan(width);
    const exactColumn = await page
      .locator(".profile-matrix th.focused")
      .boundingBox();
    const rowHeader = await page
      .locator(".profile-matrix th")
      .first()
      .boundingBox();
    expect(exactColumn!.x).toBeGreaterThanOrEqual(
      rowHeader!.x + rowHeader!.width - 1,
    );
    expect(exactColumn!.x + exactColumn!.width).toBeLessThan(width);
    const last = await evaluation
      .locator("option")
      .last()
      .getAttribute("value");
    await evaluation.selectOption(last!);
    await expect
      .poll(() =>
        page.locator(".source-map-scroll").evaluate((node) => node.scrollLeft),
      )
      .toBeGreaterThan(500);
    expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
  });

test("profiles expose every source cell across evaluation pages and retain exact evidence", async ({
  page,
}) => {
  await page.goto(`/?view=models&scoreSource=${source}`);
  await page.getByRole("button", { name: "Profiles", exact: true }).click();
  await expect(page.getByTestId("source-profiles")).toBeVisible();
  await expect(page.locator(".profile-caption")).toContainText(
    "ties share a position",
  );
  const seen: string[] = [];
  for (let index = 0; index < 20; index++) {
    seen.push(
      ...(await page
        .locator(".profile-matrix td button")
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("aria-label")!),
        )),
    );
    const next = page.getByRole("button", {
      name: "Next profile evaluations",
      exact: true,
    });
    if (await next.isDisabled()) break;
    await next.click();
  }
  expect(seen).toHaveLength(observations.length);
  for (const row of observations)
    expect(seen).toContain(
      `${models.get(row.modelId).name}, ${metrics.get(row.benchmarkId).name}: ${row.displayValue}; inspect source`,
    );
  await page
    .getByRole("button", { name: "Previous profile evaluations", exact: true })
    .click();
  const cell = page.locator(".profile-matrix td button").first();
  const value = await cell.textContent();
  await cell.click();
  await expect(
    page.getByRole("region", { name: "Selected score evidence" }),
  ).toBeVisible();
  await expect(
    page
      .locator(".score-evidence-facts > div")
      .filter({ has: page.getByText("Original source cell", { exact: true }) })
      .locator("dd"),
  ).toHaveText(value!);
});

for (const reportedLabel of ["Not numerically labeled", "N/A (max 256K)"]) {
  test(`profiles retain the original nonnumeric source cell: ${reportedLabel}`, async ({
    page,
  }) => {
    const row = datasets
      .flatMap((dataset) => dataset.observations)
      .find(
        (observation) =>
          observation.value === null &&
          observation.displayValue === reportedLabel,
      )!;
    expect(row).toBeTruthy();
    await page.goto(
      `/?view=models&scoreSource=${encodeURIComponent(row.sourceId)}&scoreMetric=${encodeURIComponent(row.benchmarkId)}`,
    );
    await page.getByRole("button", { name: "Profiles", exact: true }).click();
    const cell = page.locator(".profile-matrix").getByRole("button", {
      name: `${models.get(row.modelId).name}, ${metrics.get(row.benchmarkId).name}: ${reportedLabel}; inspect source`,
      exact: true,
    });
    await expect(cell).toHaveText(reportedLabel);
    await expect(cell).toHaveClass("missing");
    await cell.click();
    await expect(
      page
        .locator(".score-evidence-facts > div")
        .filter({
          has: page.getByText("Original source cell", { exact: true }),
        })
        .locator("dd"),
    ).toHaveText(reportedLabel);
  });
}

for (const width of [320, 768, 1440])
  test(`source profiles preserve bounded scrolling and reduced motion at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?view=models");
    await page.getByRole("button", { name: "Profiles", exact: true }).click();
    await expect(page.locator(".profile-thread").first()).toBeAttached();
    expect(
      await page
        .locator(".profile-thread")
        .first()
        .evaluate((node) => getComputedStyle(node).animationName),
    ).toBe("none");
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth + 1,
      ),
    ).toBe(true);
    await expect(page.locator(".profile-matrix td button").first()).toHaveCSS(
      "font-size",
      "14px",
    );
  });

test("company filters link acquired marks to exact provider selections", async ({
  page,
}) => {
  await page.goto("/?view=models");
  await page
    .getByRole("button", { name: "Filter provider OpenAI", exact: true })
    .click();
  await expect(page.getByLabel("Filter models by provider")).toHaveValue(
    "OpenAI",
  );
  await expect(
    page
      .locator(".model-directory-card")
      .first()
      .getByRole("img", { name: "OpenAI brand mark", exact: true }),
  ).toBeVisible();
  const labels = await page.locator(".model-card-provider").allTextContents();
  expect(labels.every((label) => label.trim() === "OpenAI")).toBe(true);
  await expect(page.locator(".model-release-facts")).toContainText(
    "3 Sep 2026",
  );
  await page
    .getByRole("button", { name: "Filter provider OpenAI", exact: true })
    .click();
  await expect(page.getByLabel("Filter models by provider")).toHaveValue("");
});

test("automatic score orbit changes the camera while retaining exact source values", async ({
  page,
}) => {
  await page.goto("/?view=models");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const orbit = page.getByRole("button", {
    name: "Start automatic score orbit",
    exact: true,
  });
  await expect(orbit).toBeVisible();
  const label = page.locator(".projected-score-label").first();
  await expect(label).toBeVisible();
  const left = await label.evaluate((element) =>
    parseFloat((element as HTMLElement).style.left),
  );
  const values = await page.locator(".stage-key strong").allTextContents();
  await orbit.click();
  await expect
    .poll(async () =>
      Math.abs(
        (await label.evaluate((element) =>
          parseFloat((element as HTMLElement).style.left),
        )) - left,
      ),
    )
    .toBeGreaterThan(3);
  await page
    .getByRole("button", { name: "Pause automatic score orbit", exact: true })
    .click();
  await expect(page.locator(".stage-key strong")).toHaveText(values);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(
    page.getByRole("button", {
      name: "Start automatic score orbit",
      exact: true,
    }),
  ).toBeDisabled();
});
