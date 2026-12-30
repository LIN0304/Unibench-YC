import { expect, test, type Locator, type Page } from "@playwright/test";
import { menuButton } from "./helpers/rail";

const destinations = [
  ["Overview", "dashboard"],
  ["Pulse studio", "continuum"],
  ["Leaderboard", "board"],
  ["Frontier lab", "frontier"],
  ["Model releases", "launches"],
  ["Every release", "since"],
  ["Observatory", "observatory"],
  ["Model space", "space"],
  ["Model scores", "models"],
  ["Benchmark intelligence", "reviews"],
  ["Benchmark catalog", "explore"],
  ["Comparison lab", "compare"],
  ["Ontology", "ontology"],
  ["Report coverage", "releases"],
  ["Fetch & pricing", "live"],
  ["Agent monitor", "monitor"],
  ["Score router", "router"],
  ["Sources", "sources"],
  ["Evidence", "evidence"],
  ["Journal", "journal"],
] as const;

// These are one picture with their own title, not a page under the shared one.
const ONE_PICTURE = ["space", "since", "board", "router", "evidence"];

async function clickVisible(control: Locator, page: Page) {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  await control.click({ trial: true });
  const box = await control.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(32);
  expect(box!.height).toBeGreaterThanOrEqual(36);
  await expect(page.locator("body")).not.toHaveCSS("pointer-events", "none");
  await control.click();
}

test("folders stay open until each is pressed again, on every page and after a reload", async ({ page }) => {
  await page.goto("/dashboard?view=models");
  const nav = page.getByRole("navigation", { name: "Workspace navigation", exact: true });
  const folder = (name: string) => nav.getByRole("button", { name, exact: true });
  const open = nav.locator(".rail-group[data-open]");
  await expect(open).toContainText(["Discover"]);
  await folder("Research").click();
  await folder("Operations").click();
  await expect(open).toContainText(["Discover", "Research", "Operations"]);
  // Another page, and the same page again: nothing closes by itself.
  await folder("Evidence").click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", "evidence");
  await expect(open).toContainText(["Discover", "Research", "Operations"]);
  await page.reload();
  await expect(folder("Evidence")).toHaveAttribute("aria-current", "page");
  await expect(open).toContainText(["Discover", "Research", "Operations"]);
  // Pressed once more, a folder closes alone, and its pages go with it.
  await folder("Research").click();
  await expect(open).toContainText(["Discover", "Operations"]);
  await expect(folder("Ontology")).toHaveCount(0);
  await expect(folder("Overview")).toBeVisible();
});

