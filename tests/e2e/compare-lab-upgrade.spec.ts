import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  amberScan,
  contrastOf,
  overlaps,
  reducedMotionPass,
  targets,
  textFloor,
} from "./helpers/audit";

// The Comparison lab and the compare tray. The lab is one table, one column
// a test: published scores first, each from the one report the column names,
// then skills, reports and the record. It fits every width without a
// sideways scroll, follows a model through the columns, and says a missing
// score in words. The tray reserves its own height on every other view.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const LAB = ".cx";
const THREE = ["B0125", "B0128", "B0129"];
/** The tray's records: names long enough to fold it. */
const TRAY = ["B0125", "B0007", "B0168"];
const SIX = ["B0125", "B0007", "B0168", "B0474", "B0070", "B0435"];
/** CharXiv: in the catalog, with no published score linked to it. */
const UNSCORED = "B0435";

/** Seeds the compared records once per test (a reload keeps what the page stored). */
async function seed(page: Page, ids: string[]) {
  await page.addInitScript((ids) => {
    if (sessionStorage.getItem("compare-lab-seeded")) return;
    sessionStorage.setItem("compare-lab-seeded", "1");
    localStorage.setItem("unibench-comparison", JSON.stringify(ids));
  }, ids);
}

async function openLab(page: Page, ids: string[], width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height: 1000 });
  await seed(page, ids);
  await page.goto("/?view=compare");
  await expect(page.locator(LAB)).toBeVisible();
  await expect(page.locator(`${LAB} thead th[data-column]`)).toHaveCount(
    ids.length,
  );
  return errors;
}

async function openCatalog(page: Page, ids: string[], width = 1440) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height: 900 });
  await seed(page, ids);
  await page.goto("/?view=explore&map=network");
  await expect(page.locator(".benchmark-table")).toBeVisible();
  return errors;
}

const setTheme = (page: Page, theme: "dark" | "light") =>
  page.evaluate((theme) => {
    if (theme === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
  }, theme);

/** Marks every element that holds its own visible text, for contrast checks. */
const markText = (page: Page, root: string) =>
  page.evaluate((root) => {
    for (const el of document.querySelectorAll(`${root} *`)) {
      el.removeAttribute("data-audit-text");
      if (el.closest(".sr-only")) continue;
      const own = [...el.childNodes].some(
        (n) => n.nodeType === 3 && (n.textContent ?? "").trim(),
      );
      if (own) el.setAttribute("data-audit-text", "");
    }
  }, root);

/** Waits until nothing in the lab is arriving or moving. */
const still = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .querySelector(".cx")!
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === "running").length,
      ),
    )
    .toBe(0);

const columnNames = (page: Page) =>
  page.locator(`${LAB} thead th[data-column] .cx-name`).allInnerTexts();

const remove = (page: Page, name: string) =>
  page
    .getByRole("button", {
      name: `Remove ${name} from comparison`,
      exact: true,
    })
    .click();

/** The rows each column shows, as the page prints them. */
const printed = (page: Page) =>
  page.locator(`${LAB} .cx-results td[data-column]`).evaluateAll((cells) =>
    cells.map((cell) => ({
      id: (cell as HTMLElement).dataset.column!,
      rows: [...cell.querySelectorAll("li")].map((li) => [
        li.querySelector(".cx-model")!.textContent!,
        li.querySelector(".cx-value")!.textContent!,
      ]),
    })),
  );

