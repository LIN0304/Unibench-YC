import { expect, test, type Locator, type Page } from "@playwright/test";

/** Frontier Pulse at /pulse: one picture, and the scroll is its clock. */
const watch = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
};
async function open(page: Page) {
  await page.goto("/pulse");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Watch AI get better.",
  );
  await expect(page.locator(".film-marks")).toHaveCount(1);
}
/** Goes to `screens` after the moment a beat's card comes in. */
const stand = (page: Page, id: string, screens: number) =>
  page.evaluate(
    ([id, screens]) => {
      const step = document.getElementById(id as string)!;
      const top = step.getBoundingClientRect().top + scrollY - innerHeight;
      scrollTo({
        top: top + (screens as number) * innerHeight,
        behavior: "instant",
      });
    },
    [id, screens] as const,
  );
const title = (page: Page) => page.locator(".film-title p");
/** A small copy of the picture, to tell whether it has changed. */
const picture = async (page: Page) =>
  (await page.locator(".film-pin").screenshot()).toString("base64");

for (const [width, height] of [
  [320, 640],
  [390, 780],
  [844, 390],
  [820, 1100],
  [1120, 760],
  [1440, 900],
])
  test(`every card and control fits a window of ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = watch(page);
    await page.setViewportSize({ width, height });
    await open(page);
    const ids = await page
      .locator(".film-step")
      .evaluateAll((all) => all.slice(1).map(({ id }) => id));
    expect(ids.length).toBeGreaterThan(12);
    for (const id of ids) {
      await stand(page, id, 0.7);
      const seen = await page.evaluate((id) => {
        const step = document.getElementById(id)!;
        const words = [
          ...step.querySelectorAll("h2, p, small"),
          ...document.querySelectorAll(".film-title p, .film-key li"),
        ];
        const box = (el: Element) => el.getBoundingClientRect();
        return {
          card: box(step.querySelector(".film-card")!).toJSON() as DOMRect,
          out: words.filter(
            (el) =>
              box(el).left < 0 ||
              box(el).right > innerWidth ||
              el.scrollWidth > el.clientWidth + 1,
          ).length,
          small: words.filter(
            (el) => parseFloat(getComputedStyle(el).fontSize) < 12,
          ).length,
          page: document.documentElement.scrollWidth,
        };
      }, id);
      expect(seen.page, id).toBe(width);
      expect(seen.out, id).toBe(0);
      expect(seen.small, id).toBe(0);
      expect(seen.card.left, id).toBeGreaterThanOrEqual(0);
      expect(seen.card.right, id).toBeLessThanOrEqual(width);
      // Where they stand side by side the card never lies over the chart.
      if (width > height) {
        const chart = await page.locator(".film-title").boundingBox();
        expect(seen.card.right, id).toBeLessThan(chart!.x);
      }
    }
    for (const [id, group] of [
      ["every-model", "Exam"],
      ["work", "What the check says"],
    ]) {
      await stand(page, id, 1.2);
      const controls = page
        .getByRole("group", { name: group, exact: true })
        .locator("button, select");
      await expect(controls.first()).toBeVisible();
      for (const control of await controls.all()) {
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
    }
    expect(errors).toEqual([]);
  });

test("the scroll is the clock, forward and back", async ({ page }) => {
  await open(page);
  const date = page.locator(".film-date");
  await expect(date).toBeHidden();
  await stand(page, "year-2024", 0.7);
  await expect(title(page)).toHaveText("The best score so far");
  await expect(date).toContainText("2024");
  // The picture comes to rest a moment after the finger.
  let first = "";
  await expect
    .poll(async () => {
      const before = first;
      first = (await date.textContent())!;
      return first === before;
    })
    .toBe(true);
  await stand(page, "year-2024", 1.2);
  await expect(date).toContainText("2024");
  await expect(date).not.toHaveText(first);
  await stand(page, "year-2025", 1.2);
  await expect(date).toContainText("2025");
  await stand(page, "year-2024", 0.7);
  await expect(date).toHaveText(first);
});

test("the bar steps aside on the way down and comes back on the way up", async ({
  page,
}) => {
  await open(page);
  const bar = page.locator(".film-top");
  await expect(bar).toBeInViewport();
  await stand(page, "points", 0.5);
  await expect(bar).not.toBeInViewport();
  await stand(page, "points", 0.3);
  await expect(bar).toBeInViewport();
});

test("the menu goes to each part, and Start to the first", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(title(page)).toContainText("exam results");
  await page.evaluate(() => scrollBy({ top: -40, behavior: "instant" }));
  await page.locator(".film-where").click();
  const menu = page.getByRole("dialog", { name: "Parts of the film" });
  await expect(menu.getByRole("button")).toHaveCount(19);
  await expect(menu.getByRole("region")).toHaveCount(2);
  await menu.getByRole("button", { name: "Time", exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(title(page)).toHaveText("How long a job AI can finish");
  await expect(
    page.getByRole("heading", { name: "So measure time instead" }),
  ).toBeInViewport();
});

test("the second half says how we know, and opens each full chapter", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = watch(page);
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page);
  await page.getByRole("button", { name: "How we know" }).click();
  await expect(title(page)).toHaveText(/^[\d,]+ results in \d+ reports$/);
  const chapters = page.locator(".film-more");
  await expect(chapters).toHaveCount(8);
  for (const [id, act] of [
    ["path", "5"],
    ["origins", "1"],
  ]) {
    await stand(page, id, 0.7);
    const more = page.locator(`#${id} .film-more`);
    await more.click();
    const tool = page.locator(".film-tool");
    // It opens at its own chapter, wherever the last one was left.
    const full = tool.locator("iframe[data-ready]");
    await expect(full).toBeVisible({ timeout: 30_000 });
    await expect(
      full.contentFrame().locator(`.side-index [data-go="${act}"]`),
    ).toHaveAttribute("aria-current", "true");
    await tool.getByRole("button", { name: "Back to the film" }).click();
    await expect(tool).toHaveCount(0);
    await expect(more).toBeInViewport();
  }
  expect(errors).toEqual([]);
});

