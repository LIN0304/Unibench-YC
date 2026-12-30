import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { GOOD, SCREENS, look, stand, watch } from "./helpers/tale";

// Agent monitor and Score router (docs/LOCAL.md). The local server is played
// here: what it really does is tested in tests/test_local_router.py.
test.use({ storageState: { cookies: [], origins: [] } });
const start = JSON.parse(readFileSync("data/router/start.json", "utf8")) as {
  models: { id: string; runner: string }[];
};
const PHONE = { width: 440, height: 764 };
const away = (page: Page) =>
  page.route("**/api/router", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
/** A computer with Claude Code on it, which keeps what the page sends. */
async function home(page: Page) {
  const kept: { settings: unknown; saved: number } = {
    settings: {
      ...{ version: 1, scores: {}, rule: { mode: "best", within: 5 } },
      models: start.models.map((model) => ({
        ...{ ...model, on: true, price: null },
      })),
      lead: "",
    },
    saved: 0,
  };
  await page.route("**/api/router", (route) => {
    if (route.request().method() === "POST") {
      kept.settings = route.request().postDataJSON();
      kept.saved += 1;
    }
    return route.fulfill({
      json: {
        ...{ saved: kept.saved > 0, settings: kept.settings, keys: {} },
        found: { claude: "/usr/bin/claude", codex: null },
        states: Object.fromEntries(
          start.models.map(({ id, runner }) => [
            id,
            runner === "claude"
              ? { ready: true, why: "" }
              : { ready: false, why: "Not installed" },
          ]),
        ),
      },
    });
  });
  return kept;
}
const heading = (page: Page) => page.locator(".tale-words > [data-on]");
const quiet = (errors: string[]) =>
  errors.filter((text) => !/40[34]|50[234]|Failed to load/.test(text));

for (const { name, ...size } of SCREENS)
  test(`the job reads three ways on a ${name}`, async ({ page }) => {
    const errors = watch(page);
    await away(page);
    await page.setViewportSize(size);
    await page.goto("/dashboard?view=monitor");
    await expect(
      page.locator(".agents .tale-stage canvas").first(),
    ).toBeVisible();
    for (let i = 0; i < 3; i += 1) {
      await stand(page, i);
      expect(await look(page), `view ${i + 1}`).toEqual(GOOD);
    }
    expect(quiet(errors)).toEqual([]);
  });

test("a rehearsal waits for the reader, then goes on to the end", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await away(page);
  await page.setViewportSize(PHONE);
  await page.goto("/dashboard?view=monitor");
  const foot = page.locator(".agents-foot");
  await expect(foot).toContainText("Rehearsal");
  const yes = foot.getByRole("button", { name: "Approve" });
  await expect(yes).toBeVisible({ timeout: 30_000 });
  await expect(foot).toContainText("It waits for your word.");
  await yes.click();
  await expect(foot).toContainText("Done", { timeout: 30_000 });
  // Any moment can be looked at again.
  const line = page.getByRole("slider", { name: "How far the job has come" });
  await line.fill("0");
  await expect(foot).toContainText("Step 1 of 8");
  await page
    .getByRole("group", { name: "The job" })
    .getByRole("button")
    .nth(2)
    .click();
  await expect(foot).toContainText("of 7");
});

test("a press without a pointer wakes the picture too", async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install();
  await away(page);
  await page.setViewportSize(PHONE);
  await page.goto("/dashboard?view=monitor");
  const foot = page.locator(".agents-foot");
  const yes = foot.getByRole("button", { name: "Approve" });
  // Two pictures of the last two steps, a moment apart.
  const moves = async () => {
    const box = (await page
      .locator(".agents .cells-picture")
      .first()
      .boundingBox())!;
    const shot = () =>
      page.screenshot({
        clip: {
          x: 0,
          y: box.y + box.height * 0.7,
          width: PHONE.width * 0.38,
          height: box.height * 0.28,
        },
      });
    const before = await shot();
    await page.clock.runFor(420);
    return !before.equals(await shot());
  };
  await expect(async () => {
    await page.clock.runFor(1000);
    await expect(yes).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 60_000 });
  // What waits for the reader beats, until nobody has been there for long.
  expect(await moves()).toBe(true);
  await page.clock.runFor(31_000);
  expect(await moves()).toBe(false);
  // A press by voice has no pointer: the picture goes on all the same.
  await yes.evaluate((button: HTMLElement) => button.click());
  await page.clock.runFor(300);
  expect(await moves()).toBe(true);
  await expect(async () => {
    await page.clock.runFor(500);
    await expect(foot).toContainText("Done", { timeout: 200 });
  }).toPass({ timeout: 30_000 });
});

