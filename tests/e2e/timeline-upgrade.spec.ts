import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  // The timeline counts what the public can use.
  fixtureOpenObservations as fixtureObservations,
  fixtureSources,
  fixtureTimelineEnd,
} from "../score-fixture";
import {
  amberPixels,
  amberScan,
  contrastOf,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// The publication timeline under Model scores as a replay dateline: one stem
// per report date on a true-date ruler, a count head that contains its
// tallest stack, an Undated bin after a "≈" break, handles in a lane of their
// own, and a replay that borrows Compare's report only while it runs.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const ROOT = ".timeline-v2";
/** The report dates open, over every model: old ones are hidden by default. */
const PAGE = "/dashboard?view=models&replay=1&released=all";
/**
 * The page opens on what new models can do, so the timeline stands well down
 * it. These cases keep its behaviour where nothing stands above it.
 */
const nothingAbove = (page: Page) =>
  page.addStyleTag({
    content: ".mr, .mr-wait { display: none !important; }",
  });
const DAY = 86_400_000;
const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;

/* ---- Expectations, derived from the committed payloads ---------------- */
const dated = fixtureSources.filter((s) => s.publishedAt);
const undated = fixtureSources.filter((s) => !s.publishedAt);
const dateOf = new Map(fixtureSources.map((s) => [s.id, s.publishedAt]));
const reportDates = [...new Set(dated.map((s) => s.publishedAt!))].sort();
const numericOn = (date: string) =>
  fixtureObservations.filter(
    (o) => o.value !== null && dateOf.get(o.sourceId) === date,
  ).length;
const cellsOn = (date: string) =>
  fixtureObservations.filter((o) => dateOf.get(o.sourceId) === date).length;
const undatedIds = new Set(undated.map((s) => s.id));
const undatedNumeric = fixtureObservations.filter(
  (o) => o.value !== null && undatedIds.has(o.sourceId),
).length;
const undatedCells = fixtureObservations.filter((o) =>
  undatedIds.has(o.sourceId),
).length;
const firstDay = Math.min(
  ...fixtureObservations.flatMap((o) => (o.date ? [dayOf(o.date)] : [])),
  dayOf("2026-07-09"),
);
const lastDay = dayOf(fixtureTimelineEnd);
const spanDays = lastDay - firstDay + 1;
const fixtureNumeric = fixtureObservations.filter(
  (o) => o.value !== null,
).length;
const numericOf = (id: string) =>
  fixtureObservations.filter((o) => o.sourceId === id && o.value !== null)
    .length;
/** A dated report the replay never lends: on a shared date, not the fullest. */
const neverLent = dated.find((s) => {
  const peers = dated.filter((p) => p.publishedAt === s.publishedAt);
  return (
    peers.length > 1 &&
    numericOf(s.id) < Math.max(...peers.map((p) => numericOf(p.id)))
  );
})!;
/**
 * The report Compare is offered for a window (no tray, no benchmark named):
 * the newest report dated inside it with a numeric cell, and on a shared
 * date the one with the most.
 */
const lendFor = (start: string, end: string) =>
  dated
    .filter(
      (s) =>
        s.publishedAt! >= start && s.publishedAt! <= end && numericOf(s.id) > 0,
    )
    .sort((a, b) =>
      a.publishedAt === b.publishedAt
        ? numericOf(b.id) - numericOf(a.id)
        : b.publishedAt!.localeCompare(a.publishedAt!),
    )[0];
const nameOf = (id: string) => fixtureSources.find((s) => s.id === id)!.name;
/** Benchmark names, read from the committed payloads as the fixture reads them. */
const benchmarkNames = new Map<string, string>(
  readdirSync(resolve("data/scores"))
    .filter((name) => name.endsWith(".json"))
    .flatMap(
      (name) =>
        (JSON.parse(readFileSync(resolve("data/scores", name), "utf8"))
          .benchmarks ?? []) as {
          id: string;
          name: string;
        }[],
    )
    .map((b) => [b.id, b.name]),
);
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const dayWords = (day: number, year = true) => {
  const d = new Date(day * DAY);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ""}`;
};

async function open(
  page: Page,
  {
    width = 1440,
    height = 1000,
    theme = "dark",
    still = true,
  }: {
    width?: number;
    height?: number;
    theme?: "dark" | "light";
    still?: boolean;
  } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.emulateMedia({
    reducedMotion: still ? "reduce" : "no-preference",
  });
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem("unibench-theme-v2", theme);
    } catch {
      /* Storage may be unavailable; the attribute below still applies. */
    }
  }, theme);
  await page.goto(PAGE);
  await expect(page.getByLabel("Score source report")).toBeVisible();
  if (theme === "light")
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "light"),
    );
  await page.locator(ROOT).scrollIntoViewIfNeeded();
  await expect(page.locator(".timeline-v2-stem")).toHaveCount(
    reportDates.length,
  );
  return errors;
}

/** The track's box and each stem's centre, in page pixels. */
/** A mark's screenshot read in its own ink: per pixel row from its first
    ink to its last, how many pixels are drawn in the mark's colour, and the
    columns its ink spans on the rows between those two. */
async function inkProfile(page: Page, selector: string) {
  const mark = page.locator(selector);
  const { ink, width } = await mark.evaluate((el) => ({
    ink: getComputedStyle(el).color,
    width: el.getBoundingClientRect().width,
  }));
  const png = (await mark.screenshot()).toString("base64");
  const rows = await page.evaluate(
    async ([png, ink]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const [r, g, b] = ink.match(/[\d.]+/g)!.map(Number);
      const rows: { n: number; left: number; right: number }[] = [];
      for (let y = 0; y < canvas.height; y++) {
        const row = { n: 0, left: Infinity, right: -Infinity };
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4;
          if (
            Math.abs(data[i] - r) <= 24 &&
            Math.abs(data[i + 1] - g) <= 24 &&
            Math.abs(data[i + 2] - b) <= 24
          ) {
            row.n++;
            row.left = Math.min(row.left, x);
            row.right = Math.max(row.right, x);
          }
        }
        rows.push(row);
      }
      return rows;
    },
    [png, ink] as const,
  );
  const drawn = rows.slice(
    rows.findIndex((row) => row.n > 0),
    rows.findLastIndex((row) => row.n > 0) + 1,
  );
  const inner = drawn.slice(1, -1).filter((row) => row.n > 0);
  return {
    width,
    rows: drawn.map((row) => row.n),
    span:
      Math.max(...inner.map((row) => row.right)) -
      Math.min(...inner.map((row) => row.left)) +
      1,
  };
}

async function geometry(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };
    const lane = document.querySelector(".timeline-v2-stems")!;
    return {
      lane: box(lane),
      stems: [
        ...document.querySelectorAll<HTMLElement>(".timeline-v2-stem"),
      ].map((el) => ({
        date: el.dataset.date!,
        count: Number(el.dataset.count),
        inWindow: el.hasAttribute("data-in-window"),
        ...box(el),
        caps: [...el.querySelectorAll<HTMLElement>(".timeline-v2-cap")].map(
          (cap) => ({
            state: cap.dataset.state!,
            height: cap.getBoundingClientRect().height,
          }),
        ),
      })),
      bin: box(document.querySelector(".timeline-v2-bin-stem")!),
    };
  });
}

/**
 * Where each range thumb is drawn. A thumb is a pseudo-element, so its box
 * comes from its input: the thumb's centre travels from half a thumb inside
 * the input's left edge to half a thumb inside its right edge.
 */
async function thumbs(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>(".timeline-v2-slider")].map(
      (input) => {
        const r = input.getBoundingClientRect();
        const width = parseFloat(
          getComputedStyle(input).getPropertyValue("--thumb-w"),
        );
        const min = Number(input.min);
        const max = Number(input.max);
        const t = (Number(input.value) - min) / (max - min);
        const left = r.left + t * (r.width - width);
        // The thumb hangs 7px under the lane's top and is 20px tall.
        const top = r.top + 7;
        const centre = { x: left + width / 2, y: top + 10 };
        const hit = document.elementFromPoint(centre.x, centre.y);
        return {
          name: input.getAttribute("aria-label")!,
          rect: { left, right: left + width, top, bottom: top + 20 },
          input: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
          centre,
          hitsInput:
            hit === input ||
            hit?.classList.contains("timeline-v2-slider") === true,
        };
      },
    ),
  );
}

/**
 * The ink of each glyph a date field draws, as its strongest contrast with
 * the field's ground. The field's parts (day, month, year) live in the
 * browser's own shadow tree, where a computed style cannot reach, so the
 * pixels are read: each run of columns that differ from the ground is one
 * glyph (or the picker icon), and its strongest pixel is its ink.
 */
async function dateFieldInk(page: Page, name: string) {
  const png = await page.getByLabel(name).screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const g = canvas.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const lum = (i: number) => {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(d[i]) + 0.7152 * f(d[i + 1]) + 0.0722 * f(d[i + 2]);
    };
    // The field's ground, sampled at its middle row's first pixel (inside
    // its padding, where nothing is drawn).
    const ground = lum(Math.floor(img.height / 2) * img.width * 4 + 4);
    const ratio = (l: number) =>
      (Math.max(l, ground) + 0.05) / (Math.min(l, ground) + 0.05);
    const columns: number[] = [];
    for (let x = 0; x < img.width; x++) {
      let best = 1;
      for (let y = 0; y < img.height; y++)
        best = Math.max(best, ratio(lum((y * img.width + x) * 4)));
      columns.push(best);
    }
    const glyphs: number[] = [];
    let run = 0;
    for (const c of [...columns, 1]) {
      if (c >= 1.5) run = Math.max(run, c);
      else if (run) {
        glyphs.push(Math.round(run * 100) / 100);
        run = 0;
      }
    }
    return glyphs;
  }, png.toString("base64"));
}

const intersects = (
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/* ---- 1 ----------------------------------------------------------------- */

test("one stem per report date and an undated bin account for every numeric cell", async ({
  page,
}) => {
  const errors = await open(page);
  const stems = await geometry(page);
  expect(stems.stems.map((s) => s.date)).toEqual(reportDates);
  expect(stems.stems.map((s) => s.count)).toEqual(reportDates.map(numericOn));
  const bin = page.locator(".timeline-v2-bin");
  await expect(bin).toHaveAttribute("data-numeric", String(undatedNumeric));
  await expect(bin).toHaveAttribute("data-reports", String(undated.length));
  expect(undatedNumeric).toBe(399);
  expect(undated.length).toBe(6);
  // Counts may be summed: every numeric cell is on a stem or in the bin.
  expect(stems.stems.reduce((n, s) => n + s.count, 0) + undatedNumeric).toBe(
    fixtureNumeric,
  );
  await expect(page.locator(".timeline-v2-bin-label")).toHaveText(
    `Undated · ${undated.length} reports · ${undatedNumeric} numeric`,
  );

  // Cells without a number keep their kind in the caps.
  const kinds = (date: string) => {
    const t: Record<string, number> = {};
    for (const o of fixtureObservations.filter(
      (o) => o.value === null && dateOf.get(o.sourceId) === date,
    )) {
      const state =
        o.displayValue === "Not numerically labeled"
          ? "unlabeled-chart-point"
          : o.displayValue.startsWith("N/A")
            ? "not-applicable"
            : "not-reported";
      t[state] = (t[state] ?? 0) + 1;
    }
    return Object.keys(t).sort();
  };
  for (const stem of stems.stems)
    expect(stem.caps.map((c) => c.state).sort(), stem.date).toEqual(
      kinds(stem.date),
    );
  // On a 1x screen each kind keeps its form however narrow the stem (2px at
  // 390, 3.5px at 768): the hollow cap is an outline with ground inside
  // (a closed box, or a bracket where only one side fits), never a line
  // floating above its stem; the dashed cap breaks along its height and is
  // never narrower than its stem.
  expect(await page.evaluate(() => devicePixelRatio)).toBe(1);
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator(ROOT).scrollIntoViewIfNeeded();
    const hollow = await inkProfile(
      page,
      '.timeline-v2-stem[data-date="2026-07-09"] .timeline-v2-cap[data-state="not-reported"]',
    );
    expect(hollow.rows.length, `hollow cap at ${width}`).toBeGreaterThan(6);
    expect(
      hollow.rows,
      `hollow cap at ${width}: no row without ink`,
    ).not.toContain(0);
    const inner = hollow.rows.slice(1, -1);
    expect(
      Math.max(...inner),
      `hollow cap at ${width}: ground inside`,
    ).toBeLessThan(Math.min(hollow.rows[0], hollow.rows.at(-1)!));
    const dashed = await inkProfile(
      page,
      '.timeline-v2-stem[data-date="2026-09-02"] .timeline-v2-cap[data-state="unlabeled-chart-point"]',
    );
    expect(dashed.rows, `dashed cap at ${width}: breaks`).toContain(0);
    expect(
      dashed.span,
      `dashed cap at ${width}: as wide as its stem`,
    ).toBeGreaterThanOrEqual(Math.round(dashed.width));
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Same-day reports stack in one stem, one segment each.
  for (const date of reportDates) {
    const reports = dated.filter(
      (s) =>
        s.publishedAt === date &&
        fixtureObservations.some(
          (o) => o.sourceId === s.id && o.value !== null,
        ),
    ).length;
    await expect(
      page.locator(`.timeline-v2-stem[data-date="${date}"] .timeline-v2-seg`),
      date,
    ).toHaveCount(reports);
  }

  // The bin mirrors Model scores' checkbox: excluded is a ghost with a word.
  await page.getByLabel("Include undated sources").uncheck();
  await expect(page.locator(".timeline-v2-bin-label")).toHaveText(
    `Undated · ${undated.length} reports · ${undatedNumeric} numeric · excluded`,
  );
  await expect(bin).not.toHaveAttribute("data-included", /.*/);
  await expect(page.locator(".timeline-v2-bin-stem")).not.toHaveAttribute(
    "data-in-window",
    /.*/,
  );
  // A ghost, not a solid stem: the same height, drawn as rungs of its ink,
  // so it does not read as one more out-of-window stem.
  const ghost = await page.locator(".timeline-v2-bin-stem").evaluate((el) => ({
    stem: getComputedStyle(el).backgroundImage,
    segs: [...el.querySelectorAll(".timeline-v2-seg")].map(
      (seg) => getComputedStyle(seg).backgroundColor,
    ),
  }));
  expect(ghost.stem).toMatch(/^repeating-linear-gradient/);
  for (const seg of ghost.segs) expect(seg).toBe("rgba(0, 0, 0, 0)");
  await page.getByLabel("Include undated sources").check();
  await expect(page.locator(".timeline-v2-bin-stem")).toHaveAttribute(
    "data-in-window",
    "true",
  );
  await expect(page.locator(".timeline-v2-bin-stem")).toHaveCSS(
    "background-image",
    "none",
  );

  // Report-date chips name their date and report; the row is a group with
  // an edge fade; the visible text stays the date.
  const chips = page.getByRole("group", {
    name: "Jump to a source publication",
  });
  await expect(chips).toHaveClass(/edge-fade-x/);
  await expect(
    chips.getByRole("button", {
      name: "9 Jul 2026 · OpenAI GPT-5.6 launch comparison",
      exact: true,
    }),
  ).toHaveText("9 Jul");
  for (const date of reportDates) {
    const names = dated
      .filter((s) => s.publishedAt === date)
      .map((s) => s.name);
    await expect(
      chips.getByRole("button", {
        name: `${dayWords(dayOf(date))} · ${names.join(" · ")}`,
        exact: true,
      }),
    ).toHaveCount(1);
  }
  await expect(page.locator(".timeline-v2-rail")).toHaveAttribute(
    "role",
    "group",
  );

  // The front's flag names the window's newest report date and its count,
  // also when the window ends between report dates.
  const flag = page.locator(".timeline-v2-flag");
  const newest = reportDates.at(-1)!;
  await expect(flag).toHaveText(
    `${dayWords(dayOf(newest), false)} · ${numericOn(newest)} numeric`,
  );
  const between = "2026-08-15";
  const front = reportDates.filter((d) => d <= between).at(-1)!;
  expect(front).not.toBe(between);
  await page.getByLabel("Publication window end date").fill(between);
  await expect(flag).toHaveText(
    `${dayWords(dayOf(front), false)} · ${numericOn(front)} numeric`,
  );
  await expect(flag).toHaveAttribute("data-date", front);
  // A window with no report date carries no flag.
  await page.getByLabel("Publication window start date").fill("2026-06-05");
  await page.getByLabel("Publication window end date").fill("2026-06-06");
  await expect(flag).toHaveCount(0);
  await expect(page.locator(".timeline-v2-pole")).toHaveCount(0);
  await page.getByRole("button", { name: "All history", exact: true }).click();

  // "Last 30 days" says which thirty.
  await expect(page.locator(".timeline-v2-range-words")).toHaveText(
    `${dayWords(lastDay - 29, false)} – ${dayWords(lastDay, false)} · to the newest report`,
  );

  // The list equivalent names every report, and a page without a table in words.
  await page.getByText("Show report dates as a list").click();
  const list = page.locator(".timeline-v2-list li");
  await expect(list).toHaveCount(fixtureSources.length);
  await expect(list.filter({ hasText: "Qwen3.8-Max-0902" })).toContainText(
    "no benchmark table on the retrieved page",
  );
  await expect(list.filter({ hasText: "Gemini 3.8 Flash" })).toContainText(
    "57 plotted without a number",
  );
  expect(errors).toEqual([]);
});

/* ---- 2 ----------------------------------------------------------------- */

for (const width of [390, 1024, 1440]) {
  test(`handles live in their own lane and never cover a stem (${width})`, async ({
    page,
  }) => {
    await open(page, { width });
    const check = async (label: string) => {
      const { stems, bin } = await geometry(page);
      const handles = await thumbs(page);
      for (const handle of handles) {
        // The thumb is really there, inside its input's lane.
        expect(handle.hitsInput, `${label} ${handle.name}`).toBe(true);
        expect(handle.rect.bottom).toBeLessThanOrEqual(
          handle.input.bottom + 0.5,
        );
        for (const stem of [...stems, { date: "undated", ...bin }]) {
          expect(
            intersects(handle.rect, stem),
            `${label}: ${handle.name} covers the ${stem.date} stem`,
          ).toBe(false);
          // The whole lane sits under every stem's baseline.
          expect(handle.input.top).toBeGreaterThanOrEqual(stem.bottom - 0.5);
        }
      }
      // Stems of two report dates never touch, and stay at least 2px wide.
      const sorted = [...stems].sort((a, b) => a.left - b.left);
      for (let i = 1; i < sorted.length; i++)
        expect(sorted[i].left, `${label} ${sorted[i].date}`).toBeGreaterThan(
          sorted[i - 1].right,
        );
      if (width >= 390)
        for (const stem of stems)
          expect(stem.width, `${label} ${stem.date}`).toBeGreaterThanOrEqual(
            1.99,
          );
      // No text is drawn over a stem, a cap or another text.
      expect(
        await overlaps(page, ".timeline-v2-chart", {
          marks: ".timeline-v2-seg, .timeline-v2-cap",
          texts:
            ".timeline-v2-head-label, .timeline-v2-month-label, .timeline-v2-day-label, .timeline-v2-words > span, .timeline-v2-break, .timeline-v2-flag",
          ground: ".timeline-v2-month-label[data-thin]",
        }),
        label,
      ).toEqual([]);
      // The front's flag stays on the track, and its pole stands on the
      // newest in-window stem's centre, from the flag's frame down to just
      // above that stack, crossing no stem and no cap.
      const front = await page.evaluate(() => {
        const box = (el: Element) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        const flag = document.querySelector(".timeline-v2-flag");
        const pole = document.querySelector(".timeline-v2-pole");
        const stems = [
          ...document.querySelectorAll<HTMLElement>(
            ".timeline-v2-stem[data-in-window]",
          ),
        ];
        const stem = stems.at(-1);
        return flag && pole && stem
          ? {
              flag: box(flag),
              pole: box(pole),
              stem: {
                x: (box(stem).left + box(stem).right) / 2,
                top: Math.min(
                  box(stem).top,
                  ...[...stem.querySelectorAll(".timeline-v2-cap")].map(
                    (c) => box(c).top,
                  ),
                ),
              },
              marks: [
                ...document.querySelectorAll(
                  ".timeline-v2-seg, .timeline-v2-cap",
                ),
              ].map(box),
            }
          : null;
      });
      expect(front, label).not.toBeNull();
      const lane = (await geometry(page)).lane;
      expect(front!.flag.left).toBeGreaterThanOrEqual(lane.left - 0.5);
      expect(front!.flag.right).toBeLessThanOrEqual(lane.right + 0.5);
      const poleX = (front!.pole.left + front!.pole.right) / 2;
      expect(Math.abs(poleX - front!.stem.x), label).toBeLessThanOrEqual(1);
      expect(front!.pole.left).toBeGreaterThanOrEqual(front!.flag.left - 0.5);
      expect(front!.pole.right).toBeLessThanOrEqual(front!.flag.right + 0.5);
      expect(
        Math.abs(front!.pole.top - front!.flag.bottom),
        label,
      ).toBeLessThanOrEqual(1);
      expect(front!.pole.bottom).toBeLessThan(front!.stem.top);
      for (const mark of front!.marks)
        expect(intersects(front!.pole, mark), label).toBe(false);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width + 1);
    };
    await check("all history");
    // Move the window into the middle: a few keyboard steps on each handle
    // (every press re-renders Model scores, so the rest of the way is typed
    // into the date fields), and each handle stays in its lane.
    const startHandle = page.getByRole("slider", {
      name: "Timeline start",
      exact: true,
    });
    await startHandle.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await expect(page.getByLabel("Publication window start date")).toHaveValue(
      "2026-06-04",
    );
    const endHandle = page.getByRole("slider", {
      name: "Timeline end",
      exact: true,
    });
    await endHandle.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
    await expect(page.getByLabel("Publication window end date")).toHaveValue(
      "2026-09-07",
    );
    await check("near the ends");
    await page.getByLabel("Publication window start date").fill("2026-07-09");
    await page.getByLabel("Publication window end date").fill("2026-08-21");
    await check("mid window");
    // One day: the two handles bracket it and still stay off every stem.
    await page.getByLabel("Publication window start date").fill("2026-07-30");
    await page.getByLabel("Publication window end date").fill("2026-07-30");
    await check("one day");
    // Text floor, targets and focus rings in the timeline.
    expect(await textFloor(page, ROOT)).toEqual([]);
    expect(await targets(page, ROOT)).toEqual([]);

    // The report dates wrap instead of scrolling: every date is on screen,
    // nothing fades, and no ancestor up to the panel can cut a focus ring.
    const row = await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>(".timeline-v2-events")!;
      const panel = document
        .querySelector(".timeline-v2")!
        .getBoundingClientRect();
      const clips: string[] = [];
      for (
        let el: HTMLElement | null = row;
        el && !el.matches(".timeline-v2");
        el = el.parentElement
      ) {
        const css = getComputedStyle(el);
        if (css.overflowX !== "visible" || css.overflowY !== "visible")
          clips.push(`${el.className} overflow`);
        if (
          css.maskImage !== "none" ||
          (css as CSSStyleDeclaration & { webkitMaskImage?: string })
            .webkitMaskImage !== "none"
        )
          clips.push(`${el.className} mask`);
      }
      return {
        scroll: row.scrollWidth - row.clientWidth,
        clips,
        chips: [...row.querySelectorAll("button")].map((b) => {
          const r = b.getBoundingClientRect();
          // The 4px ring must fit inside the panel.
          return (
            r.left - 4 >= panel.left &&
            r.right + 4 <= panel.right &&
            r.right <= innerWidth
          );
        }),
      };
    });
    expect(row.scroll).toBeLessThanOrEqual(1);
    expect(row.clips).toEqual([]);
    expect(row.chips).toHaveLength(reportDates.length);
    expect(row.chips.every(Boolean)).toBe(true);
  });
}

/* ---- 3 ----------------------------------------------------------------- */

for (const width of [320, 390, 1024, 1440, 1920]) {
  test(`the month axis prints first-of-month ticks where the stems are (${width})`, async ({
    page,
  }) => {
    await open(page, { width });
    const axis = await page.evaluate(() => {
      const lane = document
        .querySelector(".timeline-v2-stems")!
        .getBoundingClientRect();
      const ruler = document
        .querySelector(".timeline-v2-axis")!
        .getBoundingClientRect();
      return {
        lane: { left: lane.left, width: lane.width },
        ruler: { left: ruler.left, right: ruler.right },
        months: [
          ...document.querySelectorAll<HTMLElement>(".timeline-v2-month"),
        ].map((m) => {
          const tick = m
            .querySelector(".timeline-v2-month-tick")!
            .getBoundingClientRect();
          const label = m.querySelector<HTMLElement>(
            ".timeline-v2-month-label",
          )!;
          const box = label.getBoundingClientRect();
          return {
            date: m.dataset.date!,
            tick: tick.left + tick.width / 2,
            label: { left: box.left, right: box.right, text: label.innerText },
            clamp: label.dataset.clamp ?? "",
            thin: label.hasAttribute("data-thin"),
            visibility: getComputedStyle(label).visibility,
          };
        }),
        stems: [
          ...document.querySelectorAll<HTMLElement>(".timeline-v2-stem"),
        ].map((s) => {
          const r = s.getBoundingClientRect();
          return { date: s.dataset.date!, x: r.left + r.width / 2 };
        }),
      };
    });
    const xOf = (date: string) =>
      axis.lane.left +
      ((dayOf(date) - firstDay + 0.5) / spanDays) * axis.lane.width;
    // Every first of a month the ruler spans, and nothing else.
    const expected: string[] = [];
    for (let d = firstDay; d <= lastDay; d++) {
      const date = new Date(d * DAY).toISOString().slice(0, 10);
      if (date.endsWith("-01")) expected.push(date);
    }
    expect(axis.months.map((m) => m.date)).toEqual(expected);
    for (const m of axis.months)
      expect(Math.abs(m.tick - xOf(m.date)), m.date).toBeLessThanOrEqual(1);
    for (const s of axis.stems)
      expect(Math.abs(s.x - xOf(s.date)), s.date).toBeLessThanOrEqual(1);
    // A stem and a month tick on the same date share one x.
    for (const m of axis.months) {
      const stem = axis.stems.find((s) => s.date === m.date);
      if (stem) expect(Math.abs(stem.x - m.tick)).toBeLessThanOrEqual(1);
    }
    // Clamped labels align an edge with their tick; thinned ones are hidden;
    // the rest stay inside the ruler and apart.
    const shown = axis.months.filter((m) => !m.thin);
    for (const m of axis.months) {
      if (m.clamp === "start")
        expect(Math.abs(m.label.left - m.tick), m.date).toBeLessThanOrEqual(1);
      if (m.clamp === "end")
        expect(Math.abs(m.label.right - m.tick), m.date).toBeLessThanOrEqual(1);
      if (m.thin) expect(m.visibility).toBe("hidden");
    }
    for (const m of shown) {
      expect(m.label.left).toBeGreaterThanOrEqual(axis.ruler.left - 0.5);
      expect(m.label.right).toBeLessThanOrEqual(axis.ruler.right + 0.5);
    }
    for (let i = 1; i < shown.length; i++)
      expect(shown[i].label.left).toBeGreaterThan(shown[i - 1].label.right);
    // Every month is named; the first carries the year where it fits.
    expect(shown.length).toBe(axis.months.length);
    expect(axis.months[0].label.text).toMatch(/^[A-Z][a-z]{2}( \d{4})?$/);
    if (width >= 390) expect(axis.months[0].label.text).toMatch(/ \d{4}$/);

    // The report dates on the ruler: a tick under each stem and its day of
    // the month, one label for dates too close to name apart, never across
    // a month: a run of consecutive dates as a range ("12–13"), dates apart
    // joined by a dot ("12–13·20–21"), never a span through days without a
    // report. A phone ruler too short for that leaves the dates to the
    // chips, which then print each month once.
    const days = await page.evaluate(() => {
      const axis = document.querySelector<HTMLElement>(".timeline-v2-axis")!;
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      return {
        on: axis.hasAttribute("data-days"),
        compact: document
          .querySelector(".timeline-v2-events")!
          .hasAttribute("data-compact"),
        ticks: [...axis.querySelectorAll(".timeline-v2-day-tick")].map((t) => {
          const r = t.getBoundingClientRect();
          return r.left + r.width / 2;
        }),
        labels: [
          ...axis.querySelectorAll<HTMLElement>(".timeline-v2-day-label"),
        ].map((l) => ({
          text: l.textContent!,
          dates: l.dataset.dates!.split(" "),
          inWindow: l.hasAttribute("data-in-window"),
          ...box(l),
        })),
        months: [
          ...axis.querySelectorAll(".timeline-v2-month-label:not([data-thin])"),
        ].map(box),
      };
    });
    if (width >= 1024) expect(days.on, "dates named on the ruler").toBe(true);
    if (!days.on) {
      expect(days.labels).toEqual([]);
      expect(days.ticks).toEqual([]);
      expect(days.compact).toBe(true);
    } else {
      expect(days.ticks).toHaveLength(reportDates.length);
      reportDates.forEach((date, i) =>
        expect(Math.abs(days.ticks[i] - xOf(date)), date).toBeLessThanOrEqual(
          1,
        ),
      );
      expect(days.labels.flatMap((l) => l.dates)).toEqual(reportDates);
      for (const l of days.labels) {
        const dom = l.dates.map((d) => Number(d.slice(8)));
        expect(new Set(l.dates.map((d) => d.slice(0, 7))).size, l.text).toBe(1);
        const runs: number[][] = [];
        for (const d of dom)
          if (runs.length && d === runs.at(-1)!.at(-1)! + 1)
            runs.at(-1)!.push(d);
          else runs.push([d]);
        expect(l.text).toBe(
          runs
            .map((r) => (r.length > 1 ? `${r[0]}–${r.at(-1)}` : `${r[0]}`))
            .join("·"),
        );
        // Under its own ticks: centred on them, or held inside the ruler.
        const mid = (xOf(l.dates[0]) + xOf(l.dates.at(-1)!)) / 2;
        const centre = (l.left + l.right) / 2;
        if (l.left > axis.ruler.left + 0.5 && l.right < axis.ruler.right - 0.5)
          expect(Math.abs(centre - mid), l.text).toBeLessThanOrEqual(1);
        expect(l.left).toBeGreaterThanOrEqual(axis.ruler.left - 0.5);
        expect(l.right).toBeLessThanOrEqual(axis.ruler.right + 0.5);
        expect(l.left, l.text).toBeLessThanOrEqual(xOf(l.dates.at(-1)!) + 1);
        expect(l.right, l.text).toBeGreaterThanOrEqual(xOf(l.dates[0]) - 1);
        // All history: every date is in the window.
        expect(l.inWindow).toBe(true);
      }
      for (let i = 1; i < days.labels.length; i++)
        expect(
          days.labels[i].left - days.labels[i - 1].right,
        ).toBeGreaterThanOrEqual(4);
      // Two separate rows: no day label meets a month label.
      for (const l of days.labels)
        for (const m of days.months)
          expect(intersects(l, m), `${l.text} meets a month`).toBe(false);
    }

    // The rule ends inside its panel: no line crosses the page.
    const rule = await page.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect();
      const axis = document.querySelector(".timeline-v2-axis")!;
      return {
        beyond: ["::before", "::after"].map(
          (part) => getComputedStyle(axis, part).content,
        ),
        left:
          box(axis).left - box(document.querySelector(".timeline-v2")!).left,
        right:
          box(document.querySelector(".timeline-v2")!).right - box(axis).right,
      };
    });
    expect(rule.beyond).toEqual(["none", "none"]);
    expect(rule.left).toBeGreaterThanOrEqual(0);
    expect(rule.right).toBeGreaterThanOrEqual(0);
    // No page-level horizontal scroll at any width.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
    // The old 12.5% gridlines are gone: the rail carries no background image.
    expect(
      await page
        .locator(".timeline-v2-rail")
        .evaluate((el) => getComputedStyle(el).backgroundImage),
    ).toBe("none");
  });
}

/* ---- 4 ----------------------------------------------------------------- */

/**
 * The replay contract (TL-5): from end = start, Compare always shows a report
 * dated inside the window, the replay steps one report date at a time and
 * never stops by itself before the newest one, and the reader's report and
 * URL come back on Pause and at the end. A report the reader picks during a
 * replay is kept, and the window holds where they picked it. `slow` runs it
 * on a page whose CPU is slowed fourfold, so every step's transition commits
 * late: the case where a replay used to mistake its own late step for the
 * reader's choice and keep a borrowed report.
 */
async function replayContract(page: Page, slow: boolean) {
  const errors = await open(page, { still: false });
  if (slow) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  const select = page.getByLabel("Score source report");
  const through = page.getByLabel("Publication window end date");
  const readerSource = await select.inputValue();
  const readerDate = dateOf.get(readerSource)!;
  const start = await page
    .getByLabel("Publication window start date")
    .inputValue();
  await through.fill(start);
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");

  // Every commit, not only the samples: a recorder notes each window end
  // and report the page shows, and whether Compare ever shows its empty state.
  await page.evaluate(() => {
    const read = () => ({
      end: (
        document.querySelector(
          '[aria-label="Publication window end date"]',
        ) as HTMLInputElement
      ).value,
      source: (
        document.querySelector(
          '[aria-label="Score source report"]',
        ) as HTMLSelectElement
      ).value,
      empty: [...document.querySelectorAll("h3")].some(
        (h) => h.textContent === "No reported values in this window",
      ),
    });
    const seen = [read()];
    const w = window as Window & {
      __replaySeen?: typeof seen;
      __replayStop?: () => void;
    };
    w.__replaySeen = seen;
    const observer = new MutationObserver(() => {
      const now = read();
      const last = seen.at(-1)!;
      if (
        now.end !== last.end ||
        now.source !== last.source ||
        now.empty !== last.empty
      )
        seen.push(now);
    });
    observer.observe(
      document.querySelector(".model-workspace") ?? document.body,
      {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      },
    );
    w.__replayStop = () => observer.disconnect();
  });

  // From end = start, every 200ms: Compare shows a report dated inside the
  // window, never the empty state, and the replay is still playing.
  const samples = await sampleFrames(
    page,
    () => ({
      empty: [...document.querySelectorAll("h3")].some(
        (h) => h.textContent === "No reported values in this window",
      ),
      end: (
        document.querySelector(
          '[aria-label="Publication window end date"]',
        ) as HTMLInputElement
      ).value,
      source: (
        document.querySelector(
          '[aria-label="Score source report"]',
        ) as HTMLSelectElement
      ).value,
      status: document.querySelector(".timeline-v2-readout")?.textContent ?? "",
      replay: (document.querySelector(".timeline-v2") as HTMLElement).dataset
        .replay,
    }),
    {
      every: 200,
      for: slow ? 5000 : 3000,
      trigger: () =>
        (
          document.querySelector(".timeline-v2-play") as HTMLButtonElement
        ).click(),
    },
  );
  // The sampler keeps its 200ms pace only while the page lets it; a busy
  // page thins the samples, and the recorder above still sees every commit.
  expect(samples.at(-1)!.t).toBeGreaterThanOrEqual(slow ? 5000 : 3000);
  expect(samples.length).toBeGreaterThan(5);
  for (const { t, value } of samples) {
    expect(value.empty, `empty at ${t}ms`).toBe(false);
    const date = dateOf.get(value.source);
    expect(date, `${value.source} is dated`).toBeTruthy();
    expect(
      date! <= value.end && date! >= start,
      `${value.source} at ${t}ms`,
    ).toBe(true);
    // The polite status reads the window's end and its reports.
    const reports = dated.filter(
      (s) => s.publishedAt! >= start && s.publishedAt! <= value.end,
    ).length;
    expect(value.status).toBe(
      `Through ${dayWords(dayOf(value.end))} · ${reports} ${reports === 1 ? "report" : "reports"}`,
    );
  }
  // Once playing, it never stops by itself before the newest report date.
  const from = samples.findIndex((s) => s.value.replay === "playing");
  expect(from).toBeGreaterThanOrEqual(0);
  expect(from).toBeLessThanOrEqual(1);
  for (const { t, value } of samples.slice(from))
    expect(value.replay, `replay state at ${t}ms`).toBe("playing");
  // Every commit: never the empty state; every report shown is dated inside
  // the window shown with it; the end stepped through report dates only, in
  // order, skipping none.
  const seen = (
    await page.evaluate(() => {
      const w = window as Window & {
        __replaySeen?: { end: string; source: string; empty: boolean }[];
        __replayStop?: () => void;
      };
      w.__replayStop!();
      return w.__replaySeen!;
    })
  ).slice(1);
  expect(seen.length).toBeGreaterThan(1);
  for (const { end, source, empty } of seen) {
    expect(empty, `empty with ${source} through ${end}`).toBe(false);
    const date = dateOf.get(source)!;
    expect(date <= end && date >= start, `${source} through ${end}`).toBe(true);
  }
  const ends = [...new Set(seen.map((s) => s.end))];
  expect(ends.length).toBeGreaterThan(1);
  expect(ends).toEqual(reportDates.slice(0, ends.length));
  for (const end of new Set(samples.map((s) => s.value.end)))
    expect(ends).toContain(end);
  await expect(page.locator(".timeline-v2-readout")).toHaveAttribute(
    "role",
    "status",
  );

  // Pause: the window holds and the reader's report comes back, URL too.
  await page
    .getByRole("button", { name: "Pause timeline playback", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Play timeline", exact: true }),
  ).toBeVisible();
  const paused = await through.inputValue();
  await expect(select).toHaveValue(readerSource);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("scoreSource"))
    .toBe(readerSource);
  await page.waitForTimeout(1500);
  await expect(through).toHaveValue(paused);
  await expect(select).toHaveValue(readerSource);
  // The reader's report is dated after the paused window, so Compare is
  // empty, and the timeline says why and offers the way back.
  expect(readerDate > paused).toBe(true);
  const back = page.locator(".timeline-v2-back");
  await expect(back).toHaveAttribute("aria-live", "polite");
  await expect(back).toContainText(
    `Compare is back on your report, ${fixtureSources.find((s) => s.id === readerSource)!.name}, dated ${dayWords(dayOf(readerDate))}, outside this window.`,
  );
  await back
    .getByRole("button", {
      name: `Extend the window to ${dayWords(dayOf(readerDate), false)}`,
      exact: true,
    })
    .click();
  await expect(through).toHaveValue(readerDate);
  await expect(back).toBeEmpty();
  await expect(
    page.getByRole("heading", { name: "No reported values in this window" }),
  ).toHaveCount(0);

  // A replay that reaches the newest report date also gives it back.
  await page
    .getByRole("button", { name: "Play timeline", exact: true })
    .click();
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "playing");
  await expect(
    page.getByRole("button", { name: "Play timeline", exact: true }),
  ).toBeVisible({
    timeout: 45_000,
  });
  await expect(through).toHaveValue(fixtureTimelineEnd);
  await expect(select).toHaveValue(readerSource);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("scoreSource"))
    .toBe(readerSource);
  // Inside the window, the returned report needs no note.
  await expect(back).toBeEmpty();

  // Another control stopping a replay gives the report back the same way,
  // and the note speaks at once, for the window that control made. It
  // offers the window's own newest report too: what the replay showed.
  await through.fill(start);
  await page
    .getByRole("button", { name: "Play timeline", exact: true })
    .click();
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "playing");
  await page
    .getByRole("button", { name: "Next report date", exact: true })
    .click();
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");
  await expect(select).toHaveValue(readerSource);
  const stepped = await through.inputValue();
  expect(readerDate > stepped).toBe(true);
  await expect(back).toContainText(
    `Compare is back on your report, ${nameOf(readerSource)}, dated ${dayWords(dayOf(readerDate))}, outside this window.`,
  );
  const offered = lendFor(start, stepped);
  await back
    .getByRole("button", {
      name: `Show the ${dayWords(dayOf(offered.publishedAt!), false)} report, ${offered.name}`,
      exact: true,
    })
    .click();
  await expect(select).toHaveValue(offered.id);
  await expect(back).toBeEmpty();
  await expect(
    page.getByRole("heading", { name: "No reported values in this window" }),
  ).toHaveCount(0);
  await select.selectOption(readerSource);

  // A report the reader picks during a replay is theirs: it stays, the
  // replay stops, and the window holds where they picked it. The pick is a
  // report the replay never lends, so it is the reader's at any moment.
  await page.getByRole("button", { name: "All history", exact: true }).click();
  await page
    .getByRole("button", { name: "Play timeline", exact: true })
    .click();
  await expect(select).not.toHaveValue(readerSource);
  await select.selectOption(neverLent.id);
  await expect(
    page.getByRole("button", { name: "Play timeline", exact: true }),
  ).toBeVisible();
  const picked = await through.inputValue();
  await page.waitForTimeout(slow ? 2000 : 900);
  await expect(select).toHaveValue(neverLent.id);
  await expect(through).toHaveValue(picked);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("scoreSource"))
    .toBe(neverLent.id);
  // The reader's own pick is not a returned report. Dated after the held
  // window, it is still named, in plain words.
  if (neverLent.publishedAt! > picked)
    await expect(back).toContainText(
      `Compare's report, ${neverLent.name}, is dated ${dayWords(dayOf(neverLent.publishedAt!))}, outside this window.`,
    );
  else await expect(back).toBeEmpty();
  await expect(back).not.toContainText("back on your report");
  expect(errors).toEqual([]);
}

