import { expect, test, type Page } from "@playwright/test";
import data from "../../src/front/data.json" with { type: "json" };

// The front door: what the site does in one look, then one picture that the
// scroll walks through. Its figures are checked in tests/front.test.ts.
const [story] = data.tests;
const [older, newer] = [data.pair.old, data.pair.now].map((i) =>
  data.models[i].split("|"),
);
const SCENES = 5;
/** The best few on a test, as the page lists them. */
const best = (test: number) =>
  data.models
    .map((line) => line.split("|"))
    .filter((m) => Number(m[2]) >= data.from && m[4 + test] !== "")
    // Of two that score the same, the newer one.
    .sort(
      (a, b) =>
        Number(b[4 + test]) - Number(a[4 + test]) ||
        Number(b[2]) - Number(a[2]),
    )[0];

const open = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height });
  await page.goto("/");
  await expect(page.locator(".front:not([data-shell])")).toBeVisible();
};
const rest = (page: Page, scene: number) =>
  page.evaluate((i) => {
    const el = document.querySelectorAll<HTMLElement>(".scene")[i];
    const frame = el.firstElementChild as HTMLElement;
    window.scrollTo({
      top: i ? el.offsetTop + frame.offsetHeight / 2 : 0,
      behavior: "instant",
    });
  }, scene);

