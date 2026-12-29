import { expect, test, type Page } from "@playwright/test";

// The model space (docs/DESIGN.md): one set of blocks that the scroll turns
// from a city into charts, a room and threads. One canvas throughout.
const SCREENS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "low window", width: 1180, height: 700 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 440, height: 764 },
  { name: "small phone", width: 320, height: 568 },
  { name: "phone on its side", width: 844, height: 390 },
];
const STOPS = 7;
const STEP = 1.15;

const watch = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
};
async function open(page: Page) {
  await page.goto("/dashboard?view=space");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "AI models, in one space.",
  );
  await expect(page.locator(".space-picture canvas")).toHaveCount(1);
}
/** Scrolls to a stop, or between two, and waits for the picture to know. */
async function stand(page: Page, at: number) {
  await page.evaluate(
    ([at, step]) => {
      const stage = document.querySelector<HTMLElement>(".space-stage")!;
      const box = document
        .querySelector(".space-scroll")!
        .getBoundingClientRect();
      const top = parseFloat(getComputedStyle(stage).top) || 0;
      scrollTo({
        top: scrollY + box.top - top + at * stage.clientHeight * step,
        behavior: "instant",
      });
    },
    [at, STEP],
  );
  await expect
    .poll(() =>
      page
        .locator(".space-dots button")
        .evaluateAll((dots) =>
          dots.findIndex((dot) => dot.hasAttribute("aria-current")),
        ),
    )
    .toBe(Math.round(at));
}
const follow = (page: Page, name: string) =>
  page
    .getByRole("combobox", { name: "Follow a model or a maker" })
    .selectOption({ label: name });
/** The names drawn over the picture that a reader can see. */
const names = (page: Page) =>
  page
    .locator(".space-names span")
    .evaluateAll((all) =>
      all
        .filter((el) => Number(getComputedStyle(el).opacity) > 0.5)
        .map((el) => el.textContent),
    );

