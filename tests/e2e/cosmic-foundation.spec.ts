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
    "rgb(14, 8, 4)",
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
  test(`${view.split("&")[0]}: warm black ground, square corners, Plex Mono 700 and Inter loaded`, async ({
    page,
  }) => {
    await open(page, view);
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(14, 8, 4)",
    );
    // The idle warm-up loads Plex Mono 400 and 700; Inter carries prose.
    await expect
      .poll(
        () =>
          page.evaluate(() => [
            document.fonts.check('700 16px "IBM Plex Mono"'),
            document.fonts.check('400 16px "IBM Plex Mono"'),
            document.fonts.check('400 16px "Inter Variable"'),
          ]),
        { timeout: 8000 },
      )
      .toEqual([true, true, true]);
    const round = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.panel, .button, input:not([type="radio"], [type="range"], [type="hidden"]), select, textarea',
        ),
      ]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({
          el: `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join(".")}`,
          radius: getComputedStyle(el).borderTopLeftRadius,
        }))
        .filter(({ radius }) => radius !== "0px"),
    );
    expect(round).toEqual([]);
  });

test("Benchmark graph and Model releases are registered: titles, crumbs and their places in the rail", async ({
  page,
}) => {
  for (const [view, title, group, action] of [
    ["lineage", "Benchmark graph", "Research", "Export families (CSV)"],
    ["launches", "Model releases", "Discover", "Export ledger (CSV)"],
  ] as const) {
    await open(page, view);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.locator(".brand-subtitle .brand-crumb")).toHaveText(
      group,
    );
    await expect(page.locator(".brand-crumb-current")).toHaveText(title);
    await expect(page).toHaveTitle(`${title} — UniBench`);
    // The room itself is in place, not a stub: its header export action
    // is enabled once the room's own export listener is installed.
    await expect(page.getByRole("button", { name: action })).toBeEnabled();
  }
  const rail = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  const groups = await rail.locator(".rail-group").evaluateAll((els) =>
    els.map((el) => ({
      label: el.querySelector(".rail-section-label")?.textContent,
      items: [...el.querySelectorAll("button.rail-button .rail-label")].map(
        (s) => s.textContent,
      ),
    })),
  );
  expect(groups.find((g) => g.label === "Discover")!.items).toEqual([
    "Overview",
    "Pulse studio",
    "Frontier lab",
    "Model releases",
    "Observatory",
    "Model scores",
  ]);
  expect(groups.find((g) => g.label === "Research")!.items).toEqual([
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
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export families (CSV)" }).click();
  expect(await heard).toBe("lineage");
  // The room exports, and the page says what it exported rather than
  // staying silent.
  expect((await download).suggestedFilename()).toBe(
    "unibench-benchmark-families.csv",
  );
  await expect(
    page.getByRole("status").filter({ hasText: /^Exported / }),
  ).toHaveText(/^Exported .+ as CSV$/);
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
  await page.getByRole("button", { name: "Export ledger (CSV)" }).click();
  expect(await ledger).toBe("launches");
  // Fetch & pricing opens on its third tab, API availability (U13 pins
  // liveTab=availability).
  // Exact: once the release ledger has drawn, its chart marks' names also
  // mention API availability.
  await page
    .getByRole("button", { name: "API availability", exact: true })
    .click();
  await expect(page).toHaveURL(/view=live/);
  await expect(page).toHaveURL(/liveTab=availability/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Fetch & pricing",
  );
  await expect(
    page.getByRole("tab", { name: /API availability/ }),
  ).toHaveAttribute("aria-selected", "true");
});

test("an unknown view still falls back to Frontier Pulse", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=graph-of-everything");
  await expect(page.locator(".app-shell")).toHaveCount(0);
  await expect(page).toHaveTitle("Frontier Pulse — UniBench");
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
  expect(shadows.join(" ")).toContain("255, 208, 138");
  // The ring itself is polish §1's, untouched: a ground gap, then the
  // accent, which now resolves to the cursor.
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--focus-ring")
        .trim()
        .toLowerCase(),
    ),
  ).toBe("0 0 0 2px #0e0804, 0 0 0 4px #ffd08a");
});
