import { expect, test, type Locator, type Page } from "@playwright/test";

// The model space (docs/DESIGN.md): a city of two camps that turns all the
// way round, five charts of one question each on a pinned stage, a room with
// sides the reader chooses, and the same numbers as a list.
const SCREENS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "low window", width: 1180, height: 700 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 440, height: 764 },
  { name: "small phone", width: 320, height: 568 },
  { name: "phone on its side", width: 844, height: 390 },
];
const CHARTS = 5;
/** One chart to the next, in stage heights (Tale.tsx). */
const STEP = 0.95;

const watch = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
};
const city = (page: Page) => page.locator('.space-hall[data-room="all"]');
const own = (page: Page) => page.locator('.space-hall[data-room="yours"]');
async function open(page: Page) {
  await page.goto("/dashboard?view=space");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /AI models,\s*in two camps\./,
  );
  await expect(city(page).locator("canvas")).toHaveCount(1);
}
/** Scrolls so that something stands right under the page's bar. */
const under = (page: Page, selector: string, more = 0) =>
  page.evaluate(
    ([selector, more]) => {
      const stage = document.querySelector<HTMLElement>(".tale-stage")!;
      const top = parseFloat(getComputedStyle(stage).top) || 0;
      const box = document.querySelector(selector)!.getBoundingClientRect();
      scrollTo({
        top: scrollY + box.top - top + more * stage.clientHeight,
        behavior: "instant",
      });
    },
    [selector, more] as const,
  );
/** Scrolls to a chart and waits until it is the one that is read. */
async function stand(page: Page, chart: number) {
  await under(page, ".space-tale", chart * STEP);
  await expect(page.locator(".tale-fuse button").nth(chart)).toHaveAttribute(
    "aria-current",
    "step",
  );
  // Its words have come to rest.
  await expect(page.locator(".tale-words > [data-on]")).toHaveCSS(
    "transform",
    "none",
  );
}
async function enter(page: Page) {
  await under(page, '.space-hall[data-room="yours"]');
  await expect(own(page).locator("canvas")).toHaveCount(1);
}
/** Older models are not on the page until the reader adds them. */
async function add(page: Page, name: string) {
  // One stands under the picture, one under the board.
  await page.getByRole("button", { name: "Add a model" }).first().click();
  const picker = page.getByRole("dialog");
  await picker.getByLabel("Search every model").fill(name);
  // The very name that was typed stands first.
  await picker.locator("button.deck-old").first().click();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
}
const follow = (page: Page, name: string) =>
  page
    .getByRole("combobox", { name: "Follow a model or a maker" })
    .selectOption({ label: name });
/** The names drawn over a picture that a reader can see. */
const names = (hall: Locator) =>
  hall
    .locator(".space-names span")
    .evaluateAll((all) =>
      all
        .filter((el) => Number(getComputedStyle(el).opacity) > 0.5)
        .map((el) => el.textContent),
    );
/** Drags across a room, slowly enough to be a drag and not a throw. */
async function drag(page: Page, hall: Locator, dx: number, dy = 0) {
  const box = (await hall.locator(".space-picture").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.62];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  // Held still for a moment, so it does not glide on.
  await page.waitForTimeout(160);
  await page.mouse.up();
}