test("the check says yes or no, and the words follow", async ({ page }) => {
  await open(page);
  await stand(page, "work", 1.2);
  const answers = page.getByRole("group", { name: "What the check says" });
  await expect(
    answers.getByRole("button", { name: "No, do it again" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#work p")).toContainText("the work goes back");
  await answers.getByRole("button", { name: "Yes, send it" }).click();
  await expect(page.locator("#work p")).toContainText("at the first try");
});

test("where the chip can carry it, the marks are solid", async ({ page }) => {
  const errors = watch(page);
  await page.goto("/pulse?3d=on");
  await expect(page.locator(".film-marks[data-engine]")).toHaveCount(1, {
    timeout: 20_000,
  });
  await stand(page, "who", 1.1);
  await expect(title(page)).toHaveText("Who got there first");
  expect(errors).toEqual([]);
});

test("another exam moves the same marks to its own chart", async ({ page }) => {
  await open(page);
  await stand(page, "every-model", 1.7);
  await expect(title(page)).toHaveText("Hard maths, every model");
  await page.getByRole("button", { name: "The exam after" }).click();
  await expect(title(page)).toHaveText("Research maths, every model");
  await page.getByRole("combobox", { name: "Exam" }).selectOption("Chess");
  await expect(title(page)).toHaveText("Chess, every model");
  // The choice stays for the next scene and for its words.
  await stand(page, "open", 0.8);
  await expect(title(page)).toHaveText("Chess, open and closed");
  await expect(page.locator("#open .film-card")).toContainText("in chess");
});

test("a cell tells what it is, and lets go when the page moves on", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page);
  await stand(page, "results", 1.35);
  await expect(title(page)).toContainText("exam results");
  const tag = page.locator(".film-tag");
  // Both edges too: the plate stays inside the window.
  for (const x of [22, 200, 370]) {
    await expect(async () => {
      await page.mouse.click(x, 330);
      await expect(tag).toContainText(/\d%/, { timeout: 500 });
    }).toPass();
    const box = (await tag.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await page.evaluate(() => scrollBy({ top: 30, behavior: "instant" }));
  await expect(tag).toHaveCount(0);
});

test("with motion reduced the scenes change without moving", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.waitForTimeout(300);
  const before = await picture(page);
  await page.waitForTimeout(500);
  expect(await picture(page)).toBe(before);
  await stand(page, "who", 0.7);
  await expect(title(page)).toHaveText("Who got there first");
  await page.waitForTimeout(300);
  const after = await picture(page);
  expect(after).not.toBe(before);
  await page.waitForTimeout(400);
  expect(await picture(page)).toBe(after);
});

test("a film at rest draws nothing", async ({ page }) => {
  await page.addInitScript(() => {
    const { prototype } = WebGL2RenderingContext;
    const draw = prototype.drawArraysInstanced;
    const count = window as unknown as { drawn: number };
    count.drawn = 0;
    prototype.drawArraysInstanced = function (...args) {
      count.drawn += 1;
      return draw.apply(this, args);
    };
  });
  await open(page);
  await stand(page, "who", 1.1);
  await expect(title(page)).toHaveText("Who got there first");
  const drawn = () =>
    page.evaluate(() => (window as unknown as { drawn: number }).drawn);
  // The marks take a moment to come to rest; then not one picture more.
  let before = 0;
  await expect
    .poll(
      async () => {
        const last = before;
        before = await drawn();
        return before > 0 && before === last;
      },
      { intervals: [500] },
    )
    .toBe(true);
  await page.waitForTimeout(1500);
  expect(await drawn()).toBe(before);
});

test("without WebGL the same film plays on a plain canvas", async ({
  page,
}) => {
  const errors = watch(page);
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      return kind.startsWith("webgl")
        ? null
        : (get as (...args: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof get;
  });
  await open(page);
  await stand(page, "who", 1.1);
  await expect(title(page)).toHaveText("Who got there first");
  await expect
    .poll(() =>
      page.locator(".film-marks").evaluate((canvas: HTMLCanvasElement) => {
        const ink = canvas.getContext("2d")!;
        const { data } = ink.getImageData(0, 0, canvas.width, canvas.height);
        let lit = 0;
        for (let i = 3; i < data.length; i += 400) lit += data[i] ? 1 : 0;
        return lit;
      }),
    )
    .toBeGreaterThan(500);
  expect(errors).toEqual([]);
});

test("the end leads on, and saved links still open Pulse studio", async ({
  page,
}) => {
  await open(page);
  await page.locator("#film-end").scrollIntoViewIfNeeded();
  const doors = page.getByRole("navigation", { name: "Where to go next" });
  await expect(doors.getByRole("link")).toHaveCount(4);
  await page.getByText("The ten exams and their best scores").click();
  await expect(page.locator(".film-exams tbody tr")).toHaveCount(10);
  await expect(
    page.locator(".film-from").getByRole("link", { name: "METR" }),
  ).toHaveAttribute("href", "https://metr.org/time-horizons/");
  await doors.getByRole("link", { name: /^Pulse studio/ }).click();
  await expect(page.locator(".continuum-frame")).toBeVisible();
  await expect(page).toHaveURL(/view=continuum/);
  await page.goto("/pulse");
  await page.evaluate(() => {
    location.hash = "#v=4&act=compare";
  });
  await expect(page.locator(".continuum-frame")).toBeVisible();
});

test("the sidebar is the dashboard's: the same folders, pages and place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=journal");
  const folders = (rail: Locator) => rail.locator(".topic-head");
  const theirs = page.locator(".icon-rail");
  await expect(folders(theirs).first()).toBeVisible();
  const words = await folders(theirs).allTextContents();
  await folders(theirs).first().click();
  const pages = await theirs.locator(".rail-label").allTextContents();

  await open(page);
  const ours = page.getByRole("navigation", { name: "Workspace navigation" });
  await expect(ours).toBeVisible();
  expect(await folders(ours).allTextContents()).toEqual(words);
  await expect(ours.locator("[aria-current=page]")).toHaveText(
    "Frontier Pulse",
  );
  // The picture stands beside it, not under it.
  const [rail, pin] = await Promise.all(
    [ours, page.locator(".film-pin")].map((one) => one.boundingBox()),
  );
  expect(pin!.x).toBeGreaterThanOrEqual(rail!.x + rail!.width - 1);
  // The folder opened on the dashboard is open here too.
  await expect(folders(ours).first()).toHaveAttribute("aria-expanded", "true");
  const links = ours.locator(".topic-item a");
  expect(await links.allTextContents()).toEqual(
    pages.filter((name) => !name.startsWith("Help")),
  );
  await links.filter({ hasText: "Every release" }).click();
  await expect(page).toHaveURL(/\/dashboard\?view=since/);
});

test("on a phone the menu button opens the same folders in a drawer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page);
  const burger = page.getByRole("button", { name: "Toggle navigation" });
  await expect(burger).toBeInViewport({ ratio: 1 });
  await burger.click();
  const drawer = page.getByRole("dialog", { name: "Workspace menu" });
  await expect(drawer.locator("[aria-current=page]")).toHaveText(
    "Frontier Pulse",
  );
  await drawer.getByRole("button", { name: /^Discover/ }).click();
  await expect(drawer.getByRole("link", { name: "Overview" })).toBeVisible();
  // Its own folder stays open beside it until it is pressed again.
  await expect(drawer.locator("[aria-current=page]")).toHaveText(
    "Frontier Pulse",
  );
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(burger).toBeFocused();
  // A press beside the drawer closes it too.
  await burger.click();
  await page.mouse.click(380, 500);
  await expect(drawer).toBeHidden();
});