test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await replayContract(page, false);
});

test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops (slow page)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await replayContract(page, true);
});

/**
 * With a model in Compare's tray, Compare draws only that model, on one
 * benchmark of its report: the reader's, when the report has it, else the
 * first in the report's menu. So the report a replay lends must give the
 * model a number on that benchmark: the newest one in the window that does
 * (on a shared date, the fullest of those), even when a newer report in the
 * window does not. Then a number on any benchmark (what Profiles draws),
 * then the window's newest report. Compare is empty only when no report in
 * the window draws the model, and its own empty state says so.
 */
test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops (a model in Compare's tray)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const model = "claude-opus-4-8";
  const numbered = (id: string, benchmark?: string) =>
    fixtureObservations.some(
      (o) =>
        o.sourceId === id &&
        o.modelId === model &&
        o.value !== null &&
        (benchmark === undefined || o.benchmarkId === benchmark),
    );
  // Each report's benchmark menu, as Compare lists it: by name.
  const menuOf = (id: string) =>
    [
      ...new Set(
        fixtureObservations
          .filter((o) => o.sourceId === id)
          .map((o) => o.benchmarkId),
      ),
    ]
      .filter((b) => benchmarkNames.has(b))
      .sort((a, b) =>
        benchmarkNames.get(a)!.localeCompare(benchmarkNames.get(b)!),
      );
  // The model is reported on several dates, and a replay meets windows
  // whose newest report does not draw it.
  const datesWith = [
    ...new Set(dated.filter((s) => numbered(s.id)).map((s) => s.publishedAt!)),
  ].sort();
  expect(datesWith.length).toBeGreaterThanOrEqual(3);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${PAGE}&model=${model}`);
  const select = page.getByLabel("Score source report");
  await expect(select).toBeVisible();
  const reader = await select.inputValue();
  await page
    .getByRole("button", { name: "Compare this model", exact: true })
    .click();
  await expect(page.locator(".model-compare-tray")).toContainText(
    "1 / 6 models",
  );
  // The reader names Compare's benchmark: the one their report draws now.
  const evaluation = page.getByLabel("Score evaluation");
  const metric = await evaluation.inputValue();
  expect(menuOf(reader)).toContain(metric);
  await evaluation.selectOption(metric);
  const drawnOn = (id: string) => {
    const menu = menuOf(id);
    return menu.includes(metric) ? metric : menu[0];
  };
  const newestOf = (reports: typeof dated) =>
    [...reports].sort((a, b) =>
      a.publishedAt === b.publishedAt
        ? numericOf(b.id) - numericOf(a.id)
        : b.publishedAt!.localeCompare(a.publishedAt!),
    )[0];
  const within = (start: string, end: string) =>
    dated.filter((s) => s.publishedAt! >= start && s.publishedAt! <= end);
  const draws = (id: string) => numbered(id, drawnOn(id));
  const lendWith = (start: string, end: string) =>
    newestOf(within(start, end).filter((s) => draws(s.id))) ??
    newestOf(within(start, end).filter((s) => numbered(s.id))) ??
    newestOf(within(start, end))!;
  // The rule matters here: some window's newest report with the model
  // draws another benchmark, so a report further back is the one to lend.
  expect(
    reportDates.some((end) => {
      const any = newestOf(
        within(reportDates[0], end).filter((s) => numbered(s.id)),
      );
      return (
        any && !draws(any.id) && lendWith(reportDates[0], end).id !== any.id
      );
    }),
  ).toBe(true);

  const through = page.getByLabel("Publication window end date");
  const start = await page
    .getByLabel("Publication window start date")
    .inputValue();
  await through.fill(start);
  await page.locator(ROOT).scrollIntoViewIfNeeded();

  // Every commit's end and report, while the replay runs, and whether
  // Compare shows its empty state.
  await page.evaluate(() => {
    const read = () => ({
      end: (
        document.querySelector(
          '[aria-label="Publication window end date"]',
        ) as HTMLInputElement
      ).value,
      source: (
        document.querySelector(
          '[aria-label="Score source report"]',
        ) as HTMLSelectElement
      ).value,
      replay: (document.querySelector(".timeline-v2") as HTMLElement).dataset
        .replay,
      empty: [...document.querySelectorAll("h3")].some(
        (h) => h.textContent === "No reported values in this window",
      ),
    });
    const seen = [read()];
    const w = window as Window & { __traySeen?: typeof seen };
    w.__traySeen = seen;
    new MutationObserver(() => {
      const now = read();
      const last = seen.at(-1)!;
      if (
        now.end !== last.end ||
        now.source !== last.source ||
        now.replay !== last.replay ||
        now.empty !== last.empty
      )
        seen.push(now);
    }).observe(document.querySelector(".model-workspace") ?? document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
  await page
    .getByRole("button", { name: "Play timeline", exact: true })
    .click();
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "playing");
  await expect(
    page.getByRole("button", { name: "Play timeline", exact: true }),
  ).toBeVisible({
    timeout: 60_000,
  });
  const seen = (
    await page.evaluate(
      () =>
        (
          window as Window & {
            __traySeen?: {
              end: string;
              source: string;
              replay: string;
              empty: boolean;
            }[];
          }
        ).__traySeen!,
    )
  ).filter((s) => s.replay === "playing");
  expect([...new Set(seen.map((s) => s.end))]).toEqual(reportDates);
  // Every playing commit lends that report, and Compare is empty only in a
  // window where no report draws the model (before its first report).
  for (const { end, source, empty } of seen) {
    expect(source, `through ${end}`).toBe(lendWith(start, end).id);
    const drawable = within(start, end).some((s) => draws(s.id));
    expect(empty, `Compare empty through ${end}`).toBe(!drawable);
  }
  expect(seen.some((s) => !s.empty)).toBe(true);
  // The replay gave the reader's report back, URL too, and the tray is kept.
  await expect(through).toHaveValue(fixtureTimelineEnd);
  await expect(select).toHaveValue(reader);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("scoreSource"))
    .toBe(reader);
  await expect(page.locator(".model-compare-tray")).toContainText(
    "1 / 6 models",
  );
  expect(errors).toEqual([]);
});

/**
 * Each replay step redraws Compare above the timeline. A reader at the
 * timeline (they pressed Play and left the pointer there) keeps Pause under
 * the pointer at every step, even with Compare partly on screen, where the
 * browser would anchor the page in Compare. A reader who scrolls up to read
 * Compare keeps Compare still for the rest of the replay, and a scroll of
 * theirs during a replay is never undone.
 */
/**
 * Records every scroll the page asks of its own viewport while
 * `__watching` is set: the window's scroll methods (with their arguments),
 * a scroll into view (it scrolls the page too), and the root's own scroll
 * methods and scrollTop. Scrolls the test makes as the reader set
 * `__reader` and are not recorded. Where the browser anchors the page it
 * does the holding, and the timeline scrolls it only to take back the
 * browser's rounding once it adds up to a pixel (a scrollBy of a pixel or
 * so); where it does not, the timeline only scrolls it vertically by a
 * scrollBy ("window.scrollBy 0 <a number>"): down by Compare's growth, up as
 * Compare shrinks or as a stopped replay's ground goes.
 */
function spyOnPageScrolls() {
  const w = window as unknown as Record<string, unknown>;
  const own: string[] = [];
  w.__own = own;
  const note = (name: string) => {
    if (w.__watching && !w.__reader) own.push(name);
  };
  const win = window as unknown as Record<string, (...a: unknown[]) => void>;
  for (const name of ["scrollBy", "scrollTo", "scroll"]) {
    const f = win[name].bind(window);
    win[name] = (...a: unknown[]) => {
      note([`window.${name}`, ...a.map((v) => JSON.stringify(v))].join(" "));
      return f(...a);
    };
  }
  const proto = Element.prototype as unknown as Record<
    string,
    (this: Element, ...a: unknown[]) => void
  >;
  for (const name of ["scrollIntoView", "scrollBy", "scrollTo", "scroll"]) {
    const f = proto[name];
    proto[name] = function (this: Element, ...a: unknown[]) {
      if (name === "scrollIntoView" || this === document.scrollingElement)
        note(name);
      return f.apply(this, a);
    };
  }
  const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return top.get!.call(this);
    },
    set(this: Element, value: number) {
      if (this === document.scrollingElement) note("scrollTop");
      top.set!.call(this, value);
    },
  });
}

test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops (the page holds still for the reader)", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(spyOnPageScrolls);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await expect(page.getByLabel("Score source report")).toBeVisible();
  const play = page.locator(".timeline-v2-play");
  const through = page.getByLabel("Publication window end date");
  const start = await page
    .getByLabel("Publication window start date")
    .inputValue();

  /** Per frame until the replay stops: the viewport tops of `selector` and
      of the timeline, and the window's end. */
  const watch = (selector: string) =>
    page.evaluate(async (selector) => {
      const el = document.querySelector(selector)!;
      const tl = document.querySelector<HTMLElement>(".timeline-v2")!;
      const end = document.querySelector<HTMLInputElement>(
        '[aria-label="Publication window end date"]',
      )!;
      const out: { top: number; timeline: number; end: string }[] = [];
      const t0 = performance.now();
      while (
        tl.dataset.replay === "playing" &&
        performance.now() - t0 < 60_000
      ) {
        out.push({
          top: el.getBoundingClientRect().top,
          timeline: tl.getBoundingClientRect().top,
          end: end.value,
        });
        await new Promise(requestAnimationFrame);
      }
      return out;
    }, selector);
  const replay = async () => {
    await through.fill(start);
    await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");
  };

  /** Starts or stops recording the page's own scrolls; returns those made. */
  const watching = (on: boolean) =>
    page.evaluate((on) => {
      const w = window as unknown as Record<string, unknown>;
      w.__watching = on;
      return (w.__own as string[]).splice(0);
    }, on);

  // 1. The reader presses Play with Compare's chart on screen above and
  // leaves the pointer there: Pause stays under it at every step, held by
  // Compare's kept height and the browser's anchoring, not by scrolling the
  // page.
  await replay();
  await play.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await page.waitForTimeout(400);
  await watching(true);
  const compare = (await page.locator(".score-theater").boundingBox())!;
  expect(
    compare.y + compare.height,
    "Compare is partly on screen",
  ).toBeGreaterThan(40);
  const box = (await play.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const held = await watch(".timeline-v2-play");
  expect(new Set(held.map((f) => f.end)).size, "steps watched").toBeGreaterThan(
    4,
  );
  for (const f of held)
    expect(
      Math.abs(f.top - held[0].top),
      `Pause through ${f.end}`,
    ).toBeLessThanOrEqual(1);
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");
  // The replay's ground went as it stopped, and Pause stayed put.
  expect(
    await page
      .locator(".observatory-layout")
      .evaluate((el) => (el as HTMLElement).style.minHeight),
    "no height kept once the replay stops",
  ).toBe("");
  expect(
    Math.abs((await play.boundingBox())!.y - held[0].top),
    "Pause after the replay",
  ).toBeLessThanOrEqual(1);
  expect(
    (await watching(false)).filter((call) => !trimsRounding(call)),
    "the page never scrolls itself",
  ).toEqual([]);

  // 2. The reader presses Play, then wheels up to read Compare: from then
  // on Compare's selectors stay where the reader put them, and the timeline
  // below them moves instead.
  await replay();
  await play.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(400);
  await play.click();
  await page.mouse.move(700, 400);
  for (let i = 0; i < 4; i++) {
    const top = await page
      .locator(".score-selectors")
      .evaluate((el) => el.getBoundingClientRect().top);
    if (top > 140) break;
    await page.mouse.wheel(0, top - 200);
    await page.waitForTimeout(150);
  }
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "playing");
  const read = await watch(".score-selectors");
  expect(new Set(read.map((f) => f.end)).size, "steps watched").toBeGreaterThan(
    3,
  );
  for (const f of read)
    expect(
      Math.abs(f.top - read[0].top),
      `Compare through ${f.end}`,
    ).toBeLessThanOrEqual(1);
  expect(
    new Set(read.map((f) => Math.round(f.timeline))).size,
    "the timeline moves instead",
  ).toBeGreaterThan(1);
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");

  // 3. A reader's own scroll in mid-replay (a script's, as a scrollbar or an
  // assistive scroll lands) is kept to the end of the replay.
  await replay();
  await page
    .locator(ROOT)
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(400);
  await play.click();
  await page.waitForTimeout(1500);
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "playing");
  await watching(true);
  const scrolled = await page.locator(ROOT).evaluate((el) => {
    const w = window as unknown as Record<string, unknown>;
    w.__reader = true;
    window.scrollBy({ top: 300, behavior: "instant" });
    w.__reader = false;
    return el.getBoundingClientRect().top;
  });
  const after = await watch(ROOT);
  expect(after.length).toBeGreaterThan(0);
  for (const f of after)
    expect(
      Math.abs(f.timeline - scrolled),
      `timeline through ${f.end}`,
    ).toBeLessThanOrEqual(1);
  expect(await watching(false), "the page never scrolls itself").toEqual([]);
  expect(errors).toEqual([]);
});

/** Scroll anchoring off on every element: a browser without it (WebKit). */
const NO_ANCHORING =
  "*, *::before, *::after { overflow-anchor: none !important; }";

/** A page scroll the timeline made where the browser does not anchor: a
    vertical scrollBy, which follows Compare's growth down, or its shrinking
    or a stopped replay's ground up (the control's own position is checked
    frame by frame, so each one kept the screen as it was). */
const followsGrowth = (call: string) =>
  /^window\.scrollBy 0 -?\d+(\.\d+)?$/.test(call);

/** A page scroll the timeline made where the browser anchors: it takes back
    the browser's rounding (the page scrolls by whole pixels, Compare's
    heights are not whole) once that adds up to a pixel. */
const trimsRounding = (call: string) => {
  const by = /^window\.scrollBy 0 (-?\d+(?:\.\d+)?)$/.exec(call);
  return by != null && Math.abs(Number(by[1])) <= 1.5;
};

/** How far a control strayed from where the reader had it, and where. */
const strayed = (frames: { top: number; end: string }[], from: number) =>
  frames.reduce(
    (most, f) =>
      Math.abs(f.top - from) > most.by
        ? { by: Math.abs(f.top - from), at: f.end }
        : most,
    { by: 0, at: "" },
  );

/** Each case reports on its own (soft), so a failure names every case. */
function holdsStill(
  label: string,
  control: string,
  frames: { top: number; end: string }[],
  from: number,
  own: string[],
  anchors: boolean,
) {
  const most = strayed(frames, from);
  expect
    .soft(most.by, `${label}: ${control} moved most at ${most.at}`)
    .toBeLessThanOrEqual(1);
  // Where the browser anchors, it does the holding (the timeline only takes
  // back its rounding); elsewhere the timeline only scrolls the page by
  // Compare's change in height, or by the ground a stopped replay lets go.
  if (anchors)
    expect
      .soft(
        own.filter((call) => !trimsRounding(call)),
        `${label}: the page never scrolls itself`,
      )
      .toEqual([]);
  else
    expect
      .soft(
        own.filter((call) => !followsGrowth(call)),
        `${label}: the page only scrolls to keep the screen still`,
      )
      .toEqual([]);
}

/**
 * A reader on a fresh page (so the replay meets each of Compare's heights
 * for the first time) with the window at its start: `place` scrolls the page
 * (as the reader), Play is pressed where it is, and Pause's viewport top is
 * read on every frame of the replay. With `pauseAt`, the reader presses
 * Pause where it is once the window's end reaches that date. Returns those
 * tops, the top before the press, and the page's own scrolls.
 */
async function replayFrom(
  page: Page,
  {
    place,
    anchoring,
    tap = false,
    pauseAt,
  }: {
    place: (page: Page) => Promise<void>;
    anchoring: boolean;
    tap?: boolean;
    pauseAt?: string;
  },
) {
  await page.goto(PAGE);
  await expect(page.getByLabel("Score source report")).toBeVisible();
  if (!anchoring) await page.addStyleTag({ content: NO_ANCHORING });
  const start = await page
    .getByLabel("Publication window start date")
    .inputValue();
  await page.getByLabel("Publication window end date").fill(start);
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");
  await page.waitForTimeout(300);
  await place(page);
  await page.waitForTimeout(300);
  const play = page.locator(".timeline-v2-play");
  const box = (await play.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.y, "Play is on screen").toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, "Play is on screen").toBeLessThanOrEqual(
    viewport.height,
  );
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__watching = true;
    (w.__own as string[]).length = 0;
  });
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const press = () =>
    tap ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  await press();
  const watched = page.evaluate(async () => {
    const pause = document.querySelector(".timeline-v2-play")!;
    const tl = document.querySelector<HTMLElement>(".timeline-v2")!;
    const end = document.querySelector<HTMLInputElement>(
      '[aria-label="Publication window end date"]',
    )!;
    const out: { top: number; end: string }[] = [];
    const t0 = performance.now();
    while (tl.dataset.replay === "playing" && performance.now() - t0 < 60_000) {
      out.push({ top: pause.getBoundingClientRect().top, end: end.value });
      await new Promise(requestAnimationFrame);
    }
    return out;
  });
  if (pauseAt) {
    await expect(page.getByLabel("Publication window end date")).toHaveValue(
      pauseAt,
      { timeout: 60_000 },
    );
    await page.waitForTimeout(250);
    await press();
  }
  const frames = await watched;
  await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");
  const after = await play.evaluate((el) => el.getBoundingClientRect().top);
  const own = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__watching = false;
    return (w.__own as string[]).splice(0);
  });
  return {
    before: box.y,
    frames: [...frames, { top: after, end: "end" }],
    own,
  };
}

/** Scrolls the page (as the reader) so `selector`'s box crosses the
    viewport's top edge, `inside` pixels of it on screen. */
const crossTopEdge = (selector: string, inside: number) => (page: Page) =>
  page.locator(selector).evaluate((el, inside) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    const height = el.getBoundingClientRect().height;
    window.scrollTo({ top: top + height - inside, behavior: "instant" });
  }, inside);

/**
 * The browser keeps the page still by anchoring it in the first box at the
 * viewport's top edge, but never across a change to that box itself. With
 * the window's selection band (in the handle lane) or the front's flag at
 * that edge, a replay step restyles the anchor; and a browser without
 * scroll anchoring (WebKit) anchors nothing. In every case Pause stays
 * under the reader's pointer or finger at every step.
 */
for (const { width, height, tap } of [
  { width: 1440, height: 900, tap: false },
  { width: 390, height: 844, tap: true },
])
  test.describe(() => {
    test.use({ hasTouch: tap, viewport: { width, height } });
    test(`replay keeps Compare on a report inside the window and gives the reader's report back when it stops (the selection or the flag at the viewport's top edge, ${width})`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(spyOnPageScrolls);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      for (const edge of [".timeline-v2-selection", ".timeline-v2-flag"])
        for (const anchoring of [true, false]) {
          const label = `${edge.slice(13)} at the top edge${anchoring ? "" : ", no scroll anchoring"}`;
          const { before, frames, own } = await replayFrom(page, {
            place: async (page) => {
              await crossTopEdge(edge, 8)(page);
              const box = (await page.locator(edge).boundingBox())!;
              expect(box.y, `${label}: it crosses the edge`).toBeLessThan(0);
              expect(
                box.y + box.height,
                `${label}: it crosses the edge`,
              ).toBeGreaterThan(0);
            },
            anchoring,
            tap,
          });
          expect(
            new Set(frames.map((f) => f.end)).size,
            `${label}: steps watched`,
          ).toBeGreaterThan(8);
          holdsStill(label, "Pause", frames, before, own, anchoring);
        }
      expect(errors).toEqual([]);
    });
  });

/**
 * A reader who has not scrolled at all: on a tall window the timeline is on
 * screen at the top of the page, where browsers never anchor. Pause stays
 * under the pointer there too, with or without scroll anchoring. Pressed
 * after Compare's tallest report, Pause stops the replay and its ground goes
 * by as much as the page had scrolled for the replay's growth: the timeline
 * comes back to within a pixel of where Play was pressed, the browser's
 * rounding of the two presses never adding up to a pixel.
 */
test.describe(() => {
  test.use({ viewport: { width: 1920, height: 1540 } });
  test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops (the top of the page on a tall window)", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(spyOnPageScrolls);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    for (const { anchoring, pauseAt } of [
      { anchoring: true },
      { anchoring: false },
      { anchoring: true, pauseAt: "2026-08-12" },
    ]) {
      const label = `scrollY 0${anchoring ? "" : ", no scroll anchoring"}${pauseAt ? `, Pause at ${pauseAt}` : ""}`;
      const { before, frames, own } = await replayFrom(page, {
        place: async (page) => {
          await nothingAbove(page);
          await page.evaluate(() =>
            window.scrollTo({ top: 0, behavior: "instant" }),
          );
          expect(await page.evaluate(() => window.scrollY), label).toBe(0);
        },
        anchoring,
        pauseAt,
      });
      expect(
        new Set(frames.map((f) => f.end)).size,
        `${label}: steps watched`,
      ).toBeGreaterThan(pauseAt ? 4 : 8);
      // At the top of the page no browser anchors.
      holdsStill(label, "Pause", frames, before, own, false);
      if (pauseAt)
        expect
          .soft(
            Math.abs(frames.at(-1)!.top - before),
            `${label}: Pause after the stop, under a pixel from Play`,
          )
          .toBeLessThan(1);
    }
    expect(errors).toEqual([]);
  });
});

/** The timeline's viewport top, the page's scroll, the timeline's top in the
    page, and Compare's block: its kept height, its ground (the block past
    its own grid rows) and the gap from it down to the timeline. */
const placeOf = (page: Page) =>
  page.evaluate(() => {
    const timeline = document
      .querySelector(".timeline-v2")!
      .getBoundingClientRect();
    const block = document.querySelector<HTMLElement>(".observatory-layout")!;
    const style = getComputedStyle(block);
    const rows = style.gridTemplateRows.split(" ").map(parseFloat);
    const own =
      rows.reduce((a, b) => a + b, 0) +
      parseFloat(style.rowGap) * (rows.length - 1);
    const box = block.getBoundingClientRect();
    return {
      top: timeline.top,
      y: window.scrollY,
      offset: timeline.top + window.scrollY,
      kept: block.style.minHeight,
      ground: box.height - own,
      gap: timeline.top - box.bottom,
    };
  });
type Place = Awaited<ReturnType<typeof placeOf>>;

/**
 * The one limit of the hold, pinned: no page scrolls above its top, and no
 * ground is kept outside a replay, so a change that moves the timeline up in
 * the page by more than the page has scrolled moves it up on screen by the
 * rest, and by no more (the page goes to its very top); any other change
 * leaves it where it was. Returns how far the page could not follow.
 */
function movesOnlyByTheRest(
  label: string,
  before: Place,
  after: Place,
  gap: number,
) {
  expect.soft(after.kept, `${label}: no height kept`).toBe("");
  expect
    .soft(after.ground, `${label}: no ground under Compare`)
    .toBeLessThanOrEqual(0.5);
  expect
    .soft(
      Math.abs(after.gap - gap),
      `${label}: the timeline right under Compare`,
    )
    .toBeLessThanOrEqual(1);
  const rest = Math.min(0, before.y + after.offset - before.offset);
  const moved = after.top - before.top;
  expect
    .soft(
      Math.abs(moved - rest),
      `${label}: moved ${moved.toFixed(1)}, the rest ${rest.toFixed(1)} (the page from ${before.y.toFixed(0)} to ${after.y.toFixed(0)})`,
    )
    .toBeLessThanOrEqual(1);
  return rest;
}

/**
 * Near the top of a tall page: Play from the default window, the replay
 * plays four steps, and Pause brings back the reader's report with a window
 * that gives Compare a shorter report than it had at Play. The kept ground
 * goes in that commit; the page scrolls up by all of the shrink it can, and
 * the timeline moves up by only what is left: none of it where the page had
 * scrolled far enough at Play, the rest at the very top of the page.
 */
test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops (near the top of the page, Pause moves the timeline only by what the page cannot scroll)", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const { width, height, at, anchoring, limit } of [
    { width: 1080, height: 1800, at: "top", anchoring: true, limit: true },
    { width: 1080, height: 1800, at: "top", anchoring: false, limit: true },
    { width: 1920, height: 1440, at: "Play", anchoring: true, limit: false },
  ]) {
    const label = `${width}x${height}, ${at === "top" ? "scrollY 0" : "Play just in view"}${anchoring ? "" : ", no scroll anchoring"}`;
    await page.setViewportSize({ width, height });
    await page.goto(PAGE);
    await expect(page.getByLabel("Score source report")).toBeVisible();
    await nothingAbove(page);
    if (!anchoring) await page.addStyleTag({ content: NO_ANCHORING });
    const start = await page
      .getByLabel("Publication window start date")
      .inputValue();
    const dates = reportDates.filter((d) => d >= start);
    const pauseAt = dates[4];
    const play = page.locator(".timeline-v2-play");
    await page.waitForTimeout(300);
    await play.evaluate(
      (el, top) =>
        window.scrollTo({
          top: top
            ? 0
            : Math.max(
                0,
                el.getBoundingClientRect().bottom +
                  window.scrollY -
                  innerHeight +
                  24,
              ),
          behavior: "instant",
        }),
      at === "top",
    );
    await page.waitForTimeout(300);
    const before = await placeOf(page);
    expect(before.kept, `${label}: no height kept before Play`).toBe("");
    const box = (await play.boundingBox())!;
    expect(box.y + box.height, `${label}: Play is on screen`).toBeLessThan(
      height,
    );
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    // Pause, pressed where Play was, on the frame the replay reaches that
    // date (Pause stays under the pointer through the replay).
    await page.waitForFunction(
      (date) =>
        document.querySelector<HTMLInputElement>(
          '[aria-label="Publication window end date"]',
        )!.value >= date,
      pauseAt,
      { polling: "raf", timeout: 60_000 },
    );
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await replayStopped(page);
    expect(
      dates.slice(4, -1),
      `${label}: Pause, still under the pointer, stopped the replay`,
    ).toContain(
      await page.getByLabel("Publication window end date").inputValue(),
    );
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    await page.waitForTimeout(200);
    const after = await placeOf(page);
    const rest = movesOnlyByTheRest(label, before, after, before.gap);
    // The case is the one it names: the limit itself, or a shrink the page
    // takes back whole.
    if (limit) {
      expect(before.y, `${label}: at the top`).toBe(0);
      expect(rest, `${label}: Compare shorter than at Play`).toBeLessThan(-1);
    } else {
      expect(before.y, `${label}: the page had scrolled`).toBeGreaterThan(0);
      expect(
        after.offset,
        `${label}: Compare shorter than at Play`,
      ).toBeLessThan(before.offset - 1);
    }
  }
  expect(errors).toEqual([]);
});

/**
 * Boxes that scroll with the page around the timeline (the dossier's rows
 * are inside Compare's block; the directory's heading has an arrival motion
 * of its own).
 */
const WATCHED = [
  ".score-theater",
  ".score-selectors",
  ".model-scope-strip",
  ".model-workspace-bar",
  ".timeline-v2",
  ".timeline-v2-play",
  ".timeline-v2-events-row",
  ".model-directory",
];

interface GroundFrame {
  state: string;
  end: string;
  y: number;
  kept: string;
  /** Kept ground in all, and the part of it on screen below the top bar. */
  all: number;
  ground: number;
  pause: number;
  tops: (number | null)[];
}

/**
 * Records, on every frame from now until `__run` is cleared, the replay's
 * state, the window's end, the page's scroll, Compare's block (its kept
 * height, and how much of it is ground: the block past its own grid rows,
 * in all and on screen), Pause's viewport top and the tops of the watched
 * boxes on screen (a box in an arrival motion of its own is not read while
 * it moves).
 */
function recordGround(watched: string[]) {
  const w = window as unknown as Record<string, unknown>;
  const frames: GroundFrame[] = [];
  w.__frames = frames;
  w.__run = true;
  const tick = () => {
    if (!w.__run) return;
    const block = document.querySelector<HTMLElement>(".observatory-layout")!;
    const style = getComputedStyle(block);
    const rows = style.gridTemplateRows.split(" ").map(parseFloat);
    const own =
      rows.reduce((a, b) => a + b, 0) +
      parseFloat(style.rowGap) * (rows.length - 1);
    const box = block.getBoundingClientRect();
    const bar = parseFloat(style.getPropertyValue("--topbar-h")) || 0;
    const rowsEnd = box.bottom - (box.height - own);
    const timeline = document.querySelector<HTMLElement>(".timeline-v2")!;
    frames.push({
      state: timeline.dataset.replay ?? "",
      end: document.querySelector<HTMLInputElement>(
        '[aria-label="Publication window end date"]',
      )!.value,
      y: window.scrollY,
      kept: block.style.minHeight,
      all: box.height - own,
      ground: Math.max(
        0,
        Math.min(box.bottom, innerHeight) - Math.max(rowsEnd, bar),
      ),
      pause: document
        .querySelector(".timeline-v2-play")!
        .getBoundingClientRect().top,
      tops: watched.map((s) => {
        const el = document.querySelector(s)!;
        const r = el.getBoundingClientRect();
        const arriving = el
          .getAnimations()
          .some((a) => a.playState === "running");
        return !arriving && r.bottom > 0 && r.top < innerHeight ? r.top : null;
      }),
    });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const stopRecording = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__run = false;
    return w.__frames as GroundFrame[];
  });

/** Waits, frame by frame, for the replay to have stopped. */
const replayStopped = (page: Page) =>
  page.waitForFunction(
    () =>
      document.querySelector<HTMLElement>(".timeline-v2")!.dataset.replay !==
      "playing",
    null,
    { polling: "raf", timeout: 90_000 },
  );

/** The most two watched boxes on screen moved apart between frames. */
function mostApart(frames: GroundFrame[]) {
  let most = { by: 0, at: "" };
  for (let k = 1; k < frames.length; k++) {
    const moves = frames[k].tops.flatMap((top, j) => {
      const was = frames[k - 1].tops[j];
      return top == null || was == null ? [] : [[j, top - was]];
    });
    for (const [a, da] of moves)
      for (const [b, db] of moves)
        if (Math.abs(da - db) > most.by)
          most = {
            by: Math.abs(da - db),
            at: `${WATCHED[a]} ${da.toFixed(1)} vs ${WATCHED[b]} ${db.toFixed(1)} at frame ${k}`,
          };
  }
  return most;
}

/**
 * While a replay plays for a reader at the timeline, Compare's block keeps
 * the tallest height it has had, so a shorter report leaves ground under
 * Compare. That ground is the replay's alone: all of it goes in the commit
 * that stops the replay, with Pause held under the reader's pointer, so a
 * reader who wheels away the moment it stops (up toward Compare, or on down
 * the page) never meets any of it, with or without scroll anchoring, and
 * nothing on screen moves but by their wheel. Only the block the workspace
 * marks for it is ever kept.
 */
test.describe(() => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops (kept ground goes in the commit that stops the replay)", async ({
    page,
  }) => {
    test.setTimeout(420_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // On another tab the block above the timeline is the workspace's bar,
    // which nothing in a replay resizes: a replay there keeps no height
    // anywhere.
    await page.goto(PAGE);
    await expect(page.getByLabel("Score source report")).toBeVisible();
    await page
      .locator(".model-workspace-tabs")
      .getByRole("button", { name: /^All models/ })
      .click();
    {
      const start = await page
        .getByLabel("Publication window start date")
        .inputValue();
      await page.getByLabel("Publication window end date").fill(start);
      const play = page.locator(".timeline-v2-play");
      await play.scrollIntoViewIfNeeded();
      await play.click();
      await page.waitForTimeout(1600);
      expect
        .soft(
          await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>("main *")]
              .filter((el) => el.style.minHeight)
              .map((el) => el.className),
          ),
          "no height kept on another tab",
        )
        .toEqual([]);
      await play.click();
    }

    // Play at 590 leaves the timeline's top under the top bar (the ground
    // all above the screen); at 800 the ground shows above the timeline.
    for (const { mode, anchoring, direction, play: at } of [
      { mode: "Bars", anchoring: true, direction: -1, play: 590 },
      { mode: "Bars", anchoring: true, direction: -1, play: 800 },
      { mode: "Bars", anchoring: true, direction: 1, play: 590 },
      { mode: "Profiles", anchoring: true, direction: -1, play: 590 },
      { mode: "Bars", anchoring: false, direction: -1, play: 590 },
      { mode: "Bars", anchoring: false, direction: -1, play: 800 },
      { mode: "Profiles", anchoring: false, direction: -1, play: 590 },
    ]) {
      const label = `${mode}, Play at ${at}, ${direction < 0 ? "up" : "down"}${anchoring ? "" : ", no scroll anchoring"}`;
      await page.goto(PAGE);
      await expect(page.getByLabel("Score source report")).toBeVisible();
      if (!anchoring) await page.addStyleTag({ content: NO_ANCHORING });
      if (mode === "Profiles") {
        await page
          .getByRole("group", { name: "Comparison presentation" })
          .getByRole("button", { name: mode })
          .click();
        await expect(
          page.locator(".observatory-layout.with-profiles"),
        ).toBeVisible();
      }
      const start = await page
        .getByLabel("Publication window start date")
        .inputValue();
      await page.getByLabel("Publication window end date").fill(start);
      await page.waitForTimeout(300);
      const play = page.locator(".timeline-v2-play");
      await play.evaluate(
        (el, at) =>
          window.scrollTo({
            top: el.getBoundingClientRect().top + window.scrollY - at,
            behavior: "instant",
          }),
        at,
      );
      await page.waitForTimeout(300);
      const box = (await play.boundingBox())!;
      await page.evaluate(recordGround, WATCHED);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await replayStopped(page);
      // The reader wheels away at once, and on to the end of the page,
      // resting now and then.
      await page.mouse.move(195, 420);
      for (let i = 0; i < 40; i++) {
        const y = await page.evaluate(() => window.scrollY);
        await page.mouse.wheel(0, direction * 150);
        await page.waitForTimeout(i % 5 === 4 ? 800 : 90);
        if (i > 4 && (await page.evaluate(() => window.scrollY)) === y) break;
      }
      // Twenty frames at least after the stop, however few a busy machine
      // paints in the time the wheel takes.
      await page.waitForFunction(
        () => {
          const frames = (window as unknown as Record<string, unknown>)
            .__frames as GroundFrame[];
          const stop = frames.findIndex(
            (f, k) =>
              k > 0 &&
              f.state !== "playing" &&
              frames[k - 1].state === "playing",
          );
          return stop > 0 && frames.length > stop + 20;
        },
        null,
        { polling: 100, timeout: 120_000 },
      );
      await page.waitForTimeout(400);
      const frames = await stopRecording(page);
      const stop = frames.findIndex(
        (f, k) =>
          k > 0 && f.state !== "playing" && frames[k - 1].state === "playing",
      );
      expect(
        stop,
        `${label}: the replay stopped on a recorded frame`,
      ).toBeGreaterThan(0);
      expect(
        frames.slice(0, stop).some((f) => f.kept),
        `${label}: Compare's height was kept while the replay played`,
      ).toBe(true);
      // The commit that stopped the replay took all the ground away, and
      // the reader still at the timeline kept Pause under the pointer.
      expect
        .soft(frames[stop].kept, `${label}: no height kept as the replay stops`)
        .toBe("");
      expect
        .soft(
          Math.abs(frames[stop].pause - box.y),
          `${label}: Pause stays under the pointer as the ground goes`,
        )
        .toBeLessThanOrEqual(1);
      const after = frames.slice(stop);
      expect(after.length, `${label}: frames after the stop`).toBeGreaterThan(
        20,
      );
      expect
        .soft(
          after.filter((f) => f.kept || f.all > 0.5).length,
          `${label}: frames with kept ground after the stop`,
        )
        .toBe(0);
      expect
        .soft(
          Math.max(...after.map((f) => f.ground)),
          `${label}: ground on screen after the stop`,
        )
        .toBeLessThanOrEqual(0.5);
      // Nothing on screen moves but by the reader's wheel.
      const most = mostApart(after);
      expect
        .soft(most.by, `${label}: boxes on screen move together (${most.at})`)
        .toBeLessThanOrEqual(1);
    }
    expect(errors).toEqual([]);
  });
});

