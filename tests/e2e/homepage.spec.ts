import { expect, test, type Frame, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureObservations, isOpenRelease } from "../score-fixture";
const registryFixture = JSON.parse(
  readFileSync("data/frontier/registry.json", "utf8"),
);

async function expectHome(page: Page): Promise<Frame> {
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveCount(0);
  const frame = await element
    .elementHandle()
    .then((handle) => handle!.contentFrame());
  expect(frame).not.toBeNull();
  await expect(frame!.locator("body")).toHaveAttribute("data-ready", "true");
  await expect(frame!.locator("h1")).toContainText("Not a score.");
  await expect(frame!.locator("h1")).toContainText("A system.");
  return frame!;
}

for (const width of [375, 818]) {
  test(`static reading keeps provider controls clear of the release list at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/pulse/studio");
    const frame = await expectHome(page);
    await frame.getByRole("button", { name: "Open motion controls" }).click();
    await frame.getByRole("button", { name: "Reading view ↗" }).click();
    await expect(frame.locator("body")).toHaveClass(/read-mode/);
    const layout = await frame.locator(".hero").evaluate((hero) => {
      const rect = (selector: string) => {
        const r = hero.querySelector(selector)!.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, right: r.right };
      };
      return {
        rail: rect(".frontier-rail"),
        providers: rect(".provider-orbit"),
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(layout.providers.top).toBeGreaterThanOrEqual(layout.rail.bottom);
    expect(layout.rail.right).toBeLessThanOrEqual(layout.width);
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.width);
  });
}

test("/pulse/studio serves the recovered Pulse experience with local assets and current evidence", async ({
  page,
}) => {
  const errors: string[] = [];
  const remote: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      /^https?:$/.test(url.protocol) &&
      !["localhost", "127.0.0.1"].includes(url.hostname)
    )
      remote.push(url.href);
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pulse/studio");
  const frame = await expectHome(page);
  const data = await frame.locator("#snapshot-data").textContent();
  const registry = JSON.parse(
    (await frame.locator("#frontier-data").textContent())!,
  );
  expect(JSON.parse(data!).observations).toHaveLength(
    fixtureObservations.length,
  );
  expect(registry.models).toHaveLength(
    registryFixture.models.filter(isOpenRelease).length,
  );
  await expect(frame.locator(".side-index button")).toHaveCount(8);
  if (process.env.ATLAS_EXPECT_PRODUCTION === "1")
    await expect(page.locator('script[src*="/@vite/client"]')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(remote).toEqual([]);
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`the original Pulse home and dashboard entry fit ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1080 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/pulse/studio");
    const frame = await expectHome(page);
    const entry = frame.getByRole("link", { name: /^Open dashboard/ });
    await expect(entry).toBeVisible();
    await entry.click({ trial: true });
    const surface = await entry.evaluate((element) => {
      const r = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
      return {
        x: r.x,
        right: r.right,
        y: r.y,
        bottom: r.bottom,
        width: innerWidth,
        height: innerHeight,
        uncovered: hit === element || element.contains(hit),
        scroll: document.documentElement.scrollWidth,
      };
    });
    expect(surface.x).toBeGreaterThanOrEqual(0);
    expect(surface.right).toBeLessThanOrEqual(surface.width + 1);
    expect(surface.y).toBeGreaterThanOrEqual(0);
    expect(surface.bottom).toBeLessThanOrEqual(surface.height + 1);
    expect(surface.scroll).toBeLessThanOrEqual(surface.width + 1);
    expect(surface.uncovered).toBe(true);
    const typography = await frame.locator(".hero-title").evaluate((title) => {
      const letters = [...title.querySelectorAll(".kinetic-letter")].map(
        (element) => element.getBoundingClientRect(),
      );
      const copy = document
        .querySelector(".hero-note p")!
        .getBoundingClientRect();
      return {
        viewport: innerWidth,
        letters: letters.map((rect) => ({
          left: rect.left,
          right: rect.right,
        })),
        titleTouchesCopy: letters.some(
          (rect) =>
            rect.left < copy.right &&
            rect.right > copy.left &&
            rect.top < copy.bottom &&
            rect.bottom > copy.top,
        ),
      };
    });
    expect(
      typography.letters.every(
        (rect) => rect.left >= -1 && rect.right <= typography.viewport + 1,
      ),
      "every heading letter fits",
    ).toBe(true);
    expect(
      typography.titleTouchesCopy,
      "hero heading does not cover its explanatory text",
    ).toBe(false);
    await info.attach(`pulse-home-${width}`, {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await entry.focus();
    await expect(entry).toBeFocused();
    await entry.press("Enter");
    await expect(page.locator(".app-shell")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/dashboard");
    // A phone's bar keeps one way home: the glyph, to the front door.
    const phone = width <= 480;
    const back = page
      .getByRole("link", {
        name: phone ? "UniBench home" : "Back to Frontier Pulse",
        exact: true,
      })
      .first();
    await expect(back).toBeVisible();
    await back.click();
    if (phone)
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "AI model scores you can check.",
      );
    else await expectHome(page);
  });
}

test("home and dashboard remain separate documents with native browser history", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pulse/studio");
  const frame = await expectHome(page);
  await frame.getByRole("link", { name: /^Open dashboard/ }).click();
  await expect(page.locator(".app-shell")).toBeVisible();
  await page
    .getByRole("link", { name: "Back to Frontier Pulse", exact: true })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Watch AI get better.",
  );
  await page.goBack();
  await expect(page.locator(".app-shell")).toBeVisible();
  await page.goBack();
  await expectHome(page);
  await page.goForward();
  await expect(page.locator(".app-shell")).toBeVisible();
});

for (const view of ["frontier", "live", "models", "explore", "continuum"]) {
  test(`legacy root deep links retain the ${view} product workspace`, async ({
    page,
  }) => {
    await page.goto(`/?view=${view}`);
    await expect(page.locator(".app-shell")).toHaveAttribute(
      "data-workspace",
      view,
    );
    await expect(
      page.getByRole("navigation", {
        name: "Workspace navigation",
        exact: true,
      }),
    ).toBeVisible();
    expect(new URL(page.url()).searchParams.get("view")).toBe(view);
  });
}

for (const query of ["?view=unknown", "?campaign=release-notes"]) {
  test(`unrecognized root parameters keep the front door: ${query}`, async ({
    page,
  }) => {
    await page.goto(`/${query}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "AI model scores you can check.",
    );
  });
}

test("a place in the story saved at the old address still opens there", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#v=4&act=compare&report=kimi-k3");
  const frame = await page
    .locator('iframe[title="Frontier Pulse"]')
    .elementHandle()
    .then((handle) => handle!.contentFrame());
  await expect(frame!.locator("body")).toHaveAttribute("data-ready", "true");
  await expect(frame!.locator("body")).toHaveAttribute("data-act", "4");
});

test("the dashboard defaults to the Overview and embeds the original studio in its Continuum view", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "dashboard",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
  await page.goto("/dashboard?view=continuum");
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "continuum",
  );
  const frame = await page
    .locator('iframe[title="Frontier Pulse"]')
    .elementHandle()
    .then((handle) => handle!.contentFrame());
  await expect(frame!.locator("body")).toHaveAttribute("data-ready", "true");
  await expect(frame!.locator(".side-index button")).toHaveCount(8);
});
