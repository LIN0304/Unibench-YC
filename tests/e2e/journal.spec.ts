import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { fixtureSources } from "../score-fixture";

// Seven repository articles, the essays in content/journal, one release
// roundup and one digest per imported report.
const essays = readdirSync(resolve("content/journal")).filter((f) =>
  f.endsWith(".md"),
).length;
const posts = 7 + essays + 1 + fixtureSources.length;
const releases = JSON.parse(
  readFileSync(resolve("data/frontier/registry.json"), "utf8"),
).models.length as number;

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test("the front page shows every post once and filters by category and search", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/dashboard?view=journal");
  await expect(heading(page)).toHaveText("Notes from the evidence desk");
  await expect(page.locator("[data-post]")).toHaveCount(posts);
  await expect(page.locator(".jr-featured")).toHaveCount(1);
  await expect(page.locator(".jr-featured")).toContainText("Frontier releases");
  const path = page.getByRole("region", { name: "Start here" });
  await expect(path.locator(".jr-step")).toHaveCount(4);
  await expect(path).toContainText("0 of 4 read");
  await expect(path.locator(".jr-kicker")).toHaveText("A four-part series");
  const pulse = page.getByRole("region", { name: "Inside Frontier Pulse" });
  await expect(pulse.locator(".jr-step")).toHaveCount(9);
  await expect(pulse.locator(".jr-kicker")).toHaveText("A nine-part series");
  await expect(
    page.getByRole("region", { name: "Report desk" }).locator(".jr-row"),
  ).toHaveCount(fixtureSources.length - 1);

  const filters = page.getByRole("group", { name: "Filter posts by category" });
  await filters.getByRole("button", { name: /^Methodology/ }).click();
  await expect(page.locator(".jr-featured")).toHaveCount(0);
  // Two repository documents and ten essays.
  await expect(page.locator(".jr-card")).toHaveCount(12);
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
  await expect(page.locator("[data-post]")).toHaveCount(posts);
  expect(errors).toEqual([]);
});

test("the masthead counts every post, and its rain spells only category names", async ({
  page,
}) => {
  await page.goto("/dashboard?view=journal");
  // The frame line is pseudo-content; the same count prints in words below.
  await expect(page.locator(".jr-masthead-frame")).toHaveAttribute(
    "data-frame",
    `UNIBENCH JOURNAL :: ${posts} POSTS`,
  );
  await expect(
    page.locator(".jr-issue > div").filter({ hasText: /^Posts/ }),
  ).toContainText(String(posts));
  // Where the story backdrop is part of the build, the masthead's matter is
  // the cipher rain (its words are the category names: journal.test.ts).
  if (await page.locator(".jr-masthead .cs-backdrop").count()) {
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as unknown as {
                __cosmicBackdrop?: () => { layers: string };
              }
            ).__cosmicBackdrop?.().layers ?? "",
        ),
      )
      .toContain("rain");
    await expect(page.locator("canvas")).toHaveCount(1);
  }
});

