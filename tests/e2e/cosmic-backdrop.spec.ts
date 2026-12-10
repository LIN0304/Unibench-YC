import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { sampleFrames } from "./helpers/audit";

// The story backdrop (docs/COSMIC.md § Backdrop and § Forge; SPEC §2.5 and
// §8 U2, acceptance 1-8), on its dev-only harness: a story band at the top
// of the Overview's content column, mounted by
//   /dashboard?view=dashboard&csHarness=forge|field
// and a page-side import of src/cosmic/field/harness.tsx (the Vite dev
// server serves it; nothing in a build imports it; U19 deletes it). Each
// test checks what the backdrop promises a reader: one canvas, nothing
// moving while hidden, off screen, at rest or under reduced motion, the
// same still frame for the same inputs, and copy that stays readable.

type Mode = "forge" | "field";
type Options = {
  /** navigator.hardwareConcurrency as the page sees it (the forge needs > 4). */
  cores?: number;
  /** Make every WebGL context request fail, on the page and in its workers. */
  noWebgl?: boolean;
  /** The dashboard's own Reduce motion switch, stored before load. */
  motionSwitch?: boolean;
  /**
   * Mount the band and its copy first and let the page settle around it
   * (the dashboard's own arrival, the relayout the band causes), then ask
   * for the backdrop, so what is observed afterwards is the backdrop's own
   * work.
   */
  quiet?: boolean;
};

type Probe = {
  shown: Mode | null;
  veto: string | null;
  running: boolean;
  active: boolean;
  settled: boolean;
  frames: number;
  lastMs: number;
  forgeMs: number;
  forgeProbe: number[];
  forgeCounts: { renders: number; paints: number; contexts: number } | null;
  layers: string;
  exclusions: number;
  trail: { blocks: number; shards: number; bursts: number; stamped: number };
};

declare global {
  interface Window {
    __cosmicBackdrop?: () => Probe;
    __bd: { webgl: number; raf: number; long: number[]; workers: number };
  }
}

async function openHarness(page: Page, mode: Mode, options: Options = {}) {
  await page.addInitScript(
    ({ cores, noWebgl, motionSwitch }) => {
      if (motionSwitch) localStorage.setItem("unibench-motion", "reduced");
      if (cores)
        Object.defineProperty(navigator, "hardwareConcurrency", {
          get: () => cores,
        });
      // Count WebGL contexts (one per canvas that ever got one) and every
      // requestAnimationFrame the page schedules.
      const state = { webgl: 0, raf: 0, long: [] as number[], workers: 0 };
      window.__bd = state;
      // The forge renders in a worker (src/cosmic/forge/worker.ts), so its
      // WebGL context is counted (and, for noWebgl, refused) there too:
      // every worker starts from a shim module that imports the real one
      // and then wraps OffscreenCanvas.getContext. The import is static, so
      // the wrap is in place before the worker handles its first message.
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          const real = new URL(String(url), location.href).href;
          const shim = `import ${JSON.stringify(real)};
            const get = OffscreenCanvas.prototype.getContext;
            self.__bdWebgl = 0;
            OffscreenCanvas.prototype.getContext = function (type, ...rest) {
              if (/webgl/.test(type)) {
                if (${noWebgl}) return null;
                const context = get.call(this, type, ...rest);
                if (context) self.__bdWebgl += 1;
                return context;
              }
              return get.call(this, type, ...rest);
            };`;
          super(
            URL.createObjectURL(new Blob([shim], { type: "text/javascript" })),
            {
              ...options,
              type: "module",
            },
          );
          state.workers += 1;
        }
      };
      const seen = new WeakSet<HTMLCanvasElement>();
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        if (/webgl/.test(type)) {
          if (noWebgl) return null;
          const context = (getContext as (...a: unknown[]) => unknown).call(
            this,
            type,
            ...rest,
          );
          if (context && !seen.has(this)) {
            seen.add(this);
            state.webgl += 1;
          }
          return context;
        }
        return (getContext as (...a: unknown[]) => unknown).call(
          this,
          type,
          ...rest,
        );
      } as typeof HTMLCanvasElement.prototype.getContext;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        state.raf += 1;
        return raf(cb);
      };
    },
    {
      cores: options.cores ?? 0,
      noWebgl: Boolean(options.noWebgl),
      motionSwitch: Boolean(options.motionSwitch),
    },
  );
  await page.goto(`/dashboard?view=dashboard&csHarness=${mode}`);
  await expect(page.locator("main")).toBeVisible();
  const quiet = Boolean(options.quiet);
  if (quiet) {
    await page.evaluate(async () => {
      const harness = await import(
        /* @vite-ignore */ "/src/cosmic/field/harness.tsx"
      );
      harness.mountHarness(undefined, { backdrop: false });
    });
    await page.waitForTimeout(3000);
  }
  // Long tasks are observed from the moment the backdrop is asked for.
  await page.evaluate(async (quiet) => {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.__bd.long.push(Math.round(entry.duration));
    }).observe({ type: "longtask" });
    const harness = await import(
      /* @vite-ignore */ "/src/cosmic/field/harness.tsx"
    );
    if (quiet) harness.showBackdrop();
    else harness.mountHarness();
  }, quiet);
  await expect(page.getByTestId("cs-harness")).toBeVisible();
}

