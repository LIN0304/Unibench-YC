import { expect, test, type Frame, type Page } from "@playwright/test";

// The Journal's Inside Frontier Pulse essays quote the story. These checks
// hold the Field, Absence and Context essays' examples to the story as it
// renders, so an essay and its chapter cannot drift apart unnoticed. The
// field's release radar and rail are checked here too.

async function studio(page: Page): Promise<Frame> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=continuum");
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  return frame;
}
const nextFrame = (frame: Frame) =>
  frame.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
// The home page is the story itself; the studio drops the radar.
async function home(
  page: Page,
  { width = 1440, height = 900, reduce = true } = {},
): Promise<Frame> {
  await page.setViewportSize({ width, height });
  if (reduce) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pulse/studio");
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  return frame;
}
const turn = (beam: string) => ((parseFloat(beam) % 360) + 360) % 360;

test("the field's release rail says what the snapshot holds for each release", async ({
  page,
}) => {
  const frame = await studio(page);
  const rows = frame.locator("#frontier-rail > button");
  await expect(rows).toHaveCount(8);
  // Each row shows the story's own label, and rows with cells are marked.
  for (const row of await rows.all()) {
    const label = row.locator("small");
    await expect(label).toBeVisible();
    const text = (await label.textContent())!.trim();
    expect(text).toMatch(/^(\d+ evidence cells|registry only)$/);
    await expect(row).toHaveAttribute(
      "data-evidence",
      /^\d/.test(text) ? "cells" : "registry",
    );
  }
  // Beside the name in the list. On a phone the releases are a strip of marks,
  // and one line under it names the chosen one. Rows never overlap.
  for (const width of [1440, 1024, 440]) {
    await page.setViewportSize({ width, height: 800 });
    await nextFrame(frame);
    const layout = await frame.evaluate(() =>
      [...document.querySelectorAll("#frontier-rail > button")].map((row) => {
        const box = row.getBoundingClientRect();
        const name = row.querySelector("b")!.getBoundingClientRect();
        const label = row.querySelector("small")!.getBoundingClientRect();
        return {
          top: box.top,
          bottom: box.bottom,
          left: box.left,
          right: box.right,
          chosen: row.classList.contains("selected"),
          // The label beside the name, on its line.
          beside: label.left >= name.right - 0.5 && label.top < name.bottom,
          name: name.top,
          label: label.bottom,
          end: label.right,
        };
      }),
    );
    expect(layout.filter((row) => row.chosen)).toHaveLength(1);
    layout.forEach((row, i) => {
      if (width > 760)
        expect(row.label).toBeLessThanOrEqual(row.bottom + 0.5);
      else if (row.chosen)
        expect(row.name).toBeGreaterThanOrEqual(
          Math.max(...layout.map((other) => other.bottom)) - 0.5,
        );
      if (width > 760 || row.chosen) {
        expect(row.beside).toBe(true);
        expect(row.end).toBeLessThanOrEqual(width);
      }
      const last = layout[i - 1];
      if (i)
        expect(
          Math.max(row.top - last.bottom, row.left - last.right),
        ).toBeGreaterThanOrEqual(-0.5);
    });
  }
});