/**
 * A tall window, where the timeline is on screen at the top of the page: after
 * a replay at the timeline the reader goes up to Compare and picks other
 * reports in its own "Score source report" select. Compare's block is always
 * its own height, so each shorter report brings the timeline up right under
 * it, with no ground between. In mid-replay, a commit the timeline did not make
 * (Compare's metric, set as an assistive technology sets it, with no key or
 * press) takes the kept ground away in that commit, and so does a press in
 * Compare's block; neither is held for, and no ground comes back for the rest
 * of that replay.
 */
for (const { width, height } of [
  { width: 1920, height: 1440 },
  { width: 1440, height: 1400 },
])
  test.describe(() => {
    test.use({ viewport: { width, height } });
    test(`replay keeps Compare on a report inside the window and gives the reader's report back when it stops (Compare's own controls after and during a replay, ${width}x${height})`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(PAGE);
      await expect(page.getByLabel("Score source report")).toBeVisible();
      const through = page.getByLabel("Publication window end date");
      const start = await page
        .getByLabel("Publication window start date")
        .inputValue();
      const play = page.locator(".timeline-v2-play");
      /** Window at its start, the page at its top or as little below as
          puts Play on screen, and Play pressed with the mouse. */
      const replayAtTop = async () => {
        await through.fill(start);
        await expect(page.locator(ROOT)).toHaveAttribute(
          "data-replay",
          "paused",
        );
        await page.waitForTimeout(300);
        await play.evaluate((el) =>
          window.scrollTo({
            top: Math.max(
              0,
              el.getBoundingClientRect().bottom +
                window.scrollY -
                innerHeight +
                24,
            ),
            behavior: "instant",
          }),
        );
        await page.waitForTimeout(300);
        const box = (await play.boundingBox())!;
        await page.evaluate(recordGround, WATCHED);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        return box;
      };
      /** Compare's block against its own rows, and the timeline under it. */
      const layout = () =>
        page.evaluate(() => {
          const block = document.querySelector<HTMLElement>(
            ".observatory-layout",
          )!;
          const style = getComputedStyle(block);
          const rows = style.gridTemplateRows.split(" ").map(parseFloat);
          const own =
            rows.reduce((a, b) => a + b, 0) +
            parseFloat(style.rowGap) * (rows.length - 1);
          const box = block.getBoundingClientRect();
          return {
            kept: block.style.minHeight,
            ground: box.height - own,
            gap:
              document.querySelector(".timeline-v2")!.getBoundingClientRect()
                .top - box.bottom,
          };
        });
      const gap = (await layout()).gap;

      // 1. A whole replay at the top of the page: the ground goes in the
      // commit that stops it. The reader then goes up to Compare and picks
      // reports there.
      const box = await replayAtTop();
      await replayStopped(page);
      await page.mouse.move(width / 2, 300);
      for (let i = 0; i < 8; i++) {
        await page.mouse.wheel(0, -300);
        await page.waitForTimeout(120);
      }
      await expect
        .poll(() => page.evaluate(() => window.scrollY), {
          message: "the reader is at the top",
        })
        .toBe(0);
      const frames = await stopRecording(page);
      const stop = frames.findIndex(
        (f, k) =>
          k > 0 && f.state !== "playing" && frames[k - 1].state === "playing",
      );
      expect(stop, "the replay stopped on a recorded frame").toBeGreaterThan(0);
      expect(
        frames.slice(0, stop).some((f) => f.kept),
        "height kept while playing",
      ).toBe(true);
      expect
        .soft(frames[stop].kept, "no height kept as the replay stops")
        .toBe("");
      expect
        .soft(
          Math.abs(frames[stop].pause - box.y),
          "Pause stays under the pointer",
        )
        .toBeLessThanOrEqual(1);
      expect
        .soft(
          frames.slice(stop).filter((f) => f.kept || f.all > 0.5).length,
          "frames with kept ground after the stop",
        )
        .toBe(0);
      expect(
        await page.evaluate(() => window.scrollY),
        "the reader is at the top",
      ).toBe(0);
      const select = page.getByLabel("Score source report");
      const reports = await select.evaluate((el) =>
        [...(el as HTMLSelectElement).options]
          .map((o) => o.value)
          .filter(Boolean),
      );
      expect(reports.length).toBeGreaterThan(8);
      for (const id of reports.slice(0, 12)) {
        await select.selectOption(id);
        await page.evaluate(
          () =>
            new Promise((done) =>
              requestAnimationFrame(() => requestAnimationFrame(done)),
            ),
        );
        const now = await layout();
        expect.soft(now.kept, `${id}: no height kept`).toBe("");
        expect
          .soft(now.ground, `${id}: no ground under Compare`)
          .toBeLessThanOrEqual(0.5);
        expect
          .soft(
            Math.abs(now.gap - gap),
            `${id}: the timeline right under Compare`,
          )
          .toBeLessThanOrEqual(1);
      }
      await select.selectOption(reports[0]);

      // 2. In mid-replay, Compare's metric set with no key or press: the
      // kept ground goes in that commit and does not come back.
      for (const act of ["metric", "press"] as const) {
        await replayAtTop();
        await expect
          .poll(
            () =>
              page.evaluate(
                () =>
                  document.querySelector<HTMLElement>(".observatory-layout")!
                    .style.minHeight,
              ),
            {
              message: `${act}: height kept while playing`,
              timeout: 30_000,
            },
          )
          .not.toBe("");
        await expect(page.locator(ROOT)).toHaveAttribute(
          "data-replay",
          "playing",
        );
        // The index of the first frame painted after the reader's act.
        await page.evaluate(() => {
          const w = window as unknown as Record<string, unknown>;
          const mark = () => {
            w.__mark ??= (w.__frames as GroundFrame[]).length;
          };
          delete w.__mark;
          addEventListener("pointerdown", mark, { capture: true, once: true });
          addEventListener("change", mark, { capture: true, once: true });
        });
        if (act === "metric") {
          await page.getByLabel("Score evaluation").evaluate((el) => {
            const select = el as HTMLSelectElement;
            const other = [...select.options].find(
              (o) => o.value && o.value !== select.value,
            )!;
            select.value = other.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
          });
        } else {
          // A press inside Compare's block that changes nothing: on no
          // control, in whatever part of the block is on screen when the
          // press is made. The hold keeps the block's foot, next to the
          // timeline, on screen while the replay scrolls its head away, so
          // the search starts there.
          const at = await page.evaluate(() => {
            const block = document.querySelector("[data-timeline-reserve]");
            if (!block) return null;
            const box = block.getBoundingClientRect();
            const top = Math.max(box.top, 96);
            const bottom = Math.min(box.bottom, innerHeight) - 4;
            for (let y = bottom; y > top; y -= 12)
              for (const x of [box.left + 8, box.left + box.width / 2]) {
                const hit = document.elementFromPoint(x, y);
                if (
                  hit &&
                  block.contains(hit) &&
                  !hit.closest(
                    "button, a, input, select, textarea, label, summary, [role], [tabindex], svg, canvas",
                  )
                )
                  return { x, y };
              }
            return null;
          });
          expect(
            at,
            "press: part of Compare's block is on screen",
          ).not.toBeNull();
          await page.mouse.move(at!.x, at!.y);
          await page.mouse.down();
          await page.mouse.up();
        }
        // The act is judged on the frames painted after it: at least ten,
        // and on through the replay's next step (or its stop, if the act
        // stopped it). Counted in frames, not in time, so a busy machine
        // that paints fewer frames only makes the wait longer.
        const { mark, next } = await page
          .waitForFunction(
            () => {
              const w = window as unknown as Record<string, unknown>;
              const frames = w.__frames as GroundFrame[];
              const mark = w.__mark as number | undefined;
              if (mark == null || frames.length <= mark + 10) return false;
              const next = frames.findIndex(
                (f, k) =>
                  k > mark &&
                  (f.end !== frames[mark].end || f.state !== "playing"),
              );
              return next > 0 && { mark, next };
            },
            null,
            { polling: 100, timeout: 120_000 },
          )
          .then(
            (handle) =>
              handle.jsonValue() as Promise<{ mark: number; next: number }>,
          );
        const all = await stopRecording(page);
        expect(mark, `${act}: the act was seen`).toBeGreaterThan(0);
        expect
          .soft(all[mark - 1].kept, `${act}: height kept just before`)
          .not.toBe("");
        expect
          .soft(
            all.slice(mark).filter((f) => f.kept).length,
            `${act}: frames with kept ground from the act on`,
          )
          .toBe(0);
        expect
          .soft(
            all.slice(mark, next + 1).map((f) => f.state),
            `${act}: the replay plays on to its next step`,
          )
          .toEqual(all.slice(mark, next + 1).map(() => "playing"));
        // Let the replay end.
        await replayStopped(page);
        expect(await page.locator(ROOT).getAttribute("data-replay")).toBe(
          "paused",
        );
      }
      expect(errors).toEqual([]);
    });
  });

