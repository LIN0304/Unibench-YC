import { expect, test, type Page } from "@playwright/test";

// The simple pages: what a first-time reader meets before "Everything".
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
  "monitor",
  "sources",
  "evidence",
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
          id: `lab-${i % 9}/model-${i}`,
          name: `Model ${i}`,
          company: `Lab ${i % 9}`,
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
  await expect(page.locator(".story-step").first()).toHaveAttribute(
    "data-on",
    "",
  );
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
      const steps = page.locator(".story-step");
      const dots = page.locator(".story-dots button");
      const count = await steps.count();
      // The front page has one more: the test run.
      expect(count, view).toBeLessThanOrEqual(view === "dashboard" ? 5 : 4);
      await expect(dots).toHaveCount(count);
      for (let i = 0; i < count; i += 1) {
        await dots.nth(i).evaluate((dot: HTMLElement) => dot.click());
        const step = steps.nth(i);
        await expect(step).toHaveAttribute("data-on", "");
        const seen = await step.evaluate((el) => {
          const box = (node: Element) => node.getBoundingClientRect();
          const words = box(el.querySelector(".story-words")!);
          const stage = box(document.querySelector(".story-stage")!);
          const bar = box(document.querySelector(".topbar")!);
          const said = [
            ...el.querySelectorAll(".story-words :is(h1, h2, p)"),
          ].map((node) => node.textContent);
          return {
            said: said.join(" ").split(/\s+/).length,
            clear: words.top >= bar.bottom - 1,
            sideways:
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
            lost: [...el.querySelectorAll(".story-labels li")]
              .filter((label) => {
                const r = box(label);
                const outside =
                  r.left < stage.left - 1 ||
                  r.right > stage.right + 1 ||
                  r.top < stage.top - 1 ||
                  r.bottom > stage.bottom + 1;
                const covers =
                  r.left < words.right &&
                  r.right > words.left &&
                  r.top < words.bottom &&
                  r.bottom > words.top;
                return outside || covers;
              })
              .map((label) => label.textContent),
          };
        });
        const where = `${view}, step ${i + 1}`;
        expect(seen.said, where).toBeLessThanOrEqual(32);
        expect(seen.clear, `${where} is clear of the bar`).toBe(true);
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
    .locator(".story-step[data-on] .story-labels button")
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
  // One test at a time: each name leads its stem to the mark with its result.
  await page
    .locator(".story-dots button")
    .nth(1)
    .evaluate((dot: HTMLElement) => dot.click());
  await expect(page.locator(".story-step").nth(1)).toHaveAttribute(
    "data-on",
    "",
  );
  const value = page.locator(".story-step[data-on] .story-labels li").nth(1);
  const box = (await value.boundingBox())!;
  await page.mouse.move(box.x - 22, box.y + box.height / 2);
  const tip = page.locator(".story-tip");
  await expect(tip).toBeVisible();
  await expect(tip.locator("strong")).not.toBeEmpty();
  await expect(tip.locator("span")).not.toBeEmpty();
  await page.mouse.click(box.x - 22, box.y + box.height / 2);
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
});