for (const [ids, widths] of [
  [["B0125"], [320, 390, 768, 1440]],
  [THREE.slice(0, 2), [320, 390, 768, 1440]],
  [THREE, [320, 390, 440, 768, 1024, 1280, 1440, 1920]],
  [SIX, [320, 390, 768, 1024, 1280, 1440, 1920]],
] as [string[], number[]][])
  test(`${ids.length} compared fit every width: nothing scrolls sideways, is cut or covered`, async ({
    page,
  }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors = await openLab(page, ids, widths[0]);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 1000 });
      const at = `${ids.length} at ${width}`;
      const fit = await page.evaluate(async () => {
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        );
        const lab = document.querySelector<HTMLElement>(".cx")!;
        const right = document.documentElement.clientWidth;
        return {
          page: document.documentElement.scrollWidth - innerWidth,
          lab: lab.scrollWidth - lab.clientWidth,
          outside: [...lab.querySelectorAll<HTMLElement>("*")]
            .filter((el) => {
              if (el.closest(".sr-only, dialog, svg")) return false;
              const box = el.getBoundingClientRect();
              return box.width > 1 && (box.right > right + 0.5 || box.left < 0);
            })
            .map((el) => el.className || el.tagName),
          stacked: lab.hasAttribute("data-stacked"),
          narrowest: Math.min(
            ...[...lab.querySelectorAll(".cx-results td[data-column] ol")].map(
              (el) => el.getBoundingClientRect().width,
            ),
          ),
        };
      });
      expect(fit.page, at).toBeLessThanOrEqual(0);
      expect(fit.lab, at).toBeLessThanOrEqual(0);
      expect(fit.outside, at).toEqual([]);
      // A column never gets too narrow to read: the tests stack instead.
      expect(fit.narrowest, at).toBeGreaterThan(120);
      expect(await columnNames(page), at).toHaveLength(ids.length);
      expect(
        await overlaps(page, LAB, {
          marks: "button, .cx-bar, .cx-yes > i, .cx-threads path",
        }),
        at,
      ).toEqual([]);
      expect(await textFloor(page, LAB), at).toEqual([]);
      expect(await targets(page, LAB), at).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

test("each column prints exactly its own report's scores, and a missing score is a word", async ({
  page,
}) => {
  const errors = await openLab(page, THREE);
  // The page's own module, served by Vite, reads the same report.
  const expected = (await page.evaluate(
    `import("/src/lib/compareLab.ts").then((lib) => {
      const ids = ${JSON.stringify(THREE)};
      const open = lib.openingReports(ids);
      return ids.map((id) => {
        const cohort = lib.reportsOf(id).find((c) => lib.cohortId(c) === open.get(id));
        const results = lib.resultsOf(cohort);
        const said = (rows) => rows.map((r) => [r.name, r.text]);
        return { id, rows: said(results.rows), first: said(lib.openingRows(results)) };
      });
    })`,
  )) as Record<"id" | "rows" | "first", string & [string, string][]>[];
  // The recent models, then all of them; what is left out is counted.
  expect(await printed(page)).toEqual(
    expected.map(({ id, first }) => ({ id, rows: first })),
  );
  for (const { id, rows, first } of expected)
    await expect(
      page.locator(`${LAB} .cx-results td[data-column="${id}"]`),
    ).toContainText(`${rows.length - first.length} more model`);
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  expect(await printed(page)).toEqual(
    expected.map(({ id, rows }) => ({ id, rows })),
  );

  // Every report in turn: no zero stands in for a missing score, no bar is
  // drawn for one, and a full bar never passes its track.
  const older = page
    .getByRole("group", { name: "Report for DeepSWE v1.1", exact: true })
    .getByRole("button", { name: "Older report", exact: true });
  let missing = 0;
  for (;;) {
    const rows = await page
      .locator(`${LAB} .cx-results td[data-column="B0128"] li`)
      .evaluateAll((items) =>
        items.map((li) => {
          const value = li.querySelector<HTMLElement>(".cx-value")!;
          const bar = li.querySelector<HTMLElement>(".cx-bar");
          return {
            text: value.textContent!,
            missing: value.hasAttribute("data-missing"),
            at: bar && Number(getComputedStyle(bar).getPropertyValue("--at")),
          };
        }),
      );
    for (const row of rows) {
      expect(row.at === null, row.text).toBe(row.missing);
      if (row.missing) {
        missing += 1;
        expect(row.text).toMatch(/[a-z]{3}/i);
      } else {
        expect(row.at).toBeGreaterThanOrEqual(0);
        expect(row.at).toBeLessThanOrEqual(1);
      }
    }
    if (await older.isDisabled()) break;
    await older.click();
  }
  expect(missing).toBeGreaterThan(0);

  // Nothing is averaged, ranked or pooled across the tests.
  expect(await page.locator(LAB).innerText()).not.toMatch(
    /\b(average|avg|mean|median|percentile|composite|overall score|combined|total score|winner|best overall)\b/i,
  );
  expect(errors).toEqual([]);
});

