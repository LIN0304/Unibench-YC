import { expect, test, type Page } from "@playwright/test";
import { fixtureSources } from "../score-fixture";

// Seven repository articles plus one digest per imported report; one is featured.
const posts = 7 + fixtureSources.length;

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test("the journal lists every post and filters by category and search", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/dashboard?view=journal");
  await expect(heading(page)).toHaveText("Notes from the evidence desk");
  await expect(page.locator(".jr-featured")).toHaveCount(1);
  await expect(page.locator(".jr-card")).toHaveCount(posts - 1);

  const filters = page.getByRole("group", { name: "Filter posts by category" });
  await filters.getByRole("button", { name: /^Methodology/ }).click();
  await expect(page.locator(".jr-featured")).toHaveCount(0);
  await expect(page.locator(".jr-card")).toHaveCount(2);
  await filters.getByRole("button", { name: /^Report digests/ }).click();
  await expect(page.locator(".jr-card")).toHaveCount(fixtureSources.length);
  await filters.getByRole("button", { name: /^All/ }).click();

  await page
    .getByRole("searchbox", { name: "Search the journal" })
    .fill("galaxy");
  await expect(page.locator(".jr-card")).toHaveCount(1);
  await expect(page.locator(".jr-card")).toContainText(
    "Reading the benchmark galaxy",
  );
  await page
    .getByRole("searchbox", { name: "Search the journal" })
    .fill("zzzz");
  await expect(
    page.getByRole("heading", { name: /No posts match/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Show all posts", exact: true })
    .click();
  await expect(page.locator(".jr-card")).toHaveCount(posts - 1);
  expect(errors).toEqual([]);
});

test("articles render repository documents with contents, cross-links and history", async ({
  page,
}) => {
  await page.goto("/dashboard?view=journal");
  await page
    .locator(".jr-card")
    .filter({ hasText: "Where the scores come from" })
    .click();
  await expect(page).toHaveURL(/post=where-the-scores-come-from/);
  await expect(heading(page)).toHaveText("Where the scores come from");
  await expect(heading(page)).toBeFocused();

  const contents = page.getByRole("complementary", { name: "On this page" });
  await expect(contents.getByRole("link")).toHaveCount(2);
  await contents
    .getByRole("link", { name: "OpenAI comparison tables" })
    .click();
  const section = page.getByRole("heading", {
    level: 2,
    name: "OpenAI comparison tables",
  });
  await expect(section).toBeInViewport();
  await expect(section).toBeFocused();

  await expect(page.locator(".jr-prose table").first()).toContainText("1,812");
  await expect(page.locator(".jr-code pre").first()).toContainText(
    "python3 scripts/import-frontier-scores.py",
  );

  await page.getByRole("link", { name: "frontier source manifest" }).click();
  await expect(page).toHaveURL(/post=inside-the-frontier-score-ledger/);
  await expect(heading(page)).toHaveText("Inside the frontier score ledger");
  await page.goBack();
  await expect(heading(page)).toHaveText("Where the scores come from");

  await page.locator(".jr-back").click();
  await expect(heading(page)).toHaveText("Notes from the evidence desk");
  await page.goBack();
  await expect(heading(page)).toHaveText("Where the scores come from");
});

test("report digests are generated from the exact acquired cells", async ({
  page,
}) => {
  await page.goto(
    "/dashboard?view=journal&post=digest-openai-gpt-6-astra-2026-09-03",
  );
  await expect(heading(page)).toHaveText(
    "OpenAI GPT-6 Astra release comparison",
  );
  const facts = page.locator(".jr-facts");
  await expect(facts).toContainText("240");
  await expect(facts).toContainText("149");
  await expect(facts).toContainText("91");
  const rows = page.locator(".jr-digest .jr-table tbody tr");
  await expect(rows).toHaveCount(40);
  await expect(rows.filter({ hasText: "Terminal-Bench 4.0" })).toContainText(
    "GPT-6 Astra",
  );
  await expect(rows.filter({ hasText: "Terminal-Bench 4.0" })).toContainText(
    "57.9%",
  );

  await rows
    .filter({ hasText: "GPQA Diamond" })
    .getByRole("button", { name: "GPQA Diamond", exact: true })
    .click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page.getByLabel("Score evaluation")).toHaveValue("gpqa-diamond");

  await page.goto("/dashboard?view=journal&post=digest-qwen3-8-max-0902");
  await expect(page.locator(".jr-digest")).toContainText(
    "contains no score table",
  );
  await expect(page.locator(".jr-digest table")).toHaveCount(0);
});

for (const width of [320, 375, 768, 1440]) {
  test(`journal is readable and bounded at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const url of [
      "/dashboard?view=journal",
      "/dashboard?view=journal&post=a-language-for-every-capability",
      "/dashboard?view=journal&post=digest-inkling-small",
    ]) {
      await page.goto(url);
      await expect(heading(page)).toBeVisible();
      const audit = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll(".jr *")].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 1 && r.height > 1 && !e.closest(".sr-only");
        });
        return {
          viewport: document.documentElement.clientWidth,
          width: document.documentElement.scrollWidth,
          smallText: nodes
            .filter(
              (e) =>
                [...e.childNodes].some(
                  (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
                ) && parseFloat(getComputedStyle(e).fontSize) < 12,
            )
            .map((e) => e.className),
          smallControls: nodes
            .filter(
              (e) =>
                (e instanceof HTMLButtonElement ||
                  e instanceof HTMLInputElement) &&
                (e.textContent?.trim() || e instanceof HTMLInputElement) &&
                parseFloat(getComputedStyle(e).fontSize) < 14,
            )
            .map((e) => e.className),
        };
      });
      expect(audit.width, url).toBeLessThanOrEqual(audit.viewport + 1);
      expect(audit.smallText, url).toEqual([]);
      expect(audit.smallControls, url).toEqual([]);
    }
  });
}
