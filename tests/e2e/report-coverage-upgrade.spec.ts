import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  amberScan,
  contrastOf,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// Report coverage: each report's state from its own record, a count head
// fixed per scope, the scope named by a numeral on the chart's top rule,
// series inks that hold their floors, four reserved slot lanes per row so
// nothing moves when a report is chosen, and the selector as a dated ruler
// of reports whose options keep their exact names.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const QWEN = "Qwen3.8-Max-0902";
const VISION = "DeepSeek V4 Flash Vision Exp";
const VIEW = ".release-view";
const PANEL = ".release-chart-panel";

async function open(
  page: Page,
  query = "",
  { width = 1440, height = 1000, still = true } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  if (still) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/?view=releases${query}`);
  await expect(
    page.getByRole("heading", {
      name: "Report coverage by capability",
      level: 2,
    }),
  ).toBeVisible();
  return errors;
}

const option = (page: Page, name: string) =>
  page.locator(".release-selector").getByRole("button", { name, exact: true });

/** Switches the theme the way the dashboard does: on <html>. */
const setTheme = (page: Page, theme: "dark" | "light") =>
  page.evaluate((theme) => {
    if (theme === "light") document.documentElement.dataset.theme = "light";
    else document.documentElement.dataset.theme = "dark";
  }, theme);

/** Asks the page's own releaseCoverage module (served by Vite). */
const lib = <T>(page: Page, body: string) =>
  page.evaluate(
    `Promise.all([import("/src/lib/releaseCoverage.ts"), import("/src/lib/catalog.ts")]).then(([lib, catalog]) => (${body}))`,
  ) as Promise<T>;

test("a report with no table and a report outside the crosswalk each say so in their own words and never read zero", async ({
  page,
}) => {
  const errors = await open(page);
  const firstRow = () =>
    page
      .locator(".release-bar-row")
      .first()
      .evaluate((row) => row.getBoundingClientRect().top + window.scrollY);
  const rowTop = await firstRow();
  // Claude Fable out; the two reports without crosswalk rows in.
  await option(page, "Claude Fable 5.1 / Mythos 5.1").click();
  await option(page, QWEN).click();
  await option(page, VISION).click();
  await expect(
    page.locator('.release-option[aria-pressed="true"]'),
  ).toHaveCount(4);
  // Their words are stated under the rows, so choosing them moved no row.
  expect(Math.abs((await firstRow()) - rowTop)).toBeLessThanOrEqual(0.5);

  // Bars: one line each, in the report's own words, and no bar at all.
  const lines = page.locator(".release-uncounted");
  await expect(lines).toHaveCount(2);
  const qwenLine = lines.filter({ hasText: QWEN });
  const visionLine = lines.filter({ hasText: VISION });
  const limitations = await lib<Record<string, string>>(
    page,
    `Object.fromEntries(catalog.atlas.releases.map((r) => [r.name, r.limitations]))`,
  );
  await expect(qwenLine).toContainText(
    `${QWEN}: No benchmark table on the retrieved page.`,
  );
  await expect(qwenLine).toContainText(limitations[QWEN]);
  await expect(visionLine).toContainText(
    `${VISION}: Not in the 6 Sep 2026 catalog crosswalk · 33 cells in Model scores.`,
  );
  await expect(visionLine).toContainText(limitations[VISION]);
  const lastRowBottom = await page
    .locator(".release-bar-row")
    .last()
    .evaluate((row) => row.getBoundingClientRect().bottom);
  for (const top of await lines.evaluateAll((lines) =>
    lines.map((line) => line.getBoundingClientRect().top),
  ))
    expect(top).toBeGreaterThan(lastRowBottom);
  for (const name of [QWEN, VISION])
    await expect(
      page.getByRole("button", {
        name: new RegExp(`^${name.replace(/\./g, "\\.")}, `),
      }),
    ).toHaveCount(0);
  // Every row keeps its four lanes; only the two captured reports draw.
  const rows = page.locator(".release-bar-row");
  await expect(rows).toHaveCount(15);
  for (const counts of await rows.evaluateAll((rows) =>
    rows.map((row) => [
      row.querySelectorAll(".release-bar-group > *").length,
      row.querySelectorAll(".release-bar-track").length,
    ]),
  ))
    expect(counts).toEqual([4, 2]);
  // Their lanes hold no mark in any row. Each states its report's state
  // once, in words, at the head of its lane in the first row, so the lane
  // reads as a state and not as a gap, and fifteen rows do not repeat it.
  const laneWords = await rows.evaluateAll((rows) =>
    rows.map((row) =>
      [...row.querySelectorAll(".release-bar-slot .release-bar-state")]
        .map((el) => el.textContent)
        .sort(),
    ),
  );
  expect(laneWords[0]).toEqual(["No table", "Not in crosswalk"]);
  for (const words of laneWords.slice(1)) expect(words).toEqual([]);
  await expect(
    page.locator(
      ".release-bar-slot :is(.release-bar-fill, .release-bar-zero, strong)",
    ),
  ).toHaveCount(0);
  expect(
    await overlaps(page, ".release-bars", {
      marks: ".release-bar-fill, .release-bar-zero",
      texts:
        ".release-bar-state, .release-domain-label, .release-bar-track strong",
    }),
  ).toEqual([]);
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    const words = await contrastOf(page, ".release-bar-state");
    expect(words.items.length).toBe(2);
    expect(words.min, `lane words ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
  await setTheme(page, "dark");
  // The legend keeps its swatch and says the state in words.
  const legend = page.locator(".release-chart-legend > span");
  await expect(legend.filter({ hasText: QWEN })).toContainText("no table");
  await expect(legend.filter({ hasText: VISION })).toContainText(
    "not in crosswalk",
  );
  await expect(page.locator(".release-chart-legend > span > i")).toHaveCount(4);

  // Matrix: words in every cell, untinted, and never a button.
  await page.getByRole("button", { name: "Matrix", exact: true }).click();
  await expect(page.locator(".release-matrix tbody tr")).toHaveCount(15);
  // Each series key sits under its report's name, on the head's foot line,
  // so the keys share one height whatever lines the names take.
  const keys = await page
    .locator(".release-matrix thead th:not(:first-child)")
    .evaluateAll((heads) =>
      heads.map((th) => {
        const key = th.querySelector(".release-th-marker")!;
        const range = document.createRange();
        range.selectNodeContents(th.firstChild!);
        return {
          key: Math.round(key.getBoundingClientRect().top * 2) / 2,
          name: Math.max(
            ...[...range.getClientRects()].map((rect) => rect.bottom),
          ),
        };
      }),
    );
  expect(keys.length).toBeGreaterThan(1);
  expect(new Set(keys.map((k) => k.key)).size).toBe(1);
  for (const k of keys) expect(k.key).toBeGreaterThan(k.name);
  // Head cells in slot order (a free slot is an empty cell).
  const columns = await page
    .locator(".release-matrix thead tr > *")
    .allTextContents();
  for (const [name, words] of [
    [QWEN, "No table"],
    [VISION, "Not in crosswalk"],
  ]) {
    const index = columns.findIndex((text) => text.trim() === name);
    expect(index).toBeGreaterThan(0);
    const cells = page.locator(
      `.release-matrix tbody tr > :nth-child(${index + 1})`,
    );
    await expect(cells).toHaveCount(15);
    for (const cell of await cells.evaluateAll((cells) =>
      cells.map((cell) => ({
        shown: cell.querySelector('[aria-hidden="true"]')?.textContent,
        spoken: cell.querySelector(".sr-only")?.textContent,
        buttons: cell.querySelectorAll("button").length,
        tint: getComputedStyle(cell).backgroundColor,
        text: cell.textContent ?? "",
      })),
    )) {
      expect(cell.shown).toBe(words);
      expect(cell.buttons).toBe(0);
      expect(cell.tint).toBe("rgba(0, 0, 0, 0)");
      expect(cell.text).not.toMatch(/\b0\b/);
      expect(cell.spoken).toMatch(
        new RegExp(`^${name.replace(/\./g, "\\.")}, .+: not counted; `),
      );
    }
  }
  const cellWords = await contrastOf(
    page,
    ".release-cell-uncounted > [aria-hidden='true']",
  );
  expect(cellWords.items.length).toBe(30);
  expect(cellWords.min).toBeGreaterThanOrEqual(4.5);

  // With only these two selected, no count button sets a row's height:
  // their words hold the same height, so dropping the last counted report,
  // or choosing one back, moves no row of the table (each frame against a
  // reading taken before the first click; the last value is the table's
  // foot, which a change in the last row's own height would move).
  const counted = (
    await page
      .locator('.release-option[aria-pressed="true"] .release-option-name')
      .allTextContents()
  ).filter((name) => name !== QWEN && name !== VISION);
  expect(counted).toHaveLength(2);
  const tableRows = () => {
    const all = [...document.querySelectorAll(".release-matrix tbody tr")];
    return [
      ...all.map((row) => row.getBoundingClientRect().top),
      all.at(-1)?.getBoundingClientRect().bottom ?? -1,
    ];
  };
  const press = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>(".release-option")]
      .find(
        (b) => b.querySelector(".release-option-name")?.textContent === name,
      )!
      .click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator(".release-matrix").scrollIntoViewIfNeeded();
    const before = await page.evaluate(tableRows);
    expect(before).toHaveLength(16);
    // Then Qwen and Vision Exp alone, Vision Exp alone, the two again, Qwen
    // alone, the two again, and the counted reports back.
    for (const name of [...counted, QWEN, QWEN, VISION, VISION, ...counted])
      for (const { t, value } of await sampleFrames(page, tableRows, {
        for: 120,
        arg: name,
        trigger: press,
      }))
        value.forEach((top, i) =>
          expect(
            Math.abs(top - before[i]),
            `${width}: ${name} toggled, row ${i} at ${t}ms`,
          ).toBeLessThanOrEqual(0.5),
        );
    await expect(
      page.locator('.release-option[aria-pressed="true"]'),
    ).toHaveCount(4);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Nothing written about these two reports reads as a failed capture.
  const theirText = await page.evaluate(
    ([a, b]) =>
      [
        ...document.querySelectorAll(
          ".release-uncounted, .release-chart-legend > span, .release-source-card, .release-cell-uncounted, .rc-dl-note",
        ),
      ]
        .filter(
          (el) =>
            el.textContent?.includes(a) ||
            el.textContent?.includes(b) ||
            el.matches(".release-cell-uncounted"),
        )
        .map((el) => el.textContent ?? "")
        .join("\n"),
    [QWEN, VISION],
  );
  expect(theirText).not.toMatch(/Not captured|could not be retrieved/);
  for (const name of [QWEN, VISION])
    await expect(option(page, name)).not.toHaveAccessibleDescription(
      /Not captured|could not be retrieved|\b0 captured/,
    );

  // CSV: 61 lines, an empty count and the state for each.
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export chart data", exact: true })
    .click();
  const csv = await readFile((await (await download).path())!, "utf8");
  const lines61 = csv.split("\r\n");
  expect(lines61).toHaveLength(61);
  expect(lines61[0]).toBe(
    '"domain","report","unique_catalog_records","capture_state","scope","snapshot","interpretation"',
  );
  const csvRows = lines61.slice(1).map((line) => line.split('","'));
  const qwenRows = csvRows.filter((row) => row[1] === QWEN);
  const visionRows = csvRows.filter((row) => row[1] === VISION);
  expect(qwenRows).toHaveLength(15);
  expect(qwenRows.every((row) => row[2] === "" && row[3] === "no-table")).toBe(
    true,
  );
  expect(
    visionRows.every((row) => row[2] === "" && row[3] === "not-in-crosswalk"),
  ).toBe(true);

  // Its cells are one press away, in Model scores, on that report.
  const sourceId = await lib<string>(
    page,
    `lib.releaseCaptureState(${JSON.stringify(VISION)}).sourceId`,
  );
  await page.getByRole("button", { name: "Grouped bars", exact: true }).click();
  await page
    .getByRole("button", { name: "Open its 33 cells in Model scores" })
    .click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page).toHaveURL(
    new RegExp(`scoreSource=${encodeURIComponent(sourceId)}(&|$)`),
  );
  expect(errors).toEqual([]);
});