test("the Context essay's worked example is the story's own", async ({
  page,
}) => {
  const frame = await studio(page);
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(3));
  await expect(frame.locator("body")).toHaveAttribute("data-act", "3");

  // Tint places a cell within its own row: Claude Opus 4.7 is the strongest
  // BankerToolBench cell and the faintest BrowseComp cell.
  const rows = await frame.evaluate(() =>
    [...document.querySelectorAll("#matrix tbody tr")]
      .slice(0, 2)
      .map((row) => {
        const cells = [...row.querySelectorAll<HTMLElement>("td button")];
        const fill = (cell: HTMLElement) =>
          parseFloat(cell.style.getPropertyValue("--cell-fill"));
        const claude = cells.find((cell) =>
          cell.getAttribute("aria-label")!.startsWith("Claude Opus 4.7;"),
        )!;
        return {
          evaluation: row.querySelector("td")!.textContent,
          claude: fill(claude),
          fills: cells.map(fill),
        };
      }),
  );
  expect(rows.map((row) => row.evaluation)).toEqual([
    "BankerToolBench",
    "BrowseComp",
  ]);
  expect(rows[0].claude).toBe(Math.max(...rows[0].fills));
  expect(rows[1].claude).toBe(Math.min(...rows[1].fills));

  // The scanner opens on the selected cell and its cohort's next cell.
  await frame.locator("#lab-show-scanner").click();
  const scan = frame.locator("#protocol-inline");
  await expect(scan).toBeVisible();
  await expect(scan.locator('[data-scan-side="A"] option:checked')).toHaveText(
    "Claude Opus 4.7 · BankerToolBench · 81.3",
  );
  await expect(scan.locator('[data-scan-side="B"] option:checked')).toHaveText(
    "Gemini 3.1 Pro · BankerToolBench · 67.0",
  );
  await expect(scan.locator(".scan-summary")).toContainText(
    /6 same recorded\s*2 different\s*3 not established/i,
  );
  const states = await scan
    .locator(".scan-row")
    .evaluateAll((list) =>
      list.map(
        (row) =>
          `${row.querySelector("th")!.textContent}: ${["same", "different", "unknown"].find((state) => row.classList.contains(state))}`,
      ),
    );
  expect(states).toEqual([
    "Source report: same",
    "Evaluation identity: same",
    "Recorded protocol label: same",
    "Metric unit: same",
    "Metric direction: same",
    "Original conditions: different",
    "Model configuration: different",
    "Recorded result date: same",
    "Harness version: unknown",
    "Dataset / split: unknown",
    "Tool policy: unknown",
  ]);
  // The two conditions differ only in the chart column each value came from.
  const [a, b] = await scan
    .locator(".scan-row", { hasText: "Original conditions" })
    .locator("td")
    .allTextContents();
  const columnA = "Source column: Opus 4.7. ";
  const columnB = "Source column: Gemini 3.1 Pro. ";
  expect(a.startsWith(columnA)).toBe(true);
  expect(b.startsWith(columnB)).toBe(true);
  expect(a.slice(columnA.length)).toBe(b.slice(columnB.length));
});

test("the Absence essay's counts and dashes are the story's own", async ({
  page,
}) => {
  const frame = await studio(page);
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(2));
  await expect(frame.locator("body")).toHaveAttribute("data-act", "2");
  // The two fields' counts are the Journal's numeric and missing figures.
  await expect(frame.locator(".coverage-big:not(.missing) strong")).toHaveText(
    "1,664",
  );
  await expect(frame.locator(".coverage-big.missing strong")).toHaveText("358");
  await expect(frame.locator(".gap-footer small")).toHaveText(
    "Uncaptured combinations are separate and not fabricated.",
  );
  // Selecting a count highlights that kind, as the filter does.
  await frame.locator(".coverage-big.missing").click();
  await expect(
    frame.locator('.filter-row [data-kind="missing"]'),
  ).toHaveAttribute("aria-pressed", "true");

  // A pair the DeepSeek V4.1 Flash report has no cell for shows as a dash in
  // Context's matrix.
  await frame.evaluate(() =>
    (window as any).__CONTINUUM__.selectReport(
      "deepseek-v4-1-flash-2026-09-10",
    ),
  );
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(3));
  await expect(frame.locator("body")).toHaveAttribute("data-act", "3");
  await expect(
    frame.locator('#matrix span[title="No captured combination"]').first(),
  ).toHaveText("—");
});

