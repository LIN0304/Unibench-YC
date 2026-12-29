import { expect, test, type Page } from "@playwright/test";
import { targets, textFloor } from "./helpers/audit";

test.describe.configure({ mode: "parallel" });

const ROOT = ".mr";
interface Expected {
  words: string;
  count: number;
  skills: string[];
  first: { test: string; report: string; rows: [string, string][] };
}
/** What the page should say for a range, from the site's own data. */
const expected = (page: Page, preset: string, skill = "coding") =>
  page.evaluate(
    `Promise.all(["capability", "modelRange"].map((n) => import("/src/lib/" + n + ".ts"))).then(([cap, r]) => {
      const range = r.presetRange(${JSON.stringify(preset)});
      const skills = cap.skillsIn(range);
      const [pair] = skills.find((s) => s.id === ${JSON.stringify(skill)}).pairs;
      return {
        words: r.rangeWords(range),
        count: cap.modelsIn(range).length,
        skills: skills.map((s) => s.label),
        first: {
          test: pair.test.name,
          report: pair.report.name,
          rows: cap.marksIn(pair, range).map((m) => [m.name, m.text]),
        },
      };
    })`,
  ) as Promise<Expected>;

async function open(page: Page, extra = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/dashboard?view=models${extra}`);
  await expect(
    page.locator(`${ROOT} .mr-plot li button`).first(),
  ).toBeVisible();
  return errors;
}
const said = (page: Page) => page.locator(`${ROOT} .mr-head p`).innerText();
const listed = (page: Page) =>
  page
    .locator(`${ROOT} .mr-list li:has(strong)`)
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector("span:not(.company-mark):not([aria-hidden])")!
          .firstChild!.textContent!,
        row.querySelector("strong")!.textContent!,
      ]),
    );
const released = (page: Page) =>
  new URL(page.url()).searchParams.get("released");
const month = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Release months" })
    .getByRole("button", { name: new RegExp(`^${name}:`) });

test("opens on the recent models, says how many, and why the range is that long", async ({
  page,
}) => {
  const errors = await open(page);
  const want = await expected(page, "recent");
  await expect(
    page.getByRole("heading", { name: "What new models can do" }),
  ).toBeVisible();
  expect(await said(page)).toContain(`${want.count} models`);
  expect(await said(page)).toContain(want.words);
  await expect(
    page.getByRole("group", { name: "Release dates" }).getByRole("button", {
      pressed: true,
    }),
  ).toHaveCount(1);
  await expect(page.locator(`${ROOT} .mr-note`)).toContainText(
    /Opens on the 60 days up to the newest model in these reports: \d+ releases, after \d+ in the 60 days before\./,
  );
  expect(released(page)).toBeNull();
  expect(errors).toEqual([]);
});

test("the chart and its list show one report's own numbers for exactly the range's models", async ({
  page,
}) => {
  const errors = await open(page);
  for (const preset of ["recent", "half", "all"]) {
    const index = ["recent", "half", "all"].indexOf(preset);
    await page
      .getByRole("group", { name: "Release dates" })
      .getByRole("button")
      .nth(index)
      .click();
    const want = await expected(page, preset);
    expect(await said(page)).toContain(want.words);
    await expect(page.locator(`${ROOT} .mr-plot li`)).toHaveCount(
      want.first.rows.length,
    );
    const more = page.locator(`${ROOT} .mr-rest`);
    if (await more.count()) await more.click();
    const sort = (rows: string[][]) => rows.map(String).sort();
    expect(sort(await listed(page))).toEqual(sort(want.first.rows));
    await expect(page.locator(`${ROOT} .mr-about`)).toContainText(
      want.first.report,
    );
    expect(
      await page
        .getByRole("group", { name: "Skill", exact: true })
        .getByRole("button")
        .allInnerTexts(),
    ).toEqual(want.skills);
  }
  expect(errors).toEqual([]);
});

test("one press reads a month alone, a second one everything between, and nothing is dragged", async ({
  page,
}) => {
  const errors = await open(page);
  const before = await said(page);
  await expect(page.getByRole("slider")).toHaveCount(0);
  await month(page, "Aug 2026").click();
  await expect.poll(() => released(page)).toBe("2026-08-01..2026-08-31");
  await expect(month(page, "Aug 2026")).toHaveAttribute("aria-pressed", "true");
  await expect(month(page, "Jul 2026")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  // The other end may be earlier or later.
  await month(page, "May 2026").click();
  await expect.poll(() => released(page)).toBe("2026-05-01..2026-08-31");
  await expect(month(page, "Jul 2026")).toHaveAttribute("aria-pressed", "true");
  const during = await said(page);
  expect(during).not.toBe(before);

  // The address opens the same range again.
  await page.reload();
  await expect(
    page.locator(`${ROOT} .mr-plot li button`).first(),
  ).toBeVisible();
  expect(await said(page)).toBe(during);
  // The first choice is the way back.
  await page
    .getByRole("group", { name: "Release dates" })
    .getByRole("button")
    .first()
    .click();
  await expect.poll(() => released(page)).toBeNull();
  expect(await said(page)).toBe(before);
  expect(errors).toEqual([]);
});

test("a month pressed again gives the recent models back", async ({ page }) => {
  await open(page);
  const before = await said(page);
  await month(page, "Jun 2026").click();
  await expect.poll(() => released(page)).toBe("2026-06-01..2026-06-30");
  await month(page, "Jun 2026").click();
  await expect.poll(() => released(page)).toBeNull();
  expect(await said(page)).toBe(before);
});

test("the keyboard chooses a month, and an empty range says what it holds", async ({
  page,
}) => {
  const errors = await open(page);
  await month(page, "Jan 2026").focus();
  await page.keyboard.press("Tab");
  await expect(month(page, "Feb 2026")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => released(page)).toBe("2026-02-01..2026-02-28");
  await page.goto("/dashboard?view=models&released=2026-09-07..2026-09-08");
  await expect(
    page.getByRole("heading", {
      name: "No published scores for this range yet",
    }),
  ).toBeVisible();
  await expect(page.locator(`${ROOT} .mr-empty`)).toContainText(
    "Released in it",
  );
  await page.getByRole("button", { name: /^Back to the last/ }).click();
  await expect(
    page.locator(`${ROOT} .mr-plot li button`).first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("a followed model is lit in every skill it has scores for", async ({
  page,
}) => {
  const errors = await open(page);
  const mark = page.locator(`${ROOT} .mr-plot li button`).nth(1);
  const name = (await mark.getAttribute("aria-label"))!.split(",")[0];
  await mark.click();
  await page.mouse.move(2, 2);
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("heading", { name: `${name}, skill by skill` }),
  ).toBeVisible();
  const said = await page.locator(`${ROOT} .mr-every-head p`).innerText();
  const [, has, all] = /Scores in (\d+) of (\d+) skills/.exec(said)!;
  const panels = page.locator(`${ROOT} .mr-panels > li`);
  await expect(panels).toHaveCount(Number(all));
  await expect(
    page.locator(`${ROOT} .mr-panels > li:has(li[data-on])`),
  ).toHaveCount(Number(has));
  await expect(
    page.locator(`${ROOT} .mr-panels > li[data-without]`),
  ).toHaveCount(Number(all) - Number(has));
  await page.getByRole("button", { name: "All models", exact: true }).click();
  await expect(page.locator(`${ROOT} li[data-on]`)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a number opens the evidence behind it", async ({ page }) => {
  await open(page);
  const row = page.locator(`${ROOT} .mr-list button`).first();
  const value = await row.locator("strong").innerText();
  await row.click();
  await expect(page.locator("dialog[open]")).toContainText(value);
});

test("the bars and the model list keep to the range, and say what they leave out", async ({
  page,
}) => {
  await open(page);
  await expect(
    page.getByRole("heading", { name: "Models in this range" }),
  ).toBeVisible();
  const dates = await page
    .locator(".model-directory-card .model-card-release")
    .allInnerTexts();
  expect(dates.length).toBeGreaterThan(0);
  for (const date of dates)
    expect(date).toMatch(/^Released (\d+ )?\w{3} 2026$/);
  const note = page.locator(".score-outside");
  const rows = page.locator(".exact-score-bars > button");
  // The coming range is empty but for the model the reader has chosen.
  await page.goto("/dashboard?view=models&released=2026-07-01..2026-08-31");
  await expect(note).toContainText("not shown");
  const some = await rows.count();
  const left = Number(/^\d+/.exec(await note.innerText())![0]);
  await note.getByRole("button", { name: "Show" }).click();
  await expect(rows).toHaveCount(some + left);
  // A search looks through every model, whatever the range.
  await page.getByLabel("Search all models").fill("Haiku 4.5");
  await expect(page.locator(".model-directory-card")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "All model configurations" }),
  ).toBeVisible();
});

for (const width of [440, 820, 1120, 1440])
  test(`nothing overlaps or leaves the page (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    for (const preset of [0, 1, 2]) {
      await page
        .getByRole("group", { name: "Release dates" })
        .getByRole("button")
        .nth(preset)
        .click();
      for (const skill of ["Coding", "Safety", "Math"]) {
        await page
          .getByRole("group", { name: "Skill", exact: true })
          .getByRole("button", { name: skill })
          .click();
        const found = await page.locator(ROOT).evaluate((root) => {
          const names = [...root.querySelectorAll(".mr-plot [data-align]")].map(
            (el) => ({
              text: el.textContent,
              box: el.getBoundingClientRect(),
            }),
          );
          const crossed: string[] = [];
          names.forEach((a, i) => {
            if (a.box.right > innerWidth || a.box.left < 0)
              crossed.push(`${a.text} leaves the page`);
            for (const b of names.slice(i + 1))
              if (
                a.box.left < b.box.right - 1 &&
                b.box.left < a.box.right - 1 &&
                a.box.top < b.box.bottom - 1 &&
                b.box.top < a.box.bottom - 1
              )
                crossed.push(`${a.text} on ${b.text}`);
          });
          return {
            crossed,
            side: document.documentElement.scrollWidth - innerWidth,
          };
        });
        expect(found).toEqual({ crossed: [], side: 0 });
        expect(await targets(page, ROOT)).toEqual([]);
      }
    }
  });