test("the count head contains the largest count and its ticks sit where the bars measure them", async ({
  page,
}) => {
  const errors = await open(page);
  const largest = await lib<number>(page, `lib.scopeMax(catalog.benchmarks)`);
  // A fourth report without a table, so its lane words are measured too.
  await option(page, QWEN).click();
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    // Phones open on the table; the bars are one press away.
    const bars = page.getByRole("button", {
      name: "Grouped bars",
      exact: true,
    });
    if ((await bars.getAttribute("aria-pressed")) !== "true")
      await bars.click();
    const head = page.locator(".release-bars .ev-head");
    await head.scrollIntoViewIfNeeded();
    const words = await head.locator(".ev-head-words").textContent();
    expect(words).toContain("a count, not a ranking");
    expect(words).not.toMatch(/better/);
    const measured = await page.evaluate(() => {
      const head = document.querySelector<HTMLElement>(
        ".release-bars .ev-head",
      )!;
      const lane = head
        .querySelector(".ev-head-scale")!
        .getBoundingClientRect();
      const max = Number(head.dataset.scaleMax);
      const ticks = [
        ...head.querySelectorAll<HTMLElement>(".ev-head-tick"),
      ].map((tick) => {
        const label = tick.querySelector<HTMLElement>(".ev-head-label")!;
        const box = label.getBoundingClientRect();
        return {
          value: Number(label.textContent!.replace(/,/g, "")),
          x: tick.getBoundingClientRect().left,
          clamp: label.dataset.clamp ?? null,
          thin: label.hasAttribute("data-thin"),
          left: box.left,
          right: box.right,
        };
      });
      const fills = [
        ...document.querySelectorAll<HTMLElement>(".release-bar-track"),
      ].map((track) => ({
        count: Number(track.querySelector("strong")!.textContent),
        width: track.querySelector(".release-bar-fill")!.getBoundingClientRect()
          .width,
        left: track.querySelector(".release-bar-fill")!.getBoundingClientRect()
          .left,
      }));
      return {
        lane: { left: lane.left, width: lane.width },
        max,
        ticks,
        fills,
      };
    });
    expect(measured.max).toBeGreaterThanOrEqual(largest);
    expect(measured.ticks.at(-1)!.value).toBe(measured.max);
    for (const fill of measured.fills) {
      expect(measured.max).toBeGreaterThanOrEqual(fill.count);
      expect(Math.abs(fill.left - measured.lane.left)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(
          fill.width - (fill.count / measured.max) * measured.lane.width,
        ),
      ).toBeLessThanOrEqual(1);
    }
    for (const tick of measured.ticks) {
      const x =
        measured.lane.left + (tick.value / measured.max) * measured.lane.width;
      expect(
        Math.abs(tick.x - x),
        `tick ${tick.value} at ${width}px`,
      ).toBeLessThanOrEqual(1);
      if (tick.thin) continue;
      if (tick.clamp === "start")
        expect(Math.abs(tick.left - tick.x)).toBeLessThanOrEqual(1);
      if (tick.clamp === "end")
        expect(Math.abs(tick.right - tick.x)).toBeLessThanOrEqual(1);
    }
    // Law 2: no label, count or head text sits on a bar or another text.
    expect(
      await overlaps(page, ".release-bars", {
        marks: ".release-bar-fill, .release-bar-zero",
        texts:
          ".ev-head-words, .ev-head-label, .release-domain-label, .release-bar-track strong, .release-caption",
        ground: ".ev-head-label[data-thin], .sr-only",
      }),
      `overlaps at ${width}px`,
    ).toEqual([]);
    // The head's extension lines run on through the rows as their spine.
    // Where one passes a count or a lane's words, it stops at the words'
    // plate: inside the plate, the pixels are the same with the spine drawn
    // or hidden (Law 2: a line never strikes a value).
    const crossings = await page.evaluate(() => {
      const lines = [...document.querySelectorAll(".release-spine > span")].map(
        (line) => line.getBoundingClientRect(),
      );
      const found: number[] = [];
      document
        .querySelectorAll<HTMLElement>(
          ".release-bar-track strong, .release-bar-state",
        )
        .forEach((el, i) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const glyphs = range.getBoundingClientRect();
          if (
            lines.some(
              (line) =>
                line.right > glyphs.left + 0.5 &&
                line.left < glyphs.right - 0.5,
            )
          ) {
            el.dataset.rcCrossing = String(i);
            found.push(i);
          }
        });
      return found;
    });
    if (width === 390) expect(crossings.length).toBeGreaterThan(0);
    const spine = (shown: boolean) =>
      page.evaluate((shown) => {
        const spine = document.querySelector<HTMLElement>(".release-spine")!;
        spine.style.visibility = shown ? "" : "hidden";
      }, shown);
    for (const i of crossings) {
      const plate = page.locator(`[data-rc-crossing="${i}"]`);
      await plate.scrollIntoViewIfNeeded();
      const box = (await plate.boundingBox())!;
      // Whole pixels inside the plate's box.
      const x = Math.ceil(box.x) + 1;
      const y = Math.ceil(box.y) + 1;
      const clip = {
        x,
        y,
        width: Math.floor(box.x + box.width) - 1 - x,
        height: Math.floor(box.y + box.height) - 1 - y,
      };
      const drawn = await page.screenshot({ clip });
      await spine(false);
      const bare = await page.screenshot({ clip });
      await spine(true);
      expect(
        drawn.equals(bare),
        `${width}px: a spine line shows inside the plate of "${await plate.textContent()}"`,
      ).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});

