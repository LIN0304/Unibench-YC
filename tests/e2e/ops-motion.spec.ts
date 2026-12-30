import { expect, test, type Page } from "@playwright/test";

/*
 * Motion contracts for the operations workspaces (live sources, agent
 * monitor, benchmark intelligence). They check meaning, not frames: which
 * entities are highlighted, which state a command is in, and that reduced
 * motion — the system preference or the Motion switch — leaves every state
 * readable with nothing animating.
 */

type Reduced = "none" | "media" | "switch";
async function prepare(page: Page, reduced: Reduced) {
  if (reduced === "media") await page.emulateMedia({ reducedMotion: "reduce" });
  if (reduced === "switch")
    await page.addInitScript(() =>
      localStorage.setItem("unibench-motion", "reduced"),
    );
}

async function mockLive(page: Page) {
  const service = {
    running: false,
    fetched: false,
    failed: false,
    total: 0,
    hold: null as Promise<void> | null,
  };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/", "");
    let body: unknown = {};
    if (path === "refresh") {
      if (service.hold) await service.hold;
      service.running = true;
      service.fetched = true;
      body = { accepted: true };
    } else if (path === "monitor")
      body = { enabled: request.postDataJSON().enabled };
    else if (path === "status")
      body = {
        counts: { total: 2, checked: 0, changed: 0, errors: 0 },
        refresh: {
          running: service.running,
          queued: 0,
          completed: 0,
          total: service.running ? service.total : 0,
        },
        monitor: { enabled: false, intervalSeconds: 900, nextRunAt: null },
        lastEventId: 0,
        events: [],
      };
    else if (path === "sources")
      body = {
        total: 2,
        sources: ["a", "b"].map((id) => ({
          id: `fixture-${id}`,
          kind: "pricing",
          name: `Fixture source ${id}`,
          host: "example.com",
          url: `https://example.com/${id}`,
          relatedIds: [],
          state: {
            status:
              id === "a" && service.failed
                ? "error"
                : service.fetched
                  ? "changed"
                  : "pending",
            checkedAt: service.fetched ? "2026-09-12T01:00:00Z" : null,
          },
        })),
      };
    else if (path === "prices")
      body = { schemaVersion: 1, verifiedAt: "", scope: "fixture", models: [] };
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  return service;
}

for (const reduced of ["none", "media", "switch"] as const) {
  test(`fetch command states follow the real request and service (${reduced} motion)`, async ({
    page,
  }) => {
    await prepare(page, reduced);
    const service = await mockLive(page);
    // Record every acknowledgement that actually plays, by source id.
    await page.addInitScript(() => {
      const played: string[] = [];
      (window as unknown as { __acks: string[] }).__acks = played;
      document.addEventListener(
        "animationstart",
        (event) => {
          if (event.animationName !== "live-row-ack") return;
          const row = (event.target as HTMLElement).parentElement;
          played.push(row?.dataset.sourceId || "?");
        },
        true,
      );
    });
    await page.goto("/?view=live&liveTab=sources");
    await expect(page.getByTestId("live-sources")).toHaveAttribute(
      "data-connected",
      "true",
    );
    const fetch = page.getByRole("button", { name: "Fetch now", exact: true });
    await expect(fetch).toHaveAttribute("data-state", "idle");
    // Its size in the layout: a pressed button is drawn a little smaller.
    const wide = () => fetch.evaluate((el: HTMLElement) => el.offsetWidth);
    const width = await wide();

    // In flight: busy, same name and size, no invented progress.
    let release!: () => void;
    service.hold = new Promise((resolve) => (release = resolve));
    await fetch.click();
    await expect(fetch).toHaveAttribute("data-state", "requesting");
    await expect(fetch).toHaveAttribute("aria-busy", "true");
    expect(await wide()).toBe(width);
    await expect(page.locator(".live-fetch-progress")).toHaveCount(0);
    release();
    service.hold = null;

    // Running without a reported total: indeterminate, never 0%.
    await expect(fetch).toHaveAttribute("data-state", "working");
    const progress = page.getByRole("progressbar", {
      name: "Source fetch progress",
    });
    await expect(progress).toBeVisible();
    expect(await progress.evaluate((el) => el.matches(":indeterminate"))).toBe(
      true,
    );
    await expect(page.locator(".live-fetch-progress")).not.toContainText("%");

    // The service reports completion: acknowledged once, then idle again.
    service.running = false;
    service.failed = true;
    await expect(fetch).toHaveAttribute("data-state", "done", {
      timeout: 6000,
    });
    await expect(page.locator(".live-action-message")).toContainText(
      "Fetch finished",
    );
    await expect(fetch).toHaveAttribute("data-state", "idle", {
      timeout: 3000,
    });

    // Each row whose result changed is acknowledged by its own id and tone,
    // and plays once (only with motion on).
    const ack = (id: string) =>
      page.locator(`[data-source-id="${id}"] > .live-row-ack`);
    await expect(ack("fixture-a")).toHaveAttribute("data-tone", "error");
    await expect(ack("fixture-b")).toHaveAttribute("data-tone", "changed");
    // Each real change plays once (fixture-a changes twice: to "changed",
    // then to "error"); nothing plays with motion reduced.
    const played = () =>
      page.evaluate(() =>
        (window as unknown as { __acks: string[] }).__acks.slice(),
      );
    await expect
      .poll(async () => [...new Set(await played())].sort())
      .toEqual(reduced === "none" ? ["fixture-a", "fixture-b"] : []);
    // Settled, an acknowledgement never replays when its tab is shown again.
    await expect(ack("fixture-a")).not.toHaveAttribute("data-fresh", /.*/);
    const settled = await played();
    await page.getByRole("tab", { name: "API pricing" }).click();
    await page.getByRole("tab", { name: "Source ledger" }).click();
    await page.waitForTimeout(200);
    expect(await played()).toEqual(settled);
    // The acknowledgement never hides or replaces the status text.
    await expect(page.locator('[data-source-id="fixture-a"]')).toContainText(
      "Fetch failed",
    );
  });
}

