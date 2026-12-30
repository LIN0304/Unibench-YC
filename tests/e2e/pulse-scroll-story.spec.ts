import { expect, test, type Frame, type Page } from "@playwright/test";

// What the scroll does inside a chapter of Frontier Pulse
// (public/continuum/pulse/chapters.js) and between a chapter and its scene
// (the hand-overs of scenes.js): the tool's own data plays, nothing the
// reader chose changes, and at rest every chapter is only the tool.

const DESK = { width: 1440, height: 900 };

async function open(
  page: Page,
  size = DESK,
  motion: "reduce" | "no-preference" = "no-preference",
) {
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: motion });
  // The labels and the squares of the picture's last frame, and the plan's squares.
  await page.addInitScript(() => {
    const w = window as any;
    const proto = CanvasRenderingContext2D.prototype;
    const { fillText, fillRect, fill, stroke, clearRect } = proto;
    const { beginPath, moveTo, lineTo } = proto;
    const is = (c: CanvasRenderingContext2D, name: string) =>
      (c.canvas as HTMLCanvasElement).className.split(" ").includes(name);
    const spot = (c: CanvasRenderingContext2D, points: [number, number][]) => {
      const { a, d, e, f } = c.getTransform();
      const s = Math.min(2, devicePixelRatio);
      const xs = points.map(([x]) => (a * x + e) / s);
      const ys = points.map(([, y]) => (d * y + f) / s);
      return {
        color: String(c.fillStyle),
        alpha: c.globalAlpha,
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      };
    };
    let path: [number, number][] = [];
    w.__TEXT__ = [];
    w.__DOTS__ = [];
    w.__BEAMS__ = 0; // light and lines: everything drawn as a box
    w.__CALLS__ = { full: 0, open: 0, said: "" };
    proto.clearRect = function (...a) {
      if (is(this, "scene-canvas"))
        [w.__TEXT__, w.__DOTS__, w.__BEAMS__] = [[], [], 0];
      return clearRect.apply(this, a);
    };
    proto.fillText = function (t, x, y, ...rest) {
      if (is(this, "scene-canvas") && this.globalAlpha > 0.3)
        w.__TEXT__.push(t);
      if (is(this, "pj-sc-calls")) w.__CALLS__.said = t;
      return fillText.call(this, t, x, y, ...rest);
    };
    proto.fillRect = function (...a) {
      if (is(this, "scene-canvas")) w.__BEAMS__++;
      return fillRect.apply(this, a);
    };
    // A mark is the filled path of a cell; its shade, the lower half, is not one.
    proto.beginPath = function () {
      if (is(this, "scene-canvas")) path = [];
      return beginPath.call(this);
    };
    proto.moveTo = function (x, y) {
      if (is(this, "scene-canvas")) path.push([x, y]);
      return moveTo.call(this, x, y);
    };
    proto.lineTo = function (x, y) {
      if (is(this, "scene-canvas")) path.push([x, y]);
      return lineTo.call(this, x, y);
    };
    // A planned call is a filled cell, a retry the outline of one.
    proto.fill = function (...a: any[]) {
      if (is(this, "scene-canvas") && path.length === 6)
        w.__DOTS__.push(spot(this, path));
      if (is(this, "pj-sc-calls")) w.__CALLS__.full++;
      return (fill as any).apply(this, a);
    };
    proto.stroke = function (...a: any[]) {
      if (is(this, "pj-sc-calls")) w.__CALLS__.open++;
      return (stroke as any).apply(this, a);
    };
    // Giving a canvas its size is how the plan starts a new drawing.
    const size = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      "width",
    )!;
    Object.defineProperty(HTMLCanvasElement.prototype, "width", {
      ...size,
      set(value) {
        if (this.className === "pj-sc-calls")
          w.__CALLS__ = { full: 0, open: 0, said: "" };
        size.set!.call(this, value);
      },
    });
  });
  await page.goto("/pulse/studio");
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  await expect(frame.locator("body")).toHaveAttribute("data-pj-lifted", /\d/);
  return frame;
}