test("a column names, dates and links its report, and turns to its others alone", async ({
  page,
}) => {
  const errors = await openLab(page, THREE);
  const report = (id: string) =>
    page.locator(`${LAB} td[data-column="${id}"] .cx-report`);
  // The columns open on one shared report.
  const first = await report("B0125").locator("a").innerText();
  for (const id of THREE) {
    await expect(report(id).locator("a")).toHaveText(first);
    await expect(report(id).locator("a")).toHaveAttribute("href", /^https:/);
  }
  const before = await printed(page);
  const turn = page.getByRole("group", {
    name: "Report for Terminal-Bench 4.0",
    exact: true,
  });
  await expect(turn).toContainText("2 of 4");
  await turn.getByRole("button", { name: "Older report", exact: true }).click();
  await expect(turn).toContainText("3 of 4");
  await expect(report("B0125").locator("a")).not.toHaveText(first);
  const after = await printed(page);
  expect(after[0]).not.toEqual(before[0]);
  expect(after.slice(1)).toEqual(before.slice(1));
  // The newest report has no newer one.
  for (let i = 0; i < 2; i += 1)
    await turn
      .getByRole("button", { name: "Newer report", exact: true })
      .click();
  await expect(turn).toContainText("1 of 4");
  await expect(
    turn.getByRole("button", { name: "Newer report", exact: true }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});

test("a test with no linked scores says so, and claims no more than that", async ({
  page,
}) => {
  const errors = await openLab(page, ["B0125", UNSCORED]);
  const column = page.locator(`${LAB} td[data-column="${UNSCORED}"]`);
  await expect(column.first()).toContainText("No published scores here yet.");
  await expect(
    page.locator(`${LAB} .cx-results td[data-column="${UNSCORED}"] li`),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "No reports with results for CharXiv: inspect in the catalog",
      exact: true,
    })
    .click();
  // Its record says how far the linking reaches.
  await expect(page.locator("#inspector-title")).toHaveText("CharXiv");
  await expect(page.locator("aside.inspector")).toContainText(
    /links \d+ of \d+ evaluations/,
  );
  expect(errors).toEqual([]);
});

test("following a model lights it in every column and joins its places", async ({
  page,
}) => {
  const errors = await openLab(page, THREE);
  const chips = page.getByRole("group", {
    name: "Follow a model through the tests",
    exact: true,
  });
  const chip = chips.getByRole("button", {
    name: "Claude Fable 5",
    exact: true,
  });
  await chip.click();
  await page.mouse.move(0, 0);
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`${LAB} li[data-on]`)).toHaveCount(3);
  await expect(page.locator(`${LAB} .cx-thread path`)).toHaveCount(2);
  // The same words for a reader who cannot see the line.
  await expect(page.locator(`${LAB} [role="status"]`)).toHaveText(
    /^Claude Fable 5: Terminal-Bench 4\.0 [\d.]+%, DeepSWE v1\.1 [\d.]+%, FrontierCode v1\.1 [\d.]+%$/,
  );
  // Each end of the line stands at the row it joins.
  const gap = await page.evaluate(() => {
    const rows = [...document.querySelectorAll(".cx li[data-on]")].map((el) =>
      el.getBoundingClientRect(),
    );
    const paths = [
      ...document.querySelectorAll<SVGPathElement>(".cx-thread path"),
    ].map((path) => {
      const m = path.getScreenCTM()!;
      return [0, path.getTotalLength()].map((at) =>
        path.getPointAtLength(at).matrixTransform(m),
      );
    });
    return Math.max(
      ...paths.flatMap(([from, to], i) => [
        Math.abs(from.x - rows[i].right),
        Math.abs(to.x - rows[i + 1].left),
        Math.max(0, rows[i].top - from.y, from.y - rows[i].bottom),
        Math.max(0, rows[i + 1].top - to.y, to.y - rows[i + 1].bottom),
      ]),
    );
  });
  expect(gap).toBeLessThanOrEqual(1);
  // Cream marks the followed model and nothing else.
  expect(
    await amberScan(page, LAB, { allow: "li[data-on] *, .cx-thread path" }),
  ).toEqual([]);
  // Its row does the same as its chip, and lets it go again.
  await page
    .locator(`${LAB} td[data-column="B0125"] li[data-on] button`)
    .click();
  await page.mouse.move(0, 0);
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(`${LAB} li[data-on]`)).toHaveCount(0);
  await expect(page.locator(`${LAB} .cx-thread`)).toHaveCount(0);
  // One test under another has no line to draw, and still lights the rows.
  await page.setViewportSize({ width: 390, height: 844 });
  await chip.click();
  await expect(page.locator(`${LAB} li[data-on]`)).toHaveCount(3);
  await expect(page.locator(`${LAB} .cx-thread path`)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the picker finds tests by every word, holds six and gives focus back", async ({
  page,
}) => {
  const errors = await openLab(page, THREE);
  const add = page.getByRole("button", { name: "Add a test", exact: true });
  await add.click();
  const picker = page.getByRole("dialog", { name: "Choose tests" });
  const search = picker.getByRole("searchbox", { name: "Search tests" });
  await expect(search).toBeFocused();
  await expect(picker).toContainText("3 of 6");
  // Measured once it stands open: it grows as it arrives.
  await picker.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  expect(await textFloor(page, ".cx-picker")).toEqual([]);
  expect(await targets(page, ".cx-picker")).toEqual([]);

  await search.fill("zzzz");
  await expect(picker).toContainText("No test matches that.");
  await search.fill("terminal bench");
  const found = await picker.locator(".cx-found strong").allInnerTexts();
  expect(found.length).toBeGreaterThan(1);
  await search.fill("");
  const free = picker.locator('.cx-found button[aria-pressed="false"]');
  for (let i = 4; i <= 6; i += 1) {
    await free.first().click();
    await expect(picker).toContainText(`${i} of 6`);
  }
  // Six is the limit: the rest cannot be added until one is taken out.
  await expect(free.first()).toBeDisabled();
  await picker.locator('.cx-found button[aria-pressed="true"]').first().click();
  await expect(picker).toContainText("5 of 6");
  await expect(free.first()).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(add).toBeFocused();
  expect(await columnNames(page)).toHaveLength(5);
  // A ready-made set replaces the choice.
  await add.click();
  await picker.getByRole("button", { name: "Security", exact: true }).click();
  await picker.getByRole("button", { name: "Done", exact: true }).click();
  expect(await columnNames(page)).toHaveLength(3);
  expect(errors).toEqual([]);
});

