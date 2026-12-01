import {
  expect,
  test,
  type Frame,
  type Locator,
  type Page,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fixtureObservations } from "../score-fixture";

const report = "deepseek-v4-1-flash-2026-09-10";
const first = fixtureObservations.find(
  (row) => row.sourceId === report && row.modelId === "deepseek-v4-1-flash",
)!;
const second = fixtureObservations.find(
  (row) => row.sourceId === report && row.id !== first.id,
)!;
const other = fixtureObservations.find(
  (row) => row.sourceId === "openai-gpt-6-astra-2026-09-03",
)!;
const hash = (cell = first.id, act = "context") =>
  `#${new URLSearchParams({ v: "4", act, report, cell, lens: "orbit", material: "solid" })}`;

async function frameOf(page: Page): Promise<Frame> {
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = await element
    .elementHandle()
    .then((handle) => handle!.contentFrame());
  await expect(frame!.locator("body")).toHaveAttribute("data-ready", "true");
  return frame!;
}
async function boot(page: Page, suffix = hash()) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${suffix}`);
  return frameOf(page);
}
async function click(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await control.click({ trial: true });
  const uncovered = await control.evaluate((element) => {
    const r = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      r.x + r.width / 2,
      r.y + r.height / 2,
    );
    return hit === element || element.contains(hit);
  });
  expect(uncovered).toBe(true);
  await control.click();
}
const session = (frame: Frame): Promise<any> =>
  frame.evaluate(() => (window as any).__CONTINUUM__.exportSession());
const state = (frame: Frame): Promise<any> =>
  frame.evaluate(() => (window as any).__CONTINUUM__.getState());

test("scanner, scenario baseline and notebook survive home → dashboard → home", async ({
  page,
}) => {
  test.setTimeout(75_000);
  let frame = await boot(page);
  await click(frame.locator("#lab-show-scanner"));
  await frame
    .locator('#protocol-inline [data-scan-side="A"]')
    .selectOption(second.id);
  await frame
    .locator('#protocol-inline [data-scan-side="B"]')
    .selectOption(other.id);
  await click(frame.locator('.side-index [data-go="7"]'));
  await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
  await click(frame.locator('#scenario-studio [data-policy-preset="lean"]'));
  const items = frame.locator('#scenario-studio [data-policy="items"]');
  await items.focus();
  await items.press("Home");
  await items.press("ArrowRight");
  await items.press("ArrowRight");
  await expect(items).toHaveValue("3");
  await frame.locator('#scenario-studio [data-policy="usd"]').fill("0.25");
  await click(frame.locator("#inline-lab-pin-baseline"));
  await items.focus();
  await items.press("ArrowRight");
  await expect(items).toHaveValue("4");
  await click(frame.locator("#inspect-button"));
  await click(frame.locator("#pin-inspected"));
  await click(frame.locator("#dialog-close"));
  await click(frame.locator("#notebook-open"));
  const note = frame.locator(`[data-note="${first.id}"]`);
  await expect(note).toBeVisible();
  await note.fill("Pulse cross-workspace evidence note");
  await click(frame.locator("#dialog-close"));
  const saved = await session(frame);
  expect(saved.lab).toMatchObject({
    scanA: second.id,
    scanB: other.id,
    scanner: true,
  });
  expect(saved.lab.snapshotA.policy.items).toBe(3);
  const baseline = saved.lab.snapshotA;
  await click(frame.getByRole("link", { name: /^Open dashboard/ }));
  // The dashboard opens on its Overview; the journal session continues in the studio.
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "dashboard",
  );
  await click(
    page
      .getByRole("navigation", { name: "Workspace navigation", exact: true })
      .getByRole("button", { name: "Pulse studio", exact: true }),
  );
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "continuum",
  );
  frame = await frameOf(page);
  expect((await state(frame)).policy).toMatchObject({ items: 4, usd: 0.25 });
  expect((await session(frame)).lab).toMatchObject({
    scanA: second.id,
    scanB: other.id,
    scanner: true,
    snapshotA: baseline,
  });
  expect((await state(frame)).pins).toContain(first.id);
  await click(frame.locator("#notebook-open"));
  await expect(frame.locator(`[data-note="${first.id}"]`)).toHaveValue(
    "Pulse cross-workspace evidence note",
  );
  await click(frame.locator("#dialog-close"));
  await click(
    page
      .getByRole("link", { name: "Back to Frontier Pulse", exact: true })
      .first(),
  );
  frame = await frameOf(page);
  expect((await state(frame)).cell).toBe(first.id);
  expect((await state(frame)).policy.items).toBe(4);
  expect((await session(frame)).lab.snapshotA).toEqual(baseline);
});

test("an in-place shared hash updates exact evidence while retaining the current tool mode", async ({
  page,
}) => {
  let frame = await boot(page);
  await click(frame.locator("#lab-show-scanner"));
  await frame
    .locator('#protocol-inline [data-scan-side="B"]')
    .selectOption(other.id);
  await page.goto(`/${hash(other.id, "lineage")}`);
  frame = await frameOf(page);
  await expect.poll(async () => (await state(frame)).cell).toBe(other.id);
  expect((await state(frame)).report).toBe(other.sourceId);
  expect((await state(frame)).act).toBe(5);
  expect((await session(frame)).lab.scanner).toBe(true);
  expect((await session(frame)).lab.scanA).toBe(other.id);
  expect(
    new URLSearchParams(new URL(page.url()).hash.slice(1)).get("cell"),
  ).toBe(other.id);
});

test("a new document's conflicting explicit URL wins over the saved private session", async ({
  page,
}) => {
  let frame = await boot(page);
  await click(frame.locator("#lab-show-scanner"));
  await frame
    .locator('#protocol-inline [data-scan-side="B"]')
    .selectOption(other.id);
  await page.goto(`/?campaign=shared${hash(other.id, "lineage")}`);
  frame = await frameOf(page);
  expect((await state(frame)).cell).toBe(other.id);
  expect((await state(frame)).report).toBe(other.sourceId);
  expect((await state(frame)).act).toBe(5);
  expect((await session(frame)).lab.scanner).toBe(false);
});

test("native Back and Forward restore the original evidence and parent hash", async ({
  page,
}) => {
  const frame = await boot(page);
  const source = frame.locator("#report-select");
  await source.selectOption(other.sourceId);
  await expect
    .poll(async () => (await state(frame)).report)
    .toBe(other.sourceId);
  const nextCell = (await state(frame)).cell;
  await expect
    .poll(() =>
      new URLSearchParams(new URL(page.url()).hash.slice(1)).get("cell"),
    )
    .toBe(nextCell);
  await page.goBack();
  await expect.poll(async () => (await state(frame)).cell).toBe(first.id);
  await expect
    .poll(() =>
      new URLSearchParams(new URL(page.url()).hash.slice(1)).get("cell"),
    )
    .toBe(first.id);
  await page.goForward();
  await expect.poll(async () => (await state(frame)).cell).toBe(nextCell);
  await expect
    .poll(() =>
      new URLSearchParams(new URL(page.url()).hash.slice(1)).get("cell"),
    )
    .toBe(nextCell);
});

test("keyboard-opened inspector receives exact dashboard and pricing actions", async ({
  page,
}) => {
  const frame = await boot(page);
  await frame.locator("#inspect-button").focus();
  await frame.locator("#inspect-button").press("i");
  await expect(frame.locator("#tool-dialog")).toBeVisible();
  const evidence = frame.getByRole("link", {
    name: "Open exact evidence in dashboard ↗",
  });
  await expect(evidence).toBeVisible();
  expect(
    new URL(
      (await evidence.getAttribute("href"))!,
      page.url(),
    ).searchParams.get("observation"),
  ).toBe(first.id);
  await click(evidence);
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "models",
  );
  expect(new URL(page.url()).searchParams.get("observation")).toBe(first.id);
});

test("registry price summaries retain fractional USD and native currency notes", async ({
  page,
}) => {
  const frame = await boot(page, "");
  await click(frame.locator("#frontier-reactor-core"));
  const card = frame.locator(".frontier-card").filter({
    has: frame.locator('[data-frontier-select="deepseek-v4-1-flash"]'),
  });
  await expect(card.locator(".frontier-specs")).toContainText("$1.2/MTok");
  await expect(
    card.locator(".pulse-price-date").filter({ hasText: /^Pricing checked/ }),
  ).toContainText("USD");
  const cny = frame.locator(".frontier-card").filter({
    has: frame.locator('[data-frontier-select="qwen3-8-max-0902"]'),
  });
  await expect(
    cny.locator(".pulse-price-date").filter({ hasText: /^Pricing checked/ }),
  ).toContainText("CNY");
  await expect(cny.locator(".frontier-specs")).not.toContainText("$");
});

test("backend price polling updates exact rates and registry exports without altering score evidence", async ({
  page,
}) => {
  const initial = JSON.parse(readFileSync("data/pricing/models.json", "utf8"));
  const revised = structuredClone(initial);
  const price = revised.models.find(
    (model: any) => model.modelId === "deepseek-v4-1-flash",
  );
  const now = new Date().toISOString();
  Object.assign(price, {
    input: 0.33,
    output: 1.25,
    verifiedAt: now,
    conditions: "Fixture: refreshed official weekday tier",
    stale: false,
  });
  Object.assign(price.tiers[0], {
    input: 0.33,
    output: 1.25,
    conditions: price.conditions,
  });
  revised.verifiedAt = now;
  let version = 0,
    requests = 0;
  await page.route("**/api/prices", async (route) => {
    requests += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(version ? revised : initial),
    });
  });
  const frame = await boot(page, "");
  const original = await frame.locator("#snapshot-data").textContent();
  await click(frame.locator("#frontier-reactor-core"));
  const card = frame.locator(".frontier-card").filter({
    has: frame.locator('[data-frontier-select="deepseek-v4-1-flash"]'),
  });
  await expect(card.locator(".frontier-specs")).toContainText("$1.2/MTok");
  await expect.poll(() => requests).toBeGreaterThan(0);
  version = 1;
  await expect(card.locator(".frontier-specs")).toContainText("$1.25/MTok", {
    timeout: 10_000,
  });
  await expect(card.locator(".frontier-specs")).toContainText("$0.33/MTok");
  await expect(
    card.locator(".pulse-price-date").filter({ hasText: /^Pricing checked/ }),
  ).toContainText(now.slice(0, 10));
  const downloaded = page.waitForEvent("download");
  await click(frame.locator("#frontier-export"));
  const file = await downloaded;
  const exported = JSON.parse(await readFile((await file.path())!, "utf8"));
  const release = exported.models.find(
    (model: any) => model.id === price.modelId,
  );
  expect(release.pricing).toEqual(price);
  expect(release.inputUSDPerMTok).toBe(0.33);
  expect(release.outputUSDPerMTok).toBe(1.25);
  expect(release.pricingConditions).toBe(price.conditions);
  expect(release.pricingTiers).toEqual(price.tiers);
  expect(await frame.locator("#snapshot-data").textContent()).toBe(original);
  expect((await state(frame)).pins).toEqual([]);
});

test("price polling stops on pagehide and restarts once after persisted pageshow", async ({
  page,
}) => {
  const fixture = readFileSync("data/pricing/models.json", "utf8");
  let iframeRequests = 0;
  await page.route("**/api/prices", async (route) => {
    if (route.request().frame().url().includes("/continuum/pulse.html"))
      iframeRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: fixture,
    });
  });
  const frame = await boot(page, "");
  await expect.poll(() => iframeRequests).toBeGreaterThan(0);
  await frame.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    ),
  );
  const stopped = iframeRequests;
  await page.waitForTimeout(3300);
  expect(iframeRequests).toBe(stopped);
  await frame.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
  });
  await expect.poll(() => iframeRequests).toBe(stopped + 1);
  await page.waitForTimeout(3300);
  expect(iframeRequests).toBe(stopped + 2);
});