// Scrolls to a share of chapter k's own hold and lets the page draw.
const chapter = (frame: Frame, k: number, share: number) =>
  frame.evaluate(
    ([k, share]) =>
      new Promise<void>((done) => {
        const w = window as any;
        const offsets = w.__CONTINUUM__.getOffsets();
        const last = document.documentElement.scrollHeight - innerHeight;
        scrollTo(
          0,
          k === 7
            ? offsets[7] + share * (last - offsets[7])
            : (w.__PULSE_SPOT__(k, share * 0.8, offsets) ?? offsets[k]),
        );
        setTimeout(() => requestAnimationFrame(() => done()), 120);
      }),
    [k, share],
  );
const text = (frame: Frame): Promise<string[]> =>
  frame.evaluate(() => (window as any).__TEXT__);
// What the reader has chosen, as the story itself keeps it; the chapter is the scroll's own.
const choices = (frame: Frame) =>
  frame.evaluate(() => {
    const { hash, display } = (window as any).__CONTINUUM__.exportSession();
    const kept = new URLSearchParams(hash.replace(/^#/, ""));
    for (const key of ["act", "a", "at"]) kept.delete(key);
    return `${kept} ${JSON.stringify(display)}`;
  });

test("a chapter rests as the tool alone, plays while it is read, and rests again", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const frame = await open(page);
  for (let k = 0; k < 7; k++) {
    await chapter(frame, k, 0);
    await expect(frame.locator("body")).toHaveAttribute("data-act", String(k));
    const rest = () =>
      frame.evaluate(() => ({
        text: (window as any).__TEXT__.length,
        shown: Number(
          getComputedStyle(document.querySelector(".scene-canvas")!).opacity,
        ),
        lit: document.querySelectorAll("[data-sc-lit]").length,
      }));
    await expect
      .poll(rest, `chapter ${k} at rest`)
      .toEqual({ text: 0, shown: 0, lit: 0 });
    const before = await choices(frame);
    await chapter(frame, k, 0.5);
    if (k)
      await expect
        .poll(
          () =>
            frame.evaluate(
              () =>
                (window as any).__DOTS__.length +
                (window as any).__BEAMS__ +
                document.querySelectorAll("[data-sc-lit]").length,
            ),
          `chapter ${k} plays`,
        )
        .toBeGreaterThan(0);
    // The words of the tool stand where they were: only marks move.
    await expect(frame.locator(".panel.active")).toHaveCSS("opacity", "1");
    expect(await choices(frame), `chapter ${k} keeps the choices`).toBe(before);
    await chapter(frame, k, 0);
    await expect
      .poll(rest, `chapter ${k} rests again`)
      .toEqual({ text: 0, shown: 0, lit: 0 });
  }
});

test("Origins reads every report, and the count is the snapshot's", async ({
  page,
}) => {
  const frame = await open(page);
  const { totals, all } = await frame.evaluate(() => {
    const { data, bySource } = (window as any).__CONTINUUM__.index;
    return {
      totals: [...bySource.values()].map((rows: any) => rows.length),
      all: data.observations.length,
    };
  });
  const seen = new Set<string>();
  for (const share of [0.12, 0.3, 0.5, 0.7, 0.92]) {
    await chapter(frame, 1, share);
    const [read, of] = await text(frame);
    expect(of).toBe(`of ${all.toLocaleString("en")} cells read`);
    seen.add(read);
  }
  expect(seen.size, "the count goes up as the reader scrolls").toBe(5);
  expect(Math.max(...[...seen].map((n) => Number(n.replace(",", ""))))).toBe(
    all,
  );
  expect(totals.reduce((a: number, b: number) => a + b, 0)).toBe(all);
});

test("Absence names each kind of empty cell while it is lit", async ({
  page,
}) => {
  const frame = await open(page);
  const lit = () =>
    frame.evaluate(() =>
      [...document.querySelectorAll("[data-sc-lit]")].map((n) =>
        n.textContent!.trim(),
      ),
    );
  await chapter(frame, 2, 0.3);
  await expect.poll(async () => (await lit())[0]).toMatch(/^1,664/);
  for (const [share, words] of [
    [0.5, "296 not reported"],
    [0.68, "60 plotted without a number"],
    [0.83, "2 not applicable"],
  ] as const) {
    await chapter(frame, 2, share);
    await expect.poll(async () => (await lit()).at(-1)).toBe(words);
    expect((await lit())[0]).toMatch(/^358/);
  }
});

test("Compare opens the recorded gap to the best result, in either direction", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const frame = await open(page);
  // One evaluation where higher is better, one where lower is.
  const picks: { cell: string; gaps: string[] }[] = await frame.evaluate(() => {
    const { data, maps } = (window as any).__CONTINUUM__.index;
    const rows = new Map<string, any[]>();
    for (const o of data.observations) {
      const key = `${o.sourceId}|${o.benchmarkId}`;
      rows.set(key, [...(rows.get(key) ?? []), o]);
    }
    const places = (o: any) =>
      (String(o.displayValue ?? o.value).split(".")[1] ?? "").replace(
        /\D.*$/,
        "",
      ).length;
    return ["higher", "lower"].flatMap((direction) => {
      const found = [...rows.values()].find(
        (list) =>
          list.length > 2 &&
          list.length < 7 &&
          list.every((o) => typeof o.value === "number" && o.value > 0) &&
          new Set(list.map((o) => o.value)).size === list.length &&
          maps.benchmarks.get(list[0].benchmarkId).direction === direction,
      );
      if (!found) return [];
      const best = found.reduce((a, b) =>
        (direction === "lower" ? b.value < a.value : b.value > a.value) ? b : a,
      );
      const unit = maps.benchmarks.get(best.benchmarkId).unit;
      return [
        {
          cell: best.id,
          gaps: found
            .filter((o) => o !== best)
            .map((o) => {
              const d = o.value - best.value;
              return `${d > 0 ? "+" : "\u2212"}${Math.abs(d).toFixed(Math.max(places(o), places(best)))}${unit === "%" ? " pts" : ""}`;
            })
            .sort(),
        },
      ];
    });
  });
  expect(picks.length).toBeGreaterThan(0);
  for (const { cell, gaps } of picks) {
    await frame.evaluate(
      (id) => (window as any).__CONTINUUM__.selectCell(id, false),
      cell,
    );
    await chapter(frame, 4, 0);
    await expect(frame.locator("#comparison-chart .bar-row")).not.toHaveCount(
      0,
    );
    await chapter(frame, 4, 0.95);
    await expect.poll(async () => (await text(frame)).sort()).toEqual(gaps);
  }
});