for (const { name, ...size } of SCREENS)
  test(`every part reads on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = watch(page);
    await page.setViewportSize(size);
    await open(page);
    /** What must hold for a room, and for the stage of a chart. */
    const look = (part: Locator, words: string, foot: string) =>
      part.evaluate(
        (el, [words, foot]) => {
          const box = (node: Element) => node.getBoundingClientRect();
          const said = box(el.querySelector(words)!);
          const bar = box(el.querySelector(foot)!);
          const texts = [...el.querySelectorAll("*")].filter((node) =>
            [...node.childNodes].some(
              (child) => child.nodeType === 3 && child.textContent!.trim(),
            ),
          );
          const over = window.matchMedia(
            "(max-width: 559.9px), (max-width: 899.9px) and (orientation: portrait)",
          ).matches;
          return {
            sideways:
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
            // Room is left for the picture.
            picture: over
              ? bar.top - said.bottom >= 120
              : box(el).right - said.right >= 300,
            inside: bar.bottom <= box(el).bottom + 1,
            small: texts
              .filter(
                (node) =>
                  !node.closest(".px-number") &&
                  box(node).width &&
                  parseFloat(getComputedStyle(node).fontSize) < 12,
              )
              .map((node) => node.textContent),
            tight: [...el.querySelectorAll("button, select")]
              .filter((node) => box(node).width)
              .filter((node) => box(node).width < 24 || box(node).height < 24)
              .map((node) => node.outerHTML.slice(0, 80)),
          };
        },
        [words, foot] as const,
      );
    const good = {
      ...{ sideways: 0, picture: true, inside: true, small: [], tight: [] },
    };
    await expect
      .poll(() => look(city(page), ".space-words", ".space-bar"))
      .toEqual(good);
    for (let chart = 0; chart < CHARTS; chart += 1) {
      await stand(page, chart);
      const words = page.locator(".tale-words > div").nth(chart);
      await expect
        .poll(() => words.evaluate((el) => getComputedStyle(el).opacity))
        .toBe("1");
      expect(
        await look(
          page.locator(".tale-stage"),
          ".tale-words > [data-on]",
          ".tale-foot",
        ),
        `chart ${chart + 1}`,
      ).toEqual(good);
    }
    await enter(page);
    await expect
      .poll(() => look(own(page), ".space-words", ".space-bar"))
      .toEqual(good);
    expect(errors).toEqual([]);
  });

test("the city turns all the way round and stays where it is left", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  const hall = city(page);
  const home = hall.locator(".space-home");
  await expect(home).toHaveText("Drag to turn");
  await expect.poll(() => names(hall)).toContain("OpenAI");
  /** Where a few names stand: it says which way the city is turned. */
  const pose = () =>
    hall.locator(".space-names span").evaluateAll((all) =>
      all
        .filter((el) => Number(getComputedStyle(el).opacity) > 0.5)
        .map((el) => {
          const { x, y } = el.getBoundingClientRect();
          return `${el.textContent} ${Math.round(x / 4)} ${Math.round(y / 4)}`;
        })
        .sort()
        .join("; "),
    );
  const start = await pose();
  // Far more than one whole turn, a bit at a time; no pose is the last one.
  let before = start;
  for (let i = 0; i < 6; i += 1) {
    await drag(page, hall, 420);
    await page.waitForTimeout(500);
    const now = await pose();
    expect(now, `after ${i + 1} drags`).not.toBe(before);
    before = now;
  }
  // It does not spring back, however long the reader looks.
  await page.waitForTimeout(2500);
  expect(await pose()).toBe(before);
  await expect(home).toHaveText("Reset");
  // Only when it is asked to.
  await home.click();
  await expect(home).toHaveText("Drag to turn");
  await expect.poll(() => names(hall)).toContain("OpenAI");
  // The two buttons and the arrow keys turn it too.
  await page.waitForTimeout(1200);
  const rest = await pose();
  await hall.getByRole("button", { name: "Turn it to the right" }).click();
  await expect.poll(pose).not.toBe(rest);
  await hall.locator(".space-picture").focus();
  await page.waitForTimeout(900);
  const turned = await pose();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(pose).not.toBe(turned);
});

test("two camps, with the makers the reader asked for", async ({ page }) => {
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  const hall = city(page);
  await expect
    .poll(() => names(hall))
    .toEqual(
      expect.arrayContaining(
        ["Kimi", "GLM", "MiniMax", "SpaceXSI", "DeepSeek"].map((name) =>
          expect.stringContaining(name),
        ),
      ),
    );
  const all = (await names(hall)).join();
  expect(all).toMatch(/Closed \d+/);
  expect(all).toMatch(/Open \d+/);
  expect(all).not.toMatch(/Mistral|ByteDance/);
  const chips = hall.getByRole("group", { name: "Show" }).getByRole("button");
  await expect(chips).toHaveText([/^All 259$/, /^Closed 149$/, /^Open 110$/]);
  await chips.nth(2).click();
  await expect(chips.nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "false");
});

test("each chart answers what the reader chooses", async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  const stage = page.locator(".tale-stage");
  const words = stage.locator(".tale-words > [data-on]");
  const drawn = stage.locator(".cells-label:visible");
  await stand(page, 0);
  await expect(words.getByRole("heading")).toHaveText(/^Hard maths went from/);
  await expect(drawn.filter({ hasText: "Closed" })).toHaveCount(1);
  await words.getByLabel("Test").selectOption({ label: "Contest maths" });
  await expect(words).toContainText("It has caught up.");
  await stand(page, 1);
  await expect(drawn.filter({ hasText: /^\d+ months$/ })).toHaveCount(9);
  await expect(drawn.filter({ hasText: "Caught up" })).toHaveCount(1);
  await stand(page, 2);
  const times = drawn.filter({ hasText: "×" });
  const was = await times.textContent();
  await words.getByRole("button", { name: "90%" }).click();
  await expect(times).not.toHaveText(was!);
  await stand(page, 3);
  await expect(drawn.filter({ hasText: /Mistral|ByteDance/ })).toHaveCount(0);
  await stand(page, 4);
  await words.getByRole("button", { name: "Open" }).click();
  await expect(words.getByRole("heading")).toContainText("Best open model:");
  // The fuse leads to every chart.
  await page.locator(".tale-fuse button").nth(1).click();
  await expect(words.getByRole("heading")).toContainText("months behind");
  // A cell says who it is.
  const cell = (await drawn.filter({ hasText: "Chess" }).boundingBox())!;
  const room = (await stage.locator(".cells-picture").boundingBox())!;
  await page.mouse.click(room.x + 190, cell.y + cell.height / 2);
  await expect(page.locator(".tale-foot p strong")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the last 60 days come first, and an older model joins when it is asked for", async ({
  page,
}) => {
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  // Nothing to drag: no slider, and no table to push sideways.
  await expect(page.getByRole("slider")).toHaveCount(0);
  const deck = page.locator(".deck");
  const lines = page.locator(".rank > li > button");
  const every = async () => {
    while (await page.locator(".deck-more").count())
      await page.locator(".deck-more").click();
  };
  await every();
  const before = await lines.count();
  expect(before).toBeGreaterThan(5);
  await expect(page.locator(".space-sub")).toContainText(`${before} models`);

  // Any number puts its best first, for the eye and for the keyboard.
  const order = page.getByRole("group", { name: "Order by" });
  await order.getByRole("combobox").selectOption({ label: "Price" });
  const prices = () =>
    lines
      .locator("b")
      .evaluateAll((all) =>
        all
          .map((el) => Number(el.textContent!.replace(/[$,]/g, "")))
          .filter(Number.isFinite),
      );
  await expect
    .poll(async () => {
      const said = await prices();
      return (
        said.length > 5 && said.every((v, i) => i === 0 || said[i - 1] <= v)
      );
    })
    .toBe(true);

  // One step on is the next number; the camp leaves only its own.
  await order.getByRole("button", { name: "The next number" }).click();
  await expect(order.getByRole("combobox")).toHaveValue("date");
  const camps = page.getByRole("group", { name: "Camp" });
  await camps.getByRole("button", { name: "Open" }).click();
  const ofOpen = await lines.count();
  expect(ofOpen).toBeGreaterThan(0);
  expect(ofOpen).toBeLessThan(before);
  await expect(page.locator('.rank > li[data-tone="closed"]')).toHaveCount(0);
  await camps.getByRole("button", { name: "All" }).click();

  // An older one is found by name, added, and taken out again.
  await add(page, "GPT-5.4");
  await every();
  await expect(lines).toHaveCount(before + 1);
  await expect(lines.filter({ hasText: "added by you" })).toHaveCount(1);
  expect(
    await deck.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test("a model can be picked in the picture, followed, and let go", async ({
  page,
}) => {
  const errors = watch(page);
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  await enter(page);
  const hall = own(page);
  const card = page.locator(".space-card");
  // Names come once every block has landed.
  await expect.poll(() => names(hall)).toContain("Claude Fable 5.2");
  // Hunt for a block with the mouse, as a reader would.
  const picture = hall.locator(".space-picture");
  const box = (await picture.boundingBox())!;
  const hunt = async () => {
    for (let y = box.y + 60; y < box.y + 460; y += 16)
      for (
        let x = box.x + box.width * 0.6;
        x < box.x + box.width - 60;
        x += 16
      ) {
        await page.mouse.move(x, y);
        if ((await picture.getAttribute("data-over")) !== null) return [x, y];
      }
    return null;
  };
  await expect(async () => expect(await hunt()).not.toBeNull()).toPass();
  await page.mouse.down();
  await page.mouse.up();
  await expect(card).toBeVisible();
  const name = await card.getByRole("heading").textContent();
  await expect(page.locator(".space-follow select option:checked")).toHaveText(
    name!,
  );
  await expect.poll(() => names(hall)).toContain(name);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  // An older model shows the new one that beats it, for less.
  await add(page, "GPT-5.4");
  await follow(page, "GPT-5.4");
  await expect(card).toContainText("for a million tokens written");
  await expect(card.locator("[data-better]")).toContainText(
    "does hard maths at least as well for",
  );
  await card.getByRole("button", { name: /close/i }).click();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the room turns by hand, and each side takes what the reader chooses", async ({
  page,
}) => {
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  await enter(page);
  const hall = own(page);
  const looks = page.locator('.space-axes [role="group"]');
  const pressed = looks.locator('[aria-pressed="true"]');
  await expect(pressed).toHaveText("Corner");
  await drag(page, hall, 90, 20);
  await expect(pressed).toHaveCount(0);
  await looks.getByRole("button", { name: "Top" }).click();
  await expect(pressed).toHaveText("Top");
  await expect.poll(() => names(hall)).toContain("Facts, solved");
  await page.getByLabel("Into the room").selectOption("job");
  await expect.poll(() => names(hall)).toContain("Task length (METR)");
  await expect.poll(() => names(hall)).toContain("Not measured");
});

test("a tap picks a block on a phone and the page still scrolls", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 440, height: 764 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await open(page);
  await enter(page);
  await expect.poll(() => names(own(page))).toContain("Claude Fable 5.2");
  await expect(own(page).locator(".space-picture")).toHaveCSS(
    "touch-action",
    "pan-y",
  );
  const card = page.locator(".space-card");
  await expect(async () => {
    for (let y = 320; y < 560; y += 18)
      for (let x = 60; x < 420; x += 18) {
        await page.touchscreen.tap(x, y);
        if (await card.count()) return;
      }
    expect(await card.count()).toBe(1);
  }).toPass();
  // The card and the picture share the stage: neither covers the controls.
  const [a, b] = await Promise.all([
    card.boundingBox(),
    own(page).locator(".space-bar").boundingBox(),
  ]);
  expect(a!.y + a!.height).toBeLessThan(b!.y - 150);
  await context.close();
});

test("with motion reduced nothing moves by itself", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  const still = async (what: string, part: Locator) => {
    await page.waitForTimeout(500);
    const before = await part.screenshot();
    await page.waitForTimeout(500);
    expect((await part.screenshot()).equals(before), what).toBe(true);
  };
  await still("the city", city(page).locator(".space-picture"));
  for (const chart of [0, 2, 4]) {
    await stand(page, chart);
    await still(`chart ${chart + 1}`, page.locator(".cells-picture"));
  }
  await enter(page);
  await still("the room", own(page).locator(".space-picture"));
});

test("without WebGL the numbers are still there", async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      return /webgl/.test(type) ? null : get.call(this, type as "2d", ...rest);
    } as typeof get;
  });
  await page.goto("/dashboard?view=space");
  await expect(
    city(page).getByText("This browser cannot draw the 3D"),
  ).toBeVisible();
  // The charts are drawn without it.
  await stand(page, 0);
  await expect(
    page.locator(".tale-stage .cells-label").filter({ hasText: "Closed" }),
  ).toBeVisible();
  await expect(page.locator(".rank > li > button").first()).toBeVisible();
});

test("the site leads there, and it leads on", async ({ page }) => {
  const errors = watch(page);
  await page.setViewportSize(SCREENS[0]);
  await page.goto("/dashboard?view=models&depth=simple");
  await page.locator(".story-end").scrollIntoViewIfNeeded();
  await page
    .locator(".story-end")
    .getByRole("button", { name: /^Model space/ })
    .click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "space",
  );
  await expect(city(page).locator("canvas")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Compare models report by report" })
    .click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "models",
  );
  await expect(page.locator(".space")).toHaveCount(0);
  await page.goBack();
  // The browser brings the reader back to where they were; the city is up.
  await page.locator(".space").waitFor();
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(city(page).locator("canvas")).toHaveCount(1);
  expect(errors).toEqual([]);
});
