import { expect, test, type Locator, type Page } from "@playwright/test";

// playwright.config.ts gives the dev server a test-mode Payment Link unless
// VITE_SUPPORT_URL is already set; the test reads the same value.
const LINK = process.env.VITE_SUPPORT_URL!;
const NAME = "Buy us a coffee (Stripe, opens in a new tab)";

/** Requests that leave this machine (the page loads nothing from Stripe). */
function remoteRequests(page: Page) {
  const remote: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      /^https?:$/.test(url.protocol) &&
      !["127.0.0.1", "localhost"].includes(url.hostname)
    )
      remote.push(url.href);
  });
  return remote;
}

/** A plain link to the Payment Link, in a new tab that cannot reach back. */
async function expectSupportLink(link: Locator) {
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", LINK);
  await expect(link).toHaveAttribute("target", "_blank");
  const rel = (await link.getAttribute("rel"))!.split(/\s+/);
  expect(rel).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
}

test("the rail and the Help guide offer to buy us a coffee through Stripe, and load nothing from it", async ({
  page,
}) => {
  expect(LINK).toMatch(/^https:\/\/buy\.stripe\.com\/./);
  const remote = remoteRequests(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const rail = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  const railLink = rail.getByRole("link", { name: NAME, exact: true });
  await expectSupportLink(railLink);
  // A full rail target, like its neighbours.
  const box = (await railLink.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(24);
  expect(box.height).toBeGreaterThanOrEqual(24);

  // The Help guide says it once, in a sentence.
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Help & shortcuts" });
  await expect(help).toBeVisible();
  await expect(help).toContainText(
    "UniBench is free to use. If it saves you time, you can buy us a coffee",
  );
  await expectSupportLink(
    help.getByRole("link", {
      name: "buy us a coffee (Stripe, opens in a new tab)",
      exact: true,
    }),
  );
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();

  expect(remote).toEqual([]);
});

test("on a phone the workspace menu offers it too", async ({ page }) => {
  const remote = remoteRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard?view=dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  const menu = page.getByRole("dialog", { name: "Workspace menu" });
  await expect(menu).toBeVisible();
  const link = menu
    .getByRole("navigation", { name: "Mobile workspaces" })
    .getByRole("link", { name: NAME, exact: true });
  await link.scrollIntoViewIfNeeded();
  await expectSupportLink(link);
  const box = (await link.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(24);
  expect(remote).toEqual([]);
});