/**
 * The handles are direct manipulation: a key press moves the window at
 * once, and Compare above redraws with it. With the selection band or the
 * front's flag at the viewport's top edge, or (on a tall window) the page at
 * its very top, where browsers never anchor, with or without scroll
 * anchoring, the end handle stays under the reader's keyboard focus while
 * the window grows past Compare's report (Compare grows) and shrinks back.
 */
for (const { width, height, places } of [
  {
    width: 1440,
    height: 900,
    places: [".timeline-v2-selection", ".timeline-v2-flag"],
  },
  {
    width: 390,
    height: 844,
    places: [".timeline-v2-selection", ".timeline-v2-flag"],
  },
  { width: 1920, height: 1440, places: ["top"] },
])
  test.describe(() => {
    test.use({ viewport: { width, height } });
    test(`handles live in their own lane and never cover a stem (a key press keeps the handle where the reader has it, ${width})`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(spyOnPageScrolls);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const handle = page.locator(".timeline-v2-slider.end");
      const through = page.getByLabel("Publication window end date");
      for (const edge of places)
        for (const anchoring of [true, false]) {
          const label = `${edge === "top" ? "the top of the page" : `${edge.slice(13)} at the top edge`}${anchoring ? "" : ", no scroll anchoring"}`;
          await page.goto(PAGE);
          await expect(page.getByLabel("Score source report")).toBeVisible();
          if (!anchoring) await page.addStyleTag({ content: NO_ANCHORING });
          const start = await page
            .getByLabel("Publication window start date")
            .inputValue();
          await through.fill(start);
          await page.waitForTimeout(300);
          // The selection band as the first box at the top edge (the handle
          // whole, just under it), the flag across that edge, or the page at
          // its top.
          if (edge === "top")
            await page.evaluate(() =>
              window.scrollTo({ top: 0, behavior: "instant" }),
            );
          else if (edge === ".timeline-v2-flag")
            await crossTopEdge(edge, 8)(page);
          else
            await handle.evaluate((el) =>
              window.scrollTo({
                top: el.getBoundingClientRect().top + window.scrollY - 1,
                behavior: "instant",
              }),
            );
          await page.waitForTimeout(300);
          if (edge === "top")
            expect(await page.evaluate(() => window.scrollY), label).toBe(0);
          else {
            const box = (await page.locator(edge).boundingBox())!;
            expect(box.y, `${label}: placed`).toBeLessThan(
              edge === ".timeline-v2-flag" ? 0 : 3,
            );
            expect(box.y + box.height, `${label}: placed`).toBeGreaterThan(0);
          }
          await handle.evaluate((el) => el.focus({ preventScroll: true }));
          const first = (await handle.boundingBox())!.y;
          expect(first, `${label}: the handle is on screen`).toBeGreaterThan(0);
          await page.evaluate(() => {
            const w = window as unknown as Record<string, unknown>;
            w.__watching = true;
            (w.__own as string[]).length = 0;
          });
          const frames: { top: number; end: string }[] = [];
          for (const key of [
            ...Array(10).fill("PageUp"),
            "PageDown",
            "PageDown",
            "PageDown",
          ]) {
            await page.keyboard.press(key);
            const top = await handle.evaluate(async (el) => {
              await new Promise(requestAnimationFrame);
              await new Promise(requestAnimationFrame);
              return el.getBoundingClientRect().top;
            });
            frames.push({
              top,
              end: `${key} to ${await through.inputValue()}`,
            });
          }
          expect(
            new Set(frames.map((f) => f.end.split(" to ")[1])).size,
            `${label}: the window moved`,
          ).toBeGreaterThan(5);
          const own = await page.evaluate(() => {
            const w = window as unknown as Record<string, unknown>;
            w.__watching = false;
            return (w.__own as string[]).splice(0);
          });
          // At the top of the page no browser anchors the first change.
          holdsStill(
            label,
            "the end handle",
            frames,
            first,
            own,
            anchoring && edge !== "top",
          );
        }
      expect(errors).toEqual([]);
    });
  });

