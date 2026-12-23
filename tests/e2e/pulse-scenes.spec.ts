import { expect, test, type Frame, type Page } from "@playwright/test";

// The scroll scenes of Frontier Pulse (public/continuum/pulse/scenes.js):
// between two chapters one picture is pinned and the scroll plays it. The
// tools, the chapter links and the facts stay what they were; without
// motion, and in the article, there are no scenes at all.

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function open(
  page: Page,
  size = DESK,
  motion: "reduce" | "no-preference" = "no-preference",
  path = "/",
) {
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: motion });
  await page.goto(path);
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  await expect(frame.locator("body")).toHaveAttribute("data-pj-lifted", /\d/);
  return frame;
}
// Scrolls to a share of scene k and waits until the picture has caught up.
async function scene(frame: Frame, k: number, share: number) {
  await frame.evaluate(
    ([k, share]) => scrollTo(0, (window as any).__PULSE_SCENES__.at(k, share)),
    [k, share],
  );
  await expect
    .poll(() =>
      frame.evaluate(() => {
        const s = (window as any).__PULSE_SCENES__.state();
        return s.p === s.goal ? [s.scene, Math.round(s.p * 100)] : null;
      }),
    )
    .toEqual([k, Math.round(share * 100)]);
}
// The words on screen: a word masked by its own line is not read yet.
const words = (frame: Frame) =>
  frame.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".scene.on .scene-stage > *")]
      .filter((n) => getComputedStyle(n).visibility === "visible")
      .map((n) => n.textContent!.trim()),
  );

test("each chapter is followed by its scene, then by the next chapter", async ({
  page,
}) => {
  const frame = await open(page);
  for (let k = 0; k < 7; k++) {
    await scene(frame, k, 0.6);
    // The chapter keeps its place while its scene plays, and only the scene
    // is on screen: neither panel, nor the tools' own controls.
    const at = () =>
      frame.evaluate(() => ({
        act: document.body.dataset.act,
        panels: [...document.querySelectorAll<HTMLElement>(".panel")].filter(
          (p) => Number(getComputedStyle(p).opacity) > 0.02,
        ).length,
        transport: getComputedStyle(document.querySelector(".transport")!)
          .visibility,
        canvas: Number(
          getComputedStyle(document.querySelector(".scene-canvas")!).opacity,
        ),
      }));
    await expect.poll(at, `scene ${k}`).toEqual({
      act: String(k),
      panels: 0,
      transport: "hidden",
      canvas: 1,
    });
    await frame.locator(".scene.on .scene-skip").click();
    await expect(frame.locator("body")).toHaveAttribute(
      "data-act",
      String(k + 1),
    );
    await expect(frame.locator(".panel.active")).toHaveCSS("opacity", "1");
    await expect(frame.locator(".transport")).toHaveCSS(
      "visibility",
      "visible",
    );
    await expect(frame.locator(".scene.on")).toHaveCount(0);
  }
});

test("the scenes state the snapshot's own facts", async ({ page }) => {
  const frame = await open(page);
  const facts = await frame.evaluate(() => {
    const { index, getState } = (window as any).__CONTINUUM__;
    const { observations, sources } = index.data;
    const has = (o: any) => o.value !== null && Number.isFinite(o.value);
    const cell = index.maps.observations.get(getState().cell);
    const cohort = observations.filter(
      (o: any) =>
        o.sourceId === cell.sourceId &&
        o.benchmarkId === cell.benchmarkId &&
        has(o),
    );
    return {
      cells: observations.length.toLocaleString("en"),
      reports: sources.length,
      empty: observations.filter((o: any) => !has(o)).length,
      number: String(cell.displayValue ?? cell.value),
      evaluation: index.maps.benchmarks.get(cell.benchmarkId).name,
      model: index.maps.models.get(cell.modelId).name,
      report: index.maps.sources.get(cell.sourceId).name,
      cohort: cohort.length,
    };
  });
  await scene(frame, 0, 0.35);
  expect(await words(frame)).toContain(facts.cells);
  await scene(frame, 0, 0.65);
  expect(await words(frame)).toContain(`${facts.reports} reports.`);
  await scene(frame, 1, 0.7);
  expect(await words(frame)).toContain(`${facts.empty} have no number.`);
  await scene(frame, 2, 0.84);
  const parts = (await words(frame)).join("\n");
  for (const part of [
    facts.number,
    facts.evaluation,
    facts.model,
    facts.report,
  ])
    expect(parts).toContain(part);
  await scene(frame, 4, 0.5);
  const stops = (await frame.locator(".sc-stop").allTextContents()).join("\n");
  for (const part of [
    facts.number,
    facts.evaluation,
    facts.model,
    facts.report,
  ])
    expect(stops).toContain(part);
  // The cutoff scene counts what it draws: at its end the line stands
  // between the fifth and the sixth result.
  await scene(frame, 6, 0.9);
  expect((await words(frame)).some((w) => /^5 of \d+ pass$/.test(w))).toBe(
    true,
  );
});

