import { expect, test, type Page } from "@playwright/test";

// Each workspace's code is its own bundle (src/lib/workspaces.ts), and a view
// opens only once its code is here. Model scores stands in for every
// workspace: its module carries its name in the dev server's URLs and in the
// build's file names.
const modelScores = /\/ModelWorkspace[^/]*\.(?:js|tsx)(?:\?.*)?$/;

const nav = (page: Page) =>
  page.getByRole("navigation", { name: "Workspace navigation", exact: true });
const shell = (page: Page) => page.locator(".app-shell");

async function openOverview(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=dashboard");
  await expect(shell(page)).toHaveAttribute("data-workspace", "dashboard");
}

const place = (page: Page) =>
  page.evaluate(() => ({ url: location.href, entries: history.length }));

/** Holds Model scores' code until `release` is called. */
async function holdModelScores(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(modelScores, async (route) => {
    await held;
    await route.continue();
  });
  return async () => {
    const delivered = page.waitForResponse(modelScores);
    release();
    await delivered;
    // A navigation still waiting would arrive as soon as the module runs;
    // give it the chance to, then check that it did not.
    await page.waitForTimeout(300);
  };
}

test("a workspace whose code cannot load leaves the page and its history as they were", async ({
  page,
}) => {
  await page.route(modelScores, (route) => route.abort());
  await openOverview(page);
  const before = await place(page);
  await nav(page)
    .getByRole("button", { name: "Model scores", exact: true })
    .click();
  await expect(page.locator(".toast")).toHaveText(
    "Model scores could not load. Check your connection, then try again or reload the page.",
  );
  await expect(shell(page)).toHaveAttribute("data-workspace", "dashboard");
  expect(await place(page)).toEqual(before);
  // Once the code can load, the same control opens the workspace.
  await page.unroute(modelScores);
  await nav(page)
    .getByRole("button", { name: "Model scores", exact: true })
    .click();
  await expect(shell(page)).toHaveAttribute("data-workspace", "models");
  expect((await place(page)).entries).toBe(before.entries + 1);
  await page.goBack();
  await expect(shell(page)).toHaveAttribute("data-workspace", "dashboard");
});

test("a navigation overtaken while its code loads is dropped", async ({
  page,
}) => {
  const release = await holdModelScores(page);
  await openOverview(page);
  const before = await place(page);
  await nav(page)
    .getByRole("button", { name: "Model scores", exact: true })
    .click();
  await nav(page).getByRole("button", { name: "Journal", exact: true }).click();
  await expect(shell(page)).toHaveAttribute("data-workspace", "journal");
  await release();
  await expect(shell(page)).toHaveAttribute("data-workspace", "journal");
  expect((await place(page)).entries).toBe(before.entries + 1);
  await page.goBack();
  await expect(shell(page)).toHaveAttribute("data-workspace", "dashboard");
  expect((await place(page)).url).toBe(before.url);
});

test("choosing the open workspace drops a navigation still loading", async ({
  page,
}) => {
  const release = await holdModelScores(page);
  await openOverview(page);
  const before = await place(page);
  await nav(page)
    .getByRole("button", { name: "Model scores", exact: true })
    .click();
  await nav(page)
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await release();
  await expect(shell(page)).toHaveAttribute("data-workspace", "dashboard");
  expect(await place(page)).toEqual(before);
});

test("a report link writes its evidence into the new entry once Model scores loads", async ({
  page,
}) => {
  const release = await holdModelScores(page);
  await openOverview(page);
  const before = await place(page);
  await page.locator(".ov-feed-item").first().click();
  // Nothing changes while the code is on its way.
  expect(await place(page)).toEqual(before);
  await release();
  await expect(shell(page)).toHaveAttribute("data-workspace", "models");
  const after = new URL((await place(page)).url);
  expect(after.searchParams.get("view")).toBe("models");
  expect(after.searchParams.get("scoreSource")).toBeTruthy();
  expect((await place(page)).entries).toBe(before.entries + 1);
  await page.goBack();
  await expect(shell(page)).toHaveAttribute("data-workspace", "dashboard");
  expect((await place(page)).url).toBe(before.url);
});