test("article prose is Inter at 17px on a 68ch measure; headings are Plex Mono", async ({
  page,
}) => {
  await page.goto("/dashboard?view=journal&post=when-a-model-leaves-the-api");
  await expect(heading(page)).toHaveText("When a model leaves the API");
  const prose = await page
    .locator(".jr-prose.cs-prose > p")
    .first()
    .evaluate((p) => {
      const cs = getComputedStyle(p);
      // 68ch as CSS resolves it for the paragraph's own face and size.
      const probe = document.createElement("span");
      probe.style.cssText =
        "position:absolute;visibility:hidden;display:block;width:68ch";
      p.append(probe);
      const measure = probe.getBoundingClientRect().width;
      probe.remove();
      return {
        family: cs.fontFamily,
        size: cs.fontSize,
        width: p.getBoundingClientRect().width,
        measure,
      };
    });
  expect(prose.family).toMatch(/^"Inter Variable"/);
  expect(prose.size).toBe("17px");
  expect(prose.width).toBeLessThanOrEqual(prose.measure + 1);
  for (const selector of [".jr-title-ink", ".jr-prose h2"]) {
    const family = await page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(family, selector).toMatch(/^"IBM Plex Mono"/);
  }
  // Six sections, one fuel cell each, named by their headings.
  await expect(page.locator(".jr-prose h2")).toHaveCount(6);
  await expect(
    page.getByRole("navigation", { name: "Sections" }).getByRole("link"),
  ).toHaveCount(6);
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
  await expect(page.locator(".jr-updated")).toContainText("26 Sep 2026");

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

  // The combined row matches the snapshot the dashboard reports.
  await expect(page.locator(".jr-prose table").first()).toContainText("2,022");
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

test("essays cite live figures that open their exact evidence", async ({
  page,
}) => {
  await page.goto("/dashboard?view=journal&post=how-to-read-a-benchmark-score");
  await expect(heading(page)).toHaveText(
    "How to read a benchmark score in five questions",
  );
  await expect(
    page.getByRole("complementary", { name: "Key points" }),
  ).toBeVisible();
  await expect(page.locator(".jr-series-tag")).toHaveText(
    "Start here · Part 2 of 4",
  );

  const reports = page
    .locator(".jr-prose .jr-fig")
    .filter({ hasText: String(fixtureSources.length) })
    .first();
  await expect(reports).toHaveAccessibleName(/^18: source reports\./);

  const cell = page.getByRole("link", {
    name: /^90\.6: DeepSeek V4\.1 Flash on Terminal-Bench 2\.1/,
  });
  await cell.hover();
  await expect(cell.locator(".jr-fig-card")).toBeVisible();
  await expect(cell.locator(".jr-fig-card")).toContainText(
    "Open in Model scores",
  );
  await cell.click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page).toHaveURL(
    /observation=deepseek-v4-1-flash-2026-09-10-terminal-bench-2-1-pass-1/,
  );
  await expect(page.locator("[data-observation-id]")).toHaveAttribute(
    "data-observation-id",
    /terminal-bench-2-1-pass-1-instruct/,
  );
  await page.goBack();
  await expect(heading(page)).toHaveText(
    "How to read a benchmark score in five questions",
  );

  // Links to workspaces and generated posts stay inside the app.
  await page.goto("/dashboard?view=journal&post=start-here");
  await page
    .locator(".jr-prose")
    .getByRole("link", { name: "release roundup" })
    .click();
  await expect(page).toHaveURL(/post=frontier-release-roundup/);
});

test("the Start here series remembers what was read and leads on", async ({
  page,
}) => {
  await page.goto("/dashboard?view=journal&post=start-here");
  await expect(heading(page)).toHaveText(
    "Start here: UniBench in five minutes",
  );
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("unibench-journal-read")),
    )
    .toContain("start-here");
  await page
    .getByRole("button", {
      name: /^Next: How to read a benchmark score in five questions/,
    })
    .click();
  await expect(heading(page)).toHaveText(
    "How to read a benchmark score in five questions",
  );
  await page.goto("/dashboard?view=journal");
  const path = page.getByRole("region", { name: "Start here" });
  await expect(path).toContainText("1 of 4 read");
  await expect(path.locator(".jr-step.is-read")).toHaveCount(1);
  await expect(path.locator(".jr-step.is-next")).toContainText(
    "How to read a benchmark score",
  );
});

test("the release roundup is regenerated from the registry", async ({
  page,
}) => {
  await page.goto("/dashboard?view=journal&post=frontier-release-roundup");
  await expect(heading(page)).toHaveText(/^Frontier releases, /);
  await expect(page.locator(".jr-release")).toHaveCount(releases);
  await expect(
    page
      .locator(".jr-release")
      .filter({ hasText: "HappyOyster 1.0 Adventure" }),
  ).toContainText("No imported scores yet");
  await page
    .getByRole("button", { name: /Open DeepSeek V4\.1 Flash in Model scores/ })
    .click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page).toHaveURL(/model=deepseek-v4-1-flash(&|$)/);
});

test("help explains both searches and opens the five-minute guide", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  // The page renders just after load; its shortcuts work once it is there.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Help & shortcuts");
  await expect(dialog).toContainText("Search everything");
  await expect(dialog).toContainText("Search the benchmark catalog");
  await expect(dialog).toContainText("Pulse studio");
  await dialog
    .getByRole("button", { name: "Read the five-minute guide" })
    .click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/view=journal&post=start-here/);
  await expect(heading(page)).toHaveText(
    "Start here: UniBench in five minutes",
  );
});

test("posts can be cited and linked", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/dashboard?view=journal&post=a-review-has-a-version");
  await page.getByRole("button", { name: "Cite", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Citation copied" }),
  ).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^UniBench Journal\. “A review has a version\.” Methodology, 26 Sep 2026\. http/,
  );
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
      "/dashboard?view=journal&post=how-to-read-a-benchmark-score",
      "/dashboard?view=journal&post=frontier-release-roundup",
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