for (const [label, view] of destinations) {
  test(`labelled desktop navigation opens ${label}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/dashboard?view=models");
    const nav = page.getByRole("navigation", { name: "Workspace navigation", exact: true });
    await expect(nav).toBeVisible();
    await clickVisible(await menuButton(nav, view === "compare" ? "Comparison workspace" : label), page);
    await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", view);
    await expect(nav.getByRole("button", { name: view === "compare" ? "Comparison workspace" : label, exact: true })).toHaveAttribute("aria-current", "page");
    if (ONE_PICTURE.includes(view)) await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    else if (view !== "continuum") await expect(page.locator(".page-title")).toBeInViewport();
    else {
      await expect(page.locator(".page-header")).toBeHidden();
      const bounds = await page.locator(".continuum-frame").boundingBox();
      expect(bounds!.y).toBe(62);
      expect(Math.round(bounds!.y + bounds!.height)).toBe(page.viewportSize()!.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test(`mobile workspace drawer opens ${label}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/dashboard?view=models");
    await clickVisible(page.getByRole("button", { name: "Toggle navigation", exact: true }), page);
    const dialog = page.getByRole("dialog", { name: "Workspace menu" });
    await expect(dialog).toBeVisible();
    await clickVisible(await menuButton(dialog.getByRole("navigation", { name: "Mobile workspaces" }), label), page);
    await expect(dialog).toBeHidden();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", view);
    await expect(page.getByRole("button", { name: "Toggle navigation", exact: true })).toHaveAttribute("aria-expanded", "false");
    if (ONE_PICTURE.includes(view)) await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    else if (view !== "continuum") await expect(page.locator(".page-title")).toBeInViewport();
    else {
      await expect(page.locator(".page-header")).toBeHidden();
      const bounds = await page.locator(".continuum-frame").boundingBox();
      expect(bounds!.y).toBe(62);
      expect(Math.round(bounds!.y + bounds!.height)).toBe(page.viewportSize()!.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("mobile menu traps focus, dismisses with Escape and restores the trigger", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/dashboard?view=models");
  const trigger = page.getByRole("button", { name: "Toggle navigation", exact: true });
  await clickVisible(trigger, page);
  const close = page.getByRole("button", { name: "Close navigation", exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("dialog", { name: "Workspace menu" })).toContainText("Our methodology");
  expect(await page.locator(".sidebar").evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Workspace menu" })).toBeHidden();
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
});

test("switching workspace returns to the start and preserves within-view controls", async ({ page }) => {
  await page.goto("/dashboard?view=models&model=gpt-6-astra");
  await page.locator(".workspace-footer").scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
  const nav = page.getByRole("navigation", { name: "Workspace navigation", exact: true });
  await clickVisible(await menuButton(nav, "Evidence"), page);
  await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", "evidence");
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await clickVisible(await menuButton(nav, "Model scores"), page);
  await expect(page).toHaveURL(/model=gpt-6-astra/);
  await expect(page.locator(".page-title")).toBeInViewport();
});

// The site is dark only (docs/COSMIC.md): the theme switch is gone, so the
// light half of this test went with it and the dark shell's mobile actions
// are checked alone.
test("the dark shell stays usable and its mobile actions remain reachable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/dashboard?view=reviews");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("link", { name: "Review source checks" })).toBeInViewport();
  await clickVisible(page.getByRole("button", { name: "Toggle navigation", exact: true }), page);
  await expect(page.getByRole("dialog", { name: "Workspace menu" })).toBeVisible();
  await clickVisible(page.getByRole("button", { name: "Close navigation", exact: true }), page);
  await expect(page.getByRole("dialog", { name: "Workspace menu" })).toBeHidden();
});

for (const width of [1440, 375]) {
  test(`comparison tray stays within the workspace at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => localStorage.setItem("unibench-comparison", JSON.stringify(["B0125", "B0003"])));
    await page.goto("/dashboard?view=explore");
    const tray = page.locator(".compare-tray");
    await expect(tray).toBeVisible();
    const box = await tray.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(box!.y + box!.height).toBeLessThanOrEqual(900);
    if (width > 1100) {
      const navBox = await page.locator(".sidebar").boundingBox();
      expect(box!.x).toBeGreaterThan(navBox!.x + navBox!.width);
    }
    await clickVisible(tray.getByRole("button", { name: "Compare selected", exact: true }), page);
    await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", "compare");
    await expect(tray).toBeHidden();
    // The lab adds tests in place; the catalog is still one step away.
    await clickVisible(page.locator(".cx").getByRole("button", { name: "Add a test", exact: true }).first(), page);
    await expect(page.locator("dialog.cx-picker")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.cx-picker")).toBeHidden();
    await page.goBack();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", "explore");
    await expect(tray).toBeVisible();
    await tray.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(tray).toBeHidden();
  });
}


for (const from of ["models", "explore"]) {
  test(`global search reaches an exact catalog record from ${from}`, async ({ page }) => {
    await page.goto(`/dashboard?view=${from}`);
    await page.locator(".workspace-footer").scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: "Search everything", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const input = palette.getByRole("combobox");
    await expect(input).toBeFocused();
    await input.fill("B0125");
    await expect(palette.getByRole("option").first()).toContainText("Terminal-Bench 4.0");
    await page.keyboard.press("Enter");
    await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", "explore");
    await expect(page.getByRole("textbox", { name: "Search benchmark catalog", exact: true })).toHaveValue("B0125");
    await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(1);
  });
}