test("a filtered cohort is named by a figure above the chart and in every bar's description", async ({
  page,
}) => {
  // Seven scoped pages (three of them walked through five widths before and
  // after "Show all records"), so this test does about twice the work of
  // the others; the budget follows the work, not a slower page.
  test.setTimeout(120_000);
  const errors = await open(page, "&domain=coding", { still: false });
  const scope = page.locator(".release-scope");
  await expect(scope.locator(".release-scope-figure .sr-only")).toHaveText(
    "144",
  );
  await expect(scope.locator(".release-scope-figure")).toHaveAttribute(
    "data-count",
    "settled",
    { timeout: 10_000 },
  );
  await expect(
    scope.locator(".release-scope-figure [aria-hidden='true']"),
  ).toHaveText("144");
  await expect(scope.locator(".release-scope-words")).toHaveText(
    "of 527 records · scoped to Software engineering",
  );
  // The selector's dateline still counts the whole catalog, and says so.
  await expect(page.locator(".rc-dl-words")).toHaveText(
    "captured records in the whole catalog · a count, not a ranking",
  );
  // The numeral and its words both rest above the frame's top rule.
  const crossing = await page.evaluate(() => {
    const rule = document
      .querySelector(".release-chart-header")!
      .getBoundingClientRect().bottom;
    const figure = document
      .querySelector(".release-scope-figure")!
      .getBoundingClientRect();
    const words = document
      .querySelector(".release-scope-words")!
      .getBoundingClientRect();
    return {
      rule,
      top: figure.top,
      bottom: figure.bottom,
      words: words.bottom,
    };
  });
  expect(crossing.bottom).toBeLessThanOrEqual(crossing.rule - 2);
  expect(crossing.words).toBeLessThanOrEqual(crossing.rule - 2);
  expect(
    await overlaps(page, PANEL, {
      marks: ".release-bar-fill, .release-bar-zero, button, .segmented-control",
      texts:
        ".release-scope-figure, .release-scope-words, .ev-head-words, .ev-head-label, .release-domain-label, .release-bar-track strong, .release-chart-legend > span",
      ground: ".sr-only, .ev-head-label[data-thin]",
      sameControl: "button, .release-scope-text",
    }),
  ).toEqual([]);
  // The numeral and its words are neutral ink: amber is not a count.
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    expect(await amberScan(page, VIEW), theme).toEqual([]);
  }
  await setTheme(page, "dark");

  // Every bar and cell is described with the scope; names stay as they were.
  const tracks = page.locator(".release-bar-track");
  expect(await tracks.count()).toBeGreaterThan(0);
  const descriptions = await tracks.evaluateAll((tracks) =>
    tracks.map((track) =>
      (track.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" "),
    ),
  );
  for (const description of descriptions)
    expect(description).toContain(
      "144 of 527 records · scoped to Software engineering",
    );
  await expect(tracks.first()).toHaveAccessibleDescription(
    /144 of 527 records · scoped to Software engineering/,
  );
  await expect(
    page.getByRole("button", {
      name: /^GPT-6 Astra, Agentic execution: \d+ captured records?\. Explore these records\.$/,
    }),
  ).toHaveCount(1);

  // "Show all records" clears the scope and restages once.
  await page.locator(".release-bars").scrollIntoViewIfNeeded();
  // The arrival has played: its grow is over.
  await expect(page.locator(PANEL)).toHaveAttribute("data-grown", "", {
    timeout: 10_000,
  });
  const before = await page
    .locator(".release-bars .ev-head")
    .getAttribute("data-scale-max");
  const rowBefore = await page
    .locator(".release-bar-row")
    .first()
    .evaluate((row) => row.getBoundingClientRect().top + scrollY);
  const frames = await sampleFrames(
    page,
    () => ({
      restaged: document
        .querySelector(".release-bars")
        ?.hasAttribute("data-restaged"),
      max: document
        .querySelector(".release-bars .ev-head")
        ?.getAttribute("data-scale-max"),
    }),
    {
      for: 900,
      trigger: () =>
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((b) => b.textContent?.trim() === "Show all records")!
          .click(),
    },
  );
  const starts = frames.filter(
    (frame, i) => frame.value.restaged && !frames[i - 1]?.value.restaged,
  );
  expect(starts).toHaveLength(1);
  expect(frames.at(-1)!.value.restaged).toBe(false);
  expect(frames.at(-1)!.value.max).not.toBe(before);
  // The numeral stays on the rule and now counts the whole catalog, so
  // nothing under it moved.
  await expect(page.locator(".release-scope-figure .sr-only")).toHaveText(
    "527",
  );
  await expect(page.locator(".release-scope-words")).toHaveText(
    "records · the whole catalog",
  );
  await expect(
    page.getByRole("button", { name: "Show all records", exact: true }),
  ).toHaveCount(0);
  expect(
    Math.abs(
      (await page
        .locator(".release-bar-row")
        .first()
        .evaluate((row) => row.getBoundingClientRect().top + scrollY)) -
        rowBefore,
    ),
  ).toBeLessThanOrEqual(0.5);
  await expect(page).not.toHaveURL(/domain=/);
  await expect(page.locator(".rc-dl-words")).toHaveText(
    "captured records · a count, not a ranking",
  );

  // A scope whose head already reaches the whole catalog's (Safety's is 40
  // too) restages as well: every fill re-grows from its baseline on the
  // same head, and no fill glides its width while its numeral has changed.
  await page.goto("/?view=releases&domain=safety");
  await expect(
    page.getByRole("button", { name: "Show all records", exact: true }),
  ).toBeVisible();
  await page.locator(".release-bars").scrollIntoViewIfNeeded();
  // The arrival has played: its grow is over.
  await expect(page.locator(PANEL)).toHaveAttribute("data-grown", "", {
    timeout: 10_000,
  });
  const kept = await page
    .locator(".release-bars .ev-head")
    .getAttribute("data-scale-max");
  const same = await sampleFrames(
    page,
    () => ({
      restaged: document
        .querySelector(".release-bars")
        ?.getAttribute("data-restaged"),
      max: document
        .querySelector(".release-bars .ev-head")
        ?.getAttribute("data-scale-max"),
      motion: [...document.querySelectorAll(".release-bar-fill")]
        .flatMap((fill) => fill.getAnimations())
        .map((a) =>
          a instanceof CSSTransition
            ? `transition ${a.transitionProperty}`
            : `animation ${(a as CSSAnimation).animationName}`,
        ),
    }),
    {
      for: 900,
      trigger: () =>
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((b) => b.textContent?.trim() === "Show all records")!
          .click(),
    },
  );
  expect(
    same.filter(
      (frame, i) => frame.value.restaged && !same[i - 1]?.value.restaged,
    ),
  ).toHaveLength(1);
  expect(same.find((frame) => frame.value.restaged)?.value.restaged).toBe(
    "scope",
  );
  expect(same.at(-1)!.value.max).toBe(kept);
  expect(same.at(-1)!.value.restaged).toBeNull();
  const motions = new Set(same.flatMap((frame) => frame.value.motion));
  expect([...motions]).toContain("animation mo-grow-x");
  expect([...motions].filter((m) => m.startsWith("transition"))).toEqual([]);

  // On a tablet and a phone too, the header's layout follows the panel's
  // width alone: while the numeral counts up (from 10, never from "0") its
  // final width is already kept, so the words beside it never slide and
  // the header never changes height; and showing all records, which writes
  // shorter words and drops the button, moves neither the rule nor the
  // chart under it.
  await page.addInitScript(() => {
    const w = window as unknown as { __rcArrival: unknown[] };
    w.__rcArrival = [];
    const tick = () => {
      const header = document.querySelector<HTMLElement>(
        ".release-chart-header",
      );
      const plot = document.querySelector<HTMLElement>(".release-plot");
      const text = document.querySelector<HTMLElement>(
        ".release-scope-line .release-scope-text",
      );
      const shown = document.querySelector(
        ".release-scope-figure [aria-hidden='true']",
      )?.textContent;
      if (header && plot && text && shown)
        w.__rcArrival.push({
          shown,
          fonts: document.fonts.status,
          header: header.offsetHeight,
          plot: plot.offsetTop - header.offsetTop,
          words: text.offsetLeft,
        });
      if (w.__rcArrival.length < 1500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/?view=releases&domain=coding");
    await expect(page.locator(".release-scope-figure")).toHaveAttribute(
      "data-count",
      "settled",
      { timeout: 10_000 },
    );
    await page.waitForTimeout(300);
    const arrival = await page.evaluate(
      () =>
        (
          window as unknown as {
            __rcArrival: {
              shown: string;
              fonts: string;
              header: number;
              plot: number;
              words: number;
            }[];
          }
        ).__rcArrival,
    );
    expect(arrival.length, `${width}px frames`).toBeGreaterThan(0);
    for (const frame of arrival)
      expect(
        Number(frame.shown.replace(/,/g, "")),
        `${width}px: the numeral read "${frame.shown}"`,
      ).toBeGreaterThanOrEqual(10);
    expect(arrival.at(-1)!.shown).toBe("144");
    const spread = (values: number[]) =>
      Math.max(...values) - Math.min(...values);
    expect(spread(arrival.map((f) => f.header)), `${width}px header`).toBe(0);
    expect(spread(arrival.map((f) => f.plot)), `${width}px plot`).toBe(0);
    const loaded = arrival.filter((f) => f.fonts === "loaded");
    expect(spread(loaded.map((f) => f.words)), `${width}px words`).toBe(0);

    await page.locator(".release-plot").scrollIntoViewIfNeeded();
    await expect(page.locator(PANEL)).toHaveAttribute("data-grown", "", {
      timeout: 10_000,
    });
    const place = () => ({
      header: document.querySelector<HTMLElement>(".release-chart-header")!
        .offsetHeight,
      rule:
        document.querySelector(".release-chart-header")!.getBoundingClientRect()
          .bottom + scrollY,
      plot:
        document.querySelector(".release-plot")!.getBoundingClientRect().top +
        scrollY,
    });
    const before = await page.evaluate(place);
    for (const { t, value } of await sampleFrames(page, place, {
      for: 700,
      trigger: () =>
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((b) => b.textContent?.trim() === "Show all records")!
          .click(),
    })) {
      expect(value.header, `${width}px header at ${t}ms`).toBe(before.header);
      expect(
        Math.abs(value.rule - before.rule),
        `${width}px rule at ${t}ms`,
      ).toBeLessThanOrEqual(0.5);
      expect(
        Math.abs(value.plot - before.plot),
        `${width}px chart at ${t}ms`,
      ).toBeLessThanOrEqual(0.5);
    }
    await expect(page.locator(".release-scope-words")).toHaveText(
      "records · the whole catalog",
    );
  }

  // Clearing any scope moves nothing at any width, whatever its count: the
  // header keeps the room of the scoped form beside the whole catalog's
  // numeral, so a two-digit count ("swe-bench", 10) or a count written in
  // words ("Five", no numeral) that becomes "527" never pushes its words
  // onto one more line. The layout is the panel width's alone, so one
  // scoped page resized through the widths reads every "before", and the
  // same page after "Show all records" reads every "after".
  // A resize reaches the chart through its width observers and a render, so
  // a few frames and a beat pass before the layout is read.
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => setTimeout(done, 120)),
            ),
          ),
        ),
    );
  const placeNow = () => ({
    header: document.querySelector<HTMLElement>(".release-chart-header")!
      .offsetHeight,
    row:
      document
        .querySelector(".release-bar-row, .release-matrix tbody tr")!
        .getBoundingClientRect().top + scrollY,
  });
  const sweep = [360, 390, 480, 600, 700];
  for (const [scope, keyboard] of [
    ["&query=swe-bench", false],
    ["&query=mmlu", true],
    ["&domain=reasoning", false],
  ] as const) {
    await page.setViewportSize({ width: 480, height: 1000 });
    await page.goto(`/?view=releases${scope}`);
    const showAll = page.getByRole("button", {
      name: "Show all records",
      exact: true,
    });
    await expect(showAll).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // The chart's arrival (its rise and grow) plays first, so every reading
    // below is of the chart at rest.
    await page.locator(".release-plot").scrollIntoViewIfNeeded();
    await expect(page.locator(PANEL)).toHaveAttribute("data-grown", "", {
      timeout: 10_000,
    });
    const scoped = new Map<number, { header: number; row: number }>();
    for (const width of sweep) {
      await page.setViewportSize({ width, height: 1000 });
      await settle();
      scoped.set(width, await page.evaluate(placeNow));
    }
    await page.setViewportSize({ width: 480, height: 1000 });
    await settle();
    const at480 = await page.evaluate(placeNow);
    if (keyboard) {
      // "Show all records" removes itself; focus goes to the scope it has
      // rewritten, never to the body, and its ring shows there, drawn under
      // the numeral's plate.
      await showAll.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator(".release-scope-words")).toHaveText(
        "records · the whole catalog",
      );
      const focus = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        // The ring hugs the live line, under the numeral's plate.
        const ring = getComputedStyle(el, "::before");
        const numeral = el.querySelector(".release-scope-numeral");
        return {
          scope: el.classList.contains("release-scope-line"),
          visible: el.matches(":focus-visible"),
          ring: ring.borderTopWidth,
          ringLayer: Number(ring.zIndex),
          plateLayer: numeral ? Number(getComputedStyle(numeral).zIndex) : 0,
          text: el.textContent ?? "",
        };
      });
      expect(focus.scope, `${scope}: focus on the scope`).toBe(true);
      expect(focus.visible).toBe(true);
      expect(focus.ring).toBe("2px");
      expect(focus.plateLayer).toBeGreaterThan(focus.ringLayer);
      expect(focus.text).toContain("records · the whole catalog");
      // A screen reader names the focused scope with the new count.
      await expect(page.locator(".release-scope-line")).toHaveAccessibleName(
        "Scope: All 527 catalog records.",
      );
      expect(await amberScan(page, VIEW), `${scope}: focused scope`).toEqual(
        [],
      );
    } else {
      for (const { t, value } of await sampleFrames(page, placeNow, {
        for: 600,
        trigger: () =>
          [...document.querySelectorAll<HTMLButtonElement>("button")]
            .find((b) => b.textContent?.trim() === "Show all records")!
            .click(),
      })) {
        expect(value.header, `${scope} 480px header at ${t}ms`).toBe(
          at480.header,
        );
        expect(
          Math.abs(value.row - at480.row),
          `${scope} 480px first row at ${t}ms`,
        ).toBeLessThanOrEqual(0.5);
      }
    }
    await expect(showAll).toHaveCount(0);
    for (const width of sweep) {
      await page.setViewportSize({ width, height: 1000 });
      await settle();
      const after = await page.evaluate(placeNow);
      const before = scoped.get(width)!;
      expect(after.header, `${scope} ${width}px header`).toBe(before.header);
      expect(
        Math.abs(after.row - before.row),
        `${scope} ${width}px first row`,
      ).toBeLessThanOrEqual(0.5);
    }
  }

  // A scope with no records writes its count in words and draws no
  // numeral (never a figure-size "0"); showing all brings the numeral back
  // at its value, with no count from 10 in a chart already seen.
  await page.goto("/?view=releases&domain=robotics");
  await expect(page.locator(".release-scope-words")).toHaveText(
    /^None of 527 records · scoped to /,
  );
  await expect(page.locator(".release-scope-figure")).toHaveCount(0);
  const returned = await sampleFrames(
    page,
    () =>
      document.querySelector(".release-scope-figure [aria-hidden='true']")
        ?.textContent ?? null,
    {
      for: 400,
      trigger: () =>
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((b) => b.textContent?.trim() === "Show all records")!
          .click(),
    },
  );
  expect([
    ...new Set(returned.map((frame) => frame.value).filter(Boolean)),
  ]).toEqual(["527"]);
  expect(errors).toEqual([]);
});

