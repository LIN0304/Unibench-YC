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
  path = "/pulse/studio",
) {
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: motion });
  // What the picture writes is part of what a reader reads: the labels of
  // its last frame, each with the box it takes on screen.
  await page.addInitScript(() => {
    const { fillText, fillRect, clearRect } =
      CanvasRenderingContext2D.prototype;
    const ours = (c: CanvasRenderingContext2D) =>
      (c.canvas as HTMLCanvasElement).className === "scene-canvas";
    const w = window as any;
    w.__LABELS__ = [];
    w.__LINES__ = []; // the cream upright line of the cutoff scene
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, wide, high) {
      if (ours(this) && this.fillStyle === "#ffe0c4" && wide === 3) {
        const { a, d, e, f } = this.getTransform();
        const s = Math.min(2, devicePixelRatio);
        w.__LINES__.push({
          left: (a * x + e) / s,
          right: (a * (x + wide) + e) / s,
          top: (d * y + f) / s,
          bottom: (d * (y + high) + f) / s,
        });
      }
      return fillRect.call(this, x, y, wide, high);
    };
    CanvasRenderingContext2D.prototype.clearRect = function (...a) {
      if (ours(this)) [w.__LABELS__, w.__LINES__] = [[], []];
      return clearRect.apply(this, a);
    };
    CanvasRenderingContext2D.prototype.fillText = function (t, x, y, ...rest) {
      if (ours(this) && this.globalAlpha > 0.3) {
        const m = this.measureText(t);
        const { a, b, c, d, e, f } = this.getTransform();
        const xs: number[] = [];
        const ys: number[] = [];
        for (const px of [
          x - m.actualBoundingBoxLeft,
          x + m.actualBoundingBoxRight,
        ])
          for (const py of [
            y - m.actualBoundingBoxAscent,
            y + m.actualBoundingBoxDescent,
          ]) {
            xs.push((a * px + c * py + e) / Math.min(2, devicePixelRatio));
            ys.push((b * px + d * py + f) / Math.min(2, devicePixelRatio));
          }
        w.__LABELS__.push({
          text: t,
          left: Math.min(...xs),
          right: Math.max(...xs),
          top: Math.min(...ys),
          bottom: Math.max(...ys),
        });
      }
      return fillText.call(this, t, x, y, ...rest);
    };
  });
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

const labels = (frame: Frame): Promise<string[]> =>
  frame.evaluate(() => (window as any).__LABELS__.map((l: any) => l.text));
// Everything readable in the scene, words, labels and the button: what
// leaves the window, and what runs into something else.
const clashes = (frame: Frame) =>
  frame.evaluate(() => {
    const seen = (n: HTMLElement) =>
      getComputedStyle(n).visibility === "visible" &&
      Number(getComputedStyle(n).opacity) > 0.5 &&
      n.textContent!.trim() !== "";
    const boxes: any[] = [];
    for (const n of document.querySelectorAll<HTMLElement>(
      ".scene.on .scene-stage > *",
    )) {
      if (!seen(n)) continue;
      const whole = n.matches("button");
      for (const part of n.matches(".sc-tag, .sc-stop") ? n.children : [n]) {
        const range = document.createRange();
        range.selectNodeContents(part);
        const box = (
          whole || n.matches(".sc-tag") ? part : range
        ).getBoundingClientRect();
        boxes.push({
          text: part.textContent!.trim().slice(0, 40),
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          stop: n.matches(".sc-stop"),
        });
      }
    }
    const { scene, p } = (window as any).__PULSE_SCENES__.state();
    // On the way into one cell the wall of numbers runs on behind it all.
    if (scene !== 2 || p > 0.42) boxes.push(...(window as any).__LABELS__);
    const out: string[] = [];
    boxes.forEach((a, i) => {
      // A stop of the thread that passes by is not read at the edge.
      if (
        !a.stop &&
        (a.left < -1 || a.right > innerWidth + 1 || a.bottom > innerHeight + 1)
      )
        out.push(`${a.text} leaves the window`);
      for (const b of boxes.slice(i + 1))
        if (
          !(a.stop && b.stop) &&
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3
        )
          out.push(`${a.text} / ${b.text}`);
    });
    return out;
  });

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
  await expect.poll(heights).toEqual({ scenes: 7, act: 160 });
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

