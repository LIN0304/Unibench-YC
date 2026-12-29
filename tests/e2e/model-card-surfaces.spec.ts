import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { ReleaseRegistry } from "../../src/lib/frontierLab";
import { fixtureModels, fixtureObservations } from "../score-fixture";

// Every surface that names a model links to its Model Card with one
// contract (docs/DESIGN.md, "Model Cards"): a real link to
// /dashboard?view=model&model=<id>, named "<Model> model card", that opens
// the card in place. Model scores keeps its own contracts beside it: the
// dossier follows the URL, and Compare ranks come from the whole report.

const registry: ReleaseRegistry = JSON.parse(
  readFileSync(
    new URL("../../data/frontier/registry.json", import.meta.url),
    "utf8",
  ),
);
const names = new Map<string, string>([
  ...fixtureModels.map((m) => [m.id, m.name] as [string, string]),
  ...registry.models
    .filter((release) => !release.scoreModelIds.length)
    .map((release) => [release.id, release.name] as [string, string]),
]);

/** A card's first render is heavy; on a loaded machine it can take seconds. */
const arrival = { timeout: 20_000 };

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const place = (page: Page) => {
  const url = new URL(page.url());
  return {
    view: url.searchParams.get("view"),
    model: url.searchParams.get("model"),
    mcObs: url.searchParams.get("mcObs"),
  };
};

/** The card for `id` is open: URL, heading and tab title agree. */
async function expectCard(page: Page, id: string, observation?: string | null) {
  const name = names.get(id)!;
  await expect
    .poll(() => {
      const at = place(page);
      return [at.view, at.model];
    }, arrival)
    .toEqual(["model", id]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    name,
    arrival,
  );
  await expect(page).toHaveTitle(`${name} — Model card — UniBench`);
  if (observation) expect(place(page).mcObs).toBe(observation);
}

/**
 * Checks a card link's contract, follows it with a plain click and checks
 * the card it opens. Returns the model id.
 */
async function followCardLink(
  page: Page,
  link: Locator,
  { observation = false } = {},
) {
  await link.scrollIntoViewIfNeeded();
  await expect(link).toBeVisible();
  const href = (await link.getAttribute("href"))!;
  const url = new URL(href, "http://unibench.test");
  expect(url.pathname).toBe("/dashboard");
  expect(url.searchParams.get("view")).toBe("model");
  const id = url.searchParams.get("model")!;
  expect(names.has(id), `a card exists for ${id}`).toBe(true);
  const mcObs = url.searchParams.get("mcObs");
  if (observation) expect(mcObs, "the link names its result").toBeTruthy();
  await expect(link).toHaveAccessibleName(`${names.get(id)} model card`);
  await link.click();
  await expectCard(page, id, mcObs);
  return id;
}

async function openPalette(page: Page) {
  // The top bar's own button: the Overview also offers "Search everything"
  // in its hero and finale, and any of them opens the same palette.
  await page
    .locator("button.command-button")
    .and(page.getByRole("button", { name: "Search everything", exact: true }))
    .click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  return palette;
}

async function openModels(page: Page, extra = "") {
  await page.goto(`/dashboard?view=models${extra}`);
  await expect(page.getByLabel("Score source report")).toBeVisible(arrival);
}

async function bars(page: Page) {
  await page
    .locator(".segmented-control")
    .getByRole("button", { name: "Bars", exact: true })
    .click();
}

async function scoreTab(page: Page, tab: "All models" | "Every score") {
  await page
    .locator(".model-workspace-tabs")
    .getByRole("button", { name: new RegExp(`^${tab}`) })
    .click();
}