test("the words are in the page itself, before any script", async ({
  browser,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.goto("/");
  const html = await page.content();
  expect(html).toContain("AI model scores");
  expect(html).toContain("who scores best, what it costs");
  await page.close();
});

for (const [width, height] of [
  [320, 568],
  [375, 553],
  [393, 683],
  [440, 764],
  [820, 1180],
  [844, 390],
  [1024, 640],
  [1440, 900],
  [1920, 1080],
]) {
  test(`one look says what it is and what to do at ${width}x${height}`, async ({
    page,
  }) => {
    // Every scene in full, painted by a machine with no graphics card.
    if (width >= 1440) test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await open(page, width, height);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "AI model scores you can check.",
    );
    const first = page.locator(".scene-scores");
    for (const part of [
      first.locator("h1"),
      first.locator(".scene-words p"),
      first.getByRole("link", { name: "See the scores" }),
      first.getByRole("button", { name: story.label }),
      first.locator(".scene-view"),
    ]) {
      const box = (await part.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    // The picture names who leads.
    await expect(
      page.locator(".front-names span", { hasText: best(0)[0] }).first(),
    ).toBeVisible();
    // Nothing covers another control, and nothing scrolls sideways.
    for (let scene = 0; scene < SCENES; scene += 1) {
      await rest(page, scene);
      await expect(page.locator(".scene").nth(scene)).toHaveAttribute(
        "data-on",
        "",
      );
      // Its words have come to rest.
      await expect
        .poll(() =>
          page
            .locator(".scene")
            .nth(scene)
            .evaluate(
              (el) => +getComputedStyle(el).getPropertyValue("--seen") || 1,
            ),
        )
        .toBeGreaterThan(0.999);
      const found = await page.evaluate((i) => {
        const bad: string[] = [];
        const root = document.documentElement;
        if (root.scrollWidth > innerWidth) bad.push("scrolls sideways");
        const scene = document.querySelectorAll(".scene")[i];
        for (const el of scene.querySelectorAll("a, button")) {
          const box = el.getBoundingClientRect();
          if (!box.width) continue;
          const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
          const top = document.elementFromPoint(x, y);
          if (!top || !(el.contains(top) || top.contains(el)))
            bad.push(`${el.textContent} is under ${top?.className}`);
          if (box.left < 8 || box.right > innerWidth - 8)
            bad.push(`${el.textContent} runs to the edge`);
          // A link inside a line of text is as high as its line.
          if (box.height < (el.closest("p") ? 16 : 24))
            bad.push(`${el.textContent} is ${box.height} high`);
        }
        // The words, the picture and what follows each keep their own room.
        // On a wide screen the first picture stands behind the words: there,
        // everything that is written in it keeps off them.
        const side = scene.querySelector<HTMLElement>(".scene-side")!;
        const behind = getComputedStyle(side).position === "absolute";
        const boxes = (name: string, from: ParentNode = scene) =>
          [...from.querySelectorAll<HTMLElement>(name)]
            .filter((el) => el.getClientRects().length)
            .map((el) => ({ name, box: el.getBoundingClientRect() }));
        const parts = [
          ...boxes(".scene-words > *"),
          ...boxes(behind ? ".front-tests, .scene-note" : ".scene-side"),
          ...boxes(behind ? ".scene-more > *" : ".scene-more"),
          ...(behind
            ? boxes(".front-names span", document).filter(
                ({ box }) => box.height > 24,
              )
            : []),
        ];
        for (const [k, { name, box }] of parts.entries()) {
          if (box.top < 40 || box.bottom > innerHeight + 1)
            bad.push(`${name} leaves the screen`);
          for (const other of parts.slice(k + 1))
            if (
              box.left < other.box.right - 1 &&
              other.box.left < box.right - 1 &&
              box.top < other.box.bottom - 1 &&
              other.box.top < box.bottom - 1
            )
              bad.push(`${name} lies on ${other.name}`);
        }
        return bad;
      }, scene);
      expect(found, `scene ${scene}`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
}

test("the company mark has its official inks", async ({ page }) => {
  await open(page, 440, 764);
  const inks = await page
    .locator(".front-brand .brand-glyph rect")
    .evaluateAll((tiles) => tiles.map((tile) => getComputedStyle(tile).fill));
  // scripts/build-brand.mjs: six ember tiles, and the picked one white-hot.
  expect(inks).toEqual([
    ...Array(6).fill("rgb(255, 122, 26)"),
    "rgb(255, 246, 232)",
  ]);
});

test("another test rearranges the same blocks and names its own best", async ({
  page,
}) => {
  await open(page, 1440, 900);
  const list = page.locator(".front-best li");
  await expect(list.first()).toContainText(best(0)[0]);
  for (const [i, next] of data.tests.entries()) {
    await page.getByRole("button", { name: next.label }).click();
    const lead = best(i);
    await expect(list.first()).toContainText(
      `${Math.round(Number(lead[4 + i]))}%`,
    );
    await expect(page.locator(".scene-scores .scene-note a")).toHaveAttribute(
      "href",
      next.url,
    );
    await expect(
      page.locator(".front-names span", { hasText: lead[0] }).first(),
    ).toBeVisible();
  }
});

test("a block tells who it is under the pointer", async ({ page }) => {
  await open(page, 1440, 900);
  const picked = page.locator('.front-names [data-tone="pick"]');
  await expect(
    page.locator(".front-names span", { hasText: best(0)[0] }).first(),
  ).toBeVisible();
  await expect(picked).toHaveCount(0);
  const view = (await page.locator(".scene-scores .scene-view").boundingBox())!;
  // The lit months stand in the right half; a sweep across meets a stem.
  for (let x = 0.55; x < 0.85; x += 0.03) {
    await page.mouse.move(view.x + view.width * x, view.y + view.height * 0.6);
    await page.waitForTimeout(120);
    if (await picked.count()) break;
  }
  await expect(picked).toHaveText(/^\d+%\D/);
  await page.mouse.move(200, 500);
  await expect(picked).toHaveCount(0);
});

test("the scroll walks the same picture through every scene", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await open(page, 1440, 900);
  const at = () =>
    page
      .locator(".front:not([data-shell])")
      .evaluate((el) => Number(getComputedStyle(el).getPropertyValue("--at")));
  expect(await at()).toBeLessThan(0.05);
  await rest(page, 1);
  await expect.poll(at).toBeCloseTo(1, 1);
  const names = page.locator(".front-names");
  await expect(names).toContainText(`$${older[3]}`);
  await expect(names).toContainText(`$${Number(newer[3]).toFixed(2)}`);
  await rest(page, 2);
  await expect.poll(at).toBeCloseTo(2, 1);
  await expect(page.locator(".front-number")).toHaveText(
    `${Number(newer[4]).toFixed(1)}%`,
  );
  await expect(page.locator(".front-facts")).toContainText(story.name);
  await expect(
    page.getByRole("link", { name: "Open the source" }),
  ).toHaveAttribute("href", story.url);
  await rest(page, 4);
  await expect.poll(at).toBeCloseTo(4, 1);
  await rest(page, 0);
  await expect.poll(at).toBeLessThan(0.05);
});

// The page scrolls at once and the picture follows a moment later, so a quick
// swipe used to carry the facts of a scene over its orange block.
for (const motion of ["no-preference", "reduce"] as const) {
  test(`a quick swipe never leaves words over the block (${motion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await open(page, 440, 764);
    await rest(page, 2);
    const frame = page.locator(".scene-source .scene-frame");
    await expect(frame).toHaveCSS("opacity", "1");
    const strongest = await page.evaluate(async () => {
      const frame = document.querySelector(".scene-source .scene-frame")!;
      const block = document
        .querySelector(".front-number")!
        .getBoundingClientRect();
      const words = [...frame.querySelectorAll("dt, dd, p, .front-button")];
      const from = window.scrollY;
      let worst = 0;
      for (let step = 1; step <= 24; step += 1) {
        window.scrollTo({ top: from + step * 32, behavior: "instant" });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const over = words.some((word) => {
          const box = word.getBoundingClientRect();
          return (
            box.right > block.left + 2 &&
            box.left < block.right - 2 &&
            box.bottom > block.top + 4 &&
            box.top < block.bottom - 4
          );
        });
        if (over)
          worst = Math.max(worst, Number(getComputedStyle(frame).opacity));
      }
      return worst;
    });
    expect(strongest).toBeLessThan(0.3);
  });
}

test("the leaders' names never cross while their blocks rise", async ({
  page,
}) => {
  // Seventy pictures, each painted in full by a machine with no graphics card.
  test.setTimeout(120_000);
  await page.clock.install({ time: 1e12 });
  await page.clock.pauseAt(1e12 + 1000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  const names = page.locator('.front-names [data-tone="name"]');
  // The clock stands still, so the picture is asked for in very small steps.
  await expect
    .poll(async () => {
      await page.clock.runFor(2);
      return page.locator(".front-pin canvas").count();
    })
    .toBe(1);
  const crossed: string[] = [];
  for (let step = 0; step < 70; step += 1) {
    await page.clock.runFor(33);
    crossed.push(
      ...(await names.evaluateAll((all) => {
        const shown = all
          .filter((el) => Number(getComputedStyle(el).opacity) > 0.15)
          .map((el) => ({
            text: el.textContent,
            box: el.getBoundingClientRect(),
          }));
        return shown.flatMap((a, i) =>
          shown
            .slice(i + 1)
            .filter(
              (b) =>
                Math.min(a.box.right, b.box.right) -
                  Math.max(a.box.left, b.box.left) >
                  3 &&
                Math.min(a.box.bottom, b.box.bottom) -
                  Math.max(a.box.top, b.box.top) >
                  5,
            )
            .map((b) => `${a.text} / ${b.text}`),
        );
      })),
    );
  }
  expect(crossed).toEqual([]);
  // And they are all there at the end.
  await expect(names.first()).toHaveCSS("opacity", "1");
  expect(await names.count()).toBeGreaterThan(1);
});

test("a link dives into its page", async ({ page }) => {
  await open(page, 1440, 900);
  await page.getByRole("link", { name: "See the scores" }).click();
  // The dashboard writes its own view and depth behind the address.
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  await expect(page.locator(".app-shell")).toBeVisible({ timeout: 20_000 });
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "AI model scores you can check.",
  );
});

test("the keyboard reaches every scene in order", async ({ page }) => {
  await open(page, 1440, 900);
  await page.keyboard.press("Tab");
  await expect(page.locator(".front-skip")).toBeFocused();
  const source = page.getByRole("link", { name: "Open the source" });
  await source.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(source).toBeFocused();
  await expect(page.locator(".scene").nth(2)).toHaveAttribute("data-on", "");
});

test("the intro loads on a tap, plays, and hands the focus back", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/intro/")) asked.push(request.url());
  });
  await open(page, 393, 683);
  expect(asked).toEqual([]);
  const button = page.getByRole("button", { name: "Watch intro" });
  await button.click();
  const film = page.getByRole("dialog", { name: "UniBench in 34 seconds" });
  await expect(film).toBeVisible();
  await expect(film.locator("video")).toHaveAttribute(
    "src",
    "/intro/unibench-intro-tall.mp4",
  );
  await expect
    .poll(() =>
      film.locator("video").evaluate((video: HTMLVideoElement) => video.error),
    )
    .toBeNull();
  // The words are there for anyone who watches without sound.
  await expect
    .poll(() =>
      film.locator("track").evaluate((track: HTMLTrackElement) => {
        track.track.mode = "showing";
        return track.track.cues?.length ?? 0;
      }),
    )
    .toBeGreaterThan(8);
  await page.keyboard.press("Escape");
  await expect(film).toHaveCount(0);
  await expect(button).toBeFocused();
});

for (const how of ["the system", "the switch"] as const)
  test(`with motion reduced by ${how} the scenes change without moving`, async ({
    page,
  }) => {
    if (how === "the system")
      await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, 393, 683);
    if (how === "the switch")
      await page.getByRole("button", { name: "Reduce motion" }).click();
    await expect(page.locator(".front:not([data-shell])")).toHaveAttribute(
      "data-still",
      "",
    );
    const place = () =>
      page
        .locator(".front:not([data-shell])")
        .evaluate((el) =>
          Number(getComputedStyle(el).getPropertyValue("--at")),
        );
    for (let scene = 1; scene < SCENES; scene += 1) {
      await rest(page, scene);
      await expect(page.locator(".scene").nth(scene)).toHaveAttribute(
        "data-on",
        "",
      );
      // Never on the way: always at one scene or the next.
      expect(await place()).toBe(scene);
    }
    const moving = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (a) =>
              a.playState === "running" && a.effect?.getTiming().duration !== 0,
          ).length,
    );
    expect(moving).toBe(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("without WebGL the same words, scores and links stand", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      return kind.startsWith("webgl")
        ? null
        : (real as Function).call(this, kind, ...rest);
    } as typeof real;
  });
  await open(page, 1440, 900);
  await expect(page.locator(".front:not([data-shell])")).toHaveAttribute(
    "data-picture",
    "off",
  );
  const list = page.locator(".front-best li");
  await expect(list).toHaveCount(6);
  await expect(list.first()).toBeVisible();
  await expect(list.first()).toContainText(best(0)[0]);
  for (const name of ["Compare every model", "Open the source"])
    await expect(page.getByRole("link", { name })).toBeVisible();
  await expect(page.locator(".scene-doors .brand-glyph")).toBeVisible();
});