test("the workflow follows the scroll until the reader picks a step", async ({
  page,
}) => {
  const frame = await open(page);
  const step = () => frame.locator("#workflow-title").textContent();
  await chapter(frame, 6, 0);
  await expect.poll(step).toBe("Intent");
  await chapter(frame, 6, 0.95);
  await expect.poll(step).toBe("Commit");
  await expect(frame.locator("#run-status")).toHaveText(/idle/i); // reading is not running
  await chapter(frame, 6, 0);
  await expect.poll(step).toBe("Intent");
  await frame.locator('.workflow-node[data-step="2"]').click();
  await expect.poll(step).toBe("Route");
  await chapter(frame, 6, 0.95);
  await page.waitForTimeout(200);
  expect(await step()).toBe("Route");
});

test("the plan draws one cell for each call", async ({ page }) => {
  const frame = await open(page);
  await chapter(frame, 7, 0);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
  const calls = () =>
    frame.evaluate(() => {
      const { full, open } = (window as any).__CALLS__;
      const [planned, most] = [
        ...document.querySelectorAll(".policy-stats .policy-stat b"),
      ]
        .slice(1)
        .map((n) => Number(n.textContent!.replace(/\D/g, "")));
      return full === planned && full + open === most ? full : 0;
    });
  await expect.poll(calls).toBeGreaterThan(0);
  const first = await calls();
  await frame.locator('[data-policy="items"]').first().fill("100");
  await expect.poll(calls).toBeGreaterThan(first);
  await frame.locator('[data-policy-preset="redundant"]').click();
  await expect.poll(calls).toBeGreaterThan(300);
  // Scrolled on, the planned calls run one after another with the reader's own numbers.
  await chapter(frame, 7, 0.5);
  await expect
    .poll(() => frame.evaluate(() => (window as any).__CALLS__.said))
    .toMatch(/^Call [\d,]+ of [\d,]+ · [\d,.]+ s · \$[\d.]+$/);
});

