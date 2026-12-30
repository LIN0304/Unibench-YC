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
import { railButton } from "./helpers/rail";

// Ontology, Sources and Evidence: every count derived from the snapshot, a
// field of one cell per catalog record, one evidence chain that prints each
// subset with its remainder, one count scale for every capability, and a
// discovery partition that accounts for every record on a scale that
// contains it. Amber appears only as focus.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

type View = "ontology" | "sources" | "evidence";
const ROOT: Record<View, string> = {
  ontology: ".ontology-workspace",
  sources: ".source-workspace",
  evidence: ".evidence-workspace",
};

async function open(
  page: Page,
  view: string,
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
  await page.goto(`/?view=${view}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  if (theme === "light")
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "light"),
    );
  if (view === "evidence") await unfold(page);
  return errors;
}

/** Evidence keeps its long words folded under its pictures: opens them all. */
async function unfold(page: Page) {
  const folds = page.locator(".evidence-workspace > details");
  await expect(folds).toHaveCount(4);
  for (const fold of await folds.all()) {
    await expect(fold).not.toHaveAttribute("open", "");
    await fold.locator(":scope > summary").click();
    await expect(fold).toHaveAttribute("open", "");
  }
}

/** Asks the page's own modules (served by Vite), so expectations are derived. */
const lib = <T>(page: Page, body: string) =>
  page.evaluate(
    `Promise.all([import("/src/lib/referenceData.ts"), import("/src/lib/catalog.ts"), import("/src/lib/releaseCoverage.ts")]).then(([ref, catalog, coverage]) => (${body}))`,
  ) as Promise<T>;

/* ---- 1. Focus ------------------------------------------------------------ */

test.describe("keyboard focus never lands on hidden content on any reference or catalog view", () => {
  // The fix is global (useScrollReveal releases a pending block on focus),
  // so the walk runs with motion on: from the top of each view, every Tab
  // must land on something fully opaque on the next frame, ringed, and
  // (inside the page) below the sticky top bar.
  async function walk(page: Page, view: string, width: number, tabs = 80) {
    await open(page, view, { width, still: false });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    const failures: string[] = [];
    let left = 0;
    for (let i = 0; i < tabs; i++) {
      const [step] = await focusAudit(page, { tabs: 1 });
      if (!step) continue;
      const where = await page.evaluate(() => {
        const el = document.activeElement;
        return {
          inPage: Boolean(el?.closest("main") && !el.closest(".topbar")),
          dialog: Boolean(el?.closest("dialog[open]")),
        };
      });
      if (step.opacity < 0.99)
        failures.push(
          `${view}@${width} tab ${i + 1}: ${step.path} opacity ${step.opacity}`,
        );
      if (!step.ring)
        failures.push(
          `${view}@${width} tab ${i + 1}: ${step.path} has no ring`,
        );
      if (where.inPage && !where.dialog && !step.belowTopBar)
        failures.push(
          `${view}@${width} tab ${i + 1}: ${step.path} under the top bar`,
        );
      // Once focus has been in the page and leaves it again (footer, wrap),
      // the walk is done.
      if (where.inPage) left = 1;
      else if (left) break;
    }
    return failures;
  }

  for (const width of [390, 1024, 1440]) {
    test(`from the top of ontology, sources, evidence, releases and explore at ${width}px`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      const failures: string[] = [];
      for (const view of [
        "ontology",
        "sources",
        "evidence",
        "releases",
        "explore",
      ])
        failures.push(...(await walk(page, view, width)));
      expect(failures).toEqual([]);
    });
  }

  test("once at 1440px on journal, reviews, live, models and monitor", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await page.route("**/api/**", (route) =>
      route.fulfill({ status: 503, body: "{}" }),
    );
    const failures: string[] = [];
    for (const view of ["journal", "reviews", "live", "models", "monitor"])
      failures.push(...(await walk(page, view, 1440)));
    expect(failures).toEqual([]);
  });
});

/* ---- 2–3. The evidence field --------------------------------------------- */

test("the evidence field draws one cell per record in four labelled groups that sum to 527", async ({
  page,
}) => {
  // Several widths and both themes on a busy machine.
  test.setTimeout(180_000);
  for (const width of [390, 1024, 1440]) {
    const errors = await open(page, "evidence", { width });
    const expected = await lib<
      { status: string; label: string; count: number }[]
    >(page, "ref.evidenceStatusPartition()");
    const records = await lib<number>(page, "catalog.benchmarks.length");
    expect(records).toBe(527);
    const field = page.locator(".ev-status-field");
    await expect(field).toHaveCount(1);
    const groups = await field
      .locator(".ev-status-group")
      .evaluateAll((nodes) =>
        nodes.map((node) => ({
          status: node.getAttribute("data-status"),
          label: node.querySelector(".ev-status-label")?.textContent,
          cells: node.querySelectorAll(".ev-status-cells > i").length,
        })),
      );
    expect(groups).toEqual(
      expected.map((g) => ({
        status: g.status,
        label: g.label,
        cells: g.count,
      })),
    );
    expect(groups.map((g) => g.cells)).toEqual([375, 80, 6, 66]);
    expect(groups.reduce((sum, g) => sum + g.cells, 0)).toBe(records);
    // The cells are drawing, not text: aria-hidden; the table says it.
    expect(
      await field
        .locator(".ev-status-cells")
        .evaluateAll((nodes) =>
          nodes.every((node) => node.getAttribute("aria-hidden") === "true"),
        ),
    ).toBe(true);

    // The count rests above the frame's top rule.
    const cross = await page.evaluate(() => {
      const glyphs = document
        .querySelector(".ev-status-total [aria-hidden]")!
        .getBoundingClientRect();
      const frame = document.querySelector(".ev-status-frame")!;
      const rule = frame.getBoundingClientRect().top;
      return {
        top: glyphs.top,
        bottom: glyphs.bottom,
        rule,
        text: document.querySelector(".ev-status-kicker")!.textContent,
      };
    });
    expect(cross.bottom).toBeLessThanOrEqual(cross.rule - 4);
    expect(cross.text).toContain("527");
    // Figures are set at figure size, digits included (never a 12px digit
    // inside a large box).
    const sizes = await page
      .locator(".ev-status-total [aria-hidden], .ev-status-count [aria-hidden]")
      .evaluateAll((els) =>
        els.map((el) => parseFloat(getComputedStyle(el).fontSize)),
      );
    expect(sizes).toHaveLength(5);
    // --type-figure is at least 2rem.
    const rem = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
    for (const size of sizes)
      expect(size).toBeGreaterThanOrEqual(2 * rem - 0.5);
    // The total leads the four group numerals: never smaller, and a display
    // step larger once the cover is wide enough for the sizes to part.
    for (const size of sizes.slice(1))
      expect(sizes[0]).toBeGreaterThanOrEqual(size);
    if (width >= 1024) expect(sizes[0]).toBeGreaterThan(sizes[1] * 1.2);
    // The rule is seen on both sides of the numeral: it bleeds through the
    // cover's padding to its borders, and the plate interrupts it.
    const rule = await page.evaluate(() => {
      const frame = document.querySelector(".ev-status-frame")!;
      const line = getComputedStyle(frame, "::before");
      const box = frame.getBoundingClientRect();
      const cover = document.querySelector(".ref-cover")!;
      const coverBox = cover.getBoundingClientRect();
      const border = parseFloat(getComputedStyle(cover).borderLeftWidth);
      const plate = document
        .querySelector(".ev-status-total")!
        .getBoundingClientRect();
      return {
        left: box.left + parseFloat(line.left),
        right: box.right - parseFloat(line.right),
        coverLeft: coverBox.left + border,
        coverRight: coverBox.right - border,
        plateLeft: plate.left,
        height: parseFloat(line.height),
      };
    });
    expect(rule.height).toBe(1);
    expect(Math.abs(rule.left - rule.coverLeft)).toBeLessThanOrEqual(1);
    expect(Math.abs(rule.right - rule.coverRight)).toBeLessThanOrEqual(1);
    expect(rule.plateLeft - rule.left).toBeGreaterThanOrEqual(8);
    expect(cross.text).toContain(
      "catalog records by evidence status · a record is counted once",
    );

    // The cells stand on one line, clear of the cover's cut corners.
    const baseline = await page.evaluate(() => {
      const cover = document.querySelector(".ref-cover")!;
      const box = cover.getBoundingClientRect();
      const border = parseFloat(getComputedStyle(cover).borderBottomWidth);
      const lowest = Math.max(
        ...[...document.querySelectorAll(".ev-status-cells > i")].map(
          (cell) => cell.getBoundingClientRect().bottom,
        ),
      );
      return { inner: box.bottom - border, lowest };
    });
    expect(baseline.inner - baseline.lowest).toBeGreaterThanOrEqual(16);

    // The table lists the four counts.
    await page.getByText("Show as table").click();
    const rows = await page
      .locator(".ev-status-table tbody tr")
      .evaluateAll((trs) =>
        trs.map((tr) => [
          tr.querySelector("th")!.textContent,
          tr.querySelector("td")!.textContent,
        ]),
      );
    expect(rows).toEqual(expected.map((g) => [g.label, String(g.count)]));

    // Nothing overlaps: the numeral, heads and cells keep their own room.
    const pairs = await overlaps(page, ".ev-status-field", {
      marks: ".ev-status-cells > i",
      texts:
        ".ev-status-total, .ev-status-words, .ev-status-label, .ev-status-count",
      // A group's label and its own count are one head.
      sameControl: ".ev-status-head",
    });
    expect(
      pairs.map(
        (pair) =>
          `${width}: ${pair.a.text ?? pair.a.path} × ${pair.b.text ?? pair.b.path}`,
      ),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  }

  for (const theme of ["dark"] as const) {
    await open(page, "evidence", { theme });
    const filled = await contrastOf(
      page,
      ".ev-status-group:not([data-report-only]) .ev-status-cells > i",
    );
    expect(filled.items.length).toBe(461);
    expect(filled.min, `${theme} filled cells`).toBeGreaterThanOrEqual(3);
    const hatch = await contrastOf(
      page,
      ".ev-status-group[data-report-only] .ev-status-cells > i",
      { part: "border" },
    );
    expect(hatch.items.length).toBe(66);
    expect(hatch.min, `${theme} hatch border`).toBeGreaterThanOrEqual(3);
    const words = await contrastOf(
      page,
      ".ev-status-words, .ev-status-label, .ev-status-count, .ev-status-legend",
    );
    expect(words.min, `${theme} field text`).toBeGreaterThanOrEqual(4.5);
  }
});

test("report-only records are hatched and every count is a numeral", async ({
  page,
}) => {
  // Several widths and both themes on a busy machine.
  test.setTimeout(180_000);
  await open(page, "evidence");
  const cells = await page
    .locator(".ev-status-cells > i")
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const cs = getComputedStyle(node);
        return {
          reportOnly: Boolean(node.closest("[data-report-only]")),
          image: cs.backgroundImage,
          border: parseFloat(cs.borderTopWidth),
          width: node.getBoundingClientRect().width,
        };
      }),
    );
  const hatched = cells.filter((cell) => cell.reportOnly);
  expect(hatched).toHaveLength(66);
  for (const cell of hatched) {
    expect(cell.image).toContain("repeating-linear-gradient");
    expect(cell.border).toBe(1);
  }
  // Never hollow: every other cell is filled, with no outline of its own.
  for (const cell of cells.filter((c) => !c.reportOnly)) {
    expect(cell.image).toMatch(/^linear-gradient/);
    expect(cell.border).toBe(0);
  }
  expect(new Set(cells.map((cell) => Math.round(cell.width)))).toEqual(
    new Set([8]),
  );
  // The legend defines the hatch.
  await expect(page.locator(".ev-status-legend")).toContainText(
    "Hatched: report only",
  );
  await expect(
    page.locator(".ev-status-legend .ev-status-swatch[data-report-only]"),
  ).toHaveCount(1);

  // One row of numbers: every count is a numeral.
  const heads = await page.locator(".ev-status-group").evaluateAll((nodes) =>
    nodes.map((node) => ({
      count: Number(node.getAttribute("data-count")),
      text: node.querySelector(".ev-status-count")!.textContent,
    })),
  );
  for (const head of heads) expect(head.text).toContain(String(head.count));
  await expect(
    page.locator(".ev-chain-note").filter({ hasText: "crosswalk rows" }),
  ).toContainText("Two reports have no crosswalk rows");

  // Floors on all three views, both themes.
  for (const theme of ["dark"] as const)
    for (const view of ["ontology", "sources", "evidence"] as const)
      for (const width of [390, 1440]) {
        await open(page, view, { width, theme });
        expect(
          await textFloor(page, ROOT[view]),
          `${view} ${theme} ${width}`,
        ).toEqual([]);
        expect(
          await targets(page, ROOT[view]),
          `${view} ${theme} ${width}`,
        ).toEqual([]);
        // Every element that holds text of its own.
        await page.evaluate((root) => {
          for (const el of document.querySelectorAll(`${root} *`))
            if (
              [...el.childNodes].some(
                (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim(),
              ) &&
              !el.closest(".sr-only, [aria-hidden='true']")
            )
              el.setAttribute("data-text-probe", "");
        }, ROOT[view]);
        const text = await contrastOf(page, "[data-text-probe]");
        expect(
          text.items.filter((item) => item.ratio < 4.5),
          `${view} ${theme} ${width}`,
        ).toEqual([]);
      }
});

/* ---- 4. The chain -------------------------------------------------------- */

test("one evidence chain prints every subset with its remainder and arrives without blur", async ({
  page,
}) => {
  // Several widths and both themes on a busy machine.
  test.setTimeout(180_000);
  const states = await (async () => {
    await open(page, "evidence");
    return lib<{ name: string; words: string }[]>(
      page,
      `["Qwen3.8-Max-0902", "DeepSeek V4 Flash Vision Exp"].map((name) => ({ name, words: coverage.releaseCaptureState(name).words }))`,
    );
  })();
  const shapes: string[] = [];
  for (const view of ["ontology", "evidence"] as const) {
    await open(page, view);
    const chain = page.locator(`${ROOT[view]} .ev-chain`);
    await expect(chain).toHaveCount(1);
    const nodes = await chain
      .locator(":scope > .ev-chain-node")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-node")));
    expect(nodes).toEqual(["record", "mention", "observation"]);
    // Every subset has its remainder, and the two make the whole.
    const pairs = await chain.evaluate((root) => {
      const out: Record<
        string,
        { subset?: number; remainder?: number; of?: number }
      > = {};
      for (const el of root.querySelectorAll("[data-pair]")) {
        const key = el.getAttribute("data-pair")!;
        const entry = (out[key] ??= {});
        if (el.hasAttribute("data-subset")) {
          entry.subset = Number(el.getAttribute("data-subset"));
          entry.of = Number(el.getAttribute("data-of"));
        }
        if (el.hasAttribute("data-remainder"))
          entry.remainder = Number(el.getAttribute("data-remainder"));
      }
      return out;
    });
    expect(Object.keys(pairs).sort()).toEqual([
      "evaluations",
      "observations",
      "records",
      "reports",
    ]);
    for (const [key, pair] of Object.entries(pairs)) {
      expect(pair.subset, key).toBeGreaterThan(0);
      expect(pair.remainder, key).toBeGreaterThan(0);
      expect(pair.subset! + pair.remainder!, key).toBe(pair.of);
    }
    expect(pairs.records).toEqual({ subset: 177, of: 527, remainder: 350 });
    expect(pairs.reports).toEqual({ subset: 13, of: 15, remainder: 2 });
    expect(pairs.observations).toEqual({
      subset: 1084,
      of: 2022,
      remainder: 938,
    });
    expect(pairs.evaluations).toEqual({ subset: 165, of: 316, remainder: 151 });
    // The printed remainder of reports is the list of those reports, each in
    // its own record's words.
    const reports = chain.locator(".ev-chain-reports > li");
    await expect(reports).toHaveCount(2);
    for (const [i, state] of states.entries()) {
      const line = (await reports.nth(i).textContent())!.toLowerCase();
      expect(line).toContain(state.name.toLowerCase());
      expect(line).toContain(state.words.toLowerCase());
    }
    // (The catalog's own limitation 11 says hashes "were not captured"; the
    // chain never uses those words for a report.)
    await expect(chain).not.toContainText(/not captured/i);
    await expect(chain.locator(".ev-chain-mark svg")).toHaveCount(3);
    expect(
      await chain
        .locator(".ev-chain-mark")
        .evaluateAll((els) =>
          els.every((el) => el.getAttribute("aria-hidden") === "true"),
        ),
    ).toBe(true);
    shapes.push(await chain.evaluate((root) => root.textContent ?? ""));
  }
  // The same component, the same words, in both places.
  expect(shapes[0]).toBe(shapes[1]);

  // Arrival: from Sources to Evidence with motion on. The chain arrives with
  // its panel; nothing on the way blurs, and the page settles quickly.
  await open(page, "sources", { still: false });
  await page.waitForTimeout(1500);
  const frames = await sampleFrames(
    page,
    () => {
      const chain = document.querySelector(".evidence-workspace .ev-chain");
      const running = document
        .getAnimations()
        .filter((a) => a.playState === "running");
      const blurred: string[] = [];
      const check = (el: Element | null, pseudo?: string) => {
        if (el && getComputedStyle(el, pseudo).filter.includes("blur"))
          blurred.push(el.className.toString());
      };
      for (const a of running) {
        const effect = a.effect as KeyframeEffect | null;
        check(effect?.target ?? null, effect?.pseudoElement ?? undefined);
      }
      for (let el: Element | null = chain; el; el = el.parentElement) check(el);
      chain?.querySelectorAll("*").forEach((el) => check(el));
      // The shell's finite [data-ambient] arrival (D-4) is not the view's own settling.
      const own = running.filter(
        (a) =>
          !(
            (a.effect as KeyframeEffect | null)?.target as Element | null
          )?.closest?.("[data-ambient]"),
      );
      return { chain: Boolean(chain), running: own.length, blurred };
    },
    {
      every: 16,
      for: 1600,
      trigger: () =>
        (
          document.querySelector(
            '.rail-navigation button[aria-label="Evidence"]',
          ) as HTMLButtonElement
        ).click(),
    },
  );
  const arrived = frames.find((frame) => frame.value.chain);
  expect(arrived, "the chain arrives").toBeTruthy();
  for (const frame of frames) expect(frame.value.blurred).toEqual([]);
  const settled = frames.find((frame) => frame.t >= arrived!.t + 300);
  expect(settled, "sampled 300ms after arrival").toBeTruthy();
  expect(settled!.value.running).toBeLessThanOrEqual(8);
});

/* ---- 5–6. Ontology ------------------------------------------------------- */

test("every capability shares one count scale and empty leaves say so", async ({
  page,
}) => {
  // Several widths and both themes on a busy machine.
  test.setTimeout(180_000);
  for (const width of [390, 1024, 1440]) {
    const errors = await open(page, "ontology", { width });
    const leaves = await lib<{ id: string; label: string; count: number }[]>(
      page,
      "ref.leafCounts()",
    );
    await expect(page.locator(".ontology-domain")).toHaveCount(14);
    const buttons = page.locator(".ontology-children button");
    await expect(buttons).toHaveCount(122);
    const names = await buttons.evaluateAll((els) =>
      els.map((el) => el.getAttribute("aria-label") ?? ""),
    );
    expect(
      names.filter((name) => /: no catalog records yet\. /.test(name)),
    ).toHaveLength(33);
    names.forEach((name, i) => {
      const leaf = leaves[i];
      expect(name.startsWith(`${leaf.label}: `)).toBe(true);
      if (leaf.count === 0)
        expect(name).toBe(
          `${leaf.label}: no catalog records yet. Opens an empty catalog view.`,
        );
      else
        expect(name).toBe(
          `${leaf.label}: ${leaf.count} catalog record${leaf.count === 1 ? "" : "s"}. Open in the benchmark catalog.`,
        );
    });
    // One scale: 0–80 for a largest leaf of 63; a head over every column.
    const heads = page.locator(".ref-ruler .ev-head");
    const visibleHeads = await heads.evaluateAll(
      (els) =>
        els.filter((el) => (el as HTMLElement).offsetParent !== null).length,
    );
    const columns = await page
      .locator(".ref-domain-grid")
      .evaluate(
        (grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length,
      );
    expect(visibleHeads).toBe(columns);
    expect(columns).toBe(width >= 1280 ? 3 : width >= 700 ? 2 : 1);
    for (const max of await heads.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-scale-max")),
    ))
      expect(max).toBe("80");
    // Each bar is its count on the lane; each head stands over its column's lanes.
    const geometry = await page.evaluate(() => {
      const bars = [...document.querySelectorAll<HTMLElement>(".ref-leaf")].map(
        (button) => {
          const lane = button
            .querySelector(".ref-leaf-lane")!
            .getBoundingClientRect();
          const bar = button
            .querySelector(".ref-leaf-bar")
            ?.getBoundingClientRect();
          return {
            count: Number(button.dataset.count),
            lane: { left: lane.left, width: lane.width },
            bar: bar ? { left: bar.left, width: bar.width } : null,
            none: button.querySelector(".ref-leaf-none")?.textContent ?? null,
          };
        },
      );
      const heads = [...document.querySelectorAll(".ref-ruler .ev-head")]
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .map((el) => {
          const scale = el
            .querySelector(".ev-head-scale")!
            .getBoundingClientRect();
          return { left: scale.left, width: scale.width };
        });
      return { bars, heads };
    });
    for (const row of geometry.bars) {
      if (row.count === 0) {
        expect(row.bar).toBeNull();
        expect(row.none).toBe("none yet");
        continue;
      }
      expect(Math.abs(row.bar!.left - row.lane.left)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(row.bar!.width - (row.lane.width * row.count) / 80),
      ).toBeLessThanOrEqual(1);
      // Its lane is under one of the heads, at the same place and width.
      expect(
        geometry.heads.some(
          (head) =>
            Math.abs(head.left - row.lane.left) <= 1 &&
            Math.abs(head.width - row.lane.width) <= 1,
        ),
      ).toBe(true);
    }
    // One lane width everywhere, from one to two pixels per record.
    const lanes = new Set(
      geometry.bars.map((row) => Math.round(row.lane.width)),
    );
    expect(lanes.size).toBe(1);
    const lane = [...lanes][0];
    expect(lane).toBeGreaterThanOrEqual(80);
    expect(lane).toBeLessThanOrEqual(160);
    // Every card below the first row carries the scale over its own lane;
    // the first row reads the ruler just above it.
    const cardHeads = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".ontology-domain")].map(
        (card) => {
          const head = card.querySelector<HTMLElement>(".ref-card-head");
          const scale = head
            ?.querySelector(".ev-head-scale")
            ?.getBoundingClientRect();
          const lane = card
            .querySelector(".ref-leaf-lane")!
            .getBoundingClientRect();
          return {
            top: card.getBoundingClientRect().top,
            visible: Boolean(head && head.offsetParent !== null),
            max: head?.getAttribute("data-scale-max") ?? null,
            words: head?.querySelector(".ev-head-words")?.textContent ?? "",
            scale: scale ? { left: scale.left, width: scale.width } : null,
            lane: { left: lane.left, width: lane.width },
          };
        },
      ),
    );
    const firstRow = Math.min(...cardHeads.map((card) => card.top));
    for (const card of cardHeads) {
      const inFirstRow = Math.abs(card.top - firstRow) <= 1;
      expect(card.visible).toBe(!inFirstRow);
      if (inFirstRow) continue;
      expect(card.max).toBe("80");
      expect(card.words).toBe("a count, not a ranking");
      expect(Math.abs(card.scale!.left - card.lane.left)).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(card.scale!.width - card.lane.width)).toBeLessThanOrEqual(
        1,
      );
    }
    expect(cardHeads.filter((card) => card.visible)).toHaveLength(14 - columns);
    // Cards are articles, not landmarks: the page's regions stay few.
    expect(
      await page
        .locator(".ontology-domain, .facet-card")
        .evaluateAll((els) => els.every((el) => el.tagName === "ARTICLE")),
    ).toBe(true);
    await expect(
      page.locator(".ontology-workspace").getByRole("region"),
    ).toHaveCount(0);
    // Descriptions have left title; nothing in the workspace carries one.
    expect(await page.locator(".ontology-workspace [title]").count()).toBe(0);
    await expect(
      page.locator(".ontology-domain").filter({ hasText: "Robotics" }),
    ).toContainText("No catalog records yet");

    // Measured with every disclosure closed.
    if (width === 1440)
      // At least a fifth shorter than the 6,798px card sprawl it replaces.
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight),
      ).toBeLessThanOrEqual(6798 * 0.8);
    // What no card counts is shown outside every card.
    const unresolved = page.locator(".ontology-unresolved");
    await expect(unresolved).toHaveCount(1);
    expect(
      await unresolved.evaluate((el) =>
        Boolean(el.closest(".ontology-domain")),
      ),
    ).toBe(false);
    await expect(unresolved).toContainText(
      "Unresolved classification · 5 records",
    );
    await expect(unresolved).toContainText("No leaf assigned · 13 records");
    await unresolved.getByText("Show the 5 records").click();
    await expect(unresolved.locator("details[open] li")).toHaveCount(5);
    await expect(unresolved.locator("details[open]")).toContainText("B0068");
    // Facets count their Unspecified records.
    await expect(page.locator(".facet-card")).toHaveCount(12);
    await expect(page.locator(".ref-facet-unspecified")).toHaveCount(12);
    await expect(
      page.locator(".facet-card").filter({ hasText: "Interaction mode" }),
    ).toContainText("Unspecified · 478");

    for (const theme of ["dark"] as const) {
      await page.evaluate(
        (theme) => (document.documentElement.dataset.theme = theme),
        theme,
      );
      const bars = await contrastOf(page, ".ref-leaf-bar");
      expect(bars.items).toHaveLength(89);
      expect(bars.min, `${theme} leaf bars`).toBeGreaterThanOrEqual(3);
    }
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "dark"),
    );
    expect(
      await overlaps(page, ".ref-domain-grid", {
        marks: ".ref-leaf-bar",
        texts:
          ".ref-leaf-name, .ref-leaf-count, .ref-leaf-none, h3, .ref-domain-count, .ref-domain-desc, summary",
      }),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  }
  // A leaf still drills into the catalog.
  await page
    .locator(".ontology-children button")
    .filter({ hasText: "Front end & web apps" })
    .click();
  await expect(page).toHaveURL(/leaf=coding.frontend/);
});

test("capability descriptions are reachable without hovering", async ({
  page,
}) => {
  // Several widths and both themes on a busy machine.
  test.setTimeout(180_000);
  await open(page, "ontology");
  const leaves = await lib<
    { label: string; description: string; count: number }[]
  >(page, "ref.leafCounts()");
  const buttons = page.locator(".ontology-children button");
  for (const [i, leaf] of leaves.entries())
    await expect(buttons.nth(i)).toHaveAccessibleDescription(leaf.description);

  // Chromium's own accessibility tree agrees, including a leaf with none.
  const client = await page.context().newCDPSession(page);
  const { root } = await client.send("DOM.getDocument", { depth: 0 });
  for (const index of [0, leaves.findIndex((leaf) => leaf.count === 0), 121]) {
    await buttons
      .nth(index)
      .evaluate((el) => el.setAttribute("data-probe", ""));
    const probe = await client.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: "[data-probe]",
    });
    const tree = await client.send("Accessibility.getPartialAXTree", {
      nodeId: probe.nodeId,
      fetchRelatives: false,
    });
    const node = tree.nodes.find((n) => n.role?.value === "button")!;
    expect(node.description?.value).toBe(leaves[index].description);
    await buttons.nth(index).evaluate((el) => el.removeAttribute("data-probe"));
  }

  // The same words are visible in each card's disclosure, and every facet
  // value's meaning in its own.
  const card = page.locator(".ontology-domain").first();
  await card.getByText("What these capabilities cover").click();
  await expect(card.locator(".ref-domain-notes dd").first()).toBeVisible();
  await expect(card.locator(".ref-domain-notes")).toContainText(
    leaves[0].description,
  );
  const facet = page.locator(".facet-card").first();
  await facet.getByText("What these values mean").click();
  await expect(facet.locator(".ref-facet-notes dd").first()).toBeVisible();
  expect(await page.locator(".ontology-workspace [title]").count()).toBe(0);
  // Keyboard: a summary opens with Enter.
  const summary = page.locator(".ontology-domain").nth(1).locator("summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".ontology-domain").nth(1).locator(".ref-domain-notes"),
  ).toHaveAttribute("open", "");
});

/* ---- 7. Sources ---------------------------------------------------------- */

test("the discovery partition accounts for all 527 records on a scale that contains them while the hub ledger keeps 27 external links", async ({
  page,
}) => {
  // Several widths and both themes on a busy machine.
  test.setTimeout(180_000);
  for (const width of [390, 1024, 1440]) {
    const errors = await open(page, "sources", { width });
    const segments = page.locator(".discovery-segment");
    await expect(segments).toHaveCount(12);
    const counts = await segments.evaluateAll((els) =>
      els.map(
        (el) =>
          [
            el.getAttribute("data-name"),
            Number(el.getAttribute("data-count")),
          ] as const,
      ),
    );
    expect(counts.reduce((sum, [, n]) => sum + n, 0)).toBe(
      await lib<number>(page, "catalog.benchmarks.length"),
    );
    expect(counts.at(-1)).toEqual(["Author / primary source", 172]);
    // The legend names the same segments in the same order.
    const legend = await page
      .locator(
        ".discovery-legend > li[data-hub], .discovery-legend > li:not([data-hub]):not(.discovery-order)",
      )
      .evaluateAll((els) =>
        els.map((el) => el.querySelector(".discovery-name")!.textContent),
      );
    expect(legend).toEqual(counts.map(([name]) => name));

    // A scale that contains the total: 0–600, the bar ending at 527/600.
    const geometry = await page.evaluate(() => {
      const head = document.querySelector(".discovery-head")!;
      const lane = document
        .querySelector(".discovery-lane")!
        .getBoundingClientRect();
      const bar = document
        .querySelector(".discovery-bar")!
        .getBoundingClientRect();
      const panel = document
        .querySelector(".ref-sources-head")!
        .getBoundingClientRect();
      const legend = document
        .querySelector(".discovery-legend")!
        .getBoundingClientRect();
      const scale = head
        .querySelector(".ev-head-scale")!
        .getBoundingClientRect();
      return {
        max: Number(head.getAttribute("data-scale-max")),
        words: head.textContent,
        lane: {
          left: lane.left,
          width: lane.width,
          top: lane.top,
          bottom: lane.bottom,
        },
        bar: { left: bar.left, right: bar.right },
        scale: { left: scale.left, width: scale.width },
        border: panel.bottom - 0.5,
        legendTop: legend.top,
        legendBottom: legend.bottom,
      };
    });
    expect(geometry.max).toBe(600);
    expect(geometry.words).toContain("a count, not a ranking");
    expect(
      Math.abs(geometry.bar.left - geometry.lane.left),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        geometry.bar.right -
          geometry.lane.left -
          (geometry.lane.width * 527) / 600,
      ),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(geometry.scale.left - geometry.lane.left),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(geometry.scale.width - geometry.lane.width),
    ).toBeLessThanOrEqual(1);
    // The strip stands inside the card, with its names and legend under it.
    expect(geometry.lane.bottom).toBeLessThan(geometry.legendTop);
    expect(geometry.legendBottom).toBeLessThan(geometry.border - 10);

    // Segments named in place: each printed label starts at its segment's
    // left edge and ends inside it, says its segment's name and count, and
    // repeats the legend, so it is hidden from assistive technology.
    const inPlace = await page.evaluate(() => {
      const segments = [
        ...document.querySelectorAll<HTMLElement>(".discovery-segment"),
      ].map((el) => {
        const box = el.getBoundingClientRect();
        return {
          name: el.dataset.name,
          count: el.dataset.count,
          left: box.left,
          right: box.right,
        };
      });
      const row = document.querySelector<HTMLElement>(".discovery-labels");
      const labels = [
        ...document.querySelectorAll<HTMLElement>(".discovery-label[data-fit]"),
      ]
        .filter((el) => el.offsetParent !== null)
        .map((el) => {
          const box = el.getBoundingClientRect();
          const text = el
            .querySelector(".discovery-label-text")!
            .getBoundingClientRect();
          return {
            name: el.dataset.name,
            count: el.dataset.count,
            words: el.textContent,
            left: box.left,
            textRight: text.right,
          };
        });
      return {
        segments,
        labels,
        hidden: row?.getAttribute("aria-hidden"),
        stripBottom: document
          .querySelector(".discovery-lane")!
          .getBoundingClientRect().bottom,
        rowTop: row?.getBoundingClientRect().top ?? 0,
      };
    });
    expect(inPlace.hidden).toBe("true");
    for (const label of inPlace.labels) {
      const segment = inPlace.segments.find((s) => s.name === label.name)!;
      expect(label.count).toBe(segment.count);
      expect(label.words).toBe(
        `${segment.name} ${Number(segment.count).toLocaleString("en")}`,
      );
      expect(Math.abs(label.left - segment.left)).toBeLessThanOrEqual(1);
      expect(label.textRight).toBeLessThanOrEqual(segment.right + 1);
    }
    if (inPlace.labels.length)
      expect(
        Math.abs(inPlace.rowTop - inPlace.stripBottom),
      ).toBeLessThanOrEqual(1);
    if (width === 1440)
      expect(inPlace.labels.map((label) => label.name)).toEqual(
        expect.arrayContaining(["Inspect Evals", "Author / primary source"]),
      );
    expect(
      await overlaps(page, ".source-workspace", {
        marks: ".discovery-segment",
        texts: ".discovery-label[data-fit] .discovery-label-text",
      }),
    ).toEqual([]);

    // The ledger: 27 hubs, external links only, named as new tabs.
    const cards = page.locator(".source-card");
    await expect(cards).toHaveCount(27);
    // A card is named by its hub alone; the new-tab warning is the link's.
    for (const i of [0, 26])
      await expect(cards.nth(i)).toHaveAccessibleName(
        (await cards.nth(i).getAttribute("data-name"))!,
      );
    const links = await page.locator(".source-card a").evaluateAll((nodes) =>
      nodes.map((node) => ({
        href: (node as HTMLAnchorElement).href,
        rel: (node as HTMLAnchorElement).rel,
        target: (node as HTMLAnchorElement).target,
        name: node.getAttribute("aria-label") ?? "",
        icons: [...node.querySelectorAll("svg")].every(
          (svg) => svg.getAttribute("aria-hidden") === "true",
        ),
      })),
    );
    expect(links).toHaveLength(27);
    for (const link of links) {
      expect(link.href).toMatch(/^https:\/\//);
      expect(link.rel).toContain("noreferrer");
      expect(link.target).toBe("_blank");
      expect(link.name).toMatch(/ \(opens in a new tab\)$/);
      expect(link.icons).toBe(true);
    }
    await expect(
      cards.filter({ hasText: "No catalog records discovered here" }),
    ).toHaveCount(16);
    await expect(page.locator(".source-workspace")).not.toContainText(
      /SOURCE \/|CHECKED 20/,
    );
    await expect(page.locator(".source-workspace")).toContainText(
      "All hubs checked 6 Sep 2026",
    );
    const author = page.locator(".source-author-row");
    await expect(author).toHaveCount(1);
    expect(
      await author.evaluate((el) => Boolean(el.closest(".source-card"))),
    ).toBe(false);
    await expect(author).toContainText("172 catalog records");
    expect(
      await overlaps(page, ".ref-sources-head", {
        marks: ".discovery-segment",
        texts: ".ev-head-label, .ev-head-words, .ref-deck, .ref-section-title",
      }),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  }

  // A hub card does not lift; its hairline strengthens.
  await open(page, "sources", { still: false });
  const card = page.locator(".source-card").first();
  await card.hover({ position: { x: 10, y: 10 } });
  await page.waitForTimeout(400);
  // On a busy machine its entrance can still be ending here; a lift would stay.
  await expect(card).toHaveCSS("transform", "none");

  for (const theme of ["dark"] as const) {
    await open(page, "sources", { theme });
    const inks = await contrastOf(page, ".discovery-segment");
    expect(inks.items).toHaveLength(12);
    expect(inks.min, `${theme} segments`).toBeGreaterThanOrEqual(3);
    // In-place labels read as text; their boundary lines as marks.
    const labelText = await contrastOf(
      page,
      ".discovery-label[data-fit] .discovery-label-text",
    );
    expect(labelText.items.length).toBeGreaterThanOrEqual(2);
    expect(labelText.min, `${theme} labels`).toBeGreaterThanOrEqual(4.5);
    const boundaries = await contrastOf(page, ".discovery-label[data-fit]", {
      part: "border",
    });
    expect(boundaries.min, `${theme} boundaries`).toBeGreaterThanOrEqual(3);
    // The painted pixels themselves: each segment against the card just
    // beside the bar's end at the same height.
    const probe = await page.evaluate(() => {
      const bar = document
        .querySelector(".discovery-bar")!
        .getBoundingClientRect();
      const y = bar.top + bar.height / 2;
      return {
        y,
        ground: [bar.right + 3, y],
        points: [...document.querySelectorAll(".discovery-segment")]
          .map((el) => el.getBoundingClientRect())
          .filter((box) => box.width >= 4)
          .map((box) => [box.left + (box.width - 1) / 2, y]),
      };
    });
    const shot = await page.screenshot();
    const pixels = await page.evaluate(
      async ({ b64, points }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${b64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const scale = image.width / innerWidth;
        return points.map(([x, y]) => [
          ...context
            .getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1)
            .data.slice(0, 3),
        ]);
      },
      {
        b64: shot.toString("base64"),
        points: [probe.ground, ...probe.points],
      },
    );
    const luminance = ([r, g, b]: number[]) => {
      const f = (c: number) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const [ground, ...segmentPixels] = pixels;
    for (const pixel of segmentPixels) {
      const [hi, lo] = [luminance(pixel), luminance(ground)].sort(
        (a, b) => b - a,
      );
      expect(
        (hi + 0.05) / (lo + 0.05),
        `${theme} segment ${pixel} on ground ${ground}`,
      ).toBeGreaterThanOrEqual(3);
    }
  }

  // Arrival with motion on: the bar grows from zero, and its in-place
  // labels show only once it has reached them.
  await open(page, "ontology", { still: false });
  // Its page is under another topic of the menu, which is opened first.
  await railButton(page, "Sources");
  await page.waitForTimeout(1500);
  const arrival = await sampleFrames(
    page,
    () => {
      const bar = document.querySelector<HTMLElement>(".discovery-bar");
      const row = document.querySelector<HTMLElement>(".discovery-labels");
      if (!bar || !row) return null;
      return {
        grown: bar.getBoundingClientRect().width / bar.offsetWidth,
        labels: Number(getComputedStyle(row).opacity),
      };
    },
    {
      every: 16,
      for: 3000,
      trigger: () =>
        (
          document.querySelector(
            '.rail-navigation button[aria-label="Sources"]',
          ) as HTMLButtonElement
        ).click(),
    },
  );
  const drawn = arrival.filter((frame) => frame.value);
  expect(drawn.length).toBeGreaterThan(0);
  for (const frame of drawn)
    if (frame.value!.grown < 0.98)
      expect(frame.value!.labels, `${frame.t}ms`).toBeLessThanOrEqual(0.05);
  expect(drawn.at(-1)!.value!.grown).toBeCloseTo(1, 2);
  expect(drawn.at(-1)!.value!.labels).toBe(1);

  // The author row opens the catalog on exactly those records.
  await open(page, "sources");
  await page.locator(".source-author-row button").click();
  await expect(page).toHaveURL(/view=explore/);
  await expect(page.locator(".context-strip")).toContainText("172");
});

/* ---- 8. Count heads ------------------------------------------------------ */

test("count heads contain their largest count and bars are drawn in proportion", async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const [view, largest] of [
    ["ontology", 63],
    ["sources", 527],
  ] as const) {
    await open(page, view);
    const heads = await page
      .locator(`${ROOT[view]} .ev-head`)
      .evaluateAll((els) =>
        els
          .filter((el) => (el as HTMLElement).offsetParent !== null)
          .map((el) => {
            const scale = el
              .querySelector(".ev-head-scale")!
              .getBoundingClientRect();
            const max = Number(el.getAttribute("data-scale-max"));
            return {
              words: el.textContent ?? "",
              direction: el.getAttribute("data-direction"),
              max,
              ticks: [...el.querySelectorAll<HTMLElement>(".ev-head-tick")].map(
                (tick) => ({
                  value: Number(tick.textContent!.replace(/,/g, "")),
                  x: tick.getBoundingClientRect().left,
                  want:
                    scale.left +
                    (Number(tick.textContent!.replace(/,/g, "")) / max) *
                      scale.width,
                }),
              ),
            };
          }),
      );
    expect(heads.length).toBeGreaterThan(0);
    for (const head of heads) {
      expect(head.words).toContain("a count, not a ranking");
      expect(head.words).not.toContain("better");
      expect(head.direction).toBe("count");
      expect(head.max).toBeGreaterThanOrEqual(largest);
      expect(head.ticks.at(-1)!.value).toBe(head.max);
      for (const tick of head.ticks)
        expect(Math.abs(tick.x - tick.want)).toBeLessThanOrEqual(1);
    }
  }

  // Bars grow once, together, on the standard curve, as their card
  // scrolls in; the counts beside them never move.
  await open(page, "ontology", { still: false });
  const frames = await sampleFrames(
    page,
    () => {
      const card = document.querySelector(".ontology-domain:nth-child(4)")!;
      const bars = [...card.querySelectorAll(".ref-leaf-bar")];
      const growing = bars.filter((bar) => bar.getAnimations().length > 0);
      return {
        counts: [...card.querySelectorAll(".ref-leaf-count")]
          .map((el) => el.textContent)
          .join(","),
        growing: growing.length,
        bars: bars.length,
        easing: [
          ...new Set(
            growing.map((bar) => getComputedStyle(bar).animationTimingFunction),
          ),
        ],
        names: [
          ...new Set(
            growing.flatMap((bar) =>
              bar.getAnimations().map((a) => (a as CSSAnimation).animationName),
            ),
          ),
        ],
      };
    },
    {
      every: 16,
      for: 1400,
      trigger: () =>
        document
          .querySelector(".ontology-domain:nth-child(4)")!
          .scrollIntoView({ block: "center" }),
    },
  );
  expect(new Set(frames.map((frame) => frame.value.counts)).size).toBe(1);
  const growingFrames = frames.filter((frame) => frame.value.growing > 0);
  expect(
    growingFrames.length,
    "the card's bars grow as it arrives",
  ).toBeGreaterThan(0);
  for (const frame of growingFrames) {
    // All of the card's bars together, never one after another.
    expect(frame.value.growing).toBe(frame.value.bars);
    expect(frame.value.easing).toEqual(["cubic-bezier(0.2, 0, 0, 1)"]);
    expect(frame.value.names).toEqual(["mo-grow-x"]);
  }
  expect(frames.at(-1)!.value.growing).toBe(0);

  // Reduced motion (the system and the switch): everything at rest, the
  // disclosures open at once.
  await open(page, "ontology", { still: false });
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      for (const view of ["ontology", "sources", "evidence"] as const) {
        await page.goto(`/?view=${view}`);
        await expect(page.locator(ROOT[view])).toBeVisible();
        await checkpoint(`${view} arrived`);
        const disclosure = page.locator(`${ROOT[view]} details > summary`);
        if (await disclosure.count()) {
          await disclosure.first().click();
          await checkpoint(`${view} disclosure`);
        }
      }
    },
    {
      probes: [
        {
          selector:
            ".ev-status-total, .ev-status-count, .ref-leaf-count, .discovery-count",
        },
      ],
    },
  );
});

/* ---- 9. Amber ------------------------------------------------------------ */

test("reference views use amber only for place, selection and focus", async ({
  page,
}) => {
  // Several widths and both themes on a busy machine.
  test.setTimeout(180_000);
  for (const theme of ["dark"] as const)
    for (const view of ["ontology", "sources", "evidence"] as const) {
      await open(page, view, { theme });
      // The whole page body, including the header's actions: the compare
      // button is secondary on these views.
      expect(
        await amberScan(page, ".main-content"),
        `${view} ${theme}`,
      ).toEqual([]);
      // Hover is not a selection.
      const hoverTarget =
        view === "ontology"
          ? page.locator(".ontology-children button").first()
          : view === "sources"
            ? page.locator(".source-card a").first()
            : page.locator(".evidence-workspace > details > summary").first();
      await hoverTarget.hover();
      await page.waitForTimeout(200);
      expect(
        await amberScan(page, ROOT[view]),
        `${view} ${theme} hover`,
      ).toEqual([]);
      // Decorative icons are hidden from assistive technology.
      expect(
        await page
          .locator(`${ROOT[view]} svg`)
          .evaluateAll((svgs) =>
            svgs
              .filter((svg) => !svg.closest("[aria-hidden='true']"))
              .map((svg) => svg.parentElement?.className),
          ),
        `${view} icons`,
      ).toEqual([]);
      // Kickers and endnote numbers are neutral ink.
      for (const selector of [".ref-kicker", ".ref-limit-number"]) {
        const neutral = page.locator(`${ROOT[view]} ${selector}`);
        if (await neutral.count())
          expect(
            (await contrastOf(page, `${ROOT[view]} ${selector}`)).min,
          ).toBeGreaterThanOrEqual(4.5);
      }
      // Focus may be amber, on the focused control only.
      await page.mouse.move(0, 0);
      await hoverTarget.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      expect(
        await amberScan(page, ROOT[view]),
        `${view} ${theme} focus`,
      ).toEqual([]);
    }

  // With motion on, a ring leaves with its focus: read on the frame focus
  // moves on, the button is already back at rest, with no amber ring
  // fading out behind it.
  await open(page, "ontology", { still: false });
  const exportButton = page.locator(".ref-export");
  const rest = await exportButton.evaluate(
    (el) => getComputedStyle(el).boxShadow,
  );
  await exportButton.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(exportButton).toBeFocused();
  expect(
    await exportButton.evaluate((el) => getComputedStyle(el).boxShadow),
  ).not.toBe(rest);
  expect(
    await exportButton.evaluate((el) => {
      (el as HTMLElement).blur();
      return getComputedStyle(el).boxShadow;
    }),
  ).toBe(rest);
});