test("no text is too small, and every control is big enough to press", async ({
  page,
}) => {
  await open(page);
  expect(await textFloor(page, ROOT)).toEqual([]);
  expect(await targets(page, ROOT)).toEqual([]);
});

test("with less motion nothing draws itself in", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const moving = await page
    .locator(ROOT)
    .evaluate(
      (root) =>
        root
          .getAnimations({ subtree: true })
          .filter((a) => a.playState === "running").length,
    );
  expect(moving).toBe(0);
});

test("the simple page opens on the same models and changes with its two menus", async ({
  page,
}) => {
  await page.goto("/dashboard?view=models&depth=simple");
  await expect(
    page.getByRole("heading", { name: "What new models can do." }),
  ).toBeVisible();
  const want = await expected(page, "recent");
  await expect(
    page.getByText(`${want.count} models from the last`),
  ).toBeVisible();
  await page.getByLabel("Released", { exact: true }).selectOption("half");
  const half = await expected(page, "half", "safety");
  await page.getByLabel("Skill", { exact: true }).selectOption("safety");
  await expect(
    page.getByRole("heading", { name: "What these models can do." }),
  ).toBeVisible();
  await expect(page.getByText(`The test: ${half.first.test}.`)).toBeVisible();
  await expect(page.getByText(`${half.count} models from`)).toBeVisible();
});