test("values land on the dots of the next chapter", async ({ page }) => {
  const frame = await open(page);
  await frame.evaluate(() => {
    const w = window as any;
    scrollTo(0, w.__PULSE_SCENES__.at(3, 0.8));
  });
  await page.waitForTimeout(400);
  // The last of the landing: the dots are down and the panel comes up under them.
  await frame.evaluate(() => {
    const w = window as any;
    const end = w.__PULSE_SCENES__.at(3, 1);
    const next = w.__CONTINUUM__.getOffsets()[4];
    scrollTo(0, end + 0.2 * (next - end));
  });
  const off = () =>
    frame.evaluate(() => {
      const w = window as any;
      const panel = document.querySelectorAll<HTMLElement>(".panel")[4];
      const base = panel.getBoundingClientRect();
      const bars = [...panel.querySelectorAll(".bar-fill")].map((n) =>
        n.getBoundingClientRect(),
      );
      const far = bars.map((bar) => {
        const y = bar.top - base.top + bar.height / 2;
        const row = w.__DOTS__.filter(
          (r: any) => r.alpha > 0.5 && r.bottom > y - 6 && r.top < y + 6,
        );
        if (row.length < 2) return 999;
        // The line starts at the zero; the middle of its last dot is the value.
        const left = Math.min(...row.map((r: any) => r.left));
        const last = row.reduce((a: any, b: any) =>
          b.right - b.left > a.right - a.left ? b : a,
        );
        return Math.max(
          Math.abs(left - (bar.left - base.left)),
          Math.abs((last.left + last.right) / 2 - (bar.right - base.left)),
        );
      });
      return Math.max(...far);
    });
  await expect.poll(off).toBeLessThan(8);
});

test("the field keeps one arrangement at a time", async ({ page }) => {
  const frame = await open(page);
  const odd = await frame.evaluate(() => {
    const w = window as any;
    const offsets = w.__CONTINUUM__.getOffsets();
    const last = document.documentElement.scrollHeight - innerHeight;
    const out: string[] = [];
    let was = 0;
    for (let y = 0; y <= last; y += 40) {
      const at = w.__PULSE_PLACE__(y, offsets);
      if (at.field.local !== 0 || at.field.act < was) out.push(`${y}`);
      // It changes only behind a scene, never in sight of a chapter.
      if (at.field.act !== was && at.scene < 0) out.push(`${y} in sight`);
      if (at.read < 0 || at.read > 1) out.push(`${y} read ${at.read}`);
      was = at.field.act;
    }
    return { out, was };
  });
  expect(odd).toEqual({ out: [], was: 7 });
});

test("without motion no chapter plays, and the plan is still drawn", async ({
  page,
}) => {
  const frame = await open(page, DESK, "reduce");
  for (const k of [1, 2, 4, 5, 6]) {
    await frame.evaluate((k) => {
      const w = window as any;
      scrollTo(0, w.__CONTINUUM__.getOffsets()[k] + innerHeight * 0.5);
    }, k);
    await page.waitForTimeout(150);
    expect(
      await frame.evaluate(() => ({
        text: (window as any).__TEXT__.length,
        lit: document.querySelectorAll("[data-sc-lit]").length,
        step: document.querySelector("#workflow-title")!.textContent,
      })),
    ).toEqual({ text: 0, lit: 0, step: "Intent" });
  }
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(7));
  await expect(frame.locator(".pj-sc-calls")).toBeVisible();
  expect(
    await frame.evaluate(() => (window as any).__CALLS__.full),
  ).toBeGreaterThan(0);
});

