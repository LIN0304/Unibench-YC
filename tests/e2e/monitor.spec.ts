import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { PHONE, away, home, quiet, runOf } from "./helpers/local";
import { railButton } from "./helpers/rail";
import { watch } from "./helpers/tale";

// The Agent monitor with everything on it: what it says and what can be done
// with it. How it looks and moves is in monitor-upgrade.spec.ts.
test.use({ storageState: { cookies: [], origins: [] } });
const WIDE = { width: 1440, height: 900 };
const open = async (page: Page, size: typeof WIDE) => {
  await page.setViewportSize(size);
  await page.goto("/dashboard?view=monitor&depth=full");
  await expect(page.locator(".mission-stage canvas").first()).toBeVisible();
};
const headline = (page: Page) => page.locator(".mission-headline");
const steps = (page: Page) =>
  page.getByRole("list", { name: "The steps" }).getByRole("button");
const dock = (page: Page) => page.locator(".mission-clock");
const line = (page: Page) =>
  page.getByRole("slider", { name: "How far the job has come" });
/** To a moment of the job, where it stands. */
const stand = async (page: Page, share: number) => {
  const stop = dock(page).getByLabel("Stop", { exact: true });
  if (await stop.isVisible()) await stop.click();
  await line(page).fill(String(share * 1000));
  await expect(dock(page).getByLabel("Play", { exact: true })).toBeVisible();
};
const card = (page: Page) => page.getByRole("article", { name: /^Step \d/ });

test("the job runs by itself, waits for the reader, and is done", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = watch(page);
  await away(page);
  await open(page, PHONE);
  await expect(steps(page)).toHaveCount(8);
  await expect(dock(page)).toContainText("Rehearsal");
  await expect(headline(page)).toHaveText("Lead: plan the work.");
  const speed = dock(page).getByRole("button", { name: /^Speed/ });
  await speed.click();
  await speed.click();
  await expect(speed).toHaveText("4×");
  await expect(headline(page)).toHaveText("Finder and Counter, side by side.", {
    timeout: 20_000,
  });
  await expect(headline(page)).toHaveText("Your word is next.", {
    timeout: 40_000,
  });
  // It really waits: nothing happens until the reader has said yes.
  await expect(async () => {
    const at = await line(page).inputValue();
    await page.waitForTimeout(900);
    expect(await line(page).inputValue()).toBe(at);
  }).toPass({ timeout: 6000 });
  await expect(page.locator(".room-ask")).toContainText("All of them wait.");
  await page.locator(".room-ask").getByText("Approve").click();
  await expect(headline(page)).toHaveText(/^Done: /, { timeout: 20_000 });
  await expect(dock(page)).toContainText("8 of 8");
  await expect(page.locator(".room-ask")).toContainText("You said yes");
  expect(quiet(errors)).toEqual([]);
});

test("every part of the page tells of the same moment", async ({ page }) => {
  await away(page);
  await open(page, WIDE);
  await stand(page, 0.22);
  await expect(headline(page)).toHaveText("Finder and Counter, side by side.");
  await expect(steps(page).nth(0)).toHaveAccessibleName(
    "Step 1: Plan the work, done",
  );
  await expect(steps(page).nth(1)).toHaveAccessibleName(/, running$/);
  await expect(steps(page).nth(3)).toHaveAccessibleName(/, queued$/);
  await expect(page.locator(".room-busy")).toContainText(
    "Finder and Counter are at it",
  );
  await expect(
    page
      .getByRole("list", { name: "When each agent was at work" })
      .getByRole("button", { name: /, running$/ }),
  ).toHaveCount(2);
  // The card beside the map follows the work until a step is chosen.
  await expect(card(page)).toContainText("At work");
  await stand(page, 1);
  await expect(card(page)).toContainText("Hand it over");
  await expect(page.locator(".room-busy")).toHaveText("All done");
  await stand(page, 0);
  await expect(dock(page)).toContainText("0 of 8");
  await expect(card(page)).toContainText("Plan the work");
});