/**
 * Near the top of a tall page, from the default window: PageDown takes the
 * window's end back before the reader's report, and Compare gets shorter by
 * more than the page has scrolled; PageUp brings it back, and Compare grows
 * again. Outside a replay nothing is kept, so the first shrink moves the
 * handle up by what the page cannot scroll and by no more; every other press,
 * the growth included, leaves the handle where it was, with or without
 * scroll anchoring.
 */
test.describe(() => {
  test.use({ viewport: { width: 1920, height: 1440 } });
  test("handles live in their own lane and never cover a stem (near the top of the page, a key press moves the handle only by what the page cannot scroll)", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const handle = page.locator(".timeline-v2-slider.end");
    const through = page.getByLabel("Publication window end date");
    for (const at of ["top", "rail"] as const)
      for (const anchoring of [true, false]) {
        const label = `${at === "top" ? "scrollY 0" : "the rail just in view"}${anchoring ? "" : ", no scroll anchoring"}`;
        await page.goto(PAGE);
        await expect(page.getByLabel("Score source report")).toBeVisible();
        await nothingAbove(page);
        if (!anchoring) await page.addStyleTag({ content: NO_ANCHORING });
        await page.waitForTimeout(300);
        await handle.evaluate(
          (el, top) =>
            window.scrollTo({
              top: top
                ? 0
                : Math.max(
                    0,
                    el.getBoundingClientRect().bottom +
                      window.scrollY -
                      innerHeight +
                      4,
                  ),
              behavior: "instant",
            }),
          at === "top",
        );
        await page.waitForTimeout(300);
        await handle.evaluate((el) => el.focus({ preventScroll: true }));
        const gap = (await placeOf(page)).gap;
        let limited = 0;
        for (const key of ["PageDown", "PageDown", "PageUp", "PageUp"]) {
          const before = await placeOf(page);
          const from = await through.inputValue();
          await page.keyboard.press(key);
          await expect(through).not.toHaveValue(from);
          await page.evaluate(
            () =>
              new Promise((done) =>
                requestAnimationFrame(() => requestAnimationFrame(done)),
              ),
          );
          await page.waitForTimeout(200);
          const after = await placeOf(page);
          const rest = movesOnlyByTheRest(
            `${label}: ${key} to ${await through.inputValue()}`,
            before,
            after,
            gap,
          );
          if (rest < -1) limited++;
        }
        // The case reaches the limit once, at the first shrink.
        expect(limited, `${label}: presses past the page's top`).toBe(1);
      }
    expect(errors).toEqual([]);
  });
});