test("a failed fetch request leaves an error state until the next attempt", async ({
  page,
}) => {
  await mockLive(page);
  await page.route("**/api/refresh", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Fixture service unavailable" }),
    }),
  );
  await page.goto("/?view=live");
  const fetch = page.getByRole("button", { name: "Fetch now", exact: true });
  await expect(fetch).toBeEnabled();
  await fetch.click();
  await expect(fetch).toHaveAttribute("data-state", "error");
  await expect(page.getByRole("alert")).toContainText(
    "Fixture service unavailable",
  );
  await expect(fetch).toHaveAccessibleName("Fetch now");
});

test("monitoring keeps one control width while its label flips", async ({
  page,
}) => {
  let enabled = false;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/", "");
    if (path === "monitor") enabled = route.request().postDataJSON().enabled;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        path === "status"
          ? {
              counts: { total: 0 },
              refresh: { running: false, queued: 0, completed: 0, total: 0 },
              monitor: { enabled, intervalSeconds: 900, nextRunAt: null },
              events: [],
            }
          : path === "sources"
            ? { total: 0, sources: [] }
            : path === "prices"
              ? { schemaVersion: 1, verifiedAt: "", scope: "", models: [] }
              : { enabled },
      ),
    });
  });
  await page.goto("/?view=live");
  const start = page.getByRole("button", {
    name: "Start monitoring",
    exact: true,
  });
  await expect(start).toBeEnabled();
  // Its size in the layout: a pressed button is drawn a little smaller.
  const wide = (el: HTMLElement) => el.offsetWidth;
  const before = await start.evaluate(wide);
  await start.click();
  const stop = page.getByRole("button", {
    name: "Stop monitoring",
    exact: true,
  });
  await expect(stop).toHaveAttribute("aria-pressed", "true");
  expect(await stop.evaluate(wide)).toBe(before);
});