test.describe("every entry point opens a Model Card", () => {
  test.describe.configure({ mode: "parallel", timeout: 90_000 });

  test("a name in the Overview's latest results opens its card", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto("/dashboard?view=dashboard");
    const results = page.getByRole("region", {
      name: "Latest results",
      exact: true,
    });
    await followCardLink(
      page,
      results.getByRole("link", { name: / model card$/ }).first(),
    );
    expect(errors).toEqual([]);
  });

  test("a model in the Overview's reporting depth chart opens its card", async ({
    page,
  }) => {
    await page.goto("/dashboard?view=dashboard");
    await followCardLink(page, page.locator("a.ov-depth-cardlink").first());
  });

  test("a model in the resume strip opens its card", async ({ page }) => {
    await page.goto("/dashboard?view=dashboard");
    await expect(page.locator(".ov-resume")).toHaveCount(0);
    // Opening a model in Model scores is remembered for the strip.
    const depth = page.locator(".ov-depth-item").first();
    const modelName = (await depth
      .locator(".ov-depth-name strong")
      .textContent())!.trim();
    await depth.click();
    await expect(page).toHaveURL(/view=models/);
    await page.goBack();
    const resume = page.getByRole("navigation", {
      name: "Pick up where you left off",
    });
    await followCardLink(
      page,
      resume.getByRole("link", { name: `${modelName} model card` }),
    );
  });

  test("the Model scores dossier opens the focused model's card", async ({
    page,
  }) => {
    await openModels(page, "&model=gpt-6-astra");
    const link = page.locator(".model-focus a.model-focus-cardlink");
    await expect(link).toContainText("Open model card");
    expect(await followCardLink(page, link)).toBe("gpt-6-astra");
  });

  test("the score evidence dialog opens the card on that result", async ({
    page,
  }) => {
    await openModels(page);
    await bars(page);
    await page
      .locator(".exact-score-bars > button")
      .filter({ hasText: "GPT-6 Astra" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Score source evidence" });
    await expect(dialog).toBeVisible();
    const id = await followCardLink(
      page,
      dialog.locator("a.score-evidence-cardlink"),
      { observation: true },
    );
    expect(id).toBe("gpt-6-astra");
    // The card opens on that result in its rail; no dialog stays open.
    await expect(
      page.getByRole("complementary", { name: "Selected result" }),
    ).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("a directory tile's card icon opens its card", async ({ page }) => {
    await openModels(page);
    await scoreTab(page, "All models");
    await followCardLink(
      page,
      page.locator("a.model-directory-cardlink").first(),
    );
  });

  test("an Every score row's card icon opens its card", async ({ page }) => {
    await openModels(page);
    await scoreTab(page, "Every score");
    await followCardLink(page, page.locator("a.ledger-cardlink").first());
  });

  test("the Frontier lab's Model card button opens the selected release's card", async ({
    page,
  }) => {
    await page.goto("/dashboard?view=frontier");
    const button = page.locator("a.fl-card-link");
    await expect(button).toHaveCount(1, arrival);
    // Seen as "Model card", heard as "<Model> model card".
    await expect(button.locator('span[aria-hidden="true"]')).toHaveText(
      "Model card",
    );
    await followCardLink(page, button);
  });

  test("a model chip in a report digest opens its card", async ({ page }) => {
    await page.goto(
      "/dashboard?view=journal&post=digest-openai-gpt-6-astra-2026-09-03",
    );
    await followCardLink(
      page,
      page.locator(".jr-model-chips a.jr-chip-link").first(),
    );
  });

  test("a best result in a report digest opens the card on that result", async ({
    page,
  }) => {
    await page.goto(
      "/dashboard?view=journal&post=digest-openai-gpt-6-astra-2026-09-03",
    );
    await followCardLink(page, page.locator("a.jr-best-link").first(), {
      observation: true,
    });
  });

  test("a release in the roundup opens its card", async ({ page }) => {
    await page.goto("/dashboard?view=journal&post=frontier-release-roundup");
    const links = page.locator("a.jr-release-card");
    await expect(links.first()).toBeVisible(arrival);
    await expect(links.first().locator('span[aria-hidden="true"]')).toHaveText(
      "Model card",
    );
    await followCardLink(page, links.first());
  });

  test("a model in the command palette opens its card", async ({ page }) => {
    await page.goto("/dashboard?view=dashboard");
    const palette = await openPalette(page);
    await palette.getByRole("combobox").fill("Kimi K2.6");
    const option = palette
      .getByRole("option")
      .filter({ hasText: "Kimi K2.6" })
      .filter({ hasText: /numeric ·/ });
    await expect(option).toHaveCount(1);
    await option.click();
    await expect(palette).toBeHidden();
    await expectCard(page, "kimi-k2-6");
  });

  test("a registry-only release in the command palette opens its card", async ({
    page,
  }) => {
    await page.goto("/dashboard?view=dashboard");
    const palette = await openPalette(page);
    await palette.getByRole("combobox").fill("Gemini 3.8 Live");
    const option = palette
      .getByRole("option")
      .filter({ hasText: "Registry only · no imported results" })
      .filter({ hasText: /^Gemini 3\.8 Live(?! Extended)/ });
    await expect(option).toHaveCount(1);
    await option.click();
    await expectCard(page, "gemini-3-8-live");
    await expect(page.locator(".mc-cover")).toContainText("Registry only");
  });

  test("a pricing row's card icon opens that model's card", async ({
    page,
  }) => {
    await page.goto("/dashboard?view=live");
    const row = page.locator("[data-price-model]").first();
    await expect(row).toBeVisible(arrival);
    const id = (await row.getAttribute("data-price-model"))!;
    expect(await followCardLink(page, row.locator("a.live-cardlink"))).toBe(id);
  });
});

test.describe("Model scores follows the URL it is given", () => {
  test.describe.configure({ timeout: 90_000 });

  test("choosing a report in the palette while on Model scores moves the dossier to its model", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await openModels(page, "&model=gpt-6-astra");
    const focus = page.locator(".model-focus");
    await expect(focus).toContainText("GPT-6 Astra");
    const palette = await openPalette(page);
    await palette.getByRole("combobox").fill("Kimi K3");
    const report = palette
      .getByRole("option")
      .filter({ hasText: "Kimi K3" })
      .filter({ hasText: /numeric of/ });
    await expect(report).toHaveCount(1);
    await report.click();
    await expect(page).toHaveURL(/[?&]scoreSource=kimi-k3(&|$)/);
    await expect(page.getByLabel("Score source report")).toHaveValue("kimi-k3");
    const model = place(page).model!;
    expect(model).not.toBe("gpt-6-astra");
    expect(
      fixtureObservations.some(
        (o) => o.sourceId === "kimi-k3" && o.modelId === model,
      ),
    ).toBe(true);
    // The workspace remounted on the new URL: the dossier names its model.
    await expect(focus).toContainText(names.get(model)!);
    await expect(focus).not.toContainText("GPT-6 Astra");
    expect(errors).toEqual([]);
  });

  test("choosing Kimi K2.6 in the palette on Model scores opens its card, which returns to Model scores on Kimi K2.6", async ({
    page,
  }) => {
    await openModels(page, "&model=gpt-6-astra");
    await expect(page.locator(".model-focus")).toContainText("GPT-6 Astra");
    const palette = await openPalette(page);
    await palette.getByRole("combobox").fill("Kimi K2.6");
    await palette
      .getByRole("option")
      .filter({ hasText: "Kimi K2.6" })
      .filter({ hasText: /numeric ·/ })
      .click();
    await expectCard(page, "kimi-k2-6");
    await page
      .locator(".mc-cover")
      .getByRole("button", { name: /Open in Model scores/ })
      .click();
    await expect(page).toHaveURL(/[?&]view=models(&|$)/);
    await expect(page).toHaveURL(/[?&]model=kimi-k2-6(&|$)/);
    await expect(page.locator(".model-focus")).toContainText(
      "Kimi K2.6",
      arrival,
    );
    await expect(page.locator(".model-focus")).not.toContainText("GPT-6 Astra");
  });
});

test.describe("Compare ranks", () => {
  test.describe.configure({ timeout: 60_000 });

  /** Competition rank: one plus the cells strictly better, from the data. */
  const position = (sourceId: string, benchmarkId: string, modelId: string) => {
    const cohort = fixtureObservations.filter(
      (o) =>
        o.sourceId === sourceId &&
        o.benchmarkId === benchmarkId &&
        o.value !== null,
    );
    const own = cohort.find((o) => o.modelId === modelId)!;
    return 1 + cohort.filter((o) => o.value! > own.value!).length;
  };

  /** The page opens on the newest models; these reports hold older ones. */
  const allDates = (page: Page) =>
    page
      .getByRole("group", { name: "Release dates" })
      .getByRole("button", { name: "All", exact: true })
      .click();

  test("Gemini 3.8 Flash ranks 02 on DeepSWE among six bars", async ({
    page,
  }) => {
    await openModels(page);
    await allDates(page);
    await bars(page);
    await expect(page.getByLabel("Score source report")).toHaveValue(
      "openai-gpt-6-astra-2026-09-03",
    );
    await page.getByLabel("Score evaluation").selectOption("deepswe-v1-1");
    await expect(page.locator(".exact-score-bars > button")).toHaveCount(6);
    const gemini = page.locator(
      '.exact-score-bars > button[data-flip="gemini-3-8-flash"]',
    );
    const expected = position(
      "openai-gpt-6-astra-2026-09-03",
      "deepswe-v1-1",
      "gemini-3-8-flash",
    );
    expect(expected).toBe(2);
    await expect(gemini.locator(".score-rank")).toHaveText(
      String(expected).padStart(2, "0"),
    );
    await expect(gemini.locator(".score-rank-tie")).toHaveCount(0);
  });

  test("a tie shares its rank, is marked = and says tied", async ({ page }) => {
    await openModels(page);
    await allDates(page);
    await bars(page);
    await page
      .getByLabel("Score source report")
      .selectOption("openai-gpt-5-6-2026-07-09");
    await page.getByLabel("Score evaluation").selectOption("gpqa-diamond");
    for (const id of ["gpt-5-6-sol", "claude-mythos-preview"]) {
      const row = page.locator(`.exact-score-bars > button[data-flip="${id}"]`);
      await expect(row.locator(".score-rank")).toHaveText("01");
      await expect(row.locator(".score-rank-tie")).toHaveText("=");
      await expect(row.locator(".score-rank-tie")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
      await expect(row).toHaveAccessibleName(/tied/);
    }
    const next = page.locator(
      '.exact-score-bars > button[data-flip="gemini-3-1-pro-preview"]',
    );
    await expect(next.locator(".score-rank")).toHaveText("03");
    await expect(page.locator(".score-theater")).toContainText(
      "Rank among 9 models in this report · = marks a tie",
    );
  });
});

for (const view of ["dashboard", "models"])
  test(`the ${view} view has no sideways scroll at 768px with motion on`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 768, height: 900 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator(".page-title")).toBeVisible(arrival);
    await expect(page.locator("html")).not.toHaveAttribute("data-motion", /./);
    // Read the width on every screen while blocks arrive, then once they
    // have settled at the bottom.
    const overflow = await page.evaluate(async () => {
      const frame = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      const over = () =>
        document.documentElement.scrollWidth - window.innerWidth;
      let during = over();
      for (
        let y = 0;
        y < document.documentElement.scrollHeight;
        y += Math.round(window.innerHeight * 0.6)
      ) {
        window.scrollTo(0, y);
        await frame();
        during = Math.max(during, over());
      }
      await Promise.race([
        Promise.all(
          document.getAnimations().map((a) => a.finished.catch(() => null)),
        ),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
      await frame();
      return { during, settled: over() };
    });
    expect(overflow.during).toBeLessThanOrEqual(1);
    expect(overflow.settled).toBeLessThanOrEqual(1);
  });

test("every card link on Model scores is named after its model", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openModels(page, "&model=gpt-6-astra");
  await scoreTab(page, "All models");
  const links = page.locator("a.mc-link");
  await expect(links.first()).toBeVisible();
  const all = await links.all();
  expect(all.length).toBeGreaterThan(1);
  for (const link of all) {
    const href = (await link.getAttribute("href"))!;
    const id = new URL(href, "http://unibench.test").searchParams.get("model")!;
    expect(names.has(id), href).toBe(true);
    await expect(link).toHaveAccessibleName(`${names.get(id)} model card`);
  }
});