/**
 * A finger drags the end handle across the whole rail, through 3 Sep, where
 * the reader's report enters the window and Compare grows. The reader has
 * just typed in "Through", which keeps focus as a finger lands on a handle
 * (a mouse press would move it), and the browser scrolls a focused date
 * field into view each time its date changes. With the flag across the
 * viewport's top edge, the handle just under the top bar or mid-screen, with
 * or without scroll anchoring, the handle stays under the finger.
 */
for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
])
  test.describe(() => {
    test.use({ hasTouch: true, viewport: { width, height } });
    test(`handles live in their own lane and never cover a stem (a finger dragging the handle keeps it where the reader has it, ${width})`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(spyOnPageScrolls);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const cdp = await page.context().newCDPSession(page);
      const handle = page.locator(".timeline-v2-slider.end");
      const through = page.getByLabel("Publication window end date");
      for (const place of ["flag", "under the top bar", "mid-screen"])
        for (const anchoring of [true, false]) {
          const label = `${place}${anchoring ? "" : ", no scroll anchoring"}`;
          await page.goto(PAGE);
          await expect(page.getByLabel("Score source report")).toBeVisible();
          if (!anchoring) await page.addStyleTag({ content: NO_ANCHORING });
          const start = await page
            .getByLabel("Publication window start date")
            .inputValue();
          await through.fill(start);
          await page.waitForTimeout(300);
          if (place === "flag")
            await crossTopEdge(".timeline-v2-flag", 8)(page);
          else
            await handle.evaluate(
              (el, y) =>
                window.scrollTo({
                  top: el.getBoundingClientRect().top + window.scrollY - y,
                  behavior: "instant",
                }),
              place === "mid-screen" ? height / 2 : 90,
            );
          await page.waitForTimeout(300);
          expect(
            await page.evaluate(() => document.activeElement?.ariaLabel),
            `${label}: "Through" has focus`,
          ).toBe("Publication window end date");
          // The thumb's centre: its handle sits on the outer edge of its day.
          const thumb = await handle.evaluate((el) => {
            const input = el as HTMLInputElement;
            const r = input.getBoundingClientRect();
            const at =
              (Number(input.value) - Number(input.min)) /
              (Number(input.max) - Number(input.min));
            return {
              x: r.left + 6 + at * (r.width - 12),
              y: r.top + 17,
              right: r.right - 2,
            };
          });
          expect(
            thumb.y,
            `${label}: the thumb is clear of the top bar`,
          ).toBeGreaterThan(70);
          const first = (await handle.boundingBox())!.y;
          await page.evaluate(() => {
            const w = window as unknown as Record<string, unknown>;
            w.__watching = true;
            (w.__own as string[]).length = 0;
            const frames: { top: number; end: string }[] = [];
            w.__frames = frames;
            w.__run = true;
            const el = document.querySelector(".timeline-v2-slider.end")!;
            const end = document.querySelector<HTMLInputElement>(
              '[aria-label="Publication window end date"]',
            )!;
            const tick = () => {
              if (!w.__run) return;
              frames.push({
                top: el.getBoundingClientRect().top,
                end: end.value,
              });
              requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
          const touch = (
            type: "touchStart" | "touchMove" | "touchEnd",
            x?: number,
          ) =>
            cdp.send("Input.dispatchTouchEvent", {
              type,
              touchPoints: x == null ? [] : [{ x, y: thumb.y }],
            });
          await touch("touchStart", thumb.x);
          for (let i = 1; i <= 30; i++) {
            await touch(
              "touchMove",
              thumb.x + ((thumb.right - thumb.x) * i) / 30,
            );
            await page.waitForTimeout(40);
          }
          await touch("touchEnd");
          await page.waitForTimeout(400);
          const { frames, own } = await page.evaluate(() => {
            const w = window as unknown as Record<string, unknown>;
            w.__run = false;
            w.__watching = false;
            return {
              frames: w.__frames as { top: number; end: string }[],
              own: (w.__own as string[]).splice(0),
            };
          });
          expect(
            frames.at(-1)!.end,
            `${label}: the drag reached past 3 Sep`,
          ).toBe(fixtureTimelineEnd);
          holdsStill(label, "the end handle", frames, first, own, anchoring);
          expect
            .soft(
              await page.evaluate(() => document.activeElement?.ariaLabel),
              `${label}: the handle took focus`,
            )
            .toBe("Timeline end");
        }
      expect(errors).toEqual([]);
    });
  });

test("replay keeps Compare on a report inside the window and gives the reader's report back when it stops (a scroll the browser has not reported yet)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // A scroll made on the page's own thread (find in page, an assistive
  // technology's scroll into view, a script) is reported a frame later, and
  // a smooth one has not moved the page at all yet. The page is set up so
  // that one lands at the worst moment: after a replay step has begun and
  // before that step commits, with no frame between. The replay's tick is
  // its 700ms timer; the step's render runs in the scheduler's next message
  // task, which here runs to its end at once (its clock is held still for
  // that one task) right after the reader's scroll.
  await page.addInitScript(spyOnPageScrolls);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const now = performance.now.bind(performance);
    let frozen: number | null = null;
    performance.now = () => frozen ?? now();
    const Channel = window.MessageChannel;
    const onmessage = Object.getOwnPropertyDescriptor(
      MessagePort.prototype,
      "onmessage",
    )!;
    window.MessageChannel = function () {
      const channel = new Channel();
      Object.defineProperty(channel.port1, "onmessage", {
        configurable: true,
        get() {
          return onmessage.get!.call(this);
        },
        set(handler: (e: MessageEvent) => void) {
          onmessage.set!.call(this, (e: MessageEvent) => {
            if (!w.__pending) return handler(e);
            w.__pending = false;
            const end = document.querySelector<HTMLInputElement>(
              '[aria-label="Publication window end date"]',
            )!;
            const before = end.value;
            const row = document.querySelector(".score-selectors")!;
            w.__reader = true;
            row.scrollIntoView({
              block: "start",
              behavior: w.__smooth ? "smooth" : "instant",
            });
            w.__reader = false;
            w.__readerAt = row.getBoundingClientRect().top;
            frozen = now();
            try {
              handler(e);
            } finally {
              frozen = null;
            }
            // The step landed in this same task, before any frame.
            w.__committed = end.value !== before;
          });
        },
      });
      return channel;
    } as unknown as typeof MessageChannel;
    const setTimeout = window.setTimeout.bind(window);
    window.setTimeout = ((
      fn: TimerHandler,
      ms?: number,
      ...rest: unknown[]
    ) => {
      if (ms !== 700 || typeof fn !== "function")
        return setTimeout(fn, ms, ...rest);
      return setTimeout(
        () => {
          (fn as () => void)();
          if (typeof w.__arm !== "number" || w.__arm <= 0) return;
          w.__arm -= 1;
          if (w.__arm === 0) w.__pending = true;
        },
        ms,
        ...rest,
      );
    }) as typeof window.setTimeout;
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await expect(page.getByLabel("Score source report")).toBeVisible();
  const play = page.locator(".timeline-v2-play");
  const select = page.getByLabel("Score source report");
  const through = page.getByLabel("Publication window end date");
  const start = await page
    .getByLabel("Publication window start date")
    .inputValue();
  // Where a scroll into view puts Compare's selectors (their scroll margin).
  const intoView = await page.evaluate(() => {
    const row = document.querySelector(".score-selectors")!;
    const y = window.scrollY;
    row.scrollIntoView({ block: "start", behavior: "instant" });
    const top = row.getBoundingClientRect().top;
    window.scrollTo({ top: y, behavior: "instant" });
    return top;
  });

  for (const smooth of [false, true]) {
    const kind = smooth ? "smooth" : "instant";
    await through.fill(start);
    await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");
    const before = {
      report: await select.inputValue(),
      url: new URL(page.url()).searchParams.get("scoreSource"),
    };
    // The reader presses Play at the timeline (the hold is on), and as the
    // second step lands a scroll takes them to Compare's selectors. That
    // step changes Compare's height, and the workspace above the timeline
    // is on screen, so without the hold the browser would anchor the page
    // there: this step is one the timeline is held for.
    await page
      .locator(ROOT)
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    expect(
      await page
        .locator(ROOT)
        .evaluate(
          (el) => el.previousElementSibling!.getBoundingClientRect().bottom,
        ),
      `${kind}: what lies above the timeline is on screen`,
    ).toBeGreaterThan(0);
    await page.evaluate((smooth) => {
      const w = window as unknown as Record<string, unknown>;
      Object.assign(w, {
        __arm: 2,
        __smooth: smooth,
        __readerAt: null,
        __committed: null,
        __watching: true,
      });
      (w.__own as string[]).length = 0;
    }, smooth);
    await play.click();
    const frames = await page.evaluate(async () => {
      const w = window as unknown as Record<string, unknown>;
      const tl = document.querySelector<HTMLElement>(".timeline-v2")!;
      const row = document.querySelector(".score-selectors")!;
      const end = document.querySelector<HTMLInputElement>(
        '[aria-label="Publication window end date"]',
      )!;
      const frame = () => new Promise(requestAnimationFrame);
      const t0 = performance.now();
      while (w.__readerAt == null && performance.now() - t0 < 30_000)
        await frame();
      // Until the reader's scroll comes to rest: a smooth one runs on for a
      // few hundred milliseconds, an instant one is already there.
      let still = 0;
      let last = window.scrollY;
      while (still < 10 && performance.now() - t0 < 30_000) {
        await frame();
        still = window.scrollY === last ? still + 1 : 0;
        last = window.scrollY;
      }
      const rest = row.getBoundingClientRect().top;
      const out: { top: number; end: string }[] = [];
      while (
        tl.dataset.replay === "playing" &&
        performance.now() - t0 < 60_000
      ) {
        out.push({ top: row.getBoundingClientRect().top, end: end.value });
        await frame();
      }
      w.__watching = false;
      return {
        readerAt: w.__readerAt as number,
        committed: w.__committed,
        own: (w.__own as string[]).slice(),
        rest,
        out,
      };
    });
    expect(
      frames.committed,
      `${kind}: the step committed before any frame`,
    ).toBe(true);
    expect(frames.own, `${kind}: the page never scrolls itself`).toEqual([]);
    // The reader's scroll ran to its end: Compare's selectors rest where a
    // scroll into view puts them, and stay there for the rest of the replay.
    if (!smooth)
      expect(
        Math.abs(frames.readerAt - intoView),
        "instant: the reader's scroll lands at once",
      ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(frames.rest - intoView),
      `${kind}: the reader's scroll arrives where it was going`,
    ).toBeLessThanOrEqual(1);
    expect(
      new Set(frames.out.map((f) => f.end)).size,
      `${kind}: steps watched`,
    ).toBeGreaterThan(2);
    for (const f of frames.out)
      expect(
        Math.abs(f.top - frames.rest),
        `${kind}: Compare's selectors through ${f.end}`,
      ).toBeLessThanOrEqual(1);
    await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "paused");
    await expect(select).toHaveValue(before.report);
    await expect
      .poll(() => new URL(page.url()).searchParams.get("scoreSource"))
      .toBe(before.url);
  }
  expect(errors).toEqual([]);
});