for (const reduced of ["none", "media", "switch"] as const) {
  test(`selecting a mission step highlights exactly its declared lineage (${reduced} motion)`, async ({
    page,
  }) => {
    await prepare(page, reduced);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/?view=monitor");
    await expect(page.locator(".dag-node")).toHaveCount(8);
    await page
      .locator(".dag-node")
      .filter({ hasText: "Connect evidence" })
      .click();
    // Connect evidence waits on data and build, and unblocks verify.
    const edges = await page.evaluate(() =>
      [...document.querySelectorAll(".dag-lineage-edge")].map((el) =>
        [...el.classList].filter((c) => c.startsWith("is-")).join(" "),
      ),
    );
    expect(edges.sort()).toEqual([
      "is-downstream",
      "is-upstream",
      "is-upstream",
    ]);
    await expect(page.locator(".dag-edge.is-dimmed")).toHaveCount(
      (await page.locator(".dag-edge").count()) - 3,
    );
    await expect(page.locator(".dag-node.is-upstream")).toHaveCount(2);
    await expect(page.locator(".dag-node.is-downstream")).toHaveCount(1);
    // The same lineage in words, for reading without the diagram.
    await expect(
      page.locator(".step-contract > div").filter({ hasText: "Unblocks" }),
    ).toContainText("Challenge the result");
    // Drawn once per selection; under reduced motion it is simply present.
    const draw = await page
      .locator(".dag-lineage-edge")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(draw).toBe(reduced === "none" ? "dag-lineage-draw" : "none");
    // Rapid reselection: the last selection owns the highlight.
    for (const title of ["Map evidence", "Verify result", "Package handoff"])
      await page.locator(".dag-node").filter({ hasText: title }).click();
    await expect(page.locator(".dag-lineage-edge")).toHaveCount(1);
    await expect(page.locator(".dag-lineage-edge")).toHaveClass(/is-upstream/);
  });
}

test("running dashes and glow stop while the simulation is paused or failed", async ({
  page,
}) => {
  await page.goto("/?view=monitor");
  await expect(page.locator(".dag-node")).toHaveCount(8);
  await page.clock.install();
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await page.clock.runFor(2900);
  const motion = () =>
    page.evaluate(() => ({
      dashes: [...document.querySelectorAll(".dag-edge.running > path")].map(
        (el) => getComputedStyle(el).animationPlayState,
      ),
      glow: [...document.querySelectorAll(".dag-node.running")].map(
        (el) => getComputedStyle(el).animationName,
      ),
    }));
  const playing = await motion();
  expect(playing.dashes.length).toBeGreaterThan(0);
  expect(playing.dashes.every((state) => state === "running")).toBe(true);
  await page
    .getByRole("button", { name: "Pause simulation", exact: true })
    .click();
  await expect
    .poll(async () => {
      const paused = await motion();
      return (
        paused.dashes.every((state) => state === "paused") &&
        paused.glow.every((name) => name === "none")
      );
    })
    .toBe(true);
  await page
    .getByRole("button", { name: "Resume simulation", exact: true })
    .click();
  await page.getByRole("button", { name: "Inject failure" }).click();
  await expect(page.locator(".dag-node.failed")).toHaveCount(1);
  await expect
    .poll(async () =>
      (await motion()).dashes.every((state) => state === "paused"),
    )
    .toBe(true);
});

for (const reduced of ["none", "media", "switch"] as const) {
  test(`research records keep identity across filters and tabs share one indicator (${reduced} motion)`, async ({
    page,
  }) => {
    await prepare(page, reduced);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/dashboard?view=reviews&review=weirdml-v2");
    await expect(
      page.getByRole("heading", { name: "Trust has a version." }),
    ).toBeVisible();
    await expect(page.locator(".rv-tabs")).toHaveAttribute(
      "data-indicator",
      /placed|ready/,
    );
    const rows = page.locator(".rv-record");
    await expect(rows).toHaveCount(16);
    // Count row animations as they are created, independent of timing.
    await page.evaluate(() => {
      const record = window as unknown as { rowAnimations: number };
      record.rowAnimations = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        if (this.classList.contains("rv-record")) record.rowAnimations++;
        return animate.apply(this, args);
      };
    });
    const search = page.getByRole("textbox", {
      name: "Search research records",
    });
    await search.fill("weirdml");
    await expect(rows).toHaveCount(2);
    const animating = await page.evaluate(
      () => (window as unknown as { rowAnimations: number }).rowAnimations,
    );
    if (reduced === "none") expect(animating).toBeGreaterThan(0);
    else expect(animating).toBe(0);
    // Row identity is the record id, never the position.
    expect(
      await rows.evaluateAll((els) =>
        els.every(
          (el) =>
            (el as HTMLElement).dataset.rowKey ===
            (el as HTMLElement).dataset.researchId,
        ),
      ),
    ).toBe(true);
    await page.getByRole("tab", { name: "Local review plan" }).click();
    await expect(page.locator(".rv-tabs")).toHaveAttribute(
      "data-indicator",
      /placed|ready/,
    );
    // Rows and the dossier settle fully readable.
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll(".rv-record, .rv-inspector")].every(
            (el) => getComputedStyle(el).opacity === "1",
          ),
        ),
      )
      .toBe(true);
  });
}
