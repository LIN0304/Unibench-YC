import { expect, test, type Page } from "@playwright/test";
import data from "../../src/front/data.json" with { type: "json" };

// The front door: what the site does in one look, then a flight that the
// scroll steers. Its figures are checked in tests/front.test.ts.
const [coding] = data.boards;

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
  expect(html).toContain("1,664 published test results");
  await page.close();
});

for (const [width, height] of [
  [320, 568],
  [375, 553],
  [393, 683],
  [440, 764],
  [820, 1180],
  [1024, 640],
  [1440, 900],
  [1920, 1080],
]) {
  test(`one look says what it is and what to do at ${width}x${height}`, async ({
    page,
  }) => {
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
      first.locator(".front-board li").first(),
    ]) {
      const box = (await part.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    // Nothing covers another control, and nothing scrolls sideways.
    for (let scene = 0; scene < 4; scene += 1) {
      await rest(page, scene);
      await expect(page.locator(".scene").nth(scene)).toHaveAttribute(
        "data-on",
        "",
      );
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
          if (box.height < 24)
            bad.push(`${el.textContent} is ${box.height} high`);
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

test("a skill shows its own test, and the source goes to its own report", async ({
  page,
}) => {
  await open(page, 1440, 900);
  const board = page.locator(".front-board");
  await expect(board.locator(".front-test strong")).toHaveText(coding.test);
  await expect(board.locator("li").first()).toContainText(coding.rows[0].value);
  await expect(board.locator(".front-source")).toHaveAttribute(
    "href",
    coding.url,
  );
  const next = data.boards[1];
  await page.getByRole("button", { name: next.skill }).click();
  await expect(board.locator(".front-test strong")).toHaveText(next.test);
  for (const [i, row] of next.rows.entries())
    await expect(board.locator("li").nth(i)).toContainText(row.value);
  await expect(board.locator(".front-source")).toHaveAttribute(
    "href",
    next.url,
  );
  // A score opens on its own row of the full table.
  await expect(board.locator("li a").first()).toHaveAttribute(
    "href",
    `/dashboard?view=models&scoreSource=${next.reportId}&scoreMetric=${next.testId}&model=${next.rows[0].modelId}`,
  );
});

test("the scroll flies through the results and comes to rest", async ({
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
  await expect(page.locator(".trace-tile")).toHaveText(coding.rows[0].value);
  await expect(page.locator(".trace-facts")).toContainText(coding.report);
  await rest(page, 3);
  await expect.poll(at).toBeCloseTo(3, 1);
  await rest(page, 0);
  await expect.poll(at).toBeLessThan(0.05);
});

test("a link dives into its page", async ({ page }) => {
  await open(page, 1440, 900);
  await page.getByRole("link", { name: "See the scores" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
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
  await page.locator(".trace-go a").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(page.locator(".trace-go a")).toBeFocused();
  await expect(page.locator(".scene").nth(1)).toHaveAttribute("data-on", "");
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
  const film = page.getByRole("dialog", { name: "UniBench in 36 seconds" });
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
  test(`with motion reduced by ${how} everything stands still and complete`, async ({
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
    await expect(page.locator(".front-wall")).toBeVisible();
    for (const scene of await page.locator(".scene").all())
      await expect(scene).toHaveAttribute("data-on", "");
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
  await expect(page.locator(".front-board li").first()).toContainText(
    coding.rows[0].value,
  );
  await expect(page.locator(".front-wall")).toHaveCount(1);
});