test("the export counts reports per test and never adds them up", async ({
  page,
}) => {
  const errors = await openLab(page, ["B0125", "B0007", UNSCORED]);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const lines = (
    await readFile((await (await download).path())!, "utf8")
  ).split("\r\n");
  // One head, then one line per test and skill.
  expect(lines).toHaveLength(1 + 3 * 14);
  const column = lines[0].split(",").indexOf('"score_cohorts"');
  const counts = new Map(
    lines.slice(1).map((line) => [line.split(",")[0], line.split(",")[column]]),
  );
  expect([...counts]).toEqual([
    ['"B0125"', '"4"'],
    ['"B0007"', '"1"'],
    [`"${UNSCORED}"`, '"none_mapped"'],
  ]);
  // The page prints the same counts.
  await expect(page.locator(`${LAB} .cx-count`)).toHaveText([
    "4 reports",
    "1 report",
    "0 reports",
  ]);
  expect(errors).toEqual([]);
});

test("skills name what each test checks, and a dash is read as not assigned", async ({
  page,
}) => {
  const errors = await openLab(page, THREE);
  const all = page.getByRole("button", { name: "All 14 skills", exact: true });
  const rows = page.locator(`${LAB} tbody`).nth(1).locator("tr:not(.cx-group)");
  const some = await rows.count();
  await all.click();
  await expect(rows).toHaveCount(14);
  const cells = await rows.locator("td[data-column]").evaluateAll((list) =>
    list.map((cell) => ({
      no: cell.querySelector('[role="img"]')?.getAttribute("aria-label"),
      yes: cell.querySelector(".cx-yes > span")?.textContent,
    })),
  );
  expect(cells).toHaveLength(14 * 3);
  for (const { no, yes } of cells)
    expect(no ? no === "Not assigned" && !yes : Boolean(yes)).toBe(true);
  await page.getByRole("button", { name: "Only theirs", exact: true }).click();
  await expect(rows).toHaveCount(some);
  expect(errors).toEqual([]);
});

