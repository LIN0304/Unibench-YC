import { expect, test, type Page } from "@playwright/test";
import { contrastOf, targets, textFloor } from "./helpers/audit";
import { PHONE, away, quiet } from "./helpers/local";
import { SCREENS, watch } from "./helpers/tale";

// How the Agent monitor with everything on it looks and moves: it fits every
// screen, stands still where it should, and no part pushes another about.
test.use({ storageState: { cookies: [], origins: [] } });
const open = async (page: Page, size: { width: number; height: number }) => {
  await away(page);
  await page.setViewportSize(size);
  await page.goto("/dashboard?view=monitor&depth=full");
  await expect(page.locator(".mission-stage canvas").first()).toBeVisible();
};
const stand = async (page: Page, share: number) => {
  const stop = page
    .locator(".mission-clock")
    .getByLabel("Stop", { exact: true });
  if (await stop.isVisible()) await stop.click();
  await page
    .getByRole("slider", { name: "How far the job has come" })
    .fill(String(share * 1000));
  await expect(
    page.locator(".mission-clock").getByLabel("Play", { exact: true }),
  ).toBeVisible();
};
/** How much of a picture is painted, and how bright its brightest part is. */
const painted = (page: Page, picture: string) =>
  page
    .locator(`${picture} .mission-stage canvas`)
    .last()
    .evaluate((canvas: HTMLCanvasElement) => {
      const small = document.createElement("canvas");
      [small.width, small.height] = [160, 160];
      const g = small.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(canvas, 0, 0, 160, 160);
      const { data } = g.getImageData(0, 0, 160, 160);
      let [lit, best] = [0, 0];
      for (let i = 0; i < data.length; i += 4) {
        const light =
          (Math.max(data[i], data[i + 1], data[i + 2]) * data[i + 3]) / 255;
        if (light > 40) lit += 1;
        best = Math.max(best, light);
      }
      return { lit: lit / 25600, best };
    });

for (const { name, ...size } of SCREENS)
  test(`the names beside the cost can all be read on a ${name}`, async ({
    page,
  }) => {
    await open(page, size);
    await page.locator(".mission-cost").scrollIntoViewIfNeeded();
    const good = page.getByRole("group", { name: /^Good enough/ });
    for (const job of ["Write a report", "Build a page", "Fix a bug"])
      for (const within of ["5", "20"]) {
        await page.getByRole("button", { name: job }).click();
        await good.getByRole("button", { name: within, exact: true }).click();
        await expect
          .poll(() =>
            page.evaluate(() => {
              const bad: string[] = [];
              for (const list of document.querySelectorAll(
                ".cost-picture ul",
              )) {
                let last = -Infinity;
                for (const li of list.children) {
                  const { top, bottom } = li.getBoundingClientRect();
                  const name = li.querySelector("b")!;
                  if (top < last - 1) bad.push(`over: ${li.textContent}`);
                  if (name.scrollWidth > name.clientWidth + 1)
                    bad.push(`cut: ${li.textContent}`);
                  last = bottom;
                }
              }
              return bad;
            }),
          )
          .toEqual([]);
      }
  });

for (const { name, ...size } of SCREENS)
  test(`everything fits on a ${name}`, async ({ page }) => {
    const errors = watch(page);
    await open(page, size);
    for (const share of [0, 0.22, 0.6, 1]) {
      await stand(page, share);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `at ${share}`,
      ).toBeLessThanOrEqual(0);
    }
    // Nothing to press is cut off at the side either.
    expect(
      await page
        .locator(".agent-monitor :is(button, select, input)")
        .evaluateAll((all) =>
          all
            .filter((el) => (el as HTMLElement).offsetParent)
            .filter((el) => {
              const { left, right } = el.getBoundingClientRect();
              return left < 0 || right > document.documentElement.clientWidth;
            })
            .map((el) => el.getAttribute("aria-label") ?? el.textContent),
        ),
    ).toEqual([]);
    expect(await textFloor(page, ".agent-monitor")).toEqual([]);
    // The steps are thin to look at, and high enough for a thumb.
    const small = await targets(page, ".agent-monitor", {
      ...{ min: 40, exempt: "code" },
    });
    expect(
      small.filter(
        ({ name: said, height }) =>
          !(
            /^Step \d|, (queued|running|waiting|done)/.test(said) &&
            height >= 40
          ),
      ),
    ).toEqual([]);
    for (const picture of [".mission-map", ".mission-team"]) {
      await page.locator(picture).scrollIntoViewIfNeeded();
      await expect
        .poll(async () => (await painted(page, picture)).best)
        .toBeGreaterThan(200);
      expect((await painted(page, picture)).lit).toBeGreaterThan(0.001);
    }
    expect(quiet(errors)).toEqual([]);
  });