const probe = (page: Page) => page.evaluate(() => window.__cosmicBackdrop!());
/** The page's counters, with WebGL contexts summed over the page and its workers. */
const counters = async (page: Page) => {
  const state = await page.evaluate(() => ({ ...window.__bd }));
  let inWorkers = 0;
  for (const worker of page.workers())
    inWorkers += await worker
      .evaluate(
        () => (self as unknown as { __bdWebgl?: number }).__bdWebgl ?? 0,
      )
      .catch(() => 0);
  return { ...state, webgl: state.webgl + inWorkers };
};

/** A hash of the canvas's pixels (FNV-1a over RGBA). */
const canvasHash = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      ".cs-backdrop canvas",
    )!;
    const data = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let h = 0x811c9dc5;
    let lit = 0;
    for (let i = 0; i < data.length; i += 1) {
      h ^= data[i];
      h = Math.imul(h, 0x01000193);
      if ((i & 3) === 3 && data[i] > 0) lit += 1;
    }
    return { hash: h >>> 0, lit, width: canvas.width, height: canvas.height };
  });

/** Highest canvas alpha (0..1) found under any [data-fx-exclude] rect. */
const alphaUnderCopy = (page: Page) =>
  page.evaluate(() => {
    const wrap = document.querySelector<HTMLElement>(".cs-backdrop")!;
    const canvas = wrap.querySelector("canvas")!;
    const box = wrap.getBoundingClientRect();
    const scale = canvas.width / box.width;
    const data = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let max = 0;
    let sampled = 0;
    for (const el of wrap.parentElement!.querySelectorAll(
      "[data-fx-exclude]",
    )) {
      const r = el.getBoundingClientRect();
      const x0 = Math.max(0, Math.floor((r.left - box.left) * scale));
      const y0 = Math.max(0, Math.floor((r.top - box.top) * scale));
      const x1 = Math.min(
        canvas.width,
        Math.ceil((r.right - box.left) * scale),
      );
      const y1 = Math.min(
        canvas.height,
        Math.ceil((r.bottom - box.top) * scale),
      );
      for (let y = y0; y < y1; y += 1)
        for (let x = x0; x < x1; x += 1) {
          const a = data[(y * canvas.width + x) * 4 + 3];
          sampled += 1;
          if (a > max) max = a;
        }
    }
    return { max: max / 255, sampled };
  });

test.describe.configure({ mode: "parallel" });