for (const size of [
  DESK,
  PHONE,
  { width: 320, height: 640 },
  { width: 1024, height: 600 },
])
  test(`every word has room at ${size.width}×${size.height}`, async ({
    page,
  }) => {
    test.setTimeout(90_000); // 35 places, and the picture glides to each
    const frame = await open(
      page,
      size,
      "no-preference",
      "/dashboard?view=continuum",
    );
    for (let k = 0; k < 7; k++)
      for (const share of [0.14, 0.36, 0.62, 0.86, 0.96]) {
        await scene(frame, k, share);
        expect(await clashes(frame), `scene ${k} at ${share}`).toEqual([]);
      }
  });

// Words stand on quiet ground: where a wall of cells passes behind a
// sentence, the cells go out under it, so nothing lit runs through it.
for (const size of [DESK, PHONE, { width: 320, height: 640 }])
  test(`no cell runs through the words at ${size.width}×${size.height}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const frame = await open(page, size);
    for (const [k, shares] of [
      [0, [0.25, 0.38, 0.56, 0.62, 0.8]],
      [1, [0.25, 0.38, 0.56, 0.62, 0.8, 0.92]],
      [2, [0.14, 0.18, 0.38, 0.56, 0.92]],
    ] as const)
      for (const share of shares) {
        await scene(frame, k, share);
        const lit = await frame.evaluate(() => {
          const canvas =
            document.querySelector<HTMLCanvasElement>(".scene-canvas")!;
          const s = canvas.width / innerWidth;
          const out: [string, number][] = [];
          for (const n of document.querySelectorAll(
            ".scene.on .scene-stage > :is(.sc-title, .sc-big, .sc-read, .sc-note)",
          )) {
            if (getComputedStyle(n).visibility !== "visible") continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            const b = range.getBoundingClientRect();
            const [x, y] = [Math.max(0, b.left) * s, Math.max(0, b.top) * s];
            const wide = Math.floor(Math.min(innerWidth, b.right) * s - x);
            const high = Math.floor(Math.min(innerHeight, b.bottom) * s - y);
            if (wide < 2 || high < 2) continue;
            const { data } = canvas
              .getContext("2d")!
              .getImageData(Math.floor(x), Math.floor(y), wide, high);
            let count = 0;
            for (let i = 0; i < data.length; i += 4) {
              const light =
                0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
              if ((light * data[i + 3]) / 255 > 60) count++;
            }
            out.push([n.textContent!.trim(), count / (data.length / 4)]);
          }
          return out;
        });
        expect(lit.length, `scene ${k} at ${share} has words`).toBeGreaterThan(
          0,
        );
        for (const [text, part] of lit)
          expect(part, `scene ${k} at ${share}: ${text}`).toBeLessThan(0.06);
      }
  });

test("on a phone the cutoff line opens around the names", async ({ page }) => {
  const frame = await open(page, PHONE);
  let met = 0;
  for (const share of [0.24, 0.3, 0.36, 0.42, 0.48, 0.9]) {
    await scene(frame, 6, share);
    const { lines, cut } = await frame.evaluate(() => {
      const { __LINES__: lines, __LABELS__: labels } = window as any;
      return {
        lines: lines.length,
        cut: labels
          .filter((l: any) =>
            lines.some(
              (r: any) =>
                r.left < l.right &&
                r.right > l.left &&
                r.top < l.bottom &&
                r.bottom > l.top,
            ),
          )
          .map((l: any) => l.text),
      };
    });
    expect(lines, `the line at ${share}`).toBeGreaterThan(0);
    expect(cut, `names the line runs through at ${share}`).toEqual([]);
    met = Math.max(met, lines);
  }
  expect(met, "the line meets names on its way").toBeGreaterThan(5);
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
      numbers.find((o: any) => o.value < 0).id,
    ];
  });
  for (const cell of cells) {
    await frame.evaluate(
      (id) => (window as any).__CONTINUUM__.selectCell(id, false),
      cell,
    );
    for (const [k, share] of [
      [2, 0.84],
      [3, 0.3],
      [3, 0.8],
      [4, 0.85],
    ]) {
      await scene(frame, k, share);
      expect(await clashes(frame), `${cell}, scene ${k} at ${share}`).toEqual(
        [],
      );
    }
  }
});

test("a score is the printed one from the moment it appears", async ({
  page,
}) => {
  const frame = await open(page);
  const printed: string[] = await frame.evaluate(() => {
    const { index, getState } = (window as any).__CONTINUUM__;
    const cell = index.maps.observations.get(getState().cell);
    return index.data.observations
      .filter(
        (o: any) =>
          o.sourceId === cell.sourceId && o.benchmarkId === cell.benchmarkId,
      )
      .flatMap((o: any) => [
        String(o.displayValue ?? o.value),
        index.maps.models.get(o.modelId).name,
      ]);
  });
  // While the bars grow, nothing on screen is a number of its own.
  for (const share of [0.43, 0.46, 0.5, 0.55, 0.6, 0.7]) {
    await scene(frame, 3, share);
    for (const text of await labels(frame))
      expect(
        printed.includes(text) || /^(0|100)%?$/.test(text),
        `“${text}” at ${share}`,
      ).toBe(true);
  }
  await scene(frame, 0, 0.07);
  expect(await words(frame)).toContain("2,022");
});

test("a cell without a number is told as one, and Elo is not drawn from zero", async ({
  page,
}) => {
  const frame = await open(page);
  const [empty, elo] = await frame.evaluate(() => {
    const { data, maps } = (window as any).__CONTINUUM__.index;
    const has = (o: any) => o.value !== null && Number.isFinite(o.value);
    const beside = (o: any) =>
      data.observations.filter(
        (x: any) =>
          x.sourceId === o.sourceId &&
          x.benchmarkId === o.benchmarkId &&
          has(x),
      ).length;
    return [
      data.observations.find((o: any) => o.value === null && beside(o) > 1).id,
      data.observations.find(
        (o: any) =>
          has(o) &&
          beside(o) > 1 &&
          maps.benchmarks.get(o.benchmarkId).unit === "Elo",
      ).id,
    ];
  });
  const select = (id: string) =>
    frame.evaluate(
      (id) => (window as any).__CONTINUUM__.selectCell(id, false),
      id,
    );
  await select(empty);
  await scene(frame, 2, 0.84);
  const parts = (await words(frame)).join("\n");
  expect(parts).toContain("An empty cell, taken apart.");
  expect(parts).toMatch(/Not reported|Plotted without|Not applicable/);
  await scene(frame, 3, 0.8);
  expect((await words(frame)).join("\n")).toContain(
    "The selected cell has no number.",
  );
  await scene(frame, 4, 0.05);
  await expect(frame.locator(".sc-stop").first()).toContainText("No number");
  await select(elo);
  await scene(frame, 3, 0.8);
  expect(await labels(frame)).toContain("not from zero");
});

test("the scrubber stays under the hand, by mouse and by keyboard", async ({
  page,
}) => {
  const frame = await open(page);
  const scrub = frame.locator("#story-scrub");
  const state = () =>
    frame.evaluate(() => {
      const skip = document.querySelector(".scene.on .scene-skip");
      return {
        scene: (window as any).__PULSE_SCENES__.state().scene >= 0,
        shown: getComputedStyle(document.querySelector(".transport")!)
          .visibility,
        skip: skip ? Number(getComputedStyle(skip).opacity) : null,
      };
    });
  const box = (await scrub.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await page.mouse.down();
  for (const share of [0.05, 0.08, 0.11])
    await page.mouse.move(box.x + box.width * share, box.y + box.height / 2, {
      steps: 3,
    });
  await expect.poll(state).toEqual({ scene: true, shown: "visible", skip: 0 });
  await page.mouse.up();
  await expect.poll(state).toEqual({ scene: true, shown: "hidden", skip: 1 });

  // Seven tenths of a chapter further, by keyboard: still in a scene.
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(1, 0));
  await expect(scrub).toBeVisible();
  await page.keyboard.press("Tab");
  await scrub.focus();
  await page.keyboard.press("PageUp");
  await expect.poll(state).toEqual({ scene: true, shown: "visible", skip: 0 });
});

test("“Skip to …” reads over the brightest cell", async ({ page }) => {
  const frame = await open(page);
  await scene(frame, 1, 0.5);
  // The button stands on whatever passes behind it: its own glass has to
  // carry the words, even over the lightest cell in the field.
  const ratio = await frame.locator(".scene.on .scene-skip").evaluate((el) => {
    const cx = document.createElement("canvas").getContext("2d")!;
    const over = (ground: string, paint: string) => {
      cx.fillStyle = ground;
      cx.fillRect(0, 0, 1, 1);
      cx.fillStyle = paint;
      cx.fillRect(0, 0, 1, 1);
      const [r, g, b] = cx.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    };
    const light = (rgb: string) => {
      const [r, g, b] = rgb.match(/\d+/g)!.map((v) => {
        const c = Number(v) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(el);
    const ground = over("#ffe0c4", style.backgroundColor);
    const [a, b] = [light(over(ground, style.color)), light(ground)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(ratio).toBeGreaterThan(4.5);
});

test("“Skip to …” by keyboard takes the reader to the next headline", async ({
  page,
}) => {
  const frame = await open(page);
  await scene(frame, 3, 0.5);
  await frame.locator(".scene.on .scene-skip").focus();
  await page.keyboard.press("Enter");
  await expect(frame.locator("body")).toHaveAttribute("data-act", "4");
  await expect
    .poll(() =>
      frame.evaluate(() => {
        const at = document.activeElement!;
        return at.matches("h1, h2") && at.closest(".panel.active") !== null;
      }),
    )
    .toBe(true);
});

test("a tool reached by scrolling is the tool reached by its link", async ({
  page,
}) => {
  const frame = await open(page);
  const boxes = (k: number) =>
    frame.evaluate(async (k) => {
      await new Promise((r) => setTimeout(r, 1200));
      return [
        ...document.querySelectorAll(
          `.panel.active :is(button, h2, [role="row"], tr)`,
        ),
      ]
        .map((n) => n.getBoundingClientRect())
        .map((b) => [k, b.x, b.y, b.width, b.height].map(Math.round).join(" "));
    }, k);
  for (const k of [4, 5]) {
    await scene(frame, k - 1, 0.98);
    await frame.evaluate((k) => {
      const { getOffsets } = (window as any).__CONTINUUM__;
      const to = getOffsets()[k] + innerHeight * 0.3;
      const from = scrollY;
      for (let i = 1; i <= 24; i++)
        setTimeout(() => scrollTo(0, from + ((to - from) * i) / 24), i * 25);
    }, k);
    await expect(frame.locator("body")).toHaveAttribute("data-act", String(k));
    const scrolled = await boxes(k);
    await frame.evaluate(() => (window as any).__CONTINUUM__.go(0));
    await page.waitForTimeout(300);
    await frame.evaluate((k) => (window as any).__CONTINUUM__.go(k, 0.24), k);
    expect(scrolled.length).toBeGreaterThan(4);
    expect(scrolled).toEqual(await boxes(k));
  }
});

test("a low window keeps the plain chapters, and the tour gives the scenes time", async ({
  page,
}) => {
  const frame = await open(page, { width: 844, height: 390 });
  const tall = () =>
    frame.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>(".scene")].filter(
          (s) => s.offsetHeight > 0,
        ).length,
    );
  expect(await tall()).toBe(0);
  await page.setViewportSize(DESK);
  await expect.poll(tall).toBe(7);
  await frame.locator("#tour-button").click();
  await page.waitForTimeout(1500);
  // About a fifth of a screen a second, so that a line can be read.
  const speed = await frame.evaluate(async () => {
    const [y, t] = [scrollY, performance.now()];
    await new Promise((r) => setTimeout(r, 2000));
    return (scrollY - y) / innerHeight / ((performance.now() - t) / 1000);
  });
  await frame.locator("#tour-button").click();
  expect(speed).toBeGreaterThan(0.1);
  expect(speed).toBeLessThan(0.26);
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