test("a step opens on a phone, is broken, and the next best model has it", async ({
  page,
}) => {
  await away(page);
  await open(page, PHONE);
  await stand(page, 1);
  const opener = steps(page).nth(1);
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Find the facts" });
  await expect(sheet).toBeVisible();
  // What can be done stands at the very foot, with nothing showing under it.
  await expect
    .poll(() =>
      sheet.evaluate((el) => {
        const foot = el.querySelector(".step-card > footer")!;
        return Math.abs(
          el.getBoundingClientRect().bottom -
            foot.getBoundingClientRect().bottom,
        );
      }),
    )
    .toBeLessThan(2);
  const log = sheet.getByRole("list", { name: "What it did" });
  const before = await log.getByRole("listitem").count();
  const models = sheet.locator("section li");
  const first = await models
    .nth(0)
    .locator("span span, span")
    .last()
    .innerText();
  await expect(models.nth(0)).toContainText("has it");
  await expect(
    sheet.getByRole("heading", { name: `Why ${first}?` }),
  ).toBeVisible();
  // It is done: broken now, it is seen again from its beginning.
  const failed = sheet.getByRole("heading", { name: `${first} gave up.` });
  await sheet.getByRole("button", { name: "Make it fail" }).click();
  await expect(sheet.locator(".step-card header")).toContainText("At work");
  await expect(log.locator('[data-kind="fail"]')).toHaveText("It broke off", {
    timeout: 20_000,
  });
  await expect(failed).toBeVisible();
  await sheet.getByRole("button", { name: "Mend it" }).click();
  await expect(failed).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();

  await stand(page, 0.2);
  await opener.click();
  await sheet.getByRole("button", { name: "Make it fail" }).click();
  await page.keyboard.press("Escape");
  await stand(page, 1);
  await opener.click();
  await expect(failed).toBeVisible();
  await expect(models.nth(1)).toContainText("has it");
  await expect(log.locator('[data-kind="fail"]')).toHaveText("It broke off");
  expect(await log.getByRole("listitem").count()).toBeGreaterThan(before);
  await page.keyboard.press("Escape");
  // The time lane keeps the try that failed, before the one that did it.
  const block = page.getByRole("button", {
    name: "Find the facts, done, 1 model gave up",
  });
  await expect(block.locator("b")).toHaveCount(1);
  await opener.click();
  await sheet.getByRole("button", { name: "Mend it" }).click();
  await expect(
    sheet.getByRole("heading", { name: `Why ${first}?` }),
  ).toBeVisible();
  await expect(log.locator('[data-kind="fail"]')).toHaveCount(0);
  await expect(log.getByRole("listitem")).toHaveCount(before);
});

test("a step is given to another model here, and nowhere else", async ({
  page,
}) => {
  await away(page);
  await open(page, WIDE);
  await stand(page, 0.5);
  await steps(page).nth(4).click();
  const models = card(page).locator("section li");
  await expect(models.nth(0)).toContainText("has it");
  const give = models.nth(2).getByRole("button");
  const name = (await give.getAttribute("aria-label"))!.replace(
    "Give this step to ",
    "",
  );
  await give.click();
  await expect(card(page).locator("header")).toContainText(name);
  await expect(
    card(page).getByRole("heading", { name: "You gave it away." }),
  ).toBeVisible();
  await page.getByText("The plan as a list").click();
  await expect(page.locator(".mission-take li").nth(4)).toContainText(name);
  // The moment is the same, and the owner's scores are as they were.
  await expect(dock(page)).toContainText("3 of 8");
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes("router")),
    ),
  ).toEqual([]);
  // Another job starts without it.
  await page.getByRole("button", { name: "Fix a bug" }).click();
  await expect(steps(page)).toHaveCount(7);
  await page.getByRole("button", { name: "Write a report" }).click();
  await expect(page.locator(".mission-take li").nth(4)).not.toContainText(name);
});

test("a press on the map opens the step that is there", async ({ page }) => {
  await away(page);
  await open(page, WIDE);
  await stand(page, 1);
  // Beside the picture, not over it: eight rows of the same height.
  const picture = page.locator(".mission-map .mission-stage");
  const box = (await picture.boundingBox())!;
  for (const [row, title] of [
    [1, "Find the facts"],
    [6, "You sign it off"],
    [3, "Write the page"],
  ] as const) {
    await picture.click({
      position: {
        x: box.width * 0.6,
        y: 14 + ((row + 0.5) / 8) * (box.height - 28),
      },
    });
    await expect(card(page).getByRole("heading", { level: 3 })).toHaveText(
      title,
    );
    await expect(steps(page).nth(row)).toHaveAttribute("aria-current", "step");
  }
  await page.getByRole("button", { name: "Follow the work" }).click();
  await expect(card(page).getByRole("heading", { level: 3 })).toHaveText(
    "Hand it over",
  );
});