test("1 · under reduced motion the same inputs give a byte-identical still frame", async ({
  page,
  browser,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openHarness(page, "field");
  await expect(page.locator(".cs-backdrop")).toHaveAttribute(
    "data-settled",
    "",
  );
  const first = await canvasHash(page);
  expect(first.lit).toBeGreaterThan(200); // a drawn field, not a blank
  await page.waitForTimeout(1000);
  expect(await canvasHash(page)).toEqual(first);

  // A second page with the same size, scroll and data draws the same bytes.
  const other = await browser.newPage({
    viewport: page.viewportSize()!,
    reducedMotion: "reduce",
  });
  await openHarness(other, "field");
  await expect(other.locator(".cs-backdrop")).toHaveAttribute(
    "data-settled",
    "",
  );
  expect(await canvasHash(other)).toEqual(first);
  await other.close();
});

test("2 · one canvas and at most one WebGL context, forge or field", async ({
  page,
}) => {
  await openHarness(page, "forge", { cores: 8 });
  await expect(page.locator(".cs-backdrop")).toHaveAttribute(
    "data-cs-backdrop",
    "forge",
    { timeout: 15_000 },
  );
  await page.waitForTimeout(1500);
  expect(await page.locator("canvas").count()).toBe(1);
  const forge = await counters(page);
  expect(forge.webgl).toBe(1);
  expect(forge.workers).toBe(1);
  expect((await probe(page)).forgeCounts?.contexts).toBe(1);

  const field = await page.context().newPage();
  await openHarness(field, "field");
  await expect(field.locator(".cs-backdrop")).toHaveAttribute(
    "data-cs-backdrop",
    "field",
  );
  expect(await field.locator("canvas").count()).toBe(1);
  expect((await counters(field)).webgl).toBe(0);
  expect((await counters(field)).workers).toBe(0);
  await field.close();
});

test("3 · nothing is drawn while the tab is hidden or the band is off screen", async ({
  page,
}) => {
  await openHarness(page, "field");
  await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(5);
  // Let the page's own arrival motion (count-ups, reveals) finish.
  await page.waitForTimeout(2500);
  expect((await probe(page)).active).toBe(true);

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await probe(page)).active).toBe(false);
  await page.waitForTimeout(200);
  const hidden0 = {
    ...(await counters(page)),
    frames: (await probe(page)).frames,
  };
  await page.waitForTimeout(1000);
  const hidden1 = {
    ...(await counters(page)),
    frames: (await probe(page)).frames,
  };
  expect(hidden1.frames).toBe(hidden0.frames);
  expect(hidden1.raf).toBe(hidden0.raf);

  // Visible again, then scrolled away: the band is off screen.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await probe(page)).active).toBe(true);
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect.poll(async () => (await probe(page)).active).toBe(false);
  await page.waitForTimeout(400); // the scroll engine stops 200ms after the scroll
  const off0 = {
    ...(await counters(page)),
    frames: (await probe(page)).frames,
  };
  await page.waitForTimeout(1000);
  const off1 = {
    ...(await counters(page)),
    frames: (await probe(page)).frames,
  };
  expect(off1.frames).toBe(off0.frames);
  expect(off1.raf).toBe(off0.raf);
});

test("4 · it settles 8 s after the last input: identical frames 1 s apart, no frames scheduled", async ({
  page,
}) => {
  test.setTimeout(45_000);
  await openHarness(page, "field");
  await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(5);
  // The last input: a pointer move over the band.
  await page.mouse.move(900, 300);
  const inputAt = Date.now();
  await expect(page.locator(".cs-backdrop")).toHaveAttribute(
    "data-settled",
    "",
    { timeout: 15_000 },
  );
  const settledAfter = Date.now() - inputAt;
  expect(settledAfter).toBeGreaterThanOrEqual(7500);
  await page.waitForTimeout(Math.max(0, 9000 - (Date.now() - inputAt)));

  const before = await counters(page);
  const samples = await sampleFrames(
    page,
    () => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        ".cs-backdrop canvas",
      )!;
      const data = canvas
        .getContext("2d")!
        .getImageData(0, 0, canvas.width, canvas.height).data;
      let h = 0x811c9dc5;
      for (let i = 0; i < data.length; i += 1)
        h = Math.imul(h ^ data[i], 0x01000193);
      return { hash: h >>> 0, frames: window.__cosmicBackdrop!().frames };
    },
    { every: 1000, for: 1000 },
  );
  expect(samples.length).toBeGreaterThanOrEqual(2);
  expect(samples[samples.length - 1].value).toEqual(samples[0].value);
  const after = await counters(page);
  expect(after.raf).toBe(before.raf);
  const shot = page.getByTestId("cs-harness");
  expect(await shot.screenshot()).toEqual(await shot.screenshot());

  // Input wakes it again.
  await page.mouse.move(700, 260);
  await expect.poll(async () => (await probe(page)).running).toBe(true);
  await expect
    .poll(async () => (await probe(page)).frames)
    .toBeGreaterThan(samples[0].value.frames);
});

