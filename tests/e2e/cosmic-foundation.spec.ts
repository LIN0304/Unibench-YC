import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// The cosmic foundation (docs/COSMIC.md; SPEC §8 U0): the dark-only ground,
// square corners, the mono faces, the cursor colour of the focus ring, the
// two new views and their places in the rail, and stillness under both
// reduced-motion paths.

const VIEWS = [
  "dashboard",
  "continuum",
  "frontier",
  "launches",
  "observatory",
  "space",
  "models",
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
  "model&model=gpt-5-6-sol",
] as const;

const open = async (page: Page, view: string) => {
  await page.goto(`/dashboard?view=${view}`);
  await expect(page.locator(".app-shell")).toBeVisible();
};

test("the stored light theme is ignored and left alone; there is no theme switch", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("unibench-theme-v2", "light");
      sessionStorage.setItem("seeded", "1");
    }
  });
  await page.goto("/dashboard");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // Frontier Pulse still honours the key until its own restyle (D-15).
  expect(
    await page.evaluate(() => localStorage.getItem("unibench-theme-v2")),
  ).toBe("light");
  for (const name of [/switch to (light|dark) theme/i, /theme/i])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(5, 4, 3)",
  );
});

test("no light-theme rule is left in the dashboard's theme sheet or shell", async () => {
  for (const file of ["src/design-v2.css", "src/App.tsx"])
    expect(readFileSync(file, "utf8"), file).not.toContain(
      'data-theme="light"',
    );
  const main = readFileSync("src/main.tsx", "utf8");
  expect(main).not.toContain("@fontsource/ibm-plex-mono/500");
  expect(main).toContain("@fontsource/ibm-plex-mono/400.css");
  expect(main).toContain("@fontsource/ibm-plex-mono/700.css");
});

for (const view of VIEWS)
  test(`${view.split("&")[0]}: near-black ground, cut corners, one typeface`, async ({
    page,
  }) => {
    await open(page, view);
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(5, 4, 3)",
    );
    // Inter carries everything: the title, the buttons and the words.
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            document.fonts.check('600 16px "Inter Variable"'),
          ),
        { timeout: 8000 },
      )
      .toBe(true);
    const faces = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((els) => [
          ...new Set(
            els.map((el) => getComputedStyle(el).fontFamily.split(",")[0]),
          ),
        ]);
    // A page that loads by itself may still be on its way.
    await expect(page.locator("h1").first()).toBeAttached();
    // Two voices: the serif says what is large, the sans the rest.
    expect(await faces("body, .button")).toEqual(['"Inter Variable"']);
    expect(await faces("h1")).toEqual(['"Newsreader Display"']);
    // A button is a capsule, and a panel or a field has round corners; none
    // is square, and none is a hexagon.
    const square = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.panel, .button, input:not([type="radio"], [type="range"], [type="hidden"]), select, textarea',
        ),
      ]
        .filter((el) => el.getClientRects().length > 0)
        .filter((el) => {
          const cs = getComputedStyle(el);
          const round = parseFloat(cs.borderTopLeftRadius);
          const button = el.matches(".button");
          return (
            cs.clipPath !== "none" ||
            round < (button ? el.getBoundingClientRect().height / 2 - 1 : 4)
          );
        })
        .map(
          (el) =>
            `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join(".")}`,
        ),
    );
    expect(square).toEqual([]);
  });

test("Benchmark graph and Model releases are registered: titles, crumbs and their places in the rail", async ({
  page,
}) => {
  for (const [view, title, group] of [
    ["lineage", "Benchmark graph", "Research"],
    ["launches", "Model releases", "Discover"],
  ] as const) {
    await open(page, view);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.locator(".brand-subtitle .brand-crumb")).toHaveText(
      group,
    );
    await expect(page.locator(".brand-crumb-current")).toHaveText(title);
    await expect(page).toHaveTitle(`${title} — UniBench`);
    // The Benchmark graph's stub says what is missing, in words, with one way
    // onward. (Model releases: live-models.spec.ts.)
    if (view === "lineage")
      await expect(
        page.getByRole("heading", { level: 2, name: "Arriving in this build" }),
      ).toBeVisible();
  }
  const rail = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  /** What a topic holds: a folder that is opened where it is closed. */
  const inTopic = async (label: string) => {
    const folder = rail.getByRole("button", { name: label, exact: true });
    if ((await folder.getAttribute("aria-expanded")) !== "true")
      await folder.click();
    await expect(folder).toHaveAttribute("aria-expanded", "true");
    return rail
      .locator(".rail-group[data-open]")
      .filter({ has: page.getByRole("button", { name: label, exact: true }) })
      .locator("button.rail-button .rail-label")
      .allTextContents();
  };
  expect(await inTopic("Discover")).toEqual([
    "Overview",
    "Pulse studio",
    "Leaderboard",
    "Frontier lab",
    "Model releases",
    "Every release",
    "Observatory",
    "Model space",
    "Model scores",
  ]);
  expect(await inTopic("Research")).toEqual([
    "Benchmark intelligence",
    "Benchmark catalog",
    "Benchmark graph",
    "Comparison lab",
    "Ontology",
    "Report coverage",
  ]);
  // The rail opens them.
  await rail.getByRole("button", { name: "Benchmark graph" }).click();
  await expect(page).toHaveURL(/view=lineage/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Benchmark graph",
  );
});