test("nothing on the page is pushed about while the job runs", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await open(page, PHONE);
  const places = () =>
    page.evaluate(() =>
      [
        ...[".mission-steps", ".mission-map", ".mission-team"],
        ...[".mission-room", ".mission-time", ".mission-end"],
      ].map((part) => {
        const box = document.querySelector(part)!.getBoundingClientRect();
        return [box.top + scrollY, box.height].map(Math.round);
      }),
    );
  // Its parts rise into place as the page arrives: measured after that.
  for (const part of [".mission-command", ".mission-flight"])
    await expect(page.locator(part)).toHaveAttribute("data-grown", "");
  await stand(page, 0);
  const first = await places();
  for (const share of [0.1, 0.22, 0.45, 0.7, 0.88, 1]) {
    await stand(page, share);
    await page.waitForTimeout(500);
    expect(await places(), `at ${share}`).toEqual(first);
  }
});

test("its steps keep their places while they are pressed in a run", async ({
  page,
}) => {
  const errors = watch(page);
  await open(page, { width: 1440, height: 1000 });
  const steps = page.locator(".mission-steps button");
  const high = () =>
    page.locator(".mission-map").evaluate((el: HTMLElement) => el.offsetHeight);
  const before = await high();
  for (let i = 0; i < 8; i += 1) {
    await steps.nth(i).click();
    await page.waitForTimeout(150);
    expect(await high()).toBe(before);
  }
  expect(quiet(errors)).toEqual([]);
});

test("it stands still when it is stopped, and when nobody looks", async ({
  page,
}) => {
  await open(page, { width: 1440, height: 900 });
  const slider = page.getByRole("slider", { name: "How far the job has come" });
  const start = Number(await slider.inputValue());
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(start);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const at = await slider.inputValue();
  await page.waitForTimeout(600);
  expect(await slider.inputValue()).toBe(at);
  // Whoever is at it is still named, but nothing beats any more.
  expect(
    await page.evaluate(() =>
      document
        .querySelector(".agent-monitor")!
        .getAnimations({ subtree: true })
        .filter(
          (one) =>
            one.playState === "running" &&
            one.effect?.getComputedTiming().iterations === Infinity,
        )
        .map((one) => (one as CSSAnimation).animationName),
    ),
  ).toEqual([]);
});

test("without motion the job stands done, and every moment can be read", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, PHONE);
  await expect(page.locator(".mission-headline")).toHaveText(/^Done: /);
  await expect
    .poll(async () => (await painted(page, ".mission-map")).best)
    .toBeGreaterThan(200);
  await stand(page, 0.45);
  await expect(page.locator(".mission-headline")).toHaveText(
    "Lead: write the page.",
  );
  expect(
    await page.evaluate(
      () =>
        document
          .querySelector(".agent-monitor")!
          .getAnimations({ subtree: true })
          .filter(({ playState }) => playState === "running").length,
    ),
  ).toBe(0);
});

test("its words can be read on their ground", async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  await stand(page, 0.22);
  await page.waitForTimeout(600);
  for (const part of [
    ".mission-headline",
    ".mission-clock p",
    ".step-card header p",
    ".step-card section p",
    ".step-log span",
    ".room-word",
    ".mission-lanes li > span",
    ".mission-lanes > p",
  ]) {
    const { min, items } = await contrastOf(page, part);
    expect(items.length, part).toBeGreaterThan(0);
    expect(min, part).toBeGreaterThanOrEqual(4.5);
  }
});

test("the newest words of the room are always in sight", async ({ page }) => {
  for (const size of [PHONE, { width: 1440, height: 900 }]) {
    await open(page, size);
    for (const share of [0.3, 0.6, 1]) {
      await stand(page, share);
      await page.waitForTimeout(600);
      const cut = await page.evaluate(() => {
        const box = document
          .querySelector(".mission-room-box")!
          .getBoundingClientRect();
        return [...document.querySelectorAll(".mission-room-box li")]
          .slice(-3)
          .filter((one) => {
            const { top, bottom, left, right } = one.getBoundingClientRect();
            return (
              top < box.top ||
              bottom > box.bottom ||
              left < box.left ||
              right > box.right
            );
          }).length;
      });
      expect(cut, `at ${share}`).toBe(0);
    }
  }
});