for (const how of ["system setting", "dashboard switch"] as const)
  test(`5 · reduced motion (${how}) draws one still frame and starts nothing`, async ({
    page,
  }) => {
    if (how === "system setting")
      await page.emulateMedia({ reducedMotion: "reduce" });
    await openHarness(page, "forge", {
      cores: 8,
      motionSwitch: how === "dashboard switch",
    });
    await expect(page.locator(".cs-backdrop")).toHaveAttribute(
      "data-cs-backdrop",
      "forge",
      { timeout: 15_000 },
    );
    await expect(page.locator(".cs-backdrop")).toHaveAttribute(
      "data-settled",
      "",
    );
    await page.waitForTimeout(800);
    const one = await probe(page);
    const hash = await canvasHash(page);
    expect(one.active).toBe(false);
    expect(hash.lit).toBeGreaterThan(200);
    // Input does not start it.
    await page.mouse.move(900, 300);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(1200);
    const two = await probe(page);
    expect(two.active).toBe(false);
    expect(two.frames).toBe(one.frames);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    expect(await canvasHash(page)).toEqual(hash);
  });

test("6 · without WebGL the forge falls back to the 2D field", async ({
  page,
}) => {
  await openHarness(page, "forge", { cores: 8, noWebgl: true });
  const wrap = page.locator(".cs-backdrop");
  await expect(wrap).toHaveAttribute("data-cs-backdrop", "field");
  await expect(wrap).toHaveAttribute("data-forge-veto", "webgl");
  await expect
    .poll(async () => (await canvasHash(page)).lit)
    .toBeGreaterThan(500);
  expect((await probe(page)).layers).toContain("nebula");
  expect((await counters(page)).webgl).toBe(0);

  // On four cores (this policy's floor) the forge is not even tried.
  const four = await page.context().newPage();
  await openHarness(four, "forge", { cores: 4 });
  await expect(four.locator(".cs-backdrop")).toHaveAttribute(
    "data-forge-veto",
    "cores",
  );
  expect((await counters(four)).webgl).toBe(0);
  expect((await counters(four)).workers).toBe(0);
  await four.close();
});

test.describe("7 · long tasks", () => {
  // A long task is wall time, so a machine whose CPUs are oversubscribed
  // (CI with two workers, other jobs) can stretch an ordinary task past
  // 50ms by pausing the page's thread mid-task: traces of such failures
  // showed 3-21 ms of thread time in 51-75 ms of wall time. A real long
  // task in the backdrop fails every attempt; a descheduled one does not
  // repeat, so these cases get two retries (and only these).
  test.describe.configure({ retries: 2 });
  for (const [mode, cores, shows] of [
    ["forge", 8, "forge"],
    // Four cores: the forge's 2D stand-in, whose nebula repaints a step at
    // a time in slices.
    ["forge", 4, "field"],
    ["field", 8, "field"],
  ] as const)
    test(`7 · no long task over 50ms in 5 s after the ${mode} is asked for (${cores} cores)`, async ({
      page,
    }) => {
      await openHarness(page, mode, { cores, quiet: true });
      await expect(page.locator(".cs-backdrop")).toHaveAttribute(
        "data-cs-backdrop",
        shows,
        { timeout: 15_000 },
      );
      await page.waitForTimeout(5000);
      const { long } = await counters(page);
      expect(long.filter((ms) => ms > 50)).toEqual([]);
    });
});