test("the keyboard reaches every name, and the picture follows it", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/dashboard?view=releases");
  await depth(page, "Everything").focus();
  const inside = page.locator(".story-labels button, .story-tools button");
  const total = await inside.count();
  expect(total).toBeGreaterThan(20);
  let reached = 0;
  for (let i = 0; i < total + 30 && reached < total; i += 1) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(async () => {
      const el = document.activeElement!;
      const step = el.closest(".story-step");
      if (!step) return null;
      for (let f = 0; f < 6; f += 1)
        await new Promise((done) => requestAnimationFrame(done));
      const r = el.getBoundingClientRect();
      return {
        name: el.textContent,
        on: step.hasAttribute("data-on"),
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
  const step = page.locator(".story-step").nth(1);
  const score = step.locator('[data-tone="score"]');
  await expect(score).toHaveText(/^\d+(\.\d+)?%$/);
  await expect(score).toHaveAttribute("data-wait", "");
  await page.locator(".story-dots button").nth(1).click();
  await expect(step).toHaveAttribute("data-on", "");
  // The questions go through first; the score waits for the last of them.
  expect(await moves(page)).toBe(true);
  await expect(score).toHaveAttribute("data-wait", "");
  await expect(score).not.toHaveAttribute("data-wait", "", { timeout: 12_000 });
  await expect(score).toHaveCSS("opacity", "1");

  // Again: the same model, from the start.
  const said = await score.textContent();
  await step.getByRole("button", { name: "Run it again" }).click();
  await expect(score).toHaveAttribute("data-wait", "");
  await expect(score).toHaveText(said!);
  await expect(score).not.toHaveAttribute("data-wait", "", { timeout: 12_000 });

  // Another model: its own name and its own score.
  await step.getByLabel("Model").selectOption({ index: 1 });
  await expect(score).not.toHaveText(said!);
  expect(errors).toEqual([]);
});

test("without motion the run is already over", async ({ page }) => {
  await countDraws(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const step = page.locator(".story-step").nth(1);
  await page.locator(".story-dots button").nth(1).click();
  await expect(step).toHaveAttribute("data-on", "");
  await expect(step.locator('[data-tone="score"]')).toHaveCSS("opacity", "1");
  await expect(step.locator("[data-wait]")).toHaveCount(0);
  await expect(step.getByRole("button", { name: "Run it again" })).toHaveCount(
    0,
  );
  expect(await moves(page)).toBe(false);
});

test("a reader who stops as the words arrive still sees the bars fill", async ({
  page,
}) => {
  await page.setViewportSize({ width: 440, height: 764 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard");
  const steps = page.locator(".story-step");
  await expect(page.locator(".story canvas").first()).toBeVisible();
  const last = steps.last();
  // 5% of a screen short of its place: every word is there.
  await expect
    .poll(async () => {
      await last.evaluate((step) => {
        const stage = document
          .querySelector(".story canvas")!
          .getBoundingClientRect();
        const early = 0.34 * stage.height;
        const top = step.getBoundingClientRect().top - stage.top;
        scrollBy({
          top: top + early - 0.05 * stage.height,
          behavior: "instant",
        });
      });
      return last.getAttribute("data-seen");
    })
    .toBe("1.00");
  const scores = last.locator("[data-at]");
  await expect(scores.first()).toBeAttached();
  await expect(last.locator("[data-wait]")).toHaveCount(0, { timeout: 12_000 });
});

test("a picture comes to rest, and every name arrives", async ({ page }) => {
  test.setTimeout(60_000);
  for (const view of ["reviews", "frontier", "models", "lineage"]) {
    await open(page, `/dashboard?view=${view}&depth=simple`);
    const steps = page.locator(".story-step");
    const count = await steps.count();
    for (let i = 0; i < count; i += 1) {
      await page.locator(".story-dots button").nth(i).click();
      await expect(steps.nth(i)).toHaveAttribute("data-on", "");
      await expect(
        steps.nth(i).locator(".story-labels li:not([data-wait])").first(),
      ).toHaveCSS("opacity", "1");
      await expect(steps.nth(i).locator("[data-wait]")).toHaveCount(0, {
        timeout: 12_000,
      });
    }
  }
});

test("no name lies over the company mark while a page opens", async ({
  page,
}) => {
  // Every frame of the opening is watched from inside the page.
  await page.addInitScript(() => {
    const seen = { opening: 0, early: 0 };
    Object.assign(window, { seen });
    const watch = () => {
      if (document.querySelector("[data-opening]")) {
        seen.opening += 1;
        for (const name of document.querySelectorAll(".story-labels li"))
          if (+getComputedStyle(name).opacity > 0.3) seen.early += 1;
      }
      requestAnimationFrame(watch);
    };
    watch();
  });
  await open(page, pathOf("sources"));
  const name = page.locator(".story-step[data-on] .story-labels li").first();
  await expect(name).toHaveCSS("opacity", "1");
  await expect(page.locator("[data-opening]")).toHaveCount(0);
  const seen = await page.evaluate(
    () =>
      (window as unknown as { seen: { opening: number; early: number } }).seen,
  );
  expect(seen.opening).toBeGreaterThan(0);
  expect(seen.early).toBe(0);
});

test("the next page grows out of the last one's marks", async ({ page }) => {
  // The page's own clock, so that its first moments can be made to last.
  await page.addInitScript(() => {
    const now = performance.now.bind(performance);
    const frame = window.requestAnimationFrame.bind(window);
    let [since, shown, speed] = [now(), now(), 1];
    const time = (t: number) => shown + (t - since) * speed;
    performance.now = () => time(now());
    window.requestAnimationFrame = (run) => frame((t) => run(time(t)));
    Object.assign(window, {
      slow: () => {
        const t = now();
        [shown, since, speed] = [time(t), t, 0.02];
      },
    });
  });
  const errors = await open(page, "/dashboard?view=observatory");
  await page.waitForTimeout(2800);
  await page.evaluate(() => (window as unknown as { slow: () => void }).slow());
  const rail = page.getByRole("navigation", { name: "Workspace navigation" });
  await rail.getByRole("button", { name: "Model scores", exact: true }).click();
  await expect(shell(page)).toHaveAttribute("data-workspace", "models");
  // In the first moments the stage already holds the marks of before.
  const shot = await page.locator(".story-stage").screenshot();
  const lit = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const pen = canvas.getContext("2d")!;
    pen.drawImage(image, 0, 0);
    const { data: ink } = pen.getImageData(0, 0, image.width, image.height);
    let n = 0;
    // Ember: far more red than the ground or its wall ever is.
    for (let i = 0; i < ink.length; i += 4)
      if (ink[i] > 150 && ink[i] > ink[i + 2] * 1.8) n += 1;
    return n / (ink.length / 4);
  }, shot.toString("base64"));
  expect(lit).toBeGreaterThan(0.02);
  expect(errors).toEqual([]);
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

test("scrolling back plays the picture back", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/dashboard?view=reviews");
  const first = await picture(page);
  const dots = page.locator(".story-dots button");
  await dots.nth(1).click();
  await expect(dots.nth(1)).toHaveAttribute("aria-current", "step");
  await expect.poll(() => picture(page)).not.toBe(first);
  await dots.nth(0).click();
  await expect(dots.nth(0)).toHaveAttribute("aria-current", "step");
  await expect.poll(() => picture(page)).toBe(first);
});

test("the words stand still while the marks travel", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/dashboard?view=models");
  const dots = page.locator(".story-dots button");
  const titles = page.locator(".story-words :is(h1, h2)");
  const topOf = async (i: number) => (await titles.nth(i).boundingBox())!.y;
  const first = await topOf(0);
  await dots.nth(1).click();
  await expect(dots.nth(1)).toHaveAttribute("aria-current", "step");
  const second = await topOf(1);
  const [at, high] = await page.evaluate(() => [
    scrollY,
    document.querySelector(".story-stage")!.getBoundingClientRect().height,
  ]);
  // Leaving, then coming in: each faded and each where it reads.
  for (const [i, left, top] of [
    [0, 0.8, first],
    [1, 0.2, second],
  ]) {
    await page.evaluate((y) => scrollTo(0, y), at - high * left);
    await expect
      .poll(() =>
        titles.nth(i).evaluate((title) => {
          const seen = getComputedStyle(title.closest(".story-frame")!).opacity;
          return Number(seen) > 0 && Number(seen) < 1;
        }),
      )
      .toBe(true);
    expect(await topOf(i)).toBeCloseTo(top, 0);
  }
});

test("the menu opens one group at a time and leads to simple pages", async ({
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
  await expect(
    rail.locator('.rail-section-label[aria-expanded="true"]'),
  ).toHaveCount(1);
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
  const name = page
    .locator(".story-step[data-on] .story-labels button")
    .first();
  const box = (await name.boundingBox())!;
  const spot = [box.x - 20, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...spot);
  await expect(page.locator(".story-tip")).toBeVisible();
  await expect(shell(page)).toHaveAttribute("data-depth", "simple");
  await page.touchscreen.tap(...spot);
  await expect(shell(page)).toHaveAttribute("data-depth", "full");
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
    /the \d+ models we keep/,
  );
  await expect(page.locator(".story-end")).toContainText(
    /\d{1,2} \w{3} 20\d\d/,
  );
  await expect(
    page.getByRole("button", { name: /^See everything/ }),
  ).toBeAttached();
});