test("a scene plays backwards, and every place on the page can be found again", async ({
  page,
}) => {
  const frame = await open(page);
  await scene(frame, 1, 0.7);
  const there = await words(frame);
  await scene(frame, 1, 0.9);
  await scene(frame, 1, 0.7);
  expect(await words(frame)).toEqual(there);
  const worst = await frame.evaluate(() => {
    const w = window as any;
    const offsets = w.__CONTINUUM__.getOffsets();
    let worst = 0;
    const end = document.documentElement.scrollHeight - innerHeight;
    for (let y = 0; y <= end; y += 11) {
      const at = w.__PULSE_PLACE__(y, offsets);
      worst = Math.max(
        worst,
        Math.abs(w.__PULSE_SPOT__(at.act, at.local, offsets) - y),
      );
    }
    return worst;
  });
  expect(worst).toBeLessThan(1);
  // A new window size keeps the reader inside the scene, at the same point.
  await scene(frame, 2, 0.7);
  await page.setViewportSize({ width: 1180, height: 760 });
  await expect
    .poll(() =>
      frame.evaluate(() => {
        const s = (window as any).__PULSE_SCENES__.state();
        return [s.scene, Math.round(s.p * 100)];
      }),
    )
    .toEqual([2, 70]);
});

test("the scrubber lands where it is put, inside a scene too", async ({
  page,
}) => {
  const frame = await open(page);
  for (const value of [600, 2700, 5400]) {
    await frame.locator("#story-scrub").evaluate((node, v) => {
      const input = node as HTMLInputElement;
      input.value = String(v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
    await expect
      .poll(() =>
        frame
          .locator("#story-scrub")
          .evaluate((n) =>
            Math.round(Number((n as HTMLInputElement).value) / 10),
          ),
      )
      .toBe(value / 10);
  }
});

test("without motion, and in the article, there are no scenes", async ({
  page,
}) => {
  const frame = await open(page, DESK, "reduce");
  const heights = () =>
    frame.evaluate(() => ({
      scenes: [...document.querySelectorAll(".scene")].filter(
        (s) => (s as HTMLElement).offsetHeight > 0,
      ).length,
      act: Math.round(
        (100 * (document.querySelector(".act") as HTMLElement).offsetHeight) /
          innerHeight,
      ),
    }));
  expect(await heights()).toEqual({ scenes: 0, act: 190 });
  expect(
    await frame.evaluate(() =>
      (window as any).__PULSE_PLACE__(
        500,
        (window as any).__CONTINUUM__.getOffsets(),
      ),
    ),
  ).toBeNull();

  // Motion comes back: the scenes come in and the reader keeps the chapter.
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(3));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(heights).toEqual({ scenes: 7, act: 125 });
  await expect(frame.locator("body")).toHaveAttribute("data-act", "3");

  // The article is the page without them; back in the story they return.
  await frame.getByRole("button", { name: "Read as article" }).click();
  await expect(frame.locator("body")).toHaveClass(/read-mode/);
  expect((await heights()).scenes).toBe(0);
  await frame.getByRole("button", { name: "Interactive story" }).click();
  await expect(frame.locator("body")).not.toHaveClass(/read-mode/);
  await expect.poll(async () => (await heights()).scenes).toBe(7);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "3");
});

for (const size of [DESK, PHONE, { width: 320, height: 640 }])
  test(`no scene loses a word off the page at ${size.width}px`, async ({
    page,
  }) => {
    const frame = await open(
      page,
      size,
      "no-preference",
      "/dashboard?view=continuum",
    );
    for (let k = 0; k < 7; k++)
      for (const share of [0.3, 0.68, 0.94]) {
        await scene(frame, k, share);
        const lost = await frame.evaluate(() => {
          const out: string[] = [];
          for (const n of document.querySelectorAll<HTMLElement>(
            ".scene.on .scene-stage > *",
          )) {
            const style = getComputedStyle(n);
            // A stop of the thread that is still on its way is not read yet.
            if (style.visibility !== "visible" || Number(style.opacity) < 0.6)
              continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            for (const b of range.getClientRects())
              if (
                b.left < 0 ||
                b.right > innerWidth + 1 ||
                b.bottom > innerHeight + 1
              )
                out.push(
                  `${n.textContent!.trim().slice(0, 40)} ${Math.round(b.left)}–${Math.round(b.right)}`,
                );
          }
          return out;
        });
        expect(lost, `scene ${k} at ${share}`).toEqual([]);
      }
  });

test("the longest names and the oddest values fit, whatever cell is selected", async ({
  page,
}) => {
  const frame = await open(page, PHONE);
  const cells: string[] = await frame.evaluate(() => {
    const { data, maps } = (window as any).__CONTINUUM__.index;
    const numbers = data.observations.filter(
      (o: any) => Number.isFinite(o.value) && o.value !== null,
    );
    const longest = (of: (o: any) => string) =>
      numbers.reduce((a: any, b: any) => (of(b).length > of(a).length ? b : a))
        .id;
    return [
      longest((o) => maps.benchmarks.get(o.benchmarkId).name),
      longest((o) => maps.sources.get(o.sourceId).name),
      longest((o) => String(o.displayValue)),
    ];
  });
  for (const cell of cells) {
    await frame.evaluate(
      (id) => (window as any).__CONTINUUM__.selectCell(id, false),
      cell,
    );
    for (const [k, share] of [
      [2, 0.86],
      [3, 0.3],
      [3, 0.8],
      [4, 0.85],
    ]) {
      await scene(frame, k, share);
      const hits = await frame.evaluate(() => {
        const boxes = [
          ...document.querySelectorAll<HTMLElement>(
            ".scene.on .scene-stage > *",
          ),
        ]
          .filter(
            (n) =>
              getComputedStyle(n).visibility === "visible" &&
              Number(getComputedStyle(n).opacity) > 0.6,
          )
          .map((n) => ({
            text: n.textContent!.trim().slice(0, 40),
            box: n.getBoundingClientRect(),
          }));
        return boxes.flatMap((a, i) =>
          boxes
            .slice(i + 1)
            .filter(
              (b) =>
                Math.min(a.box.right, b.box.right) -
                  Math.max(a.box.left, b.box.left) >
                  4 &&
                Math.min(a.box.bottom, b.box.bottom) -
                  Math.max(a.box.top, b.box.top) >
                  4,
            )
            .map((b) => `${a.text} / ${b.text}`),
        );
      });
      expect(hits, `${cell}, scene ${k} at ${share}`).toEqual([]);
    }
  }
});

test("a scene covers the tools: they take no click and no focus, and a press selects nothing", async ({
  page,
}) => {
  const frame = await open(page);
  await scene(frame, 1, 0.5);
  const before = await frame.evaluate(
    () => (window as any).__CONTINUUM__.getState().cell,
  );
  for (const [x, y] of [
    [300, 300],
    [720, 450],
    [1100, 380],
  ])
    await page.mouse.click(x, y);
  expect(
    await frame.evaluate(() => (window as any).__CONTINUUM__.getState().cell),
  ).toBe(before);
  await expect(frame.locator("dialog[open]")).toHaveCount(0);
  expect(
    await frame.evaluate(
      () =>
        [
          ...document.querySelectorAll<HTMLElement>(
            ".panel button, .panel a, .panel input",
          ),
        ].filter((n) => getComputedStyle(n).visibility === "visible").length,
    ),
  ).toBe(0);
});