for (const [mode, width, height] of [
  ["forge", 1440, 900],
  ["field", 1440, 900],
  ["forge", 390, 844],
] as const)
  test(`8 · matter under copy stays at or below .12 alpha (${mode}, ${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openHarness(page, mode, { cores: 8 });
    await expect(page.locator(".cs-backdrop")).toHaveAttribute(
      "data-cs-backdrop",
      mode,
      { timeout: 15_000 },
    );
    expect((await probe(page)).exclusions).toBe(3);
    // Drive the field (pointer over the copy, a scroll) and sample a few frames.
    await page.mouse.move(300, 300);
    await page.mouse.move(420, 340, { steps: 8 });
    for (let i = 0; i < 4; i += 1) {
      const { max, sampled } = await alphaUnderCopy(page);
      expect(sampled).toBeGreaterThan(1000);
      expect(max).toBeLessThanOrEqual(0.12 + 1e-9);
      await page.waitForTimeout(300);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("the hero trail follows a fine pointer inside the band; clicks throw shards", async ({
  page,
}) => {
  await openHarness(page, "forge", { cores: 8 });
  await expect(page.locator(".cs-backdrop")).toHaveAttribute(
    "data-cs-backdrop",
    "forge",
    { timeout: 15_000 },
  );
  const box = (await page.locator(".cs-backdrop").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + 120);
  await page.mouse.move(box.x + box.width * 0.9, box.y + 260, { steps: 12 });
  await expect
    .poll(async () => (await probe(page)).trail.stamped)
    .toBeGreaterThan(20);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await probe(page)).trail.bursts).toBe(1);
  // Outside the band the pointer stamps nothing: one jump out of the band
  // (a stepped move would pass through it), then a stroke below it.
  const below = Math.min(
    page.viewportSize()!.height - 8,
    box.y + box.height + 60,
  );
  expect(below).toBeGreaterThan(box.y + box.height);
  await page.mouse.move(box.x + 40, below);
  await page.waitForTimeout(100);
  const stamped = (await probe(page)).trail.stamped;
  await page.mouse.move(box.x + box.width * 0.8, below, { steps: 8 });
  await page.waitForTimeout(300);
  expect((await probe(page)).trail.stamped).toBe(stamped);
});

test("the field variant has no trail, and phones get none either", async ({
  page,
}) => {
  await openHarness(page, "field");
  await page.mouse.move(900, 200);
  await page.mouse.move(1100, 300, { steps: 10 });
  await page.waitForTimeout(300);
  expect((await probe(page)).trail.stamped).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await openHarness(page, "forge", { cores: 8 });
  await page.mouse.move(100, 200);
  await page.mouse.move(300, 300, { steps: 10 });
  await page.waitForTimeout(300);
  expect((await probe(page)).trail.stamped).toBe(0);
});

test("copy that arrives after the backdrop is measured and capped too", async ({
  page,
}) => {
  await openHarness(page, "field");
  await expect.poll(async () => (await probe(page)).exclusions).toBe(3);
  // Async words land in the band later, in the open field (no resize).
  await page.evaluate(() => {
    const band = document.querySelector<HTMLElement>(
      "[data-testid=cs-harness]",
    )!;
    const late = document.createElement("p");
    late.dataset.fxExclude = "";
    late.textContent = "Late copy: this line arrived after the backdrop.";
    Object.assign(late.style, {
      position: "absolute",
      left: "62%",
      top: "70%",
      zIndex: "1",
      margin: "0",
      font: "400 15px/1.6 var(--font-mono)",
      color: "var(--text)",
    });
    band.append(late);
  });
  await expect.poll(async () => (await probe(page)).exclusions).toBe(4);
  for (let i = 0; i < 3; i += 1) {
    const { max, sampled } = await alphaUnderCopy(page);
    expect(sampled).toBeGreaterThan(1000);
    expect(max).toBeLessThanOrEqual(0.12 + 1e-9);
    await page.waitForTimeout(250);
  }
});

test("a releasable band gives up its canvas off screen and rebuilds it on return", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard&csHarness=field");
  await expect(page.locator("main")).toBeVisible();
  await page.evaluate(async () => {
    const harness = await import(
      /* @vite-ignore */ "/src/cosmic/field/harness.tsx"
    );
    harness.mountHarness("field", { release: true });
  });
  const wrap = page.locator(".cs-backdrop");
  await expect(wrap).toHaveAttribute("data-cs-backdrop", "field");
  await expect(page.locator(".cs-backdrop canvas")).toHaveCount(1);
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect(wrap).toHaveAttribute("data-released", "");
  await expect(page.locator(".cs-backdrop canvas")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(wrap).not.toHaveAttribute("data-released", "");
  await expect(page.locator(".cs-backdrop canvas")).toHaveCount(1);
  await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(0);
  await expect
    .poll(async () => (await canvasHash(page)).lit)
    .toBeGreaterThan(200);
});
