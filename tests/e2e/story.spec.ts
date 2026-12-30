import { expect, test, type Page } from "@playwright/test";

// The simple pages: what a first-time reader meets before "Everything".
// (Evidence, the Agent monitor, the studio and Model space: their own specs.)
const VIEWS = [
  "dashboard",
  "frontier",
  "launches",
  "observatory",
  "models",
  "model",
  "reviews",
  "explore",
  "lineage",
  "compare",
  "ontology",
  "releases",
  "live",
  "sources",
  "journal",
];
const SCREENS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 390, height: 844 },
  { name: "small phone", width: 320, height: 568 },
  { name: "phone on its side", width: 844, height: 390 },
];

test.use({ storageState: { cookies: [], origins: [] } });

const pathOf = (view: string) =>
  `/dashboard?view=${view}${view === "model" ? "&model=gpt-6-astra" : ""}`;

/** Companies the page shows without being asked for more. */
const LABS = [
  "OpenAI",
  "Anthropic",
  "Google",
  "SpaceXSI",
  "DeepSeek",
  "Mistral AI",
  "MiniMax",
  "Xiaomi",
  "Tencent",
];

/** The words of each step; they pass the picture. */
const cards = (page: Page) => page.locator(".story-card");
/** The names and controls of each step; they stand on the picture. */
const frames = (page: Page) => page.locator(".story-frame");
const current = (page: Page) => page.locator(".story-frame[data-on]");
/** Goes to a step as the list over the picture does. */
async function toStep(page: Page, i: number) {
  await page
    .locator(".story-chapters ol button")
    .nth(i)
    .evaluate((button: HTMLElement) => button.click());
  await expect(cards(page).nth(i)).toHaveAttribute("data-on", "true");
}
/** Every name of the step has come. */
const arrived = (page: Page, i: number) =>
  expect
    .poll(
      () =>
        frames(page)
          .nth(i)
          .locator(".story-labels li")
          .evaluateAll((names) =>
            names.every((name) => getComputedStyle(name).opacity === "1"),
          ),
      { timeout: 12_000 },
    )
    .toBe(true);

/** Opens a page on a simple step, with today's model list answered here. */
async function open(page: Page, path = "/dashboard") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/api/new-models*", (route) =>
    route.fulfill({
      json: {
        checkedAt: new Date().toISOString(),
        sources: [{ name: "openrouter", ok: true, at: Date.now() }],
        models: Array.from({ length: 90 }, (_, i) => ({
          id: `${LABS[i % 9].toLowerCase()}/model-${i}`,
          name: `Model ${i}`,
          company: LABS[i % 9],
          kind: "text",
          context: 1_000_000,
          open: i % 2 === 0,
          since: new Date(Date.now() - (i + 1) * 86_400_000).toISOString(),
          price: { unit: "tokens", input: 1, output: 1 + i / 9, by: "maker" },
          url: "https://openrouter.ai/models",
          from: ["openrouter"],
        })),
      },
    }),
  );
  await page.goto(path);
  await expect(cards(page).first()).toHaveAttribute("data-on", "true");
  // Its picture is measured and drawn, and a live list has answered.
  await expect(page.locator(".story-labels li").first()).toBeAttached();
  return errors;
}
const shell = (page: Page) => page.locator(".app-shell");
const depth = (page: Page, name: "Simple" | "Everything") =>
  page
    .getByRole("group", { name: "How much to show" })
    .getByRole("button", { name, exact: true });
/** What the reader sees of the stage: every layer of it, on one picture. */
const picture = async (page: Page) =>
  (await page.locator(".story-stage").screenshot()).toString("base64");