for (const { name, ...size } of SCREENS)
  test(`every stop reads on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = watch(page);
    await page.setViewportSize(size);
    await open(page);
    const canvas = await page.locator(".space-picture canvas").elementHandle();
    for (let stop = 0; stop < STOPS; stop += 1) {
      await stand(page, stop);
      const words = page.locator(".space-words").nth(stop);
      await expect
        .poll(() => words.evaluate((el) => getComputedStyle(el).opacity))
        .toBe("1");
      const seen = await words.evaluate((el) => {
        const box = (node: Element) => node.getBoundingClientRect();
        const bar = box(document.querySelector(".space-bar")!);
        const stage = box(document.querySelector(".space-stage")!);
        const texts = [
          ...el.querySelectorAll("*"),
          ...document.querySelectorAll(".space-bar *, .space-names span"),
        ].filter((node) =>
          [...node.childNodes].some(
            (child) => child.nodeType === 3 && child.textContent!.trim(),
          ),
        );
        const targets = [
          ...el.querySelectorAll("button, select"),
          ...document.querySelectorAll(
            ".space-bar :is(button, select, [role=slider]), .space-dots button",
          ),
        ].filter((node) => box(node).width);
        return {
          sideways:
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
          clear: box(el).bottom <= bar.top + 1 && box(el).top >= stage.top - 1,
          // Room is left for the picture.
          picture: window.matchMedia(
            "(max-width: 559.9px), (orientation: portrait)",
          ).matches
            ? bar.top - box(el).bottom >= 150
            : stage.right - box(el).right >= 300,
          barInside: bar.bottom <= stage.bottom + 1,
          small: texts
            .filter((node) => parseFloat(getComputedStyle(node).fontSize) < 12)
            .map((node) => node.textContent),
          tight: targets
            .filter((node) => box(node).width < 24 || box(node).height < 24)
            .map((node) => node.outerHTML.slice(0, 80)),
        };
      });
      expect(seen, `stop ${stop + 1}`).toEqual({
        sideways: 0,
        clear: true,
        picture: true,
        barInside: true,
        small: [],
        tight: [],
      });
    }
    // Nothing was swapped on the way: it is the same picture all along.
    expect(
      await canvas!.evaluate(
        (el) => el === document.querySelector(".space-picture canvas"),
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });

test("the picture changes shape between two stops, words and all", async ({
  page,
}) => {
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  await stand(page, 1);
  await expect.poll(() => names(page)).toContain("Release date");
  await stand(page, 3);
  // The same upright axis; the one along the floor has turned into price.
  await expect.poll(() => names(page)).toContain("Price for a million tokens");
  const at3 = await names(page);
  expect(at3).toContain("Hard maths, solved");
  expect(at3).not.toContain("Release date");
  const shown = () =>
    page
      .locator(".space-words")
      .evaluateAll((all) =>
        all.map((el) => Number(getComputedStyle(el).opacity)),
      );
  await stand(page, 3.5).catch(() => {});
  await expect.poll(async () => Math.max(...(await shown()))).toBe(0);
});

test("the last three months come first, and any dates are one move away", async ({
  page,
}) => {
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  const bar = page.locator(".space-bar");
  const preset = (name: string) =>
    bar.getByRole("button", { name, exact: true });
  await expect(preset("3 months")).toHaveAttribute("aria-pressed", "true");
  const first = page.getByRole("slider", { name: "First release day" });
  const last = page.getByRole("slider", { name: "Last release day" });
  const day = async () => Number(await first.getAttribute("aria-valuenow"));
  const recent = await day();
  expect(
    Number(await last.getAttribute("aria-valuenow")) - recent,
  ).toBeLessThan(93);
  await first.focus();
  await page.keyboard.press("ArrowLeft");
  expect(await day()).toBe(recent - 7);
  await expect(preset("3 months")).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Home");
  await expect(preset("All")).toHaveAttribute("aria-pressed", "true");
  const oldest = await day();
  await preset("6 months").click();
  expect(await day()).toBeLessThan(recent);

  // The whole range slides, and stops at the newest model.
  const track = (await page.locator(".space-track").boundingBox())!;
  const middle = await page.locator(".space-window").boundingBox();
  await page.mouse.move(middle!.x + middle!.width / 2, track.y + 20);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.4, track.y + 20, {
    steps: 6,
  });
  await page.mouse.up();
  const moved = await day();
  expect(moved).toBeLessThan(recent - 200);
  expect(moved).toBeGreaterThan(oldest);

  // The table under the picture keeps to the same dates.
  await page.getByText("Read it as a table").click();
  const rows = page.locator(".space-table tbody tr");
  const some = await rows.count();
  await preset("All").click();
  await expect.poll(() => rows.count()).toBeGreaterThan(some);
});

test("a model can be picked in the picture, followed, and let go", async ({
  page,
}) => {
  const errors = watch(page);
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  await stand(page, 1);
  const card = page.locator(".space-card");
  // Names come once every block has landed.
  await expect.poll(() => names(page)).toContain("Claude Fable 5.2");
  // Hunt for a block with the mouse, as a reader would.
  const picture = page.locator(".space-picture");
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
  await expect.poll(() => names(page)).toContain(name);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  // An older model shows the new one that beats it, for less.
  await stand(page, 3);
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
  await stand(page, 6);
  const looks = page.locator('.space-axes [role="group"]');
  const pressed = looks.locator('[aria-pressed="true"]');
  await expect(pressed).toHaveText("Corner");
  const box = (await page.locator(".space-picture").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + 330);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7 + 90, box.y + 350, {
    steps: 6,
  });
  await page.mouse.up();
  await expect(pressed).toHaveCount(0);
  await looks.getByRole("button", { name: "Top" }).click();
  await expect(pressed).toHaveText("Top");
  await expect.poll(() => names(page)).toContain("Facts, solved");
  await page.getByLabel("Into the room").selectOption("job");
  await expect.poll(() => names(page)).toContain("Task length (METR)");
  await expect.poll(() => names(page)).toContain("Not measured");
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
  await stand(page, 1);
  await expect(page.locator(".space-picture")).toHaveCSS(
    "touch-action",
    "pan-y",
  );
  const card = page.locator(".space-card");
  await expect(async () => {
    for (let y = 280; y < 540; y += 18)
      for (let x = 230; x < 420; x += 18) {
        await page.touchscreen.tap(x, y);
        if (await card.count()) return;
      }
    expect(await card.count()).toBe(1);
  }).toPass();
  // The card and the picture share the stage: neither covers the controls.
  const [a, b] = await Promise.all([
    card.boundingBox(),
    page.locator(".space-bar").boundingBox(),
  ]);
  expect(a!.y + a!.height).toBeLessThan(b!.y - 150);
  await context.close();
});

test("with motion reduced the picture stands still at every stop", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(SCREENS[0]);
  await open(page);
  for (const stop of [0, 2, 5]) {
    await stand(page, stop);
    await page.waitForTimeout(300);
    const before = await page.locator(".space-picture").screenshot();
    await page.waitForTimeout(500);
    const after = await page.locator(".space-picture").screenshot();
    expect(after.equals(before), `stop ${stop + 1}`).toBe(true);
  }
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
  await expect(page.getByText("This browser cannot draw the 3D")).toBeVisible();
  // One screen, not seven empty ones.
  expect(
    await page
      .locator(".space-scroll")
      .evaluate((el) => el.clientHeight / innerHeight),
  ).toBeLessThanOrEqual(1);
  await page.getByText("Read it as a table").click();
  await expect(page.locator(".space-table tbody tr").first()).toBeVisible();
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
  await expect(page.locator(".space-picture canvas")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Compare models report by report" })
    .click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "models",
  );
  await expect(page.locator(".space")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".space-picture canvas")).toHaveCount(1);
  expect(errors).toEqual([]);
});