test("on a phone the chapters play inside the window", async ({ page }) => {
  const frame = await open(page, { width: 390, height: 844 });
  for (let k = 0; k < 8; k++)
    for (const share of [0.3, 0.7]) {
      await chapter(frame, k, share);
      const wide = await frame.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        panel: Math.round(
          document.querySelector(".panel.active")!.getBoundingClientRect()
            .right,
        ),
      }));
      expect(wide, `chapter ${k} at ${share}`).toEqual({
        page: 390,
        panel: 390,
      });
    }
});

// One flick of a thumb up the middle of the window.
async function swipe(page: Page) {
  const { width, height } = page.viewportSize()!;
  const cdp = await page.context().newCDPSession(page);
  const at = (share: number) => [{ x: width / 2, y: height * share }];
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: at(0.75),
  });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at(0.75 - (0.4 * i) / 8),
    });
    await page.waitForTimeout(12);
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
  await page.waitForTimeout(250);
}

// Goes down to the foot of the story in steps, as a reader does, and says how
// much air is left between its last link and the tools at the foot. The tools
// slide away in a scene, so the way there matters: a jump did not show it.
const footAir = async (frame: Frame) => {
  await frame.evaluate(async () => {
    const step = (y: number) =>
      new Promise<void>((done) => {
        scrollTo(0, y);
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      });
    const end = () => document.documentElement.scrollHeight - innerHeight;
    let y = (window as any).__CONTINUUM__.getOffsets()[7] - 2 * innerHeight;
    while (y < end()) await step((y += 60));
    for (let n = 0; n < 20; n++) await step(end());
  });
  return frame.evaluate(() => {
    const panel = document.querySelectorAll(".panel")[7];
    panel.scrollTop = panel.scrollHeight; // a wheel over the chapter ends here
    const link = panel.querySelector(".pj-pager-link")!.getBoundingClientRect();
    const bar = document.querySelector(".transport")!.getBoundingClientRect();
    return Math.round(bar.top - link.bottom);
  });
};

test("the last link clears the tools, however the reader came to it", async ({
  page,
}) => {
  const frame = await open(page, { width: 1440, height: 810 });
  await expect.poll(() => footAir(frame)).toBeGreaterThanOrEqual(8);
});