test("Context's table shows its page of evaluations at laptop heights", async ({
  page,
}) => {
  // Six evaluations to a page; short screens slim the chapter's chrome so
  // the table, not the heading, gets the height.
  for (const [width, height, rows] of [
    [1440, 900, 6],
    [1366, 768, 5],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/dashboard?view=continuum");
    const element = page.locator('iframe[title="Frontier Pulse"]');
    const frame = (await (await element.elementHandle())!.contentFrame())!;
    await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
    await frame.evaluate(() => (window as any).__CONTINUUM__.go(3));
    await expect(frame.locator("body")).toHaveAttribute("data-act", "3");
    await expect(frame.locator("#matrix-summary")).toContainText(
      "6 / 10 evaluations",
    );
    const visible = await frame.evaluate(() => {
      const matrix = document.querySelector("#matrix")!;
      const box = matrix.getBoundingClientRect();
      return [...matrix.querySelectorAll("tbody tr")].filter(
        (row) => row.getBoundingClientRect().bottom <= box.bottom + 1,
      ).length;
    });
    expect(visible, `${width}×${height}`).toBeGreaterThanOrEqual(rows);
  }
});

test("the field's release radar names the rail's releases in full, in the rail's order", async ({
  page,
}) => {
  const frame = await home(page);
  const radar = frame.locator("#frontier-reactor.pj-radar");
  await expect(radar).toBeVisible();
  await expect(radar.locator(".reactor-node")).toHaveCount(8);
  const read = () =>
    frame.evaluate(() => {
      const radar = document.querySelector<HTMLElement>("#frontier-reactor")!;
      const box = radar.getBoundingClientRect();
      const cx = box.left + box.width / 2,
        cy = box.top + box.height / 2;
      const core = radar
        .querySelector("#frontier-reactor-core")!
        .getBoundingClientRect();
      const rows = [...document.querySelectorAll("#frontier-rail > button")];
      return {
        core: Math.hypot(
          core.left + core.width / 2 - cx,
          core.top + core.height / 2 - cy,
        ),
        beam: radar.style.getPropertyValue("--pj-beam"),
        sweep: getComputedStyle(radar.querySelector(".pj-radar-sweep")!)
          .animationName,
        nodes: [...radar.querySelectorAll<HTMLElement>(".reactor-node")].map(
          (node, i) => {
            const at = node.getBoundingClientRect();
            const label = node.querySelector("span")!;
            const row = rows[i];
            return {
              id: node.dataset.frontierSelect,
              rowId: row?.getAttribute("data-frontier-select"),
              name: label.textContent,
              rowName: row?.querySelector("b")?.textContent,
              status: getComputedStyle(label, "::after").content,
              rowStatus: row?.querySelector("small")?.textContent,
              evidence: node.dataset.evidence,
              rowEvidence: row?.getAttribute("data-evidence"),
              x: at.left + at.width / 2 - cx,
              y: at.top + at.height / 2 - cy,
              named: getComputedStyle(label).opacity === "1",
              selected: node.classList.contains("selected"),
            };
          },
        ),
      };
    });
  const rest = await read();
  // Each node is the rail's release in the same place, named in full with
  // what the snapshot holds for it.
  for (const node of rest.nodes) {
    expect(node.id).toBe(node.rowId);
    expect(node.name).toBe(node.rowName);
    expect(node.status).toBe(JSON.stringify(` · ${node.rowStatus}`));
    expect(node.evidence).toBe(node.rowEvidence);
  }
  expect(rest.nodes.filter((node) => node.evidence === "cells").length).toBeGreaterThan(0);
  // One ring, clockwise from the top in the rail's order, around a centred
  // core (which the reference's reduced-motion rule used to displace).
  const radius = Math.hypot(rest.nodes[0].x, rest.nodes[0].y);
  rest.nodes.forEach((node, i) => {
    expect(Math.hypot(node.x, node.y)).toBeCloseTo(radius, 0);
    const angle = ((Math.atan2(node.x, -node.y) * 180) / Math.PI + 360) % 360;
    expect(Math.abs(((angle - i * 45 + 540) % 360) - 180)).toBeLessThan(2);
  });
  expect(rest.core).toBeLessThan(1);
  // Its centre counts the whole registry, as the Field essay says.
  await expect(frame.locator("#frontier-reactor-core b")).toHaveText(
    (await frame.locator("#frontier-count").textContent())!.trim(),
  );
  // Without motion there is no sweep; the selected release alone is named,
  // and the beam points at it.
  expect(rest.sweep).toBe("none");
  const selected = rest.nodes.findIndex((node) => node.selected);
  expect(rest.nodes.map((node) => node.named)).toEqual(
    rest.nodes.map((_, i) => i === selected),
  );
  expect(turn(rest.beam)).toBe(selected * 45);

  // Pointing at a rail row names its release on the radar instead.
  await frame.locator("#frontier-rail > button").nth(6).hover();
  await expect(frame.locator(".reactor-node").nth(6)).toHaveClass(/pj-hot/);
  const hovered = await read();
  expect(hovered.nodes.map((node) => node.named)).toEqual(
    hovered.nodes.map((_, i) => i === 6),
  );
  expect(turn(hovered.beam)).toBe(270);
  // Selecting on the radar selects the same release in the rail.
  await frame.locator(".reactor-node").nth(7).click();
  await frame.locator(".hero-title").hover();
  await expect(frame.locator("#frontier-rail > button").nth(7)).toHaveClass(/selected/);
  expect(turn((await read()).beam)).toBe(315);
});

test("the radar's sweep pings each release as it passes, and the rail's highlight follows the selection", async ({
  page,
}) => {
  const frame = await home(page, { reduce: false });
  await expect(frame.locator("body")).toHaveAttribute("data-pj-motion", "on");
  const timing = () =>
    frame.evaluate(async () => {
      const radar = document.querySelector("#frontier-reactor")!;
      await Promise.all(radar.getAnimations({ subtree: true }).map((run) => run.ready));
      const named = (run: Animation, name: string) =>
        (run as CSSAnimation).animationName === name;
      const sweep = radar
        .querySelector(".pj-radar-sweep")!
        .getAnimations()
        .find((run) => named(run, "pj-sweep"))!;
      const { duration, iterations } = sweep.effect!.getTiming();
      return {
        duration,
        iterations,
        pings: [...radar.querySelectorAll(".reactor-node")].map((node) => {
          const ping = node
            .getAnimations({ subtree: true })
            .find((run) => named(run, "pj-ping"))!;
          return {
            lag: Math.abs(Number(ping.startTime) - Number(sweep.startTime)),
            at: Number(ping.effect!.getTiming().delay) / Number(duration),
          };
        }),
      };
    });
  // The sweep circles for good; the ping of the release at 1/8 of the turn
  // flashes 1/8 of a period after the sweep sets out, and so on round.
  const first = await timing();
  expect(first.iterations).toBe(Infinity);
  expect(first.pings.map((ping) => ping.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => i / 8));
  for (const ping of first.pings) expect(ping.lag).toBeLessThan(1);
  // The radar is below the fold, and the page's own scroll brings it up: a
  // scroll inside the chapter would be taken back to where the page is.
  const node = frame.locator(".reactor-node").nth(3);
  await page.mouse.move(720, 450);
  await expect
    .poll(async () => {
      const box = (await node.boundingBox())!;
      if (box.y + box.height < 800) return true;
      await page.mouse.wheel(0, 300);
      return false;
    })
    .toBe(true);
  // The story redraws the nodes on a new selection; their pings keep time.
  await node.click();
  await expect(frame.locator(".reactor-node").nth(3)).toHaveClass(/selected/);
  for (const ping of (await timing()).pings) expect(ping.lag).toBeLessThan(1);
  // One highlight comes to rest on the selected row.
  await expect
    .poll(() =>
      frame.evaluate(() => {
        const rail = document.querySelector<HTMLElement>("#frontier-rail")!;
        const row = rail.querySelector<HTMLElement>(":scope > button.selected")!;
        const mark = getComputedStyle(rail, "::before");
        return [mark.translate, mark.width, mark.height].join(" / ") ===
          `${row.offsetLeft}px ${row.offsetTop}px / ${row.offsetWidth}px / ${row.offsetHeight}px`;
      }),
    )
    .toBe(true);
});

test("the field keeps its figures clear of its promise on short screens", async ({
  page,
}) => {
  for (const [width, height] of [
    [1280, 720],
    [1024, 640],
    [1366, 768],
  ] as const) {
    const frame = await home(page, { width, height });
    // The first screen is the promise, its two actions and the galaxy: whole,
    // and nothing over them.
    const promise = await frame.evaluate(() =>
      ["#hero-title, .hero-title", ".hero-note p", ".pj-cta", ".pj-door"].filter(
        (selector) => {
          const part = document.querySelector<HTMLElement>(selector)!;
          const box = part.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + Math.min(40, box.width / 2),
            box.top + box.height / 2,
          );
          return (
            box.bottom >
              document.querySelector(".transport")!.getBoundingClientRect()
                .top ||
            !(hit && (part.contains(hit) || hit.contains(part)))
          );
        },
      ),
    );
    expect(promise, `${width}×${height}`).toEqual([]);
    await expect(
      frame.getByRole("link", { name: "Explore the dashboard" }),
    ).toBeVisible();
    // The figures come up under it as the reader scrolls.
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, height * 0.6);
    await expect
      .poll(() =>
        frame
          .locator(".hero-stats b")
          .first()
          .evaluate((figure) =>
            Number(getComputedStyle(figure.parentElement!).opacity),
          ),
      )
      .toBe(1);
    const covered = await frame.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".hero-stats b")]
        .filter((figure) => {
          const box = figure.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height * 0.25,
          );
          return !figure.contains(hit);
        })
        .map((figure) => figure.textContent),
    );
    expect(covered, `${width}×${height}`).toEqual([]);
  }
});
