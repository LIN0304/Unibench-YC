import { expect, test, type Page } from "@playwright/test";

// The picture a Journal essay opens with, and the sentences that light as
// they are read. What the figures say is held by tests/story.test.ts.
const ESSAYS = [
  "start-here",
  "how-to-read-a-benchmark-score",
  "never-average-across-benchmarks",
  "missing-is-a-value",
  "a-review-has-a-version",
  "trace-a-number-to-its-source",
  "what-an-api-price-tells-you",
  "when-a-model-leaves-the-api",
  "what-a-scenario-can-tell-you",
];
const SCREENS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 390, height: 764 },
  { name: "small phone", width: 320, height: 568 },
];

async function open(page: Page, slug: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/dashboard?view=journal&post=${slug}`);
  await expect(page.locator(".essay .story-labels li").first()).toBeAttached();
  return errors;
}
/** The list of steps over the picture, and the words that pass it. */
const steps = (page: Page) => page.locator(".essay .story-chapters ol button");
const go = (page: Page, i: number) =>
  steps(page)
    .nth(i)
    .evaluate((el: HTMLElement) => el.click());
/** What the reader sees of the picture. */
const drawn = async (page: Page) =>
  (await page.locator(".essay .story-plot").screenshot()).toString("base64");

for (const { name, ...viewport } of SCREENS)
  test(`the picture of every essay fits its room on a ${name}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const slug of ESSAYS) {
      const errors = await open(page, slug);
      const buttons = steps(page);
      const count = await buttons.count();
      expect(count, slug).toBeGreaterThan(1);
      for (let i = 0; i < count; i += 1) {
        await go(page, i);
        await expect(buttons.nth(i)).toHaveAttribute("aria-current", "step");
        const found = await page.evaluate(async (i) => {
          const box = (el: Element) => el.getBoundingClientRect();
          const card = document.querySelectorAll(".essay .story-card")[i];
          const own = document.querySelector(".essay .story-stage")!;
          // On a phone the words pass over the picture, and leave it whole.
          if (i && box(card).left >= box(own).left - 1)
            scrollBy({
              top: box(card).bottom - box(own).top + 2,
              behavior: "instant",
            });
          for (let f = 0; f < 3; f += 1)
            await new Promise((done) => requestAnimationFrame(done));
          const stage = box(own);
          const words = box(card.querySelector(".story-words")!);
          const labels = [
            ...document
              .querySelectorAll(".essay .story-frame")
              [i].querySelectorAll<HTMLElement>(".story-labels li"),
          ].map((el) => {
            // The words themselves: a button keeps room for a finger.
            const words = document.createRange();
            words.selectNodeContents(el.querySelector("button") ?? el);
            // A long name ends in "…" at the edge of its own box.
            const box = el.getBoundingClientRect();
            const all = [...words.getClientRects()]
              .filter((r) => r.width)
              .map((r) => ({
                left: Math.max(r.left, box.left),
                right: Math.min(r.right, box.right),
                top: r.top,
                bottom: r.bottom,
              }));
            return {
              text: el.textContent,
              left: Math.min(...all.map((r) => r.left)),
              right: Math.max(...all.map((r) => r.right)),
              top: Math.min(...all.map((r) => r.top)) + 2,
              bottom: Math.max(...all.map((r) => r.bottom)) - 2,
            };
          });
          const outside = labels
            .filter((r) => r.left < stage.left - 1 || r.right > stage.right + 1)
            .map((r) => r.text);
          const onWords = labels
            .filter(
              (r) =>
                r.left < words.right - 1 &&
                r.right > words.left + 1 &&
                r.top < words.bottom - 1 &&
                r.bottom > words.top + 1,
            )
            .map((r) => r.text);
          const onEachOther = labels
            .filter((a, k) =>
              labels.some(
                (b, j) =>
                  j > k &&
                  a.left < b.right - 1 &&
                  a.right > b.left + 1 &&
                  a.top < b.bottom - 1 &&
                  a.bottom > b.top + 1,
              ),
            )
            .map((r) => r.text);
          return {
            outside,
            onWords,
            onEachOther,
            on: card.hasAttribute("data-on"),
            wider: document.documentElement.scrollWidth - innerWidth,
          };
        }, i);
        expect(found, `${slug}, step ${i + 1}`).toEqual({
          outside: [],
          onWords: [],
          onEachOther: [],
          on: true,
          wider: 0,
        });
      }
      expect(errors, slug).toEqual([]);
    }
  });

test("the scroll walks through the steps and the essay follows", async ({
  page,
}) => {
  await open(page, "missing-is-a-value");
  const buttons = steps(page);
  const count = await buttons.count();
  const seen: number[] = [];
  const end = await page
    .locator(".essay")
    .evaluate((el) => el.getBoundingClientRect().bottom + scrollY);
  for (let y = 0; y < end; y += 220) {
    await page.evaluate((y) => scrollTo(0, y), y);
    await page.waitForTimeout(60);
    const now = await buttons.evaluateAll((all) =>
      all.findIndex((el) => el.getAttribute("aria-current") === "step"),
    );
    if (seen.at(-1) !== now) seen.push(now);
  }
  expect(seen).toEqual(Array.from({ length: count }, (_, i) => i));
  // Nothing is said only in the picture: the whole essay is below it.
  await expect(page.locator(".jr-prose p").first()).toBeAttached();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});

test("a step's button goes there, and back, by keyboard", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "never-average-across-benchmarks");
  const buttons = steps(page);
  const press = async (i: number) => {
    await page.locator(".essay .story-chapter").focus();
    await page.keyboard.press("Enter");
    await buttons.nth(i).focus();
    await page.keyboard.press("Enter");
    await expect(buttons.nth(i)).toHaveAttribute("aria-current", "step");
  };
  await press(0);
  const first = await drawn(page);
  await press(2);
  await expect.poll(() => drawn(page)).not.toBe(first);
  await press(0);
  await expect.poll(() => drawn(page)).toBe(first);
});

test("a named result opens the report it was printed in", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "never-average-across-benchmarks");
  const last = (await steps(page).count()) - 1;
  await go(page, last);
  await expect(steps(page).nth(last)).toHaveAttribute("aria-current", "step");
  await page
    .locator(".essay .story-frame[data-on] .story-labels button")
    .first()
    .click();
  await expect(page.locator(".app-shell")).not.toHaveAttribute(
    "data-workspace",
    "journal",
  );
});

test("a key sentence lights as it is read, and is simply lit with less motion", async ({
  page,
}) => {
  await open(page, "how-to-read-a-benchmark-score");
  const quote = page.locator(".jr-pull").first();
  const ink = () =>
    quote
      .locator("span")
      .first()
      .evaluate((el) => {
        const { backgroundPositionX, backgroundPosition, animationName } =
          getComputedStyle(el);
        return `${animationName} ${backgroundPositionX || backgroundPosition}`;
      });
  const at = (share: number) =>
    quote.evaluate(
      (el, share) =>
        scrollBy(0, el.getBoundingClientRect().top - innerHeight * share),
      share,
    );
  await at(0.8);
  const before = await ink();
  await at(0.25);
  await expect.poll(ink).not.toBe(before);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      quote
        .locator("span")
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
    )
    .toBe("none");
});