test("series colours and bar targets meet their floors in both themes", async ({
  page,
}) => {
  const errors = await open(page);
  // All four series on screen.
  await option(page, "Muse Spark 1.3").click();
  await expect(page.locator(".release-chart-legend > span")).toHaveCount(4);
  // The fills and dateline bars are painted as backgrounds; the contrast
  // helper reads a text colour, so each is measured as its own ink over the
  // ground actually behind it.
  const inkAsText = (_page: Page, selector: string, on: boolean) =>
    page.evaluate(
      ([selector, on]) => {
        for (const el of document.querySelectorAll<HTMLElement>(selector)) {
          if (on) {
            el.dataset.probeBg = el.style.background;
            el.style.color = getComputedStyle(el).backgroundColor;
            el.style.background = "transparent";
          } else {
            el.style.background = el.dataset.probeBg ?? "";
            el.style.removeProperty("color");
            delete el.dataset.probeBg;
          }
        }
      },
      [selector, on] as const,
    );
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    for (const selector of [".release-bar-fill", ".rc-dl-bar"]) {
      const seen = await page.locator(selector).count();
      expect(seen).toBeGreaterThan(0);
      await inkAsText(page, selector, true);
      const { min, items } = await contrastOf(page, selector);
      await inkAsText(page, selector, false);
      expect(items.length, `${selector} ${theme}`).toBe(seen);
      expect(
        min,
        `${selector} ${theme}: ${JSON.stringify(items.slice(0, 3))}`,
      ).toBeGreaterThanOrEqual(3);
    }
    // The hollow cells beside the row names are drawn in the domain's ink (a
    // background cut to an outline, so measured as its own ink too): 3:1.
    const rings = ".release-domain-label > i";
    const ringCount = await page.locator(rings).count();
    await page.evaluate((selector) => {
      for (const el of document.querySelectorAll<HTMLElement>(selector)) {
        el.style.color = getComputedStyle(el).backgroundColor;
        el.style.background = "transparent";
        el.textContent = "\u25cf";
      }
    }, rings);
    const ringInk = await contrastOf(page, rings);
    await page.evaluate((selector) => {
      for (const el of document.querySelectorAll<HTMLElement>(selector)) {
        el.style.removeProperty("color");
        el.style.removeProperty("background");
        el.textContent = "";
      }
    }, rings);
    expect(ringInk.items.length, `rings ${theme}`).toBe(ringCount);
    expect(ringInk.min, `rings ${theme}`).toBeGreaterThanOrEqual(3);
    // Words and figures hold 4.5:1.
    const text = await contrastOf(
      page,
      ".release-view :is(.release-title, .release-option-name, .release-option-meta, .release-domain-label, .release-bar-track strong, .ev-head-label, .ev-head-words, .rc-dl-n, .rc-dl-label, .rc-dl-words, .rc-dl-tick-label, .release-chart-legend > span, .release-caption)",
    );
    expect(text.min, `${theme} text`).toBeGreaterThanOrEqual(4.5);
    // No series ink, and nothing else here, is amber-like: amber is only the
    // pressed options, the pressed encoding and focus.
    expect(await amberScan(page, VIEW), theme).toEqual([]);
    // The table's tints are series inks too.
    await page.getByRole("button", { name: "Matrix", exact: true }).click();
    await expect(page.locator(".release-matrix tbody tr")).toHaveCount(15);
    expect(await amberScan(page, VIEW), `${theme} matrix`).toEqual([]);
    await page
      .getByRole("button", { name: "Grouped bars", exact: true })
      .click();
  }
  await setTheme(page, "dark");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const encoding of ["Grouped bars", "Matrix"]) {
      await page.getByRole("button", { name: encoding, exact: true }).click();
      expect(await targets(page, VIEW), `${encoding} ${width}px`).toEqual([]);
      expect(await textFloor(page, VIEW), `${encoding} ${width}px`).toEqual([]);
    }
    // Every bar lane is a 24px target.
    await page
      .getByRole("button", { name: "Grouped bars", exact: true })
      .click();
    for (const box of await page
      .locator(".release-bar-track")
      .evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().toJSON()),
      ))
      expect(box.height).toBeGreaterThanOrEqual(24);
    await expect(
      page.getByRole("link", {
        name: "Open GPT-6 Astra source (opens in a new tab)",
        exact: true,
      }),
    ).toHaveCount(1);
  }
  // No page-level sideways scroll at any width.
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${width}px`).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});

test("toggling a report grows only its own bars in a reserved slot and no row moves", async ({
  page,
}) => {
  const errors = await open(page, "", { still: false });
  const museFill = () => {
    const fill = document.querySelector<HTMLElement>(
      '.release-bar-track[aria-label^="Muse Spark 1.3, Software"] .release-bar-fill',
    );
    if (!fill) return null;
    // A bar is uncovered from its foot: how much of it shows.
    const cut = getComputedStyle(fill).clipPath;
    if (cut === "none") return 1;
    const [, right = "0"] = cut.slice(6, -1).split(" ");
    return 1 - parseFloat(right) / 100;
  };
  const toggle = () =>
    [...document.querySelectorAll<HTMLButtonElement>(".release-option")]
      .find(
        (b) =>
          b.querySelector(".release-option-name")?.textContent ===
          "Muse Spark 1.3",
      )!
      .click();
  // Chosen while the panel is still arriving (it is on the first screen, so
  // it plays as the page arrives): the report's bars grow once, never back
  // towards zero.
  await expect(page.locator(`${PANEL}.reveal-in`)).toHaveCount(1, {
    timeout: 20_000,
  });
  const early = (
    await sampleFrames(page, museFill, { for: 1600, trigger: toggle })
  )
    .map((frame) => frame.value)
    .filter((value): value is number => value != null);
  expect(early.length).toBeGreaterThan(0);
  for (let i = 1; i < early.length; i++)
    expect(early[i], `grows once: ${early.join(", ")}`).toBeGreaterThanOrEqual(
      early[i - 1] - 0.001,
    );
  expect(early.at(-1)).toBe(1);
  await page.evaluate(toggle);
  await expect(page.locator('.release-bar-track[data-slot="4"]')).toHaveCount(
    0,
  );

  await page.locator(".release-bars").scrollIntoViewIfNeeded();
  // The arrival has played and grown.
  await expect(page.locator(PANEL)).toHaveAttribute("data-grown", "", {
    timeout: 10_000,
  });
  await page.waitForTimeout(400);
  const probe = () => {
    const rows = [...document.querySelectorAll(".release-bar-row")].map(
      (row) => row.getBoundingClientRect().top,
    );
    const others = [
      ...document.querySelectorAll<HTMLElement>(
        '.release-bar-track:not([data-slot="4"])',
      ),
    ].map((track) => {
      const fill = track.querySelector<HTMLElement>(".release-bar-fill")!;
      const cs = getComputedStyle(fill);
      return `${track.getAttribute("aria-label")}|${cs.width}|${cs.transform}|${cs.clipPath}|${track.querySelector("strong")!.textContent}`;
    });
    const fills = [
      ...document.querySelectorAll<HTMLElement>(
        '.release-bar-track[data-slot="4"] .release-bar-fill',
      ),
    ];
    const grows = fills.flatMap((fill) => fill.getAnimations());
    return {
      rows,
      others,
      entering: fills.map((fill) => getComputedStyle(fill).clipPath),
      // Grows still pending or running. "Whole by 400ms" is read on the
      // grow's own clock, not the click's: on a loaded machine the first
      // frame after a click can land late, and a grow waits, pending on its
      // first keyframe, until that frame.
      live: grows.length,
      end: Math.max(
        0,
        ...grows.map((a) => Number(a.effect?.getComputedTiming().endTime)),
      ),
      max: document
        .querySelector(".release-bars .ev-head")
        ?.getAttribute("data-scale-max"),
    };
  };
  type Frames = { t: number; value: ReturnType<typeof probe> }[];
  // Every frame is compared with a reading taken before the click, so a
  // move made in the click's own task (before the first sample) is caught.
  const check = (first: ReturnType<typeof probe>, frames: Frames) => {
    for (const { t, value } of frames) {
      value.rows.forEach((top, i) =>
        expect(
          Math.abs(top - first.rows[i]),
          `row ${i} at ${t}ms`,
        ).toBeLessThanOrEqual(0.5),
      );
      expect(value.others, `other fills at ${t}ms`).toEqual(first.others);
      expect(value.max, `scale at ${t}ms`).toBe(first.max);
    }
  };
  await expect(page.locator(".release-legend-free")).toHaveText(["Free slot"]);
  const beforeOn = await page.evaluate(probe);
  const on = await sampleFrames(page, probe, { for: 1000, trigger: toggle });
  check(beforeOn, on);
  expect(on[0].value.rows).toHaveLength(15);
  // The new report grows in its own slot, the fourth, and is whole by 400ms
  // of its growth: every grow ends by 400ms on its own clock, and once no
  // grow is left, every one of its fills is whole.
  for (const frame of on)
    expect(frame.value.end, `grow ends at ${frame.t}ms`).toBeLessThanOrEqual(
      400,
    );
  expect(on.find((frame) => frame.value.entering.length > 0)).toBeDefined();
  const grown = on.filter(
    (frame) => frame.value.entering.length > 0 && frame.value.live === 0,
  );
  expect(grown.length).toBeGreaterThan(0);
  for (const frame of grown) {
    expect(frame.value.entering).toHaveLength(15);
    for (const cut of frame.value.entering)
      expect(["none", "inset(0px)"]).toContain(cut);
  }
  expect(
    on.some((frame) =>
      frame.value.entering.some(
        (cut) => !["none", "inset(0px)"].includes(cut),
      ),
    ),
    "the entering fills grow",
  ).toBe(true);
  // The free slot's chip gave its cell to the report.
  await expect(page.locator(".release-legend-free")).toHaveCount(0);
  // Off: it retires in place and is gone; nothing else moves.
  const beforeOff = await page.evaluate(probe);
  const off = await sampleFrames(page, probe, { for: 600, trigger: toggle });
  check(beforeOff, off);
  expect(off.at(-1)!.value.entering).toHaveLength(0);
  // The slot is free again and says so, in words that hold 4.5:1: plain
  // words with no key and no dashed edge, the marks a missing value uses.
  await expect(page.locator(".release-legend-free")).toHaveText(["Free slot"]);
  await expect(page.locator(".release-legend-free")).toHaveAttribute(
    "data-slot",
    "4",
  );
  await expect(page.locator(".release-legend-free i")).toHaveCount(0);
  expect(
    await page
      .locator(".release-legend-free")
      .evaluate((el) => getComputedStyle(el).borderTopStyle),
  ).not.toBe("dashed");
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    expect(
      (await contrastOf(page, ".release-legend-free")).min,
      theme,
    ).toBeGreaterThanOrEqual(4.5);
  }
  await setTheme(page, "dark");

  // A report the chart cannot draw (its words go under the rows) and, on a
  // tablet, a fourth report with a long name (its chip wraps inside its
  // reserved legend cell) move no row either.
  type Toggle = { name: string; rows: string };
  // Every row's top, then the last row's foot (its own height moves no top).
  const rowsOnly = ({ rows }: Toggle) => {
    const all = [...document.querySelectorAll(rows)];
    return [
      ...all.map((row) => row.getBoundingClientRect().top),
      all.at(-1)?.getBoundingClientRect().bottom ?? -1,
    ];
  };
  const toggleByName = ({ name }: Toggle) =>
    [...document.querySelectorAll<HTMLButtonElement>(".release-option")]
      .find(
        (b) => b.querySelector(".release-option-name")?.textContent === name,
      )!
      .click();
  const holds = async (arg: Toggle, where: string) => {
    const before = await page.evaluate(rowsOnly, arg);
    expect(before.length).toBe(16);
    for (const step of ["on", "off"])
      for (const { t, value } of await sampleFrames(page, rowsOnly, {
        for: 300,
        arg,
        trigger: toggleByName,
      }))
        value.forEach((top, i) =>
          expect(
            Math.abs(top - before[i]),
            `${where}: ${arg.name} ${step}, row ${i} at ${t}ms`,
          ).toBeLessThanOrEqual(0.5),
        );
  };
  const MISTRAL = "Mistral Medium 3.5 + GLM-5.2 — Search Toolkit report";
  await holds({ name: QWEN, rows: ".release-bar-row" }, "1440");
  await page.setViewportSize({ width: 768, height: 1000 });
  await page.locator(".release-bars").scrollIntoViewIfNeeded();
  await holds({ name: MISTRAL, rows: ".release-bar-row" }, "768");
  // The table keeps a column per slot and a head as tall as any name, and a
  // report's state words fit two lines inside a count's row: on a phone or
  // a narrow tablet, a long name or a report the table cannot count moves
  // none of its rows either (the words that say the table now scrolls
  // sideways sit in the head's reserved ground).
  await page.getByRole("button", { name: "Matrix", exact: true }).click();
  for (const [width, names] of [
    [390, [MISTRAL, VISION, QWEN]],
    [600, [VISION]],
  ] as const) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator(".release-matrix").scrollIntoViewIfNeeded();
    for (const name of names)
      await holds({ name, rows: ".release-matrix tbody tr" }, `${width} table`);
  }
  // Nor does the web font's arrival a moment after a cold load: the phone
  // head keeps the lines its words take in Inter, so a narrower fallback
  // face draws the same head and the rows under it stay put.
  await page.setViewportSize({ width: 390, height: 1000 });
  // Read after a few frames, once the width observers have rendered.
  const headOf = (p: Page) =>
    p.evaluate(
      () =>
        new Promise<number>((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                done(
                  document
                    .querySelector(".release-matrix thead")!
                    .getBoundingClientRect().height,
                ),
              ),
            ),
          ),
        ),
    );
  const warm = await headOf(page);
  const cold = await page.context().newPage();
  await cold.setViewportSize({ width: 390, height: 1000 });
  await cold.emulateMedia({ reducedMotion: "reduce" });
  await cold.route(/\.(woff2?|ttf)(\?.*)?$/, (route) => route.abort());
  await cold.goto("/?view=releases");
  const matrix = cold.getByRole("button", { name: "Matrix", exact: true });
  await expect(matrix).toBeVisible();
  if ((await matrix.getAttribute("aria-pressed")) !== "true")
    await matrix.click();
  await expect(cold.locator(".release-matrix tbody tr")).toHaveCount(15);
  expect(
    await cold.evaluate(() => document.fonts.check("12px 'Inter Variable'")),
  ).toBe(false);
  expect(Math.abs((await headOf(cold)) - warm)).toBeLessThanOrEqual(0.5);
  await cold.close();
  expect(errors).toEqual([]);
});

test("the selector is a dated ruler of reports whose options keep their exact names", async ({
  page,
}) => {
  const errors = await open(page);
  const muse = option(page, "Muse Spark 1.3");
  await expect(muse).toHaveCount(1);
  await expect(muse).toHaveAccessibleDescription(/2 Sep 2026/);
  await expect(muse).toHaveAccessibleDescription(/11 captured records/);
  const entries = await lib<
    { name: string; dateLabel: string; count: number | null }[]
  >(
    page,
    `lib.reportsInDateOrder().map(({ name, dateLabel, count }) => ({ name, dateLabel, count }))`,
  );
  expect(entries).toHaveLength(15);
  // Every option is named exactly by its report, in date order.
  for (const entry of entries)
    await expect(option(page, entry.name)).toHaveCount(1);
  expect(await page.locator(".release-option-name").allTextContents()).toEqual(
    entries.map((entry) => entry.name),
  );
  for (const box of await page
    .locator(".release-option")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height)))
    expect(box).toBeGreaterThanOrEqual(44);

  // At 1440: 13 dated slots on a true-date ruler and an Undated · 2 bin.
  const dateline = page.locator(".rc-dateline");
  await expect(dateline).toBeVisible();
  await expect(dateline.locator(".rc-dl-slot[data-dated]")).toHaveCount(13);
  await expect(dateline.locator(".rc-dl-bin-label")).toHaveText("Undated · 2");
  const geometry = await page.evaluate(() => {
    const head = document.querySelector<HTMLElement>(".rc-dl-head")!;
    const grid = [...head.querySelectorAll<HTMLElement>(".rc-dl-grid")].map(
      (line) => ({
        value: Number(line.textContent),
        y: line.getBoundingClientRect().top,
      }),
    );
    const slots = [
      ...document.querySelectorAll<HTMLElement>(".rc-dl-slot"),
    ].map((slot) => ({
      name: slot.dataset.report!,
      count: slot.dataset.count ? Number(slot.dataset.count) : null,
      x:
        slot.getBoundingClientRect().left +
        slot.getBoundingClientRect().width / 2,
      bar:
        slot.querySelector(".rc-dl-bar")?.getBoundingClientRect().height ?? 0,
      bottom:
        slot.querySelector(".rc-dl-bar")?.getBoundingClientRect().bottom ??
        null,
    }));
    return { max: Number(head.dataset.scaleMax), grid, slots };
  });
  const zero = geometry.grid.find((line) => line.value === 0)!.y;
  const top = geometry.grid.find((line) => line.value === geometry.max)!.y;
  const largest = Math.max(...entries.map((entry) => entry.count ?? 0));
  expect(geometry.max).toBeGreaterThanOrEqual(largest);
  expect(geometry.slots.map((slot) => slot.name)).toEqual(
    entries.map((entry) => entry.name),
  );
  for (const slot of geometry.slots) {
    if (slot.count == null) {
      expect(slot.bar, `${slot.name} draws no bar`).toBe(0);
      continue;
    }
    expect(
      Math.abs(slot.bar - (slot.count / geometry.max) * (zero - top)),
      slot.name,
    ).toBeLessThanOrEqual(1);
    if (slot.bar > 0)
      expect(Math.abs(slot.bottom! - zero)).toBeLessThanOrEqual(1);
  }
  const xs = geometry.slots.map((slot) => slot.x);
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
  // The reports without crosswalk rows are named in words under the ruler.
  await expect(dateline.locator(".rc-dl-note")).toContainText(
    `${QWEN}: No benchmark table on the retrieved page`,
  );
  // Law 2 inside the dateline: bars and words never meet; labels never
  // overprint each other.
  expect(
    await overlaps(page, ".rc-dateline", {
      marks: ".rc-dl-bar",
      texts:
        ".rc-dl-words, .rc-dl-tick-label, .rc-dl-n, .rc-dl-label, .rc-dl-note > span",
    }),
  ).toEqual([]);
  // A pointer can choose a report by its bar; the option follows.
  await dateline.locator('.rc-dl-slot[data-report="Grok 4.6"]').click();
  await expect(option(page, "Grok 4.6")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // The selector no longer fills the first screen: the chart starts on it.
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(
    await page
      .locator(".release-bar-row")
      .first()
      .evaluate((row) => row.getBoundingClientRect().top),
  ).toBeLessThan(1000);

  // At 390: a dated list, no dateline.
  await page.setViewportSize({ width: 390, height: 1000 });
  await expect(page.locator(".rc-dateline")).toHaveCount(0);
  const lefts = await page
    .locator(".release-option")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
  expect(new Set(lefts.map(Math.round)).size).toBe(1);
  await expect(option(page, "Muse Spark 1.3")).toHaveAccessibleDescription(
    /2 Sep 2026/,
  );
  expect(errors).toEqual([]);
});

test("the pressed encoding keeps a visible focus ring", async ({ page }) => {
  const errors = await open(page);
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    const bars = page.getByRole("button", {
      name: "Grouped bars",
      exact: true,
    });
    const matrix = page.getByRole("button", { name: "Matrix", exact: true });
    await bars.focus();
    await page.keyboard.press("Tab");
    await expect(matrix).toBeFocused();
    await page.keyboard.press("Space");
    await expect(matrix).toHaveAttribute("aria-pressed", "true");
    const ring = async () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const cs = getComputedStyle(el);
        return {
          pressed: el.getAttribute("aria-pressed"),
          visible: el.matches(":focus-visible"),
          shadow: cs.boxShadow,
          outline:
            cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0,
        };
      });
    let state = await ring();
    expect(state.pressed).toBe("true");
    expect(state.visible).toBe(true);
    expect(state.shadow !== "none" || state.outline, theme).toBe(true);
    // Back to the bars by keyboard: the pressed button keeps its ring.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(bars).toHaveAttribute("aria-pressed", "true");
    state = await ring();
    expect(state.pressed).toBe("true");
    expect(state.visible).toBe(true);
    expect(state.shadow !== "none" || state.outline, theme).toBe(true);
  }

  // The table is a tab stop only while it scrolls sideways (at 390 three
  // reports fit; at 320 they do not). Focused by keyboard, its top and its
  // ring sit below the sticky top bar, and its edge-fade mask steps aside
  // so the ring is drawn.
  for (const [width, stop] of [
    [390, false],
    [320, true],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("button", { name: "Matrix", exact: true }).click();
    const scroller = page.locator(".release-matrix-scroll");
    await expect(scroller).toHaveCount(1);
    await expect
      .poll(() =>
        scroller.evaluate(
          (el) =>
            (el as HTMLElement).tabIndex === 0 &&
            el.scrollWidth > el.clientWidth,
        ),
      )
      .toBe(stop);
    for (const theme of ["dark"] as const) {
      await setTheme(page, theme);
      await page.getByRole("button", { name: "Matrix", exact: true }).focus();
      const [step] = await focusAudit(page, { tabs: 1 });
      expect(step, `${width}px ${theme}`).not.toBeNull();
      expect(step!.belowTopBar, `${width}px ${theme}: ${step!.name}`).toBe(
        true,
      );
      expect(step!.ring).toBe(true);
      if (stop) {
        expect(step!.name).toBe("Report coverage table (scrolls sideways)");
        expect(
          await scroller.evaluate((el) => getComputedStyle(el).maskImage),
        ).toBe("none");
      } else {
        // Tab goes straight to the table's first cell.
        expect(step!.name).toMatch(/^GPT-6 Astra, Software engineering: /);
      }
    }
  }

  // Law 1: a table that scrolls sideways says so in visible words, in the
  // head beside the cut columns, and the words follow the scroll. They are
  // hidden (keeping their place) while every column fits.
  const cue = page.locator(".release-th-cue");
  const scroller = page.locator(".release-matrix-scroll");
  await page.setViewportSize({ width: 320, height: 900 });
  await setTheme(page, "dark");
  await scroller.scrollIntoViewIfNeeded();
  await expect(cue).toBeVisible();
  await expect(cue).toHaveText("Scroll for 1 more report");
  for (const theme of ["dark"] as const) {
    await setTheme(page, theme);
    const words = await contrastOf(page, ".release-th-cue");
    expect(words.min, `cue ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
  await setTheme(page, "dark");
  expect(
    await cue.evaluate((el) => {
      const words = el.getBoundingClientRect();
      const frame = el
        .closest(".release-matrix-scroll")!
        .getBoundingClientRect();
      return (
        words.left >= frame.left &&
        words.right <= frame.right &&
        Number.parseFloat(getComputedStyle(el).fontSize) >= 12
      );
    }),
  ).toBe(true);
  await scroller.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect(cue).toHaveText("Scroll back for domains");
  await scroller.evaluate((el) => {
    el.scrollLeft = 0;
  });
  await expect(cue).toHaveText("Scroll for 1 more report");
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(cue).toBeHidden();
  await option(page, "Muse Spark 1.3").click();
  await expect(cue).toBeVisible();
  await expect(cue).toHaveText("Scroll for 1 more report");
  // A wide table never scrolls, and carries no such words.
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(cue).toBeHidden();
  expect(
    await scroller.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test("four selected reports explain why the rest are disabled", async ({
  page,
}) => {
  const errors = await open(page);
  const status = page.locator(".release-picker").getByRole("status");
  await expect(status).toHaveText("Three of up to four reports selected.");
  const height = await status.evaluate(
    (el) => el.getBoundingClientRect().height,
  );
  await expect(page.locator(".release-option:disabled")).toHaveCount(0);
  await option(page, "Muse Spark 1.3").click();
  await expect(page.locator(".release-option:disabled")).toHaveCount(11);
  for (const name of ["Grok 4.6", QWEN, "GLM-5.3"])
    await expect(option(page, name)).toBeDisabled();
  await expect(status).toHaveText(
    "Four reports are selected. Deselect one to add another.",
  );
  await expect(status).toBeVisible();
  // The line keeps its height, so the chart below does not move.
  expect(await status.evaluate((el) => el.getBoundingClientRect().height)).toBe(
    height,
  );
  await option(page, "Kimi K3").click();
  await expect(page.locator(".release-option:disabled")).toHaveCount(0);
  await expect(status).toHaveText("Three of up to four reports selected.");
  // None selected: the line still reads as a sentence, at the same height.
  for (const name of [
    "Muse Spark 1.3",
    "GPT-6 Astra",
    "Claude Fable 5.1 / Mythos 5.1",
  ])
    await option(page, name).click();
  await expect(status).toHaveText("No reports selected; choose up to four.");
  expect(await status.evaluate((el) => el.getBoundingClientRect().height)).toBe(
    height,
  );
  await expect(page.getByText("Select a report to begin.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("reduced motion shows every bar at its final length and removes deselected bars at once", async ({
  page,
}) => {
  const errors = await open(page, "", { still: false });
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await page.goto("/?view=releases&domain=coding");
      await expect(page.locator(".release-bar-row").first()).toBeVisible();
      const final = () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(".release-bar-fill"),
          ].every((fill) => {
            const cs = getComputedStyle(fill);
            return (
              cs.clipPath === "none" &&
              cs.scale === "none" &&
              cs.transform === "none" &&
              fill.getAnimations().length === 0
            );
          }),
        );
      expect(await final()).toBe(true);
      await checkpoint("arrival");
      await option(page, "Muse Spark 1.3").click();
      expect(await final()).toBe(true);
      await checkpoint("chosen");
      await option(page, "Muse Spark 1.3").click();
      const gone = await page.evaluate(
        () =>
          new Promise<number>((resolve) =>
            requestAnimationFrame(() =>
              resolve(
                document.querySelectorAll('.release-bar-track[data-slot="4"]')
                  .length,
              ),
            ),
          ),
      );
      expect(gone).toBe(0);
      await checkpoint("dropped");
      await page.getByRole("button", { name: "Show all records" }).click();
      expect(await final()).toBe(true);
      await checkpoint("scope");
    },
    {
      probes: [
        {
          selector: ".release-bars .ev-head",
          kind: "attr",
          attr: "data-scale-max",
        },
        { selector: ".release-bar-track strong" },
      ],
    },
  );
  expect(errors).toEqual([]);
});