/* ---- 5 ----------------------------------------------------------------- */

test("reduced motion disables replay while the report steppers still work", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = await open(page, { still: false });
  const through = page.getByLabel("Publication window end date");
  const select = page.getByLabel("Score source report");
  const reader = await select.inputValue();
  const readerDate = dateOf.get(reader)!;
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      const play = page.getByRole("button", {
        name: "Play timeline",
        exact: true,
      });
      await expect(play).toBeDisabled();
      await expect(play).toHaveAccessibleDescription(
        "Replay is off while Reduce motion is on; step through report dates instead.",
      );
      await expect(page.locator(".timeline-v2-note")).toBeVisible();
      await expect(page.locator(ROOT)).toHaveAttribute("data-replay", "off");
      await through.fill(reportDates[0]);
      await play.click({ force: true });
      await page.waitForTimeout(3000);
      await expect(through).toHaveValue(reportDates[0]);
      await checkpoint("play pressed");
      const next = page.getByRole("button", {
        name: "Next report date",
        exact: true,
      });
      await next.click();
      await expect(through).toHaveValue(reportDates[1]);
      await next.click();
      await expect(through).toHaveValue(reportDates[2]);
      await checkpoint("stepped forward");
      await page
        .getByRole("button", { name: "Previous report date", exact: true })
        .click();
      await expect(through).toHaveValue(reportDates[1]);
      await expect(page.locator(".timeline-v2-readout")).toHaveText(
        `Through ${dayWords(dayOf(reportDates[1]))} · 2 reports`,
      );
      await checkpoint("stepped back");
      // Stepping keeps the reader's report, dated outside this window: the
      // timeline says so and offers the window's own newest report, the one
      // a replay would show at this step.
      const back = page.locator(".timeline-v2-back");
      await expect(back).toContainText(
        `Compare's report, ${nameOf(reader)}, is dated ${dayWords(dayOf(readerDate))}, outside this window.`,
      );
      const offered = lendFor(reportDates[0], reportDates[1]);
      await back
        .getByRole("button", {
          name: `Show the ${dayWords(dayOf(offered.publishedAt!), false)} report, ${offered.name}`,
          exact: true,
        })
        .click();
      await expect(select).toHaveValue(offered.id);
      await expect(back).toBeEmpty();
      await expect(
        page.getByRole("heading", {
          name: "No reported values in this window",
        }),
      ).toHaveCount(0);
      await checkpoint("shown the window's report");
      await select.selectOption(reader);
      // At the newest report date there is no next one.
      await page
        .getByRole("button", { name: "All history", exact: true })
        .click();
      await expect(next).toBeDisabled();
    },
    { probes: [{ selector: ".timeline-v2-readout" }] },
  );
  // Back to motion on: Play is enabled again and has no description.
  const play = page.getByRole("button", { name: "Play timeline", exact: true });
  await expect(play).toBeEnabled();
  await expect(play).not.toHaveAttribute("aria-describedby", /.*/);
  expect(errors).toEqual([]);
});