test("every word is readable, and cream marks only a choice, the primary button and focus", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await openLab(page, THREE);
  await page.evaluate(() => {
    for (const el of document.querySelectorAll(".cx *")) {
      if (el.closest(".sr-only, dialog, :disabled")) continue;
      const own = [...el.childNodes].some(
        (n) => n.nodeType === 3 && (n.textContent ?? "").trim(),
      );
      if (own && el.getClientRects().length)
        el.setAttribute("data-audit-text", "");
    }
  });
  const text = await contrastOf(page, `${LAB} [data-audit-text]`);
  expect(
    text.items.filter((item) => item.ratio < 4.5),
    JSON.stringify(text.items.slice(0, 3)),
  ).toEqual([]);
  expect(await amberScan(page, LAB)).toEqual([]);
  expect(errors).toEqual([]);
});

test("removing a test slides the others over, keeps focus on a neighbour and ends in the ready-made sets", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openLab(page, THREE);
  await still(page);
  // The columns after it start where they stood and slide to their places.
  const starts = await page.evaluate(
    () =>
      new Promise<Record<string, number>>((resolve) => {
        const left = () =>
          Object.fromEntries(
            [
              ...document.querySelectorAll<HTMLElement>(
                ".cx thead th[data-column]",
              ),
            ].map((th) => [th.dataset.column, th.getBoundingClientRect().left]),
          );
        const before = left();
        document.querySelector<HTMLElement>('[data-remove="B0125"]')!.click();
        requestAnimationFrame(() => {
          const now = left();
          resolve(
            Object.fromEntries(
              Object.keys(now).map((id) => [
                id,
                Math.abs(now[id] - before[id]),
              ]),
            ),
          );
        });
      }),
  );
  expect(Object.keys(starts)).toEqual(["B0128", "B0129"]);
  for (const moved of Object.values(starts)) expect(moved).toBeLessThan(80);
  await still(page);
  const focused = () =>
    page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  expect(await focused()).toBe("Remove DeepSWE v1.1 from comparison");
  // The last one hands focus back to the one before it.
  await remove(page, "FrontierCode v1.1");
  expect(await focused()).toBe("Remove DeepSWE v1.1 from comparison");
  await expect(page.locator(LAB)).toContainText(
    "Add another test to see them side by side.",
  );
  await remove(page, "DeepSWE v1.1");
  await expect(
    page.getByRole("heading", { name: "Start with a set" }),
  ).toBeFocused();
  // An empty lab offers five sets of real tests, and fills in one press.
  const sets = page.locator(`${LAB} .cx-start li button`);
  await expect(sets).toHaveCount(5);
  await sets.first().click();
  expect((await columnNames(page)).length).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

test("the tray reserves its own height so the page end stays reachable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openCatalog(page, TRAY, 1440);
  const tray = page.locator(".compare-tray");
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(tray).toBeVisible();
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect
      .poll(() =>
        page.evaluate(() => {
          const main = document.querySelector(".main-content")!;
          const trayBox = document
            .querySelector(".compare-tray")!
            .getBoundingClientRect();
          const reserved = parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue(
              "--tray-h",
            ),
          );
          const footer = document
            .querySelector(".workspace-footer")!
            .getBoundingClientRect();
          const hit = document.elementFromPoint(
            footer.left + footer.width / 2,
            footer.top + footer.height / 2,
          );
          return {
            reservesTray: reserved === Math.ceil(trayBox.height),
            padding:
              parseFloat(getComputedStyle(main).paddingBottom) ===
              reserved + 24,
            footer: Boolean(hit?.closest(".workspace-footer")),
          };
        }),
      )
      .toEqual({ reservesTray: true, padding: true, footer: true });
    expect(await targets(page, ".compare-tray")).toEqual([]);
    expect(await textFloor(page, ".compare-tray")).toEqual([]);
    // The tray's Compare selected is the catalog view's one amber primary;
    // its words read at 4.5:1 in both themes.
    for (const theme of ["dark"] as const) {
      await setTheme(page, theme);
      await page.mouse.move(0, 0);
      expect(
        await amberScan(page, ".compare-tray", {
          allow: ".compare-tray .button.primary",
        }),
        `${width}px ${theme}`,
      ).toEqual([]);
      await markText(page, ".compare-tray");
      const text = await contrastOf(page, ".compare-tray [data-audit-text]");
      expect(
        text.min,
        `${width}px ${theme} ${JSON.stringify(text.items.filter((i) => i.ratio < 4.5).slice(0, 3))}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    await setTheme(page, "dark");
    const primaries = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".button.primary")]
        .filter((el) => el.checkVisibility())
        .map((el) => el.textContent!.trim()),
    );
    expect(primaries).toEqual(["Compare selected"]);
  }

  expect(errors).toEqual([]);
});

test("on a phone the tray is one row that discloses its records, and it rises and lowers with a slide", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors = await openCatalog(page, TRAY, 390);
  const tray = page.locator(".compare-tray");
  await expect(tray).toBeVisible();
  // A phone shows one 56px row; the records open above it on request and
  // the reservation follows the tray's height.
  await page.setViewportSize({ width: 390, height: 900 });
  const toggle = page.getByRole("button", {
    name: "Show selected records",
    exact: true,
  });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const chips = page.locator(".compare-tray-chips");
  await expect(chips).toBeHidden();
  const row = await page.locator(".compare-tray-row").boundingBox();
  expect(row!.height).toBeLessThanOrEqual(57);
  for (const name of ["Clear", "Compare selected"])
    await expect(tray.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(toggle).toHaveAttribute(
    "aria-controls",
    (await chips.getAttribute("id"))!,
  );
  const closed = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(chips).toBeVisible();
  for (const name of [
    "Terminal-Bench 4.0",
    "SWE-bench Pro — Public",
    "DesignArena — Overall Frontend",
  ]) {
    const chip = tray.getByRole("button", {
      name: `Remove ${name} from comparison`,
      exact: true,
    });
    await expect(chip).toBeInViewport({ ratio: 1 });
  }
  await expect
    .poll(() =>
      page.evaluate(() => {
        const box = document
          .querySelector(".compare-tray")!
          .getBoundingClientRect();
        return (
          getComputedStyle(document.documentElement).getPropertyValue(
            "--tray-h",
          ) === `${Math.ceil(box.height)}px`
        );
      }),
    )
    .toBe(true);
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
    ),
  ).not.toBe(closed);
  // Chip dots draw the domain ink through .ev-ink.
  const dots = await page
    .locator(".compare-item .legend-dot")
    .evaluateAll((els) =>
      els.map(
        (el) =>
          el.classList.contains("ev-ink") &&
          getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)",
      ),
    );
  expect(dots).toEqual([true, true, true]);
  // A chip removed from the keyboard hands focus to the next chip.
  await tray
    .getByRole("button", {
      name: "Remove Terminal-Bench 4.0 from comparison",
      exact: true,
    })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    tray.getByRole("button", {
      name: "Remove SWE-bench Pro — Public from comparison",
      exact: true,
    }),
  ).toBeFocused();
  await toggle.click();
  await expect(chips).toBeHidden();

  // Clearing lowers the tray away and leaves focus on the page's title;
  // with nothing to reserve, --tray-h is 0.
  await tray.getByRole("button", { name: "Clear", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(tray).toHaveCount(0);
  await expect(page.locator(".page-title")).toBeFocused();
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
    ),
  ).toBe("0px");
  // The first record collected raises it again from the bottom edge: a
  // slide, nothing else.
  await page
    .getByRole("textbox", { name: "Search benchmark catalog" })
    .fill("B0125");
  const risen = page.waitForFunction(() => {
    const el = document.querySelector(".compare-tray");
    if (el?.getAttribute("data-state") !== "enter") return null;
    const rise = el.getAnimations()[0];
    if (!rise) return null;
    return (rise.effect as KeyframeEffect).getKeyframes().map((frame) =>
      Object.keys(frame)
        .filter(
          (key) =>
            !["offset", "computedOffset", "easing", "composite"].includes(key),
        )
        .join(","),
    );
  });
  await page
    .getByRole("checkbox", { name: "Compare Terminal-Bench 4.0", exact: true })
    .check();
  const properties = (await (await risen).jsonValue()) as string[];
  expect(properties.length).toBeGreaterThan(0);
  expect(properties.every((keys) => keys === "translate")).toBe(true);
  await expect(tray).toHaveAttribute("data-state", "rest");

  // Collecting a record re-renders the whole page; when a long task holds
  // the slide's first frame back past the tray's timer, the tray still
  // rises: it rests only once its slide has played.
  await tray.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(tray).toHaveCount(0);
  const late = await page.evaluate(
    () =>
      new Promise<{ restAfter: number; played: number }>((resolve) => {
        const box = [
          ...document.querySelectorAll<HTMLInputElement>(
            'input[type="checkbox"]',
          ),
        ].find(
          (input) =>
            input.getAttribute("aria-label") === "Compare Terminal-Bench 4.0",
        )!;
        box.click();
        // Once the page has rendered the new record (React flushes in a
        // microtask), a long task longer than the slide holds back the
        // first frame.
        queueMicrotask(() => {
          const until = performance.now() + 450;
          while (performance.now() < until) {
            /* busy */
          }
          let firstFrame = 0;
          let played = 0;
          requestAnimationFrame(() => (firstFrame = performance.now()));
          const tray = document.querySelector<HTMLElement>(".compare-tray")!;
          const watch = () => {
            const rise = tray
              .getAnimations()
              .find((a) => (a as CSSAnimation).animationName === "ct-enter");
            if (rise) played = Math.max(played, Number(rise.currentTime) || 0);
            if (tray.dataset.state === "rest")
              resolve({ restAfter: performance.now() - firstFrame, played });
            else requestAnimationFrame(watch);
          };
          requestAnimationFrame(watch);
        });
      }),
  );
  expect(late.restAfter).toBeGreaterThan(250);
  expect(late.played).toBeGreaterThan(200);

  expect(errors).toEqual([]);
});

test("instrument views that show the tray reserve its height over their own foot; a view without a tray keeps its own", async ({
  page,
}) => {
  const errors = await openCatalog(page, TRAY, 1024);
  const tray = page.locator(".compare-tray");
  await expect(tray).toBeVisible();
  // The instrument views that show the tray reserve it too, over their own
  // foot; a view without a tray keeps its own foot and reserves nothing.
  const pageEnd = () =>
    page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const main = document.querySelector(".main-content")!;
      const footer = document
        .querySelector(".workspace-footer")!
        .getBoundingClientRect();
      const hit = document.elementFromPoint(
        footer.left + footer.width / 2,
        footer.top + footer.height / 2,
      );
      return {
        reserved: getComputedStyle(document.documentElement).getPropertyValue(
          "--tray-h",
        ),
        padding: getComputedStyle(main).paddingBottom,
        footer: Boolean(hit?.closest(".workspace-footer")),
        marked: document.documentElement.hasAttribute("data-compare-tray"),
      };
    });
  await page.setViewportSize({ width: 1024, height: 900 });
  for (const view of ["reviews", "journal", "observatory"]) {
    await page.goto(`/?view=${view}`);
    await expect(tray).toBeVisible();
    await expect
      .poll(
        async () => {
          const end = await pageEnd();
          return (
            end.marked &&
            end.footer &&
            parseFloat(end.padding) === parseFloat(end.reserved) + 24
          );
        },
        { message: view, timeout: 15_000 },
      )
      .toBe(true);
  }
  await page.goto("/?view=compare");
  await expect(page.locator(LAB)).toBeVisible();
  const bare = await pageEnd();
  expect(bare.marked).toBe(false);
  expect(bare.reserved).toBe("0px");
  expect(parseFloat(bare.padding)).toBeGreaterThanOrEqual(28);

  expect(errors).toEqual([]);
});

test("a wide tray keeps its records beside the label, on a line of their own, or folded, so no tablet gives the tray a third of its screen", async ({
  page,
}) => {
  const errors = await openCatalog(page, SIX, 1024);
  const tray = page.locator(".compare-tray");
  const chips = page.locator(".compare-tray-chips");
  const toggle = page.getByRole("button", {
    name: "Show selected records",
    exact: true,
  });
  // Six records on a tablet would stack the chips three lines deep, and no
  // full-width line holds them either: the tray folds to one row, like a
  // phone's, and discloses them on request, each named in full.
  await expect(tray).toBeVisible();
  await expect(tray).toHaveAttribute("data-fold", "");
  expect((await tray.boundingBox())!.height).toBeLessThanOrEqual(64);
  await expect(chips).toBeHidden();
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(chips).toBeVisible();
  const opened = await page.evaluate(() => ({
    reserved: getComputedStyle(document.documentElement).getPropertyValue(
      "--tray-h",
    ),
    height: Math.ceil(
      document.querySelector(".compare-tray")!.getBoundingClientRect().height,
    ),
    cut: [
      ...document.querySelectorAll<HTMLElement>(
        ".compare-item, .compare-item-name",
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent),
  }));
  expect(opened.cut).toEqual([]);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--tray-h"),
      ),
    )
    .toBe(`${opened.height}px`);
  for (const chip of await tray.locator(".compare-item button").all())
    await expect(chip).toBeInViewport({ ratio: 1 });
  expect(await targets(page, ".compare-tray")).toEqual([]);
  // Three records at 1280 would need three lines beside the label, but one
  // full-width line holds them: they take that line above the row, every
  // name in sight, with no disclosure.
  await page.evaluate(
    (ids) => localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
    TRAY,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  await expect(tray).toBeVisible();
  await expect(tray).toHaveAttribute("data-stack", "");
  await expect(tray).not.toHaveAttribute("data-fold", "");
  await expect(chips).toBeVisible();
  await expect(toggle).toBeHidden();
  const stacked = await page.evaluate(() => {
    const tray = document
      .querySelector(".compare-tray")!
      .getBoundingClientRect();
    const items = [...document.querySelectorAll(".compare-item")].map((el) =>
      el.getBoundingClientRect(),
    );
    const row = document
      .querySelector(".compare-tray .button.primary")!
      .getBoundingClientRect();
    return {
      lines: new Set(items.map((r) => Math.round(r.top))).size,
      inside: items.every(
        (r) => r.left >= tray.left && r.right <= tray.right + 0.5,
      ),
      above: items.every((r) => r.bottom <= row.top),
      height: tray.height,
    };
  });
  expect(stacked).toMatchObject({ lines: 1, inside: true, above: true });
  expect(stacked.height).toBeLessThanOrEqual(112);
  expect(await targets(page, ".compare-tray")).toEqual([]);
  // Where two lines beside the label hold them (Benchmark intelligence at
  // 1440), the records stay in the row.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?view=reviews");
  await expect(tray).toBeVisible();
  await expect(tray).not.toHaveAttribute("data-fold", "");
  await expect(tray).not.toHaveAttribute("data-stack", "");
  await expect(chips).toBeVisible();
  expect((await tray.boundingBox())!.height).toBeLessThanOrEqual(100);
  expect(errors).toEqual([]);
});

test("reduced motion shows the final lab at once and takes the tray and the last test away in one frame", async ({
  page,
}) => {
  const errors = await openCatalog(page, THREE, 1440);
  await reducedMotionPass(page, async (checkpoint) => {
    await page.evaluate(
      (ids) => localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
      THREE,
    );
    await page.goto("/?view=explore&map=network");
    await expect(page.locator(".compare-tray")).toBeVisible();
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    expect(
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              resolve({
                tray: document.querySelectorAll(".compare-tray").length,
                reserved: getComputedStyle(
                  document.documentElement,
                ).getPropertyValue("--tray-h"),
              }),
            ),
          ),
      ),
    ).toEqual({ tray: 0, reserved: "0px" });
    await checkpoint("tray cleared");

    await page.evaluate(
      (ids) => localStorage.setItem("unibench-comparison", JSON.stringify(ids)),
      THREE,
    );
    await page.goto("/?view=compare");
    await expect(page.locator(`${LAB} .cx-bar`).first()).toBeVisible();
    await checkpoint("arrive");
    // Final at once: every bar at its length and no block waiting.
    expect(
      await page.evaluate(() => ({
        running: document
          .querySelector(".cx")!
          .getAnimations({ subtree: true })
          .filter((a) => a.playState === "running").length,
        pending: document.querySelectorAll(".cx .reveal-pending").length,
      })),
    ).toEqual({ running: 0, pending: 0 });
    await remove(page, "Terminal-Bench 4.0");
    await checkpoint("remove");
    await remove(page, "DeepSWE v1.1");
    await remove(page, "FrontierCode v1.1");
    await expect(
      page.getByRole("heading", { name: "Start with a set" }),
    ).toBeFocused();
    await checkpoint("lab emptied");
  });
  expect(errors).toEqual([]);
});
