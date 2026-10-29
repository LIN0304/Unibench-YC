import { expect, test, type Page } from "@playwright/test";

// A lazy view's sheet loads after the global layers, so it wins any tie it
// used to lose (SPEC §3.1, risks). Visiting a lazy view, or preloading all
// of them by Tabbing through the rail, must change nothing on the pages the
// reader comes back to: the shell chrome, Overview's main and the Benchmark
// catalog's main keep every computed style they had before (A-LAZY-13).
// Nothing else may move between the two reads: the Motion switch is on, the
// API is mocked, the clock is fixed, the pointer rests in one place and no
// element keeps focus.

const rail = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Workspace navigation", exact: true })
    .getByRole("button", { name, exact: true });

/** The properties compared: type, colour, box, layout and transforms. */
const PREFIXES = [
  "font-",
  "background-",
  "border-",
  "padding-",
  "margin-",
  "grid-",
];
const NAMES = [
  "color",
  "display",
  "gap",
  "row-gap",
  "column-gap",
  "width",
  "height",
  "position",
  "opacity",
  "transform",
  "text-transform",
  "letter-spacing",
  "line-height",
];
/** The shell chrome around every page. */
const CHROME = ".skip-link, .icon-rail, .topbar, .sidebar, .compare-tray";

/**
 * Every element under `scope` (the roots included) with its compared
 * properties, keyed by a stable path: tag, id or test id, and its place
 * among the shown siblings of its tag. Hidden subtrees (App's kept views
 * among them), aria-hidden decoration and the ticker are left out.
 */
const dump = (page: Page, scope: string) =>
  page.evaluate(
    ([scope, prefixes, names]) => {
      const all = getComputedStyle(document.body);
      const compared: string[] = [];
      for (let i = 0; i < all.length; i++)
        if (
          names.includes(all[i]) ||
          prefixes.some((prefix) => all[i].startsWith(prefix))
        )
          compared.push(all[i]);
      const skipped = (el: Element) =>
        el.closest("[hidden], [aria-hidden='true'], .cs-ticker") !== null;
      const key = (el: Element) => {
        const parts: string[] = [];
        for (let a: Element | null = el; a; a = a.parentElement) {
          const tag = a.tagName;
          const nth = [...(a.parentElement?.children ?? [])]
            .filter((sibling) => sibling.tagName === tag && !skipped(sibling))
            .indexOf(a);
          // React's useId values change from mount to mount: left out.
          const id =
            a.id && !/^(_r_|«r|:r)/.test(a.id)
              ? `#${a.id}`
              : a.getAttribute("data-testid")
                ? `[${a.getAttribute("data-testid")}]`
                : "";
          parts.unshift(`${tag.toLowerCase()}${id}:${nth}`);
          if (a === document.body) break;
        }
        return parts.join(">");
      };
      const out: Record<string, string> = {};
      for (const root of document.querySelectorAll(scope))
        for (const el of [root, ...root.querySelectorAll("*")]) {
          if (skipped(el)) continue;
          const style = getComputedStyle(el);
          out[key(el)] = compared
            .map((name) => `${name}: ${style.getPropertyValue(name)}`)
            .join("; ");
        }
      return out;
    },
    [scope, PREFIXES, NAMES] as const,
  );

/** Every property that differs between two dumps, as "path · property · before → after". */
function differences(
  before: Record<string, string>,
  after: Record<string, string>,
) {
  const found: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!(key in after)) found.push(`${key} · gone`);
    else if (!(key in before)) found.push(`${key} · new`);
    else if (before[key] !== after[key]) {
      const a = before[key].split("; ");
      const b = after[key].split("; ");
      for (let i = 0; i < Math.max(a.length, b.length); i++)
        if (a[i] !== b[i]) found.push(`${key} · ${a[i]} → ${b[i]}`);
    }
  }
  return found;
}

/** The views that load on first visit. */
const LAZY = ["live", "reviews", "frontier", "monitor", "lineage", "launches"];
/** Which of them have loaded. */
const lazyLoaded = (page: Page) =>
  page.evaluate(
    (views) =>
      views.filter((view) =>
        (
          window as unknown as {
            __unibenchLazy?: { loaded: (view: string) => boolean };
          }
        ).__unibenchLazy?.loaded(view),
      ),
    LAZY,
  );

/** Opens `view` from the rail and waits until it is settled. */
async function visit(page: Page, label: string, view: string) {
  await rail(page, label).click();
  await settle(page, view);
}

/** Waits until the place is ready and still: content, fonts, no animation. */
async function settle(page: Page, view: string) {
  await page
    .locator(`main[data-view-ready="${view}"]`)
    .waitFor({ state: "attached" });
  if (view === "explore")
    await page
      .locator('[data-testid="galaxy-scene"][data-count="527"]')
      .waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  // The same pointer and focus for every read.
  await page.mouse.move(1430, 990);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().length))
    .toBe(0);
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-10-28T09:00:00Z") });
  await page.route("**/api/**", (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() =>
    localStorage.setItem("unibench-motion", "reduced"),
  );
});

/** The two pages read, each with the chrome around it. */
const PAGES = [
  ["dashboard", "Overview"],
  ["explore", "Benchmark catalog"],
] as const;

for (const [view, label] of [
  ["live", "Fetch & pricing"],
  ["reviews", "Benchmark intelligence"],
  ["frontier", "Frontier lab"],
  ["monitor", "Agent monitor"],
] as const)
  for (const [place, name] of PAGES)
    test(`visiting ${label} leaves ${name} and the chrome as they were`, async ({
      page,
    }) => {
      await page.goto(`/dashboard?view=${place}`);
      await settle(page, place);
      const before = await dump(page, `${CHROME}, main`);
      // No lazy view had loaded before this read.
      expect(await lazyLoaded(page)).toEqual([]);
      expect(Object.keys(before).length).toBeGreaterThan(500);
      await visit(page, label, view);
      await visit(page, name, place);
      expect(differences(before, await dump(page, `${CHROME}, main`))).toEqual(
        [],
      );
    });

for (const [place, name] of PAGES)
  test(`Tabbing through the rail, which loads every lazy view, leaves ${name} as it was`, async ({
    page,
  }) => {
    await page.goto(`/dashboard?view=${place}`);
    await settle(page, place);
    const before = await dump(page, `${CHROME}, main`);
    expect(await lazyLoaded(page)).toEqual([]);
    // Focus is intent: each lazy view's button starts its chunk and sheets.
    await rail(page, "Overview").focus();
    for (let i = 0; i < 20; i++) await page.keyboard.press("Tab");
    await expect.poll(() => lazyLoaded(page)).toEqual(LAZY);
    await settle(page, place);
    expect(differences(before, await dump(page, `${CHROME}, main`))).toEqual(
      [],
    );
  });