test("the new views' header actions: export events and their destinations", async ({
  page,
}) => {
  await open(page, "lineage");
  const heard = page.evaluate(
    () =>
      new Promise<string>((resolve) =>
        window.addEventListener(
          "unibench:export",
          (e) => resolve(String((e as CustomEvent).detail)),
          { once: true },
        ),
      ),
  );
  await page.getByRole("button", { name: "Export families (CSV)" }).click();
  expect(await heard).toBe("lineage");
  // Nothing to export yet, and the page says so rather than staying silent.
  await expect(
    page.getByRole("status").filter({ hasText: /export/ }),
  ).toHaveText(/Nothing to export yet/);
  await page.getByRole("button", { name: "Benchmark catalog" }).first().click();
  await expect(page).toHaveURL(/view=explore/);

  await open(page, "launches");
  const ledger = page.evaluate(
    () =>
      new Promise<string>((resolve) =>
        window.addEventListener(
          "unibench:export",
          (e) => resolve(String((e as CustomEvent).detail)),
          { once: true },
        ),
      ),
  );
  await page.getByRole("button", { name: "Export models (CSV)" }).click();
  expect(await ledger).toBe("launches");
  // Fetch & pricing opens. Its third tab, API availability, arrives with
  // U13, which pins liveTab=availability; until then the view keeps its
  // own default tab.
  await page.getByRole("button", { name: "API availability" }).click();
  await expect(page).toHaveURL(/view=live/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Fetch & pricing",
  );
});

test("an unknown view still falls back to the home page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=graph-of-everything");
  await expect(page.locator(".app-shell")).toHaveCount(0);
  await expect(page).toHaveTitle("UniBench: AI model scores you can check");
});

for (const path of ["system", "switch"] as const)
  test(`reduced motion (${path}): nothing runs on Overview after 1 s`, async ({
    page,
  }) => {
    if (path === "system") await page.emulateMedia({ reducedMotion: "reduce" });
    else
      await page.addInitScript(() =>
        localStorage.setItem("unibench-motion", "reduced"),
      );
    await open(page, "dashboard");
    if (path === "switch") {
      await expect(page.locator("html")).toHaveClass(/motion-reduced/);
      await expect(
        page.getByRole("button", { name: "Reduce motion" }),
      ).toHaveAttribute("aria-pressed", "true");
    }
    await page.waitForTimeout(1000);
    const running = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running")
        .map(
          (a) =>
            `${(a as CSSAnimation).animationName ?? a.id} on ${
              ((a.effect as KeyframeEffect | null)?.target as Element | null)
                ?.className ?? "?"
            }`,
        ),
    );
    expect(running).toEqual([]);
  });

test("the focus ring is the cursor: polish's --focus-ring follows --accent to LOCK", async ({
  page,
}) => {
  await open(page, "dashboard");
  await page.keyboard.press("Tab");
  // The skip link first; the next stop is a shell control with the ring.
  await page.keyboard.press("Tab");
  const shadows = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    return [getComputedStyle(el).boxShadow, getComputedStyle(el).outlineColor];
  });
  expect(shadows.join(" ")).toContain("255, 224, 196");
  // The ring itself is polish §1's, untouched: a ground gap, then the
  // accent, which now resolves to the cursor.
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--focus-ring")
        .trim()
        .toLowerCase(),
    ),
  ).toBe("0 0 0 2px #050403, 0 0 0 4px #ffe0c4");
});