/* ---- 6 ----------------------------------------------------------------- */

for (const theme of ["dark"] as const) {
  test(`amber marks only the window edges and thumbs (${theme})`, async ({
    page,
  }) => {
    await open(page, { theme });
    const allow = [".timeline-v2-selection"];
    expect(await amberScan(page, ROOT, { allow })).toEqual([]);
    // Nothing amber is drawn in the stems' lane or the Undated bin.
    expect(await amberPixels(page, ".timeline-v2-stems")).toBe(0);
    expect(await amberPixels(page, ".timeline-v2-bin")).toBe(0);
    // The handles and edges are amber (the current selection).
    expect(await amberPixels(page, ".timeline-v2-rail")).toBeGreaterThan(40);
    // A window in the middle leaves stems outside it in muted ink, ≥3:1.
    await page.getByLabel("Publication window start date").fill("2026-07-09");
    await page.getByLabel("Publication window end date").fill("2026-08-13");
    expect(await amberScan(page, ROOT, { allow })).toEqual([]);
    const accent = await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--accent")
        .trim(),
    );
    const inks = await page
      .locator(".timeline-v2-seg")
      .evaluateAll((segs) =>
        segs.map((s) => getComputedStyle(s).backgroundColor),
      );
    const accentRgb = await page.evaluate((accent) => {
      const probe = document.createElement("span");
      probe.style.color = accent;
      document.body.append(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      return rgb;
    }, accent);
    for (const ink of inks) expect(ink).not.toBe(accentRgb);
    const outside = await contrastOf(
      page,
      ".timeline-v2-stem:not([data-in-window])",
    );
    expect(outside.items.length).toBeGreaterThan(3);
    expect(outside.min).toBeGreaterThanOrEqual(3);
    const inside = await contrastOf(page, ".timeline-v2-stem[data-in-window]");
    expect(inside.min).toBeGreaterThanOrEqual(3);
    expect(
      (await contrastOf(page, ".timeline-v2-caps")).min,
    ).toBeGreaterThanOrEqual(3);
    expect(
      (await contrastOf(page, ".timeline-v2-axis", { part: "border" })).min,
    ).toBeGreaterThanOrEqual(3);
    expect(
      (await contrastOf(page, ".timeline-v2-selection", { part: "border" }))
        .min,
    ).toBeGreaterThanOrEqual(3);
    // Every text in the timeline reads at 4.5:1.
    const text = await contrastOf(
      page,
      `${ROOT} :is(h2, .timeline-v2-day-count, .timeline-v2-range-words, .timeline-v2-words > span, .timeline-v2-flag, .timeline-v2-head-label, .timeline-v2-month-label, .timeline-v2-day-label, .timeline-v2-legend > span, .timeline-v2-readout, .timeline-v2-note, .timeline-v2-back > span, .timeline-v2-back-action, .timeline-v2-event-label, .timeline-v2-events button, .timeline-v2-play:not(:disabled), summary)`,
    );
    expect(text.items.length).toBeGreaterThan(20);
    // The window above moved off Compare's report, so the note that says
    // why Compare is empty is on screen and measured with the rest.
    expect(text.items.some((i) => i.path.includes("timeline-v2-back"))).toBe(
      true,
    );
    expect(text.items.filter((i) => i.ratio < 4.5)).toEqual([]);
    // Every part of both dates is text in full ink, the year too, which the
    // browser makes read-only (and greys) when both bounds share a year.
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );
    for (const name of [
      "Publication window start date",
      "Publication window end date",
    ]) {
      const glyphs = await dateFieldInk(page, name);
      // Eight digits, two separators and the picker (touching glyphs read
      // as one run; how many touch depends on where the field stands).
      expect(glyphs.length, name).toBeGreaterThanOrEqual(6);
      expect(
        glyphs.filter((ink) => ink < 4.5),
        name,
      ).toEqual([]);
    }
    // The heading's icon and Replay are neutral.
    const neutral = await page.evaluate(() => ({
      icon: getComputedStyle(
        document.querySelector(".timeline-v2-heading > svg")!,
      ).color,
      muted: getComputedStyle(document.querySelector(".timeline-v2-day-count")!)
        .color,
      replay: getComputedStyle(document.querySelector(".timeline-v2-play")!)
        .color,
    }));
    expect(neutral.icon).toBe(neutral.muted);
    expect(neutral.replay).not.toBe(accentRgb);
    // Focus rings are the only other amber, and every stop shows one.
    await page.getByLabel("Publication window start date").focus();
    const steps = await focusAudit(page, { tabs: 14 });
    for (const step of steps.filter(
      (s) => s && s.path.includes("timeline-v2"),
    )) {
      expect(step!.ring, step!.name).toBe(true);
      expect(step!.opacity, step!.name).toBe(1);
      expect(step!.belowTopBar, step!.name).toBe(true);
    }
    expect(await amberScan(page, ROOT, { allow })).toEqual([]);
  });
}

/* ---- 7 ----------------------------------------------------------------- */

for (const width of [390, 1440]) {
  test(`the stem head contains the busiest report date (${width})`, async ({
    page,
  }) => {
    await open(page, { width });
    const head = page.locator(".timeline-v2-head");
    await expect(head).toHaveAttribute("data-direction", "count");
    const max = Number(await head.getAttribute("data-scale-max"));
    const busiest = Math.max(...reportDates.map(numericOn));
    const tallest = Math.max(...reportDates.map(cellsOn), undatedCells);
    expect(max).toBeGreaterThanOrEqual(busiest);
    expect(max).toBeGreaterThanOrEqual(tallest);
    // Whole-number ticks from 0 whose last one is the head's max.
    const ticks = (
      await page.locator(".timeline-v2-head-label").allTextContents()
    ).map(Number);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBe(max);
    for (const tick of ticks) expect(Number.isInteger(tick)).toBe(true);
    await expect(page.locator(".timeline-v2-words")).toContainText(
      "numeric cells · a count",
    );
    await expect(page.locator(".timeline-v2-words")).not.toContainText(
      "better",
    );

    // Every stem, cap and the bin: height ÷ lane = count ÷ max, ±1px.
    const { lane, stems, bin } = await geometry(page);
    for (const stem of stems) {
      expect(
        Math.abs(stem.height - (stem.count / max) * lane.height),
        stem.date,
      ).toBeLessThanOrEqual(1);
      const missing = cellsOn(stem.date) - stem.count;
      const caps = stem.caps.reduce((n, c) => n + c.height, 0);
      expect(
        Math.abs(caps - (missing / max) * lane.height),
        stem.date,
      ).toBeLessThanOrEqual(1);
      // The tallest stack ends at or under the last tick.
      expect(stem.height + caps).toBeLessThanOrEqual(lane.height + 0.5);
    }
    expect(
      Math.abs(bin.height - (undatedNumeric / max) * lane.height),
    ).toBeLessThanOrEqual(1);

    // At rest (reduced motion) nothing grows; with motion on, the stems grow
    // together from the baseline, once, when the block arrives.
    expect(
      await page
        .locator(".timeline-v2-stem")
        .evaluateAll((s) => s.flatMap((el) => el.getAnimations()).length),
    ).toBe(0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(PAGE);
    const block = page.locator(ROOT);
    await expect(block).toHaveClass(/reveal-pending/);
    // Waiting, nothing in the block animates.
    expect(
      await block.evaluate((el) => el.getAnimations({ subtree: true }).length),
    ).toBe(0);
    // Every stem's arrival, as it starts: its keyframes, its easing, when.
    await page.evaluate(() => {
      const w = window as Window & { __grow?: unknown[] };
      w.__grow = [];
      document.addEventListener("animationstart", (event) => {
        const el = event.target as HTMLElement;
        if (!el.matches(".timeline-v2-stem, .timeline-v2-bin-stem")) return;
        w.__grow!.push({
          name: event.animationName,
          easing: getComputedStyle(el).animationTimingFunction,
          at: Math.round(event.timeStamp),
        });
      });
    });
    await block.scrollIntoViewIfNeeded();
    await expect(block).toHaveClass(/reveal-in/);
    const count = reportDates.length + 1;
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as Window & { __grow?: unknown[] }).__grow!.length,
        ),
      )
      .toBe(count);
    const grow = (await page.evaluate(
      () => (window as Window & { __grow?: unknown[] }).__grow,
    )) as { name: string; easing: string; at: number }[];
    for (const g of grow) {
      expect(g.name).toBe("mo-grow-y");
      expect(g.easing).toBe("cubic-bezier(0.2, 0, 0, 1)");
    }
    // Together: every stem starts in the same frame.
    const starts = grow.map((g) => g.at);
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThanOrEqual(20);
    await expect(block).toHaveAttribute("data-grown", "", { timeout: 5_000 });
    expect(
      await page
        .locator(".timeline-v2-stem")
        .evaluateAll((s) => s.flatMap((el) => el.getAnimations()).length),
    ).toBe(0);
  });
}