test("one agent can be followed, and left again", async ({ page }) => {
  await away(page);
  await open(page, PHONE);
  await stand(page, 1);
  const who = page.getByRole("group", { name: "Follow one agent" });
  await expect(who.getByRole("button")).toHaveText([
    ...["Lead", "Finder", "Counter", "Checker"],
  ]);
  const finder = who.getByRole("button", { name: "Finder" });
  await finder.click();
  await expect(finder).toHaveAttribute("aria-pressed", "true");
  await finder.click();
  await expect(finder).toHaveAttribute("aria-pressed", "false");
  // The same by pressing them in the picture, once more to let go.
  const picture = page.locator(".mission-team .mission-stage");
  await picture.scrollIntoViewIfNeeded();
  const box = (await picture.boundingBox())!;
  const press = () =>
    picture.click({ position: { x: 40, y: 14 + (box.height - 28) * 0.625 } });
  await press();
  await expect(who.getByRole("button", { name: "Counter" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await press();
  await expect(who.locator('[aria-pressed="true"]')).toHaveCount(0);
});

test("the plan can be taken along as a file that says what it is", async ({
  page,
}) => {
  await away(page);
  await open(page, WIDE);
  await stand(page, 1);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export plan" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("unibench-plan.json");
  const plan = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(plan.is).toBe("a rehearsal: no model was called");
  expect(plan.steps).toHaveLength(8);
  for (const step of plan.steps) {
    expect(step.state).toBe("done");
    if (step.agent !== "You") expect(step.model).toBeTruthy();
  }
});

const way = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "How to choose the models" })
    .getByRole("button", { name });
const marks = (page: Page) =>
  page.locator(".mission-way p .company-mark").evaluateAll((all) => all.length);
/** How high the two teams stand, as the page draws them. */
const highs = (page: Page) =>
  page.locator(".cost-column").evaluateAll((all) =>
    all.map((column) => {
      const { bottom } = column.getBoundingClientRect();
      return bottom - column.firstElementChild!.getBoundingClientRect().top;
    }),
  );

test("companies share the work by score, and by value it is another team", async ({
  page,
}) => {
  await away(page);
  await open(page, PHONE);
  await expect(way(page, "Best score")).toHaveAttribute("aria-pressed", "true");
  for (const job of ["Fix a bug", "Build a page", "Write a report"]) {
    await page.getByRole("button", { name: job }).click();
    expect(await marks(page), job).toBeGreaterThanOrEqual(3);
  }
  const plan = page.locator(".mission-take li");
  const models = () =>
    plan.evaluateAll((all) =>
      all.map((li) => li.textContent!.match(/, ([^,]+?)(, after|$)/)?.[1]),
    );
  const byScore = await models();
  // Nobody checks their own work where another one is as good.
  await stand(page, 0.2);
  await steps(page).nth(4).click();
  await expect(card(page)).toContainText(
    "This one did not make what it checks.",
  );
  await page.keyboard.press("Escape");

  const moment = await dock(page).innerText();
  await way(page, "Best value").click();
  const byValue = await models();
  expect(byValue).not.toEqual(byScore);
  await steps(page).nth(1).click();
  await expect(card(page)).toContainText("the cheapest that is good enough");
  await expect(card(page).locator("[data-has]")).toContainText("$");
  await page.keyboard.press("Escape");
  // The moment is the same: only who does it has changed.
  expect(await dock(page).innerText()).toBe(moment);

  // It is one rule for every page, and is there again the next time.
  await page.reload();
  await expect(way(page, "Best value")).toHaveAttribute("aria-pressed", "true");
  await page.goto("/dashboard?view=router");
  await expect(
    page
      .getByRole("group", { name: "Rule" })
      .getByRole("button", { name: "Best value" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".router")).toContainText(
    "The cheapest good one gets the job.",
  );
  // Any number set there can be read and pressed here.
  await page.getByRole("slider", { name: /^Good is up to/ }).fill("7");
  await expect(page.locator(".router")).toContainText("Saved in this browser.");
  await page.goto("/dashboard?view=monitor&depth=full");
  await expect(
    page
      .getByRole("group", { name: /^Good enough/ })
      .getByRole("button", { name: "7" }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("what each team costs is drawn to scale, and what is good enough moves it", async ({
  page,
}) => {
  await away(page);
  await open(page, WIDE);
  const cost = page.locator(".mission-cost");
  await cost.scrollIntoViewIfNeeded();
  const title = cost.getByRole("heading");
  await expect(title).toHaveText(/^Best value: \d+% cheaper, /);
  const less = async () => Number(/\d+/.exec(await title.innerText())![0]);
  const drawn = async () => {
    const [best, value] = await highs(page);
    return Math.round((1 - value / best) * 100);
  };
  const first = await less();
  expect(first).toBeGreaterThan(0);
  await expect
    .poll(async () => Math.abs((await drawn()) - first))
    .toBeLessThanOrEqual(1);
  const good = cost.getByRole("group", { name: /^Good enough/ });
  await good.getByRole("button", { name: "20" }).click();
  await expect.poll(less).toBeGreaterThan(first);
  const more = await less();
  await expect
    .poll(async () => Math.abs((await drawn()) - more))
    .toBeLessThanOrEqual(1);
  // It says what the picture leaves open.
  await expect(cost).toContainText("List prices, for the same amount of work.");
  await expect(cost).toContainText("Nobody has a score for “Write”");
  // A press on a column takes that team for the job above.
  await cost.getByRole("button", { name: /^Best value: Lead, / }).click();
  await expect(way(page, "Best value")).toHaveAttribute("aria-pressed", "true");
});

test("a team with a model without a price shows no saving", async ({
  page,
}) => {
  await away(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem("unibench-router-v1"))
      localStorage.setItem(
        "unibench-router-v1",
        JSON.stringify({
          version: 1,
          models: ["Kimi K3.1 Pro", "GLM-5.4"].map((name, i) => ({
            ...{ id: `m${i}`, name, maker: "Z.ai", runner: "api", model: "" },
            ...{ price: i ? 4.4 : null, on: true },
          })),
          scores: { m0: { find: 90 }, m1: { find: 60, plan: 80 } },
        }),
      );
  });
  await open(page, WIDE);
  const cost = page.locator(".mission-cost");
  await cost.scrollIntoViewIfNeeded();
  await expect(cost).toContainText("No price is known for Kimi K3.1 Pro");
  await expect(cost.locator(".cost-less")).toHaveCount(0);
  await expect(cost.getByRole("heading")).not.toContainText("%");
});

test("on the owner's computer the way to choose goes to its server", async ({
  page,
}) => {
  const kept = await home(page);
  await page.route("**/api/runs", (route) =>
    route.fulfill({ json: { runs: [] } }),
  );
  await open(page, WIDE);
  await expect(page.locator(".mission-end")).toContainText("Start");
  await way(page, "Best value").click();
  await expect.poll(() => kept.saved).toBe(1);
  expect(kept.settings).toMatchObject({
    version: 1,
    rule: { mode: "value", within: 5 },
  });
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes("router")),
    ),
  ).toEqual([]);
});

test("a real run is followed, approved, and cannot be steered", async ({
  page,
}) => {
  const errors = watch(page);
  await home(page);
  let state = runOf("waiting", 0);
  const sent: unknown[] = [];
  await page.route("**/api/runs**", (route) => {
    if (route.request().method() === "POST") {
      sent.push(route.request().postDataJSON());
      state = runOf("done", 3);
    } else if (new URL(route.request().url()).pathname === "/api/runs")
      return route.fulfill({ json: { runs: [state] } });
    return route.fulfill({ json: state });
  });
  // It was started before the page was opened: the page finds it.
  await open(page, WIDE);
  await expect(dock(page)).toContainText("Real run");
  await expect(headline(page)).toHaveText("Your word is next.");
  await expect(page.locator(".mission-asked")).toHaveText("Why?");
  await expect(steps(page)).toHaveCount(3);
  // Its team was chosen when it began.
  await expect(way(page, "Best value")).toHaveCount(0);
  await expect(page.locator(".mission-cost")).toHaveCount(0);
  await steps(page).nth(0).click();
  await expect(card(page)).toContainText("Two parts");
  await expect(
    card(page).getByRole("button", { name: "Make it fail" }),
  ).toHaveCount(0);
  expect(sent).toEqual([]);
  await dock(page).getByRole("button", { name: "Approve" }).click();
  await expect(headline(page)).toHaveText("Done: on the door and on the web.");
  expect(sent).toEqual([{ action: "approve" }]);
  await expect(page.locator(".agents-answer")).toContainText(
    "On the door and on the web.",
  );
  // Then it can be looked at again, from the beginning.
  await stand(page, 0.3);
  await expect(dock(page)).toContainText("0 of 3");
  await page.getByRole("button", { name: "Another one" }).click();
  await expect(dock(page)).toContainText("Rehearsal");
  expect(quiet(errors)).toEqual([]);
});

test("the job is as it was left after a look at the scores", async ({
  page,
}) => {
  await away(page);
  await open(page, WIDE);
  await page.getByRole("button", { name: "Build a page" }).click();
  await stand(page, 0.6);
  const said = await headline(page).innerText();
  await card(page).getByRole("button", { name: "Change the scores" }).click();
  await expect(page).toHaveURL(/view=router/);
  await expect(page.getByTestId("agent-monitor")).toBeHidden();
  await (await railButton(page, "Agent monitor")).click();
  await expect(page.getByTestId("agent-monitor")).toBeVisible();
  await expect(headline(page)).toHaveText(said);
  await expect(
    page.getByRole("button", { name: "Build a page" }),
  ).toHaveAttribute("aria-pressed", "true");
});