test.describe("with a thumb", () => {
  test.use({ hasTouch: true, isMobile: true });
  const PHONE = { width: 390, height: 844 };
  const y = (frame: Frame) => frame.evaluate(() => scrollY);

  test("every swipe moves the page, in every chapter", async ({ page }) => {
    test.setTimeout(90_000);
    const frame = await open(page, PHONE);
    for (let k = 0; k < 8; k++) {
      await chapter(frame, k, 0);
      await expect(frame.locator("body")).toHaveAttribute(
        "data-act",
        String(k),
      );
      await page.waitForTimeout(400);
      for (let n = 0; n < 3; n++) {
        const before = await y(frame);
        await swipe(page);
        expect(
          (await y(frame)) - before,
          `chapter ${k}, swipe ${n + 1}`,
        ).toBeGreaterThan(100);
      }
    }
  });

  test("what a chapter keeps under the fold comes up with the page", async ({
    page,
  }) => {
    const frame = await open(page, PHONE);
    for (const [k, last] of [
      [3, "#matrix tbody tr:last-child"],
      [5, ".trace-node:last-of-type"],
      [6, "#workflow-title"],
    ] as const) {
      await chapter(frame, k, 0);
      await expect(frame.locator("body")).toHaveAttribute(
        "data-act",
        String(k),
      );
      await page.waitForTimeout(400);
      await chapter(frame, k, 0.97);
      const seen = await frame.evaluate((last) => {
        const panel = document.querySelector<HTMLElement>(".panel.active")!;
        const box = panel.querySelector(last)!.getBoundingClientRect();
        return {
          left: panel.scrollHeight - panel.clientHeight - panel.scrollTop,
          under:
            box.bottom -
            document.querySelector(".transport")!.getBoundingClientRect().top,
        };
      }, last);
      expect(seen.left, `chapter ${k} is read to its end`).toBeLessThan(2);
      expect(seen.under, `${last} stands above the tools`).toBeLessThan(1);
    }
    // The last chapter ends where the page ends.
    await chapter(frame, 7, 0);
    await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
    await page.waitForTimeout(400);
    await frame.evaluate(() =>
      scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect
      .poll(() =>
        frame.evaluate(() => {
          const panel = document.querySelector(".panel.active")!;
          return panel.scrollHeight - panel.clientHeight - panel.scrollTop;
        }),
      )
      .toBeLessThan(2);
  });

  test("the last link clears the tools at the foot of the page", async ({
    page,
  }) => {
    const frame = await open(page, PHONE);
    await expect.poll(() => footAir(frame)).toBeGreaterThanOrEqual(8);
  });

  test("a jump and a focused control take the page along", async ({ page }) => {
    const frame = await open(page, PHONE);
    await chapter(frame, 7, 0);
    await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
    await page.waitForTimeout(900);
    await frame.locator('[data-lab-action="lab-adjust"]').tap();
    const top = (selector: string) =>
      frame.evaluate(
        (selector) =>
          document.querySelector(selector)!.getBoundingClientRect().top,
        selector,
      );
    await expect
      .poll(() => top(".panel.horizon .policy-panel"))
      .toBeLessThan(140);
    await page.waitForTimeout(500);
    const landed = await top(".panel.horizon .policy-panel");
    expect(landed).toBeGreaterThan(80);
    await frame.evaluate(() => scrollBy(0, 40));
    await expect
      .poll(() => top(".panel.horizon .policy-panel"))
      .toBeCloseTo(landed - 40, -1);

    await chapter(frame, 5, 0);
    await expect(frame.locator("body")).toHaveAttribute("data-act", "5");
    await page.waitForTimeout(400);
    await frame.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".panel.active button")]
        .at(-1)!
        .focus({ focusVisible: true } as FocusOptions),
    );
    await page.waitForTimeout(150);
    await frame.evaluate(() => scrollBy(0, 1));
    await page.waitForTimeout(150);
    const focused = await frame.evaluate(() => {
      const box = document.activeElement!.getBoundingClientRect();
      return [box.top, box.bottom, innerHeight].map(Math.round);
    });
    expect(focused[0]).toBeGreaterThan(0);
    expect(focused[1]).toBeLessThan(focused[2]);
  });

  test("without motion a chapter still lets the thumb go on", async ({
    page,
  }) => {
    const frame = await open(page, PHONE, "reduce");
    for (const k of [3, 5, 6]) {
      await frame.evaluate((k) => (window as any).__CONTINUUM__.go(k), k);
      await page.waitForTimeout(400);
      const before = await y(frame);
      for (let n = 0; n < 4; n++) await swipe(page);
      expect(await y(frame), `chapter ${k}`).toBeGreaterThan(before + 100);
    }
  });
});

test("a wheel leaves a chapter that scrolls inside itself", async ({
  page,
}) => {
  const frame = await open(page, { width: 390, height: 844 });
  await page.mouse.move(195, 420);
  for (const k of [5, 6]) {
    await chapter(frame, k, 0);
    await page.waitForTimeout(400);
    const before = await frame.evaluate(() => scrollY);
    for (let n = 0; n < 5; n++) {
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(700); // longer than the browser keeps a wheel on one region
    }
    expect(await frame.evaluate(() => scrollY), `chapter ${k}`).toBeGreaterThan(
      before + 200,
    );
  }
});