test("a real run is started, approved and read on the page", async ({
  page,
}) => {
  await home(page);
  await page.setViewportSize(PHONE);
  const run = (status: string, at: number) => ({
    ...{ id: "20261230-120000-abcd", name: "Write a report", error: "" },
    ...{ goal: "Why?", folder: "/home/me/.unibench/runs/x", status },
    ...{ seconds: 12 + at, agents: [{ id: "lead", name: "Lead" }] },
    steps: [
      {
        ...{ id: "plan", title: "Plan the work", agent: "lead", after: [] },
        ...{ status: "done", model: "claude-opus-5-6", began: 0, ended: 8 },
        acts: [{ at: 3, kind: "write", text: "Two parts" }],
        ...{ tries: [], tokens: 90, cost: 0.01, output: "Two parts." },
      },
      {
        ...{ id: "ok", title: "You agree", agent: "you", after: ["plan"] },
        ...{ model: null, began: 8, acts: [], tries: [], tokens: 0 },
        ...{ status: at ? "done" : "waiting", cost: null, output: "" },
        ...(at ? { ended: 10 } : {}),
      },
      {
        ...{ id: "text", title: "Write it", agent: "lead", after: ["ok"] },
        ...{ status: at ? "done" : "queued", model: "claude-opus-5-6" },
        ...(at ? { began: 10, ended: 15 } : {}),
        acts: at ? [{ at: 12, kind: "write", text: "The report" }] : [],
        ...{ tries: [], tokens: 0, cost: null },
        output: at ? "On the door and on the web." : "",
      },
    ],
  });
  const sent: unknown[] = [];
  let state = run("waiting", 0);
  await page.route("**/api/runs**", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      sent.push(body);
      if (body.action === "approve") state = run("done", 3);
    }
    return route.fulfill({ json: state });
  });
  await page.goto("/dashboard?view=monitor");
  const form = page.locator(".agents-real form");
  await expect(form).toContainText("may cost money");
  // Nothing has been asked for before the reader presses it.
  expect(sent).toEqual([]);
  await form.getByLabel("What should be done").fill("Door or web?");
  await form.getByRole("button", { name: "Start" }).click();
  await expect(page.locator(".agents-foot")).toContainText(
    "It waits for your word.",
  );
  expect(sent[0]).toEqual({
    task: "report",
    goal: "Door or web?",
    write: false,
  });
  await page.locator(".agents-foot").getByText("Approve").click();
  await expect(page.locator(".agents-foot")).toContainText("Done");
  await expect(page.locator(".agents-answer")).toContainText(
    "On the door and on the web.",
  );
  expect(sent[1]).toEqual({ action: "approve" });
});

test("the reader's scores decide who gets the job, and are kept", async ({
  page,
}) => {
  await away(page);
  await page.setViewportSize(PHONE);
  await page.goto("/dashboard?view=router");
  const kinds = page.getByRole("group", { name: "Kind of work" });
  await kinds.getByRole("button", { name: "Build" }).click();
  const scores = page.locator(".router-scores");
  await expect(scores.locator("[data-wins]")).not.toContainText("GLM-5.4");
  await page.getByRole("slider", { name: "GLM-5.4, Build" }).fill("71");
  await expect(
    page.getByRole("heading", { name: "Build goes to GLM-5.4." }),
  ).toBeVisible();
  await expect(page.locator(".router")).toContainText(
    "Only your scores count here.",
  );
  await expect(page.locator(".router")).toContainText("Saved in this browser.");
  await page.reload();
  await kinds.getByRole("button", { name: "Build" }).click();
  await expect(scores.locator("[data-wins]")).toContainText("GLM-5.4");
  // Another kind of work is still another's.
  await kinds.getByRole("button", { name: "Plan" }).click();
  await expect(scores.locator("[data-wins]")).not.toContainText("GLM-5.4");
  await kinds.getByRole("button", { name: "Build" }).click();
  await page
    .getByRole("button", { name: "Clear your score for GLM-5.4" })
    .click();
  await expect(scores.locator("[data-wins]")).not.toContainText("GLM-5.4");
});

test("on the owner's computer the scores go to its server", async ({
  page,
}) => {
  const kept = await home(page);
  await page.setViewportSize(PHONE);
  await page.goto("/dashboard?view=router");
  await expect(page.locator(".router-models")).toContainText(
    "Claude Code, ready",
  );
  await expect(page.locator(".router-models")).toContainText("Not installed");
  await page.getByRole("slider", { name: "Kimi K3.1 Pro, Plan" }).fill("88");
  await expect(page.locator(".router")).toContainText(
    "Saved on this computer.",
  );
  expect(kept.settings).toMatchObject({
    scores: { "kimi-k3-1-pro": { plan: 88 } },
  });
  // A model of the owner's own, run by any command.
  await page.getByLabel("Name of another model").fill("My own model");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const row = page.locator(".router-models > li").filter({
    hasText: "My own model",
  });
  if (!(await row.locator(".router-how").count()))
    await row.locator(".router-model").click();
  await row.getByRole("textbox").first().fill("mycli {prompt}");
  await expect
    .poll(() => JSON.stringify(kept.settings))
    .toContain("mycli {prompt}");
  await page.getByRole("switch", { name: "Use GPT-6.2 Sol" }).click();
  await expect(
    page.getByRole("switch", { name: "Use GPT-6.2 Sol" }),
  ).toHaveAttribute("aria-checked", "false");
});

test("the router fits every screen, whoever is on", async ({ page }) => {
  test.setTimeout(60_000);
  await away(page);
  await page.goto("/dashboard?view=router");
  for (const { name, ...size } of SCREENS) {
    await page.setViewportSize(size);
    await expect(page.locator(".router canvas").first()).toBeVisible();
    const wide = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(wide, name).toBe(0);
  }
  // Every model switched off, one after another.
  const on = page.locator(".router-switch[aria-checked=true]");
  for (let left = await on.count(); left > 0; left--) {
    await on.first().click();
    await expect(on).toHaveCount(left - 1);
  }
  await expect(
    page.getByRole("heading", { name: "Switch a model on first." }),
  ).toBeVisible();
});