const HALVES = [VIEWS.slice(0, 9), VIEWS.slice(9)];
const SWEEPS = SCREENS.flatMap((screen) =>
  HALVES.map((views, i) => ({ ...screen, views, part: i + 1 })),
);
for (const { name, views, part, ...viewport } of SWEEPS)
  test(`every page says one thing at a time on a ${name}, part ${part}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const view of views) {
      const errors = await open(page, pathOf(view));
      await expect(shell(page)).toHaveAttribute("data-depth", "simple");
      await expect(shell(page)).toHaveAttribute("data-workspace", view);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      const count = await cards(page).count();
      // The front page has one more: the test run.
      expect(count, view).toBeLessThanOrEqual(view === "dashboard" ? 5 : 4);
      await expect(page.locator(".story-chapters ol button")).toHaveCount(
        count,
      );
      for (let i = 0; i < count; i += 1) {
        await toStep(page, i);
        const seen = await cards(page)
          .nth(i)
          .evaluate(async (el, i) => {
            const box = (node: Element) => node.getBoundingClientRect();
            const frame = document.querySelectorAll(".story-frame")[i];
            const stage = () => box(document.querySelector(".story-stage")!);
            const said = [
              ...el.querySelectorAll(".story-words :is(h1, h2, p)"),
            ].map((node) => node.textContent);
            const clear =
              box(el.querySelector(".story-words")!).top >=
              box(document.querySelector(".topbar")!).bottom - 1;
            // On a phone the words pass over the picture, and then it stands
            // there whole, on the same step.
            if (box(el).left >= stage().left - 1 && i)
              scrollBy({
                top: box(el).bottom - stage().top + 2,
                behavior: "instant",
              });
            for (let f = 0; f < 3; f += 1)
              await new Promise((done) => requestAnimationFrame(done));
            const words = box(el.querySelector(".story-words")!);
            const room = stage();
            return {
              said: said.join(" ").split(/\s+/).length,
              clear,
              on: el.hasAttribute("data-on") && frame.hasAttribute("data-on"),
              sideways:
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
              lost: [...frame.querySelectorAll(".story-labels li")]
                .filter((label) => {
                  const r = box(label);
                  const outside =
                    r.left < room.left - 1 ||
                    r.right > room.right + 1 ||
                    r.top < room.top - 1 ||
                    r.bottom > room.bottom + 1;
                  const covers =
                    r.left < words.right &&
                    r.right > words.left &&
                    r.top < words.bottom &&
                    r.bottom > words.top;
                  return outside || covers;
                })
                .map((label) => label.textContent),
            };
          }, i);
        const where = `${view}, step ${i + 1}`;
        expect(seen.said, where).toBeLessThanOrEqual(32);
        expect(seen.clear, `${where} is clear of the bar`).toBe(true);
        expect(seen.on, `${where} is still the step`).toBe(true);
        expect(seen.sideways, where).toBe(0);
        expect(seen.lost, `${where}: names off the stage`).toEqual([]);
      }
      expect(errors, view).toEqual([]);
      page.removeAllListeners("pageerror");
      page.removeAllListeners("console");
    }
  });

test("the picture leaves before the end, where everything is one press away", async ({
  page,
}) => {
  for (const viewport of [SCREENS[0], SCREENS[2]]) {
    await page.setViewportSize(viewport);
    await open(page);
    await page.locator(".story-end").scrollIntoViewIfNeeded();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    const end = page.locator(".story-end");
    await expect
      .poll(() =>
        end.evaluate(
          (el) =>
            document.querySelector(".story-stage")!.getBoundingClientRect()
              .bottom <=
            el.getBoundingClientRect().top + 1,
        ),
      )
      .toBe(true);
    const all = end.getByRole("button", { name: /^See everything/ });
    await expect(all).toBeInViewport();
    await all.click();
    await expect(shell(page)).toHaveAttribute("data-depth", "full");
    await expect(page.locator(".story")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => localStorage.clear());
  }
});

test("the switch changes the depth, the address and the next visit", async ({
  page,
}) => {
  await open(page, "/dashboard?view=sources");
  await expect(depth(page, "Simple")).toHaveAttribute("aria-pressed", "true");
  await depth(page, "Everything").click();
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
  await expect(page).toHaveURL(/view=sources.*depth=full/);
  await expect(page.locator(".story")).toHaveCount(0);

  // Back is the simple page again; forward, everything.
  await page.goBack();
  await expect(shell(page)).toHaveAttribute("data-depth", "simple");
  await page.goForward();
  await expect(shell(page)).toHaveAttribute("data-depth", "full");

  await page.goto("/dashboard?view=models");
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
  await depth(page, "Simple").click();
  await expect(shell(page)).toHaveAttribute("data-depth", "simple");
  await page.goto("/dashboard?view=models");
  await expect(shell(page)).toHaveAttribute("data-depth", "simple");
});

test("a link to one exact thing opens the page that shows it", async ({
  page,
}) => {
  for (const path of [
    "/dashboard?view=explore&domain=coding",
    "/dashboard?view=explore&selected=B0125",
    "/dashboard?view=models&depth=full",
  ]) {
    await page.goto(path);
    await expect(shell(page), path).toHaveAttribute("data-depth", "full");
  }
  // The address says which, whatever this browser remembers.
  await page.evaluate(() => localStorage.setItem("unibench-depth", "full"));
  await open(page, "/dashboard?view=models&depth=simple");
  await expect(shell(page)).toHaveAttribute("data-depth", "simple");
  // A post is one story already, so it opens as itself.
  await page.goto("/dashboard?view=journal&post=start-here&depth=simple");
  await expect(page.locator(".story")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("a name in the picture opens what it names", async ({ page }) => {
  await open(page, "/dashboard?view=explore");
  await page.getByRole("button", { name: /^Coding \d+$/ }).click();
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
  await expect(page).toHaveURL(/view=explore.*domain=coding/);

  await page.evaluate(() => localStorage.clear());
  await open(page, "/dashboard?view=journal");
  await page
    .locator(".story-frame[data-on] .story-labels button")
    .first()
    .click();
  await expect(page).toHaveURL(/view=journal.*post=/);

  await page.evaluate(() => localStorage.clear());
  await open(page, "/dashboard?view=models");
  await page.getByRole("button", { name: "Open this report" }).click();
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
  await expect(page).toHaveURL(/view=models/);
});

test("a mark says what it is under the pointer and opens its source", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/dashboard?view=models");
  // One test at a time: a model's mark stands on the rule under its name, as
  // far along as its result. The pointer goes back along the rule to it.
  await toStep(page, 1);
  await arrived(page, 1);
  const value = current(page).locator(".story-labels li").nth(1);
  const box = (await value.boundingBox())!;
  const y = box.y + box.height + 11;
  const tip = page.locator(".story-tip");
  let x = box.x + box.width;
  for (; x > box.x - 500 && !(await tip.isVisible()); x -= 8)
    await page.mouse.move(x, y);
  await expect(tip).toBeVisible();
  await expect(tip.locator("strong")).not.toBeEmpty();
  await expect(tip.locator("span")).not.toBeEmpty();
  await page.mouse.down();
  await page.mouse.up();
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
});

test("the keyboard reaches every name, and the picture follows it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/dashboard?view=releases");
  await depth(page, "Everything").focus();
  const inside = page.locator(
    ".story-labels button, .story-tools button, .story-control :is(button, select)",
  );
  const total = await inside.count();
  expect(total).toBeGreaterThan(20);
  let reached = 0;
  for (let i = 0; i < total + 30 && reached < total; i += 1) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(async () => {
      const el = document.activeElement!;
      if (!el.closest(".story-card, .story-frame")) return null;
      for (let f = 0; f < 6; f += 1)
        await new Promise((done) => requestAnimationFrame(done));
      const r = el.getBoundingClientRect();
      return {
        name: el.textContent,
        // Its words and its picture are the ones on show.
        on: el.closest(".story-card, .story-frame")!.hasAttribute("data-on"),
        inView: r.top >= 0 && r.bottom <= innerHeight,
      };
    });
    if (!at) continue;
    reached += 1;
    expect(at, at.name!).toMatchObject({ on: true, inView: true });
  }
  expect(reached).toBe(total);
  // Enter opens; the reader lands on the page's own heading.
  await page.keyboard.press("Enter");
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
});

test("with reduced motion nothing moves by itself", async ({ page }) => {
  await open(page);
  const before = await picture(page);
  await expect.poll(() => picture(page)).not.toBe(before);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect
    .poll(() => picture(page))
    .toHaveLength((await picture(page)).length);
  const still = await picture(page);
  await page.waitForTimeout(600);
  expect(await picture(page)).toBe(still);
});

/** Counts every time a canvas is wiped to be drawn anew. */
const countDraws = (page: Page) =>
  page.addInitScript(() => {
    const count = window as unknown as { draws: number };
    count.draws = 0;
    for (const [pen, wipe] of [
      [WebGL2RenderingContext.prototype, "clear"],
      [CanvasRenderingContext2D.prototype, "clearRect"],
    ] as [Record<string, (...all: number[]) => void>, string][]) {
      const own = pen[wipe];
      pen[wipe] = function (...all) {
        count.draws += 1;
        return own.apply(this, all);
      };
    }
  });
/** Whether the picture is being drawn right now. */
const moves = async (page: Page) => {
  const draws = () =>
    page.evaluate(() => (window as unknown as { draws: number }).draws);
  const before = await draws();
  expect(before, "countDraws comes before the page opens").toBeGreaterThan(0);
  await page.waitForTimeout(300);
  return (await draws()) > before;
};

test("the front page runs a test and then says the score", async ({ page }) => {
  await countDraws(page);
  const errors = await open(page);
  const step = frames(page).nth(1);
  const score = step.locator('[data-tone="score"]');
  // The number is drawn in pixel alloy and stays in the page as text.
  const said = score.locator(".px-text");
  await expect(said).toHaveText(/^\d+(\.\d+)?%$/);
  await toStep(page, 1);
  // The questions go through first; the score waits for the last of them.
  expect(await moves(page)).toBe(true);
  await expect(score).toHaveCSS("opacity", "0");
  await expect(score).toHaveCSS("opacity", "1", { timeout: 12_000 });

  // Again: the same model, from the start.
  const first = await said.textContent();
  await step.getByRole("button", { name: "Run it again" }).click();
  expect(await moves(page)).toBe(true);
  await expect(said).toHaveText(first!);
  await expect(score).toHaveCSS("opacity", "1", { timeout: 12_000 });

  // Another model: its own name and its own score.
  await step.getByLabel("Model").selectOption({ index: 1 });
  await expect(said).not.toHaveText(first!);
  expect(errors).toEqual([]);
});

test("without motion the run is already over", async ({ page }) => {
  await countDraws(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const step = frames(page).nth(1);
  await toStep(page, 1);
  await expect(step.locator('[data-tone="score"]')).toHaveCSS("opacity", "1");
  await arrived(page, 1);
  await expect(step.getByRole("button", { name: "Run it again" })).toHaveCount(
    0,
  );
  expect(await moves(page)).toBe(false);
});

test("wherever the scroll stops, the picture is whole", async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 764 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  // Half a card further than the last one's place, and left there.
  const last = (await cards(page).count()) - 1;
  await toStep(page, last);
  await page.waitForTimeout(400);
  await page.evaluate(() => scrollBy({ top: 137, behavior: "instant" }));
  await expect(cards(page).nth(last)).toHaveAttribute("data-on", "true");
  await arrived(page, last);
  // The marks have all come too: a moment later it is the same picture.
  await page.waitForTimeout(1200);
  const whole = await picture(page);
  await page.waitForTimeout(400);
  expect(await picture(page)).toBe(whole);
});

test("a picture comes to rest, and every name arrives", async ({ page }) => {
  test.setTimeout(60_000);
  for (const view of ["reviews", "frontier", "models", "lineage"]) {
    await open(page, `/dashboard?view=${view}&depth=simple`);
    const count = await cards(page).count();
    for (let i = 0; i < count; i += 1) {
      await toStep(page, i);
      await arrived(page, i);
    }
  }
});

test("the names come after their marks, never before", async ({ page }) => {
  // Every frame of the opening is watched from inside the page.
  await page.addInitScript(() => {
    const seen = { from: 0, first: 0 };
    Object.assign(window, { seen });
    const watch = (now: number) => {
      const name = document.querySelector(
        ".story-frame[data-on] .story-labels li",
      );
      if (name) {
        seen.from ||= now;
        if (!seen.first && +getComputedStyle(name).opacity > 0.3)
          seen.first = now;
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  await open(page, pathOf("sources"));
  await arrived(page, 0);
  const seen = await page.evaluate(
    () => (window as unknown as { seen: { from: number; first: number } }).seen,
  );
  expect(seen.first - seen.from).toBeGreaterThan(300);
});

test("a page left alone comes to rest, and wakes at a touch", async ({
  page,
}) => {
  await countDraws(page);
  await page.clock.install();
  await open(page, "/dashboard?view=observatory");
  await expect.poll(() => moves(page)).toBe(true);
  await page.clock.fastForward(34_000);
  await expect.poll(() => moves(page)).toBe(false);
  await page.mouse.move(600, 500);
  await expect.poll(() => moves(page)).toBe(true);
});

test("the pictures rest when they are out of sight", async ({ page }) => {
  await countDraws(page);
  await open(page, "/dashboard?view=observatory");
  await page.waitForTimeout(2800);
  expect(await moves(page)).toBe(true);
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.style.height = "300vh";
    document.querySelector(".story-end")!.append(spacer);
  });
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(() => moves(page), { timeout: 5000, intervals: [300] })
    .toBe(false);
});

test("going back shows the first picture again", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/dashboard?view=reviews");
  const plot = () =>
    page
      .locator(".story-plot")
      .screenshot()
      .then((shot) => shot.toString("base64"));
  const first = await plot();
  await toStep(page, 1);
  await expect.poll(plot).not.toBe(first);
  await toStep(page, 0);
  await expect.poll(plot).toBe(first);
});

test("the picture stands still while the words pass", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const viewport of [SCREENS[0], SCREENS[2]]) {
    await page.setViewportSize(viewport);
    await open(page, "/dashboard?view=models");
    await toStep(page, 1);
    const at = () =>
      page.evaluate(() => {
        const top = (selector: string) =>
          document.querySelectorAll(selector)[0].getBoundingClientRect().top;
        return {
          stage: top(".story-stage"),
          words: document
            .querySelectorAll(".story-card")[1]
            .getBoundingClientRect().top,
        };
      });
    const before = await at();
    // Over the words: the menu beside them keeps the wheel to itself.
    await page.mouse.move(viewport.width * 0.4, viewport.height / 2);
    await page.mouse.wheel(0, 120);
    await expect.poll(async () => (await at()).words).toBe(before.words - 120);
    expect((await at()).stage).toBeCloseTo(before.stage, 0);
  }
});

test("the list over the picture says where the reader is", async ({ page }) => {
  await page.setViewportSize(SCREENS[2]);
  await open(page, "/dashboard?view=models");
  const toggle = page.locator(".story-chapter");
  const list = page.locator(".story-chapters ol");
  await expect(list).toBeHidden();
  await toggle.click();
  await expect(list).toBeVisible();
  await expect(list.locator('[aria-current="step"]')).toHaveCount(1);
  await list.getByRole("button").nth(1).click();
  await expect(list).toBeHidden();
  await expect(cards(page).nth(1)).toHaveAttribute("data-on", "true");
  await expect(toggle).toContainText("02");
  // Escape closes it and gives the focus back.
  await toggle.click();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(toggle).toBeFocused();
});

test("the menu keeps a group open until it is pressed again, and leads to simple pages", async ({
  page,
}) => {
  await open(page);
  const rail = page.getByRole("navigation", { name: "Workspace navigation" });
  const groups = rail.locator(".rail-section-label");
  await expect(
    rail.locator('.rail-section-label[aria-expanded="true"]'),
  ).toHaveCount(1);
  await expect(
    rail.getByRole("button", { name: "Overview", exact: true }),
  ).toBeVisible();
  await groups.last().click();
  await expect(groups.last()).toHaveAttribute("aria-expanded", "true");
  await expect(groups.first()).toHaveAttribute("aria-expanded", "true");
  await groups.first().click();
  await expect(groups.first()).toHaveAttribute("aria-expanded", "false");
  await expect(groups.last()).toHaveAttribute("aria-expanded", "true");
  await rail.locator(".rail-button").first().click();
  await expect(shell(page)).toHaveAttribute("data-depth", "simple");
  await expect(shell(page)).not.toHaveAttribute("data-workspace", "dashboard");
});

test("a finger reads a mark first and opens it with a second tap", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await open(page, "/dashboard?view=reviews");
  // A group's cells stand at the end of the line with its name.
  const name = current(page).getByText(/^Verified \(\d+\)$/);
  const box = (await name.boundingBox())!;
  const plot = (await page.locator(".story-plot").first().boundingBox())!;
  const spot = [plot.x + plot.width - 30, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...spot);
  await expect(page.locator(".story-tip")).toBeVisible();
  await expect(shell(page)).toHaveAttribute("data-depth", "simple");
  await page.touchscreen.tap(...spot);
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
  await context.close();
});

// Its plates are whole pixels of the screen, so a sharper screen rounds them.
for (const [width, deviceScaleFactor] of [
  [390, 3],
  [440, 3],
  [360, 2.625],
])
  test(`a large number stays on a screen of ${width}px at ${deviceScaleFactor}`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      deviceScaleFactor,
      isMobile: true,
      viewport: { width, height: 830 },
      reducedMotion: "reduce",
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    await open(page, "/dashboard?view=dashboard");
    await page.locator(".story-chapter").click();
    await page.locator(".story-chapters ol button").nth(1).click();
    const score = page.locator('.story-labels [data-tone="score"] canvas');
    await expect(score).toBeVisible();
    const box = (await score.boundingBox())!;
    expect(box.width).toBeGreaterThan(80);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 14);
    await context.close();
  });

test("the newest models say so when the list does not answer", async ({
  page,
}) => {
  await page.route("**/api/new-models*", (route) =>
    route.fulfill({ status: 502, json: { error: "No answer" } }),
  );
  await page.goto("/dashboard?view=launches");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(".story-words").first()).toContainText(
    /not answer|try again|could not/i,
  );
  // The list we keep stands in, and the page says which day it was read.
  await expect(page.locator(".story-words").first()).toContainText(
    /Until then, \d+ models from our own list/,
  );
  await expect(page.locator(".story-end")).toContainText(
    /\d{1,2} \w{3} 20\d\d/,
  );
  await expect(
    page.getByRole("button", { name: /^See everything/ }),
  ).toBeAttached();
});
