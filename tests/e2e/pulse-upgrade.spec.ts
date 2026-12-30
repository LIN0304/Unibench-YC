import { existsSync } from "node:fs";
import { expect, test, type Frame, type Page } from "@playwright/test";
import * as audits from "./pulse-audits";

/*
 * Frontier Pulse upgrade (spec .cache/pulse-design/PULSE-SPEC.md §8.2):
 * T0-T21 guard what the upgrade promised, measured in the browser. Each
 * block is named with its T-number and tagged with the unit that owns the
 * behaviour it checks. The shared audits are in ./pulse-audits.ts.
 *
 * Harness: the container's Chromium with SwiftShader, one page per width,
 * 180 s a test. The dashboard's Reduce motion switch comes from
 * localStorage "unibench-motion", written before the page's first script.
 * "system" emulates the reduced motion setting. Pulse has one theme, the
 * dashboard's dark one (docs/COSMIC.md); a "light" left in localStorage by
 * an earlier version must not change it.
 */

const CHROMIUM = "/opt/pw-browsers/chromium";
test.use({
  launchOptions: {
    ...(existsSync(CHROMIUM) ? { executablePath: CHROMIUM } : {}),
    args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  },
});

type Motion = "on" | "system" | "switch";
type Where = "standalone" | "workspace" | "home" | "studio";
const URLS: Record<Where, string> = {
  standalone: "/continuum/pulse.html?mode=home",
  workspace: "/continuum/pulse.html?mode=workspace",
  home: "/pulse/studio",
  studio: "/dashboard?view=continuum",
};
const ACTS = [0, 1, 2, 3, 4, 5, 6, 7];
// A plain text file of the story's origin: a page with no scripts of its own.
const NEUTRAL = "/continuum/fonts/IBMPlexMono-LICENSE.txt";

let base = "http://127.0.0.1:4317";

// The settings ride in a cookie that an init script turns into the page's
// own localStorage before any of the page's scripts run, on every frame of
// this origin (the host on / and the studio, and the story inside it).
function applySettings() {
  const match = /(?:^|;\s*)pj-upgrade=([^;]*)/.exec(document.cookie);
  if (!match) return;
  try {
    const s = JSON.parse(decodeURIComponent(match[1]));
    localStorage.setItem("unibench-theme-v2", "light");
    if (s.motion === "switch")
      localStorage.setItem("unibench-motion", "reduced");
    else localStorage.removeItem("unibench-motion");
  } catch {
    /* Storage blocked: the page keeps its defaults. */
  }
}

test.beforeEach(async ({ context, baseURL }, testInfo) => {
  // 180 s each; a longer --timeout on the command line still wins.
  test.setTimeout(Math.max(180_000, testInfo.timeout));
  if (baseURL) base = baseURL;
  await context.addInitScript(applySettings);
  // The folio's live line says the same in every run (live-models.spec.ts
  // tests the line itself).
  await context.route("**/api/new-models?newest", (route) =>
    route.fulfill({
      json: {
        name: "GPT-6.3 Astra",
        company: "OpenAI",
        price: "$8 in / $40 out per 1M tokens",
        since: "2 h ago",
      },
    }),
  );
});

/** The story's document: the page itself, or the frame on / and in the studio. */
async function pulseFrame(page: Page): Promise<Frame> {
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeAttached({ timeout: 90_000 });
  return (await (await element.elementHandle())!.contentFrame())!;
}

type Open = {
  where?: Where;
  motion?: Motion;
  hash?: string;
  width?: number;
  height?: number;
};

/** Loads the story with the given settings and waits for the complete page. */
async function open(page: Page, o: Open = {}): Promise<Frame> {
  const { where = "standalone", motion = "on", hash = "" } = o;
  if (o.width)
    await page.setViewportSize({ width: o.width, height: o.height ?? 900 });
  await page.context().addCookies([
    {
      name: "pj-upgrade",
      value: encodeURIComponent(JSON.stringify({ motion })),
      url: base,
    },
  ]);
  await page.emulateMedia({
    reducedMotion: motion === "system" ? "reduce" : "no-preference",
  });
  // A new document every time (a URL that differs only by its hash would
  // otherwise be a same-document navigation), and a known start: the story
  // keeps the reader's session in this tab's sessionStorage, and a page
  // loaded without a hash restores it (the previous load's chapter). It is
  // cleared on a plain page of the same origin, after the story has gone, so
  // nothing the story saves as it unloads survives into the next load.
  if (page.url() !== "about:blank") {
    await page.goto(NEUTRAL);
    await page.evaluate(() => {
      try {
        sessionStorage.clear();
      } catch {
        /* Storage blocked: nothing to restore. */
      }
    });
  }
  await page.goto(URLS[where] + hash);
  const frame =
    where === "home" || where === "studio"
      ? await pulseFrame(page)
      : page.mainFrame();
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 90_000,
  });
  await expect(frame.locator("body")).toHaveAttribute("data-pj-lifted", /\d/, {
    timeout: 30_000,
  });
  return frame;
}

/** Waits until nothing finite runs on the page (or `ms` passes): the arrival has landed. */
async function settle(frame: Frame, ms = 4000) {
  await frame.evaluate(async (ms) => {
    const t0 = performance.now();
    const next = () =>
      new Promise<void>((done) => requestAnimationFrame(() => done()));
    await next();
    await next();
    while (performance.now() - t0 < ms) {
      const busy = document
        .getAnimations()
        .filter(
          (run) =>
            run.playState === "running" &&
            Number.isFinite(Number(run.effect?.getComputedTiming().endTime)),
        );
      if (!busy.length) break;
      await Promise.race([
        Promise.allSettled(busy.map((run) => run.finished)),
        new Promise((done) => setTimeout(done, 250)),
      ]);
    }
    await next();
  }, ms);
}

/** Moves the story to a chapter and waits for its arrival to land. */
async function go(frame: Frame, act: number, local = 0) {
  await frame.evaluate(([a, l]) => (window as any).__CONTINUUM__.go(a, l), [
    act,
    local,
  ] as const);
  await expect(frame.locator("body")).toHaveAttribute("data-act", String(act));
  await settle(frame);
}

const sleep = (frame: Frame, ms: number) => frame.waitForTimeout(ms);

// Reads the opening down. While the scroll plays the story, the page carries
// the chapter; with motion off the chapter scrolls inside itself.
async function readDown(frame: Frame, share: number) {
  await go(frame, 0, share);
  await frame.evaluate((share) => {
    const panel = document.querySelector<HTMLElement>(".panel.hero")!;
    if (getComputedStyle(panel).overflowY !== "auto") return;
    // The page has brought up the chapter's foot by three quarters of its act.
    panel.scrollTop =
      Math.min(1, share / 0.75) * (panel.scrollHeight - panel.clientHeight);
  }, share);
  await settle(frame);
}

/* ---- Appendix A self-test --------------------------------------------- */

test.describe("Appendix A audits", { tag: "@upgrade-tests-docs" }, () => {
  test("self-test: A6 sees accent mixes and gradients, A2 sees a pointer-events: none veil, A4 takes a 12px kbd in a button", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.setContent(`<!doctype html><html><head><style>
      :root { --accent: #ffa24c; --accent-dark: #ffb46b; --line: #222632;
        --accent-glow: color-mix(in srgb, var(--accent) 22%, transparent);
        --accent-hairline: color-mix(in srgb, var(--accent) 38%, var(--line)); }
      body { margin: 0; background: #0b0d12; color: #e6e8ee; font: 16px/1.4 sans-serif; }
      .panel { padding: 24px; } .box { width: 120px; height: 20px; margin: 8px 0; }
      .stack { position: relative; width: 300px; } .stack p { margin: 0; padding: 8px; }
      .veil { position: absolute; inset: 0; pointer-events: none; }
      button { font-size: 14px; padding: 8px 12px; } kbd { font-size: 12px; }
    </style></head><body><div class="panel active">
      <div id="glow" class="box" style="background: color-mix(in srgb, var(--accent) 22%, transparent)"></div>
      <div id="grad" class="box" style="background-image: linear-gradient(90deg, var(--accent), transparent)"></div>
      <div id="plain" class="box" style="background: #222632"></div>
      <div class="stack"><p id="covered">Covered words here</p><div class="veil" id="veil" style="background: #123456"></div></div>
      <div class="stack"><p id="open-text">Open words here</p><div class="veil" id="clear"></div></div>
      <button id="find">Find evidence <kbd>/</kbd></button>
      <button id="tiny" style="font-size: 12px">Tiny</button>
    </div></body></html>`);
    // A6: a colour-mix of the accent (serialised as color(srgb …)) and an
    // accent gradient are amber; a neutral fill is not.
    const amber = await audits.amber(page, ".panel.active");
    expect(amber).toContain("DIV#glow.box");
    expect(amber).toContain("DIV#grad.box");
    expect(amber).not.toContain("DIV#plain.box");
    // A2: a painted pointer-events: none overlay over text is an overlap; a
    // transparent one is not.
    const overlap = await audits.overlap(page, ".panel.active");
    expect(
      overlap.some(
        (f) => f.includes("Covered words") && f.includes("DIV#veil"),
      ),
    ).toBe(true);
    expect(overlap.some((f) => f.includes("Open words"))).toBe(false);
    // A4: metadata in a control keeps its own 12 px floor; a 12 px action
    // label is under its 14 px floor.
    const floor = await audits.floor(page, ".panel.active");
    expect(floor.some((f) => f.startsWith("KBD"))).toBe(false);
    expect(floor.some((f) => f.startsWith("BUTTON#tiny"))).toBe(true);
    expect(floor.some((f) => f.startsWith("BUTTON#find"))).toBe(false);
  });
});

/* ---- T0 readiness ------------------------------------------------------- */

// Samples every task boundary it can from navigation (a MessageChannel ping
// loop, plus every animation frame) and the load event itself.
function readinessSampler() {
  if (!location.pathname.startsWith("/continuum/pulse.html")) return;
  const w = window as any;
  const s = (w.__t0 = {
    samples: [] as any[],
    loadAt: null as number | null,
    check: null as any,
    added: null as number | null,
    removed: null as number | null,
  });
  const read = (where: string) => {
    const b = document.body;
    // Before the early script runs (it is <body>'s first child, so the body
    // is still empty) there is nothing to paint or to signal.
    if (!b || w.__PULSE_ENTRY__ === undefined) return null;
    return {
      where,
      t: performance.now(),
      afterLoad: s.loadAt !== null,
      pending: b.classList.contains("pj-pending"),
      ready: b.dataset.ready ?? null,
      modules: b.dataset.pjModules ?? null,
      workspace: b.classList.contains("pulse-in-workspace"),
    };
  };
  let afterLoad = 0;
  const take = (where: string) => {
    const x = read(where);
    if (!x) return;
    const last = s.samples.at(-1);
    const changed =
      !last ||
      ["pending", "ready", "modules", "workspace"].some(
        (k) => last[k] !== (x as any)[k],
      );
    // Every change, the load sample, and the first samples after load.
    if (changed || where === "load" || (x.afterLoad && afterLoad++ < 3))
      s.samples.push(x);
  };
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    take("task");
    if (afterLoad < 3 && performance.now() < 30_000)
      channel.port2.postMessage(0);
  };
  channel.port2.postMessage(0);
  const frame = () => {
    take("frame");
    if (afterLoad < 3 && performance.now() < 30_000)
      requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  addEventListener(
    "load",
    () => {
      take("load");
      s.loadAt = performance.now();
      // Two timer tasks on: the early script's own timer (queued after this
      // one, in this same load event) has run in between.
      setTimeout(
        () =>
          setTimeout(() => {
            s.check = read("check");
          }, 0),
        0,
      );
    },
    { once: true },
  );
  // When the gate goes up and comes down.
  new MutationObserver(() => {
    const b = document.body;
    if (!b) return;
    const on = b.classList.contains("pj-pending");
    if (on && s.added === null) s.added = performance.now();
    if (!on && s.added !== null && s.removed === null)
      s.removed = performance.now();
  }).observe(document, {
    attributes: true,
    subtree: true,
    attributeFilter: ["class"],
  });
}

test.describe("T0 readiness", { tag: "@setup" }, () => {
  test("T0 the page becomes complete in one task at load: the gate, data-ready, modules and the studio class flip together", async ({
    page,
  }) => {
    await page.addInitScript(readinessSampler);
    const frame = await open(page, { where: "workspace", width: 1440 });
    await expect(frame.locator("body")).toHaveClass(/pulse-in-workspace/);
    const s = await frame.evaluate(() => (window as any).__t0);
    const before = s.samples.filter((x: any) => !x.afterLoad);
    expect(before.length, "samples before load").toBeGreaterThan(1);
    for (const x of before) {
      expect(x.pending, `pj-pending at ${x.where} ${Math.round(x.t)}`).toBe(
        true,
      );
      expect(x.ready, `data-ready at ${x.where} ${Math.round(x.t)}`).not.toBe(
        "true",
      );
      expect(
        x.modules,
        `data-pj-modules at ${x.where} ${Math.round(x.t)}`,
      ).not.toBe("ready");
      expect(
        x.workspace,
        `pulse-in-workspace at ${x.where} ${Math.round(x.t)}`,
      ).toBe(false);
    }
    const first = s.samples.find((x: any) => x.afterLoad && x.where !== "load");
    expect(first, "a sample after load").toBeTruthy();
    expect([
      first.pending,
      first.ready,
      first.modules,
      first.workspace,
    ]).toEqual([false, "true", "ready", true]);
  });

  test("T0 with integration.js aborted, the gate still lifts and data-ready is set one task after load", async ({
    page,
  }) => {
    await page.route("**/continuum/integration.js*", (route) => route.abort());
    await page.addInitScript(readinessSampler);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(URLS.standalone);
    await expect
      .poll(() => page.evaluate(() => (window as any).__t0?.check), {
        timeout: 60_000,
      })
      .toBeTruthy();
    const check = await page.evaluate(() => (window as any).__t0.check);
    expect(check.pending).toBe(false);
    expect(check.ready).toBe("true");
    // Nothing of the integration ran: no kit, no loader.
    expect(
      await page.evaluate(() => Boolean((window as any).__PULSE_KIT__)),
    ).toBe(false);
    expect(check.modules).toBeNull();
    await expect(page.locator("#story")).toBeVisible();
  });

  test("T0 with the reference's start failing (degraded), the gate lifts one task after load and keeps the reference's own signal", async ({
    page,
  }) => {
    await page.route("**/continuum/pulse.html*", async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const anchor = "lab=Lab.createLab(";
      expect(html.split(anchor).length - 1, "one reference start").toBe(1);
      await route.fulfill({
        response,
        body: html.replace(
          anchor,
          `(()=>{throw new Error("forced degraded start")})();${anchor}`,
        ),
      });
    });
    await page.addInitScript(readinessSampler);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(URLS.standalone);
    await expect
      .poll(() => page.evaluate(() => (window as any).__t0?.check), {
        timeout: 60_000,
      })
      .toBeTruthy();
    const check = await page.evaluate(() => (window as any).__t0.check);
    expect(check.pending).toBe(false);
    expect(check.ready).toBe("degraded");
    const body = page.locator("body");
    await expect(body).not.toHaveAttribute("data-pj-init", /./);
    await expect(body).toHaveClass(/read-mode/);
    // The kit and the loader stood down.
    expect(
      await page.evaluate(() => Boolean((window as any).__PULSE_KIT__)),
    ).toBe(false);
    await expect(body).not.toHaveAttribute("data-pj-modules", /./);
  });

  test("T0 with load stalled before the loader runs, the gate lifts by 4.1 s", async ({
    page,
  }) => {
    // integration.js never answers: the reference starts, nothing loads
    // after it, and load never fires.
    await page.route("**/continuum/integration.js*", () => undefined);
    await page.addInitScript(readinessSampler);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(URLS.standalone, { waitUntil: "commit" });
    await expect
      .poll(() => page.evaluate(() => (window as any).__t0?.removed ?? null), {
        timeout: 30_000,
      })
      .not.toBeNull();
    const s = await page.evaluate(() => (window as any).__t0);
    expect(s.loadAt, "load never fired").toBeNull();
    expect(s.removed - s.added, "gate up for").toBeGreaterThan(3900);
    expect(s.removed - s.added, "gate up for").toBeLessThanOrEqual(4100);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("T0 with load stalled by a request that never finishes after the modules ran, the gate lifts by 4.1 s onto the complete page", async ({
    page,
  }) => {
    // A font the page asks for before load never arrives, so load never
    // fires; every module has run. The fail-safe lifts at 4 s, or a second
    // after the last module ran if that is later (its 250 ms look included).
    await page.route(
      "**/continuum/fonts/inter-latin-wght-normal.woff2",
      () => undefined,
    );
    await page.addInitScript(readinessSampler);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(URLS.standalone, { waitUntil: "commit" });
    await expect
      .poll(() => page.evaluate(() => (window as any).__t0?.removed ?? null), {
        timeout: 30_000,
      })
      .not.toBeNull();
    const s = await page.evaluate(() => ({
      ...(window as any).__t0,
      ran: (window as any).__PULSE_MODULES_RAN__ ?? null,
    }));
    expect(s.loadAt, "load never fired").toBeNull();
    expect(s.ran, "every module ran").not.toBeNull();
    expect(s.removed - s.added, "gate up for").toBeGreaterThan(3900);
    expect(s.removed, "gate lifted by").toBeLessThanOrEqual(
      Math.max(s.added + 4100, s.ran + 1000 + 350),
    );
    // What it shows is the enhanced page, never the reference's own.
    await expect(page.locator(".pj-horizon")).toBeAttached();
    await expect(page.locator("#search-open")).toHaveAccessibleName(
      /Find evidence/,
    );
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("T0 with a module that never loads, the fail-safe waits for the modules, then lifts near 12 s (orchestrator ruling)", async ({
    page,
  }) => {
    // The ruling: while data-pj-modules is "loading" the 4 s fail-safe waits
    // for load, until 12 s after navigation or 8 s after the early script
    // ran, whichever is later, so a slow module never shows the page half
    // built, and one that never loads still cannot hold it for good.
    await page.route(
      "**/continuum/pulse/scenario-closing.js*",
      () => undefined,
    );
    await page.addInitScript(readinessSampler);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(URLS.standalone, { waitUntil: "commit" });
    // The early script's clock: the gate goes up in the same task it reads
    // performance.now(), so the observer's time is that moment, a little late.
    await expect
      .poll(() => page.evaluate(() => (window as any).__t0?.added ?? null), {
        timeout: 30_000,
      })
      .not.toBeNull();
    const early = await page.evaluate(
      () => (window as any).__t0.added as number,
    );
    // Past the 4 s fail-safe, the gate still waits for the modules.
    await page.waitForFunction(
      (at) => performance.now() > at,
      Math.max(5000, early + 4500),
      { timeout: 30_000 },
    );
    const held = await page.evaluate(() => ({
      pending: document.body.classList.contains("pj-pending"),
      modules: document.body.dataset.pjModules ?? null,
    }));
    expect(held).toEqual({ pending: true, modules: "loading" });
    await expect
      .poll(() => page.evaluate(() => (window as any).__t0?.removed ?? null), {
        timeout: 30_000,
      })
      .not.toBeNull();
    const removed = await page.evaluate(
      () => (window as any).__t0.removed as number,
    );
    const due = Math.max(12_000, early + 8000);
    // One 250 ms look, and a busy timer, past the moment it is due.
    expect(
      removed,
      `lifted (early script at ${Math.round(early)} ms, due at ${Math.round(due)} ms)`,
    ).toBeGreaterThanOrEqual(Math.max(12_000, early + 8000 - 50));
    expect(
      removed,
      `lifted (early script at ${Math.round(early)} ms, due at ${Math.round(due)} ms)`,
    ).toBeLessThanOrEqual(due + 750);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
});

/* ---- T1 boot and T2 landing --------------------------------------------- */

// A paint-time sampler: a ResizeObserver callback runs after every
// animation-frame callback and layout of a frame, right before it paints,
// so each sample is what that frame shows. Only painted samples count
// (computed visibility visible and effective opacity above 0).
function bootSampler() {
  if (!location.pathname.startsWith("/continuum/pulse.html")) return;
  const w = window as any;
  const eff = (el: Element | null) => {
    let o = 1;
    for (let a = el; a && a.nodeType === 1; a = a.parentElement)
      o *= +getComputedStyle(a).opacity;
    return o;
  };
  const painted = (el: Element | null) =>
    Boolean(el) &&
    getComputedStyle(el!).visibility === "visible" &&
    eff(el) > 0;
  const s = (w.__boot = {
    samples: [] as any[],
    shifts: 0,
    first: null as any,
    frames: [] as any[],
    // Every finite animation seen under .panel.hero from the lift to +1,500
    // ms, with its designed end (ms since the time origin).
    endsRuns: new Map<Animation, { name: string; at: number }>(),
    endsOpen: true,
    introAt: null as number | null,
    modulesAt: null as number | null,
    liftedAt: null as number | null,
    landing: false,
    // When the gate and pj-boot went, load came and the last module ran:
    // why a landing did not play is then in the message.
    pendingGone: null as number | null,
    bootGone: null as number | null,
    loadAt: null as number | null,
    ranAt: null as number | null,
  });
  addEventListener(
    "load",
    () => {
      s.loadAt = performance.now();
      s.ranAt = w.__PULSE_MODULES_RAN__ ?? null;
    },
    { once: true },
  );
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as any[])
      if (!e.hadRecentInput) s.shifts += e.value;
  }).observe({ type: "layout-shift", buffered: true });
  addEventListener(
    "message",
    (event) => {
      if (event.data?.type === "unibench:intro-lift" && s.introAt === null)
        s.introAt = performance.now();
    },
    true,
  );
  let frameT = 0;
  // The hero's finite animations and their designed ends. Read on every
  // painted frame from the lift to +1,500 ms (and the first frame after), so
  // a landing motion that starts in a later frame or task is measured too;
  // each run is read again while it is seen, so one still waiting for its
  // start time is placed once it has one.
  const readEnds = () => {
    const hero = document.querySelector(".panel.hero");
    if (!hero) return;
    for (const run of hero.getAnimations({ subtree: true })) {
      const timing = run.effect?.getComputedTiming();
      if (!timing || !Number.isFinite(Number(timing.endTime))) continue;
      const target = (run.effect as KeyframeEffect).target as Element | null;
      const name =
        (run as CSSAnimation).animationName ||
        (run as CSSTransition).transitionProperty ||
        "script";
      const on = target
        ? target.id ||
          String(target.getAttribute("class") || target.tagName).split(" ")[0]
        : "?";
      s.endsRuns.set(run, {
        name: `${name} on ${on}`,
        at:
          Number(run.startTime ?? document.timeline.currentTime) +
          Number(timing.endTime),
      });
    }
  };
  // The galaxy's heart: the middle of the ground the page keeps for it.
  const heart = () => {
    const r = document.querySelector(".pj-galaxy")?.getBoundingClientRect();
    return r?.width
      ? { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      : null;
  };
  const sample = () => {
    const b = document.body;
    if (!b) return;
    const title = document.querySelector(".hero-title"),
      world = document.querySelector("#world");
    const sweep = document.querySelector(".pj-radar-sweep");
    const lifted = b.hasAttribute("data-pj-lifted");
    const x: any = {
      t: frameT,
      now: performance.now(),
      lifted,
      enh: b.classList.contains("pulse-enhanced"),
      titleP: painted(title),
      titleO: title ? eff(title) : 0,
      worldP: painted(world),
      sweep:
        sweep && painted(sweep.parentElement)
          ? +getComputedStyle(sweep).opacity
          : null,
      figs: [...document.querySelectorAll(".hero-stats b")].map((f) =>
        painted(f) ? f.textContent : null,
      ),
      cov: [...document.querySelectorAll(".coverage-big strong")].map((f) =>
        painted(f) ? f.textContent : null,
      ),
      // The radar core's count of verified releases counts with the figures
      // where the radar shows (from 761 px); on a phone it has no box.
      core: (() => {
        const f = document.querySelector("#frontier-reactor-core b");
        const r = f?.getBoundingClientRect();
        return f && r && r.width > 0 && r.height > 0 && painted(f)
          ? f.textContent
          : null;
      })(),
    };
    const frame = lifted ? w.__CONTINUUM__?.getFrame?.() : null;
    if (x.worldP && lifted && !s.first && frame) {
      const n = heart();
      let far = 0,
        spread = 0,
        amax = 0;
      if (n)
        for (const p of frame) {
          far = Math.max(
            far,
            Math.hypot(p.x * innerWidth - n.x, p.y * innerHeight - n.y),
          );
          spread = Math.max(
            spread,
            Math.hypot(
              (p.x - frame[0].x) * innerWidth,
              (p.y - frame[0].y) * innerHeight,
            ),
          );
          amax = Math.max(amax, p.alpha);
        }
      s.first = {
        t: frameT,
        now: x.now,
        far,
        spread,
        amax,
        heart: Boolean(n),
      };
    }
    // The field's frames through the landing, for the opening's end (5 s: a
    // starved runner may paint its first frame after +1,000 ms late).
    if (frame && s.liftedAt !== null && x.now - s.liftedAt < 5000)
      s.frames.push({
        t: frameT,
        f: frame.map((p: any) => [p.x * innerWidth, p.y * innerHeight]),
      });
    if (lifted && s.endsOpen) {
      readEnds();
      if (x.now > Number(b.dataset.pjLifted) + 1500) s.endsOpen = false;
    }
    s.samples.push(x);
  };
  const ro = new ResizeObserver(sample);
  let dummy: HTMLElement | null = null,
    flip = false;
  const tick = (now: number) => {
    frameT = now;
    if (!dummy && document.documentElement) {
      dummy = document.createElement("i");
      dummy.style.cssText =
        "position:fixed;left:0;top:0;height:1px;width:1px;pointer-events:none;visibility:hidden";
      document.documentElement.append(dummy);
      ro.observe(dummy);
    }
    if (dummy) {
      flip = !flip;
      dummy.style.width = flip ? "2px" : "1px";
    }
    if (performance.now() < 120_000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  new MutationObserver(() => {
    const b = document.body;
    if (!b) return;
    if (b.dataset.pjModules === "ready" && s.modulesAt === null)
      s.modulesAt = performance.now();
    if (b.hasAttribute("data-pj-landing")) s.landing = true;
    if (
      s.pendingGone === null &&
      w.__PULSE_ENTRY__ !== undefined &&
      !b.classList.contains("pj-pending")
    )
      s.pendingGone = performance.now();
    if (
      s.bootGone === null &&
      w.__PULSE_ENTRY__ !== undefined &&
      !b.classList.contains("pj-boot")
    )
      s.bootGone = performance.now();
    if (b.hasAttribute("data-pj-lifted") && s.liftedAt === null) {
      s.liftedAt = performance.now();
      // Also read once the lift's task is over: on a starved runner the
      // first frame after the lift can come after a short landing motion
      // has already let go.
      setTimeout(readEnds, 0);
    }
  }).observe(document, {
    attributes: true,
    subtree: true,
    attributeFilter: [
      "data-pj-lifted",
      "data-pj-modules",
      "data-pj-landing",
      "class",
    ],
  });
}

// Reads the boot samples back, in the page.
function bootReport() {
  const s = (window as any).__boot;
  const num = (v: string) => Number(String(v).replace(/,/g, ""));
  const seqs: string[][] = [[], [], []];
  for (const x of s.samples)
    x.figs.forEach((v: string | null, i: number) => {
      if (v !== null && seqs[i] && seqs[i].at(-1) !== v) seqs[i].push(v);
    });
  // The radar core's count, as painted (none on a phone).
  const core: string[] = [];
  for (const x of s.samples)
    if (x.core !== null && core.at(-1) !== x.core) core.push(x.core);
  let hi = false,
    last = 0,
    titleDrops = 0;
  for (const x of s.samples) {
    if (!x.titleP) continue;
    if (hi && x.titleO < last - 0.01) titleDrops++;
    if (x.titleO > 0.5) hi = true;
    if (hi) last = Math.max(last, x.titleO);
  }
  return {
    enhMissing: s.samples.filter((x: any) => x.titleP && !x.enh).length,
    titleDrops,
    seqs,
    mono: seqs.map((q) =>
      q.every((v, i) => i === 0 || num(v) >= num(q[i - 1])),
    ),
    core,
    coreMono: core.every(
      (v, i) => /^\d[\d,]*$/.test(v) && (i === 0 || num(v) >= num(core[i - 1])),
    ),
    cls: s.shifts,
    timeline: [
      "ranAt",
      "loadAt",
      "pendingGone",
      "bootGone",
      "modulesAt",
      "liftedAt",
    ]
      .map((k) => `${k} ${s[k] === null ? "-" : Math.round(s[k])}`)
      .join(", "),
  };
}

// The boot is measured on a load the page completed itself (its load
// handler lifted the gate). On a runner too busy for load to follow the last
// module within a second, the early script's fail-safe lifts the gate first
// (that path is T0's): the page is loaded again, twice at most, and the
// retry is noted on the test.
async function openBooted(page: Page, o: Open, label: string): Promise<Frame> {
  for (let attempt = 1; ; attempt++) {
    const frame = await open(page, o);
    const failsafe = await frame.evaluate(() => {
      const s = (window as any).__boot;
      return (
        s.loadAt === null ||
        (s.pendingGone !== null && s.pendingGone < s.loadAt)
      );
    });
    if (!failsafe || attempt === 3) return frame;
    test.info().annotations.push({
      type: "fail-safe",
      description: `${label}: the gate lifted before load (busy runner); loaded again`,
    });
  }
}

test.describe("T1 boot", { tag: ["@setup", "@core-motion"] }, () => {
  for (const where of ["standalone", "home"] as const)
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const)
      test(`T1 boot ${where} ${width}x${height}: painted once, figures never step back, CLS < 0.05 in every motion mode`, async ({
        page,
      }) => {
        await page.addInitScript(bootSampler);
        for (const motion of ["on", "system", "switch"] as const) {
          const label: string = motion;
          const frame = await openBooted(
            page,
            { where, motion, width, height },
            label,
          );
          await sleep(frame, motion === "on" ? 2200 : 900);
          // The figures stand under the first screen: the opening is read
          // down to them, and what they show on the way is on the record.
          for (const share of [0.25, 0.5, 0.75]) {
            await readDown(frame, share);
            await sleep(frame, 400);
          }
          const r = await frame.evaluate(bootReport);
          expect(
            r.enhMissing,
            `${label}: the title painted without .pulse-enhanced`,
          ).toBe(0);
          expect(r.titleDrops, `${label}: the title's opacity dropped`).toBe(0);
          expect(r.mono, `${label}: figures ${JSON.stringify(r.seqs)}`).toEqual(
            [true, true, true],
          );
          const [eighteen, seventyFive, total] = r.seqs;
          expect(["10", "18"], `${label}: first 18`).toContain(eighteen[0]);
          expect(["10", "75"], `${label}: first 75`).toContain(seventyFive[0]);
          expect(total, `${label}: the 2,022 numeral`).toEqual(["2,022"]);
          // The radar core's count of releases (from 761 px) never steps
          // back either: whole numbers that only rise. §8.2 names no first
          // value for it: it counts while the radar fades in from +340 ms.
          expect(
            r.coreMono,
            `${label}: the radar core ${r.core.join(" > ")}`,
          ).toBe(true);
          if (width > 760)
            expect(
              r.core.length,
              `${label}: the radar core painted`,
            ).toBeGreaterThan(0);
          expect(r.cls, `${label}: CLS (${r.timeline})`).toBeLessThan(0.05);
          if (where === "standalone" && width === 1440 && motion === "on") {
            // Reached by scrolling, Absence's numerals never step back.
            await go(frame, 0);
            for (
              let i = 0;
              i < 60 &&
              (await frame.evaluate(() => document.body.dataset.act)) !== "2";
              i++
            ) {
              await page.mouse.move(720, 450);
              await page.mouse.wheel(0, 240);
              await sleep(frame, 60);
            }
            await expect(frame.locator("body")).toHaveAttribute(
              "data-act",
              "2",
            );
            await sleep(frame, 1600);
            const cov = await frame.evaluate(() => {
              const seqs: string[][] = [[], []];
              for (const x of (window as any).__boot.samples)
                x.cov.forEach((v: string | null, i: number) => {
                  if (v !== null && seqs[i] && seqs[i].at(-1) !== v)
                    seqs[i].push(v);
                });
              return seqs;
            });
            for (const q of cov) {
              expect(
                q.length,
                "Absence's numerals were painted",
              ).toBeGreaterThan(0);
              const n = q.map((v) => Number(v.replace(/,/g, "")));
              expect(
                n.every((v, i) => i === 0 || v >= n[i - 1]),
                `coverage ${q.join(" > ")}`,
              ).toBe(true);
            }
          }
        }
      });
});

test.describe("T2 landing", { tag: "@core-motion" }, () => {
  for (const where of ["standalone", "home", "studio"] as const)
    test(`T2 landing ${where} 1440x900: ends by +1,100 ms, the sweep shows from +800, the galaxy opens out of its heart`, async ({
      page,
    }) => {
      await page.addInitScript(bootSampler);
      const frame = await openBooted(
        page,
        { where, width: 1440, height: 900 },
        where,
      );
      await sleep(frame, 2600);
      if (where !== "standalone")
        // The host speaks: it sends unibench:intro-lift a frame after the
        // story says it is ready. A busy host may speak after the story's
        // own 500 ms fallback has lifted it, but a host that never speaks is
        // a broken handshake.
        await expect
          .poll(() => frame.evaluate(() => (window as any).__boot.introAt), {
            message: "the host sent unibench:intro-lift",
            timeout: 15_000,
          })
          .not.toBeNull();
      // The opening is judged on the first frame painted at or after
      // +1,000 ms, however late a busy runner paints it.
      await expect
        .poll(
          () =>
            frame.evaluate(() =>
              (window as any).__boot.frames.some(
                (x: any) =>
                  x.t >= Number(document.body.dataset.pjLifted) + 1000,
              ),
            ),
          { message: "a field frame painted from +1,000 ms", timeout: 15_000 },
        )
        .toBe(true);
      const r = await frame.evaluate(() => {
        const s = (window as any).__boot;
        const t0 = Number(document.body.dataset.pjLifted);
        const finalFigs = s.samples.at(-1).figs.join("|");
        const finalCore = s.samples.at(-1).core;
        // The lens layout: the field at rest, now.
        const last = (window as any).__CONTINUUM__
          .getFrame()
          .map((p: any) => [p.x * innerWidth, p.y * innerHeight]);
        const opened = s.frames.find((x: any) => x.t >= t0 + 1000);
        const ends = [
          ...(
            s.endsRuns as Map<Animation, { name: string; at: number }>
          ).values(),
        ].map((v) => ({ name: v.name, end: Math.round(v.at - t0) }));
        return {
          landing: s.landing,
          sampledTo: Math.round(
            (s.samples.filter((x: any) => x.lifted).at(-1)?.now ?? t0) - t0,
          ),
          ends: ends.map((e) => e.end),
          late: ends
            .filter((e) => e.end > 1100)
            .map((e) => `${e.name} ends +${e.end}`),
          // Judged by each frame's own clock (its animation-frame time): a
          // count writes its value in that frame's callbacks, and a heavy
          // frame may only be ready to paint hundreds of ms later, still
          // showing the value of the moment it began. Any frame that began
          // from +820 ms shows the final value.
          // The radar core's count of releases is judged with the figures.
          lateCounts: s.samples
            .filter(
              (x: any) =>
                x.lifted &&
                x.t >= t0 + 820 &&
                ((x.figs.every((v: any) => v !== null) &&
                  x.figs.join("|") !== finalFigs) ||
                  (x.core !== null && x.core !== finalCore)),
            )
            .map(
              (x: any) =>
                `frame +${Math.round(x.t - t0)} (painted +${Math.round(x.now - t0)}): ${x.figs.join(" ")}, core ${x.core}`,
            ),
          coreSeen: s.samples.some((x: any) => x.lifted && x.core !== null),
          sweepEarly: s.samples
            .filter(
              (x: any) =>
                x.lifted && x.sweep !== null && x.t < t0 + 800 && x.sweep !== 0,
            )
            .map((x: any) => `${Math.round(x.t - t0)}: ${x.sweep}`),
          sweepLate: s.samples
            .filter(
              (x: any) =>
                x.lifted &&
                x.sweep !== null &&
                x.t >= t0 + 1000 &&
                Math.abs(x.sweep - 1) > 0.001,
            )
            .map((x: any) => `${Math.round(x.t - t0)}: ${x.sweep}`),
          sweepSeen: s.samples.filter((x: any) => x.lifted && x.sweep !== null)
            .length,
          first: s.first,
          opened:
            opened && last
              ? Math.max(
                  ...opened.f.map((p: number[], i: number) =>
                    Math.hypot(p[0] - last[i][0], p[1] - last[i][1]),
                  ),
                )
              : null,
          fieldFrames: s.frames.map((x: any) => Math.round(x.t - t0)).join(","),
          introAt: s.introAt,
          modulesAt: s.modulesAt,
          liftedAt: s.liftedAt,
          timeline: [
            "ranAt",
            "loadAt",
            "pendingGone",
            "bootGone",
            "modulesAt",
            "introAt",
            "liftedAt",
          ]
            .map((k) => `${k} ${s[k] === null ? "-" : Math.round(s[k])}`)
            .join(", "),
        };
      });
      expect(r.landing, `the landing played (${r.timeline})`).toBe(true);
      expect(r.ends.length, "the landing's animations").toBeGreaterThan(0);
      expect(
        r.sampledTo,
        "the hero was sampled past +1,500 ms",
      ).toBeGreaterThan(1500);
      expect(r.late, `designed ends over +1,100 ms (all: ${r.ends})`).toEqual(
        [],
      );
      expect(r.lateCounts, "every count ends by +800 ms").toEqual([]);
      expect(r.coreSeen, "the radar core's count was painted").toBe(true);
      expect(r.sweepSeen, "the sweep was painted").toBeGreaterThan(0);
      expect(r.sweepEarly, "the sweep is hidden before +800 ms").toEqual([]);
      expect(r.sweepLate, "the sweep is whole from +1,000 ms").toEqual([]);
      // The field's first painted frame is the opening's first: every mark
      // in the galaxy's heart, unseen.
      expect(r.first?.heart, "the galaxy's ground").toBe(true);
      expect(
        r.first.far,
        "the first painted frame of #world sits in the heart",
      ).toBeLessThanOrEqual(4);
      expect(r.first.amax).toBeLessThanOrEqual(0.05);
      expect(
        r.opened,
        `the field reaches the lens layout by +1,000 ms (field frames at ${r.fieldFrames}; ${r.timeline})`,
      ).not.toBeNull();
      expect(r.opened!).toBeLessThanOrEqual(0.5);
      if (where !== "standalone") {
        // Hosted, the story lifts on the host's word, never before the page
        // is complete; a host that has not spoken 500 ms after "modules" is
        // not waited for (core-motion's fallback, orchestrator amendment), so
        // a busy host may speak after the lift. That it speaks at all is
        // polled above.
        expect(r.introAt, "the host's unibench:intro-lift").not.toBeNull();
        expect(r.modulesAt, "modules").not.toBeNull();
        expect(
          r.liftedAt!,
          `the lift follows "modules" (${r.timeline})`,
        ).toBeGreaterThanOrEqual(r.modulesAt!);
        const byHost = r.introAt !== null && r.introAt <= r.liftedAt!;
        const byFallback = r.liftedAt! - r.modulesAt! >= 450;
        expect(
          byHost || byFallback,
          `the lift follows unibench:intro-lift or the host's 500 ms (${r.timeline})`,
        ).toBe(true);
      }
      // The ping phase pins hold after the landing.
      const timing = await frame.evaluate(async () => {
        const radar = document.querySelector("#frontier-reactor")!;
        await Promise.all(
          radar.getAnimations({ subtree: true }).map((run) => run.ready),
        );
        const named = (run: Animation, name: string) =>
          (run as CSSAnimation).animationName === name;
        const sweep = radar
          .querySelector(".pj-radar-sweep")!
          .getAnimations()
          .find((run) => named(run, "pj-sweep"))!;
        const { duration, iterations } = sweep.effect!.getTiming();
        return {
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
      expect(timing.iterations).toBe(Infinity);
      expect(timing.pings.map((p) => p.at)).toEqual(ACTS.map((i) => i / 8));
      for (const ping of timing.pings) expect(ping.lag).toBeLessThan(1);
    });

  test("T2 landing 390x844: the galaxy opens out of its heart on a phone too", async ({
    page,
  }) => {
    await page.addInitScript(bootSampler);
    const frame = await openBooted(
      page,
      { where: "standalone", width: 390, height: 844 },
      "phone",
    );
    const opened = () =>
      frame.evaluate(() => {
        const s = (window as any).__boot;
        const t0 = Number(document.body.dataset.pjLifted);
        const at = s.frames.find((x: any) => x.t >= t0 + 1000);
        const last = (window as any).__CONTINUUM__
          .getFrame()
          .map((p: any) => [p.x * innerWidth, p.y * innerHeight]);
        return {
          first: s.first,
          landing: s.landing,
          off: at
            ? Math.max(
                ...at.f.map((p: number[], i: number) =>
                  Math.hypot(p[0] - last[i][0], p[1] - last[i][1]),
                ),
              )
            : null,
        };
      });
    await expect
      .poll(async () => (await opened()).off, { timeout: 15_000 })
      .not.toBeNull();
    const r = await opened();
    expect(r.landing, "the landing played").toBe(true);
    // A phone draws the field in its own frame, so the heart is judged by
    // every mark standing in one place.
    expect(r.first.spread, "the first painted frame").toBeLessThanOrEqual(1);
    expect(r.first.amax).toBeLessThanOrEqual(0.05);
    expect(r.off!, "at rest by +1,000 ms").toBeLessThanOrEqual(0.5);
  });
});

/* ---- T3 stillness ------------------------------------------------------- */

test.describe("T3 stillness", { tag: "@core-motion" }, () => {
  test("T3 nothing a reader reads moves with scroll: letters, words, folio rules, the radar and the rail rest as in both reduced modes", async ({
    page,
  }) => {
    const read = () => {
      const cs = (el: Element, p?: string) => getComputedStyle(el, p);
      const set = (a: string[]) => [...new Set(a)];
      // Where a box is drawn: `transform` and the individual `translate`,
      // `scale` and `rotate` (arrivals move things with the latter, spec
      // §1.6, and they never show in the computed transform). "none" when
      // all four are the identity; otherwise all four, as computed.
      const place = (s: CSSStyleDeclaration) => {
        const nums = (v: string) =>
          (v.match(/-?[\d.]+(?:e-?\d+)?/g) || []).map(Number);
        const still =
          (s.transform === "none" ||
            s.transform === "matrix(1, 0, 0, 1, 0, 0)") &&
          (s.translate === "none" || nums(s.translate).every((n) => n === 0)) &&
          (s.scale === "none" || nums(s.scale).every((n) => n === 1)) &&
          (s.rotate === "none" || nums(s.rotate).every((n) => n === 0));
        return still
          ? "none"
          : [s.transform, s.translate, s.scale, s.rotate].join(" | ");
      };
      const reactor = document.querySelector(".frontier-reactor")!;
      return {
        letters: set(
          [...document.querySelectorAll(".kinetic-letter")].map((l) =>
            place(cs(l)),
          ),
        ),
        words: [...document.querySelectorAll(".word")]
          .map((w) => cs(w).color)
          .join("|"),
        // Deck words are lit at rest: the story's foreground, whatever the
        // scroll (spec §3.1, §4.5).
        dimmed: (() => {
          const probe = document.createElement("i");
          probe.style.color = "var(--fg)";
          document.body.append(probe);
          const lit = cs(probe).color;
          probe.remove();
          return [...document.querySelectorAll(".word")]
            .filter((w) => cs(w).color !== lit)
            .map((w) => w.textContent)
            .slice(0, 5);
        })(),
        wordsT: set(
          [...document.querySelectorAll(".word")].map((w) => place(cs(w))),
        ),
        // The folio rule at its full length and ink.
        eyebrow: set(
          [...document.querySelectorAll(".eyebrow")].map(
            (e) => `${place(cs(e, "::after"))}/${cs(e, "::after").opacity}`,
          ),
        ),
        reactor: [place(cs(reactor)), cs(reactor).opacity],
        rail: set(
          [...document.querySelectorAll(".frontier-rail > button")].map(
            (r) => `${place(cs(r))}/${cs(r).opacity}`,
          ),
        ),
      };
    };
    const runs: Record<string, any[]> = {};
    for (const motion of ["on", "system", "switch"] as const) {
      const frame = await open(page, { motion, width: 1440, height: 900 });
      await settle(frame);
      runs[motion] = [];
      for (const [act, local] of [...ACTS.map((a) => [a, 0]), [0, 0.5]]) {
        await go(frame, act, local);
        runs[motion].push(await frame.evaluate(read));
      }
    }
    runs.on.forEach((v, i) => {
      const at = i < 8 ? `go(${i})` : "chapter 0 at .5";
      expect(v.letters, `${at}: letters`).toEqual(["none"]);
      expect(v.wordsT, `${at}: words`).toEqual(["none"]);
      expect(v.dimmed, `${at}: words not in their lit colour`).toEqual([]);
      expect(v.eyebrow, `${at}: folio rules`).toEqual(["none/1"]);
      expect(v.reactor, `${at}: the radar`).toEqual(["none", "1"]);
      expect(v.rail, `${at}: the rail`).toEqual(["none/1"]);
      for (const reduced of ["system", "switch"])
        expect(runs[reduced][i], `${at}: equal to ${reduced} reduced`).toEqual(
          v,
        );
    });
  });
});

/* ---- T4 overshoot --------------------------------------------------------- */

// Samples `read` every frame from before `trigger` until its values hold
// still; returns, per component, how far it passed its final value.
async function overshoot(
  frame: Frame,
  read: string,
  trigger: () => Promise<unknown>,
) {
  await frame.evaluate((src) => {
    const w = window as any;
    const read = new Function(`return (${src})()`) as () => number[];
    // Each loop keeps the state it was started with. A check that has just
    // ended still has one frame queued; bound to its own finished object,
    // that frame writes there and stops, and never feeds the next check.
    const os = (w.__os = { start: read(), out: [] as number[][], on: true });
    const tick = () => {
      os.out.push(read());
      if (os.on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, read);
  await trigger();
  // At least 1.5 s and 12 painted frames after the trigger (a starved page
  // may draw a frame every few hundred ms and start late), then until the
  // values have held still for 400 ms and 3 frames, or 12 s at most, before
  // reading the end.
  await frame.evaluate(async () => {
    const os = (window as any).__os,
      t0 = performance.now(),
      from = os.out.length;
    let same = performance.now(),
      still = os.out.length;
    const waiting = () =>
      performance.now() - t0 < 1500 ||
      os.out.length - from < 12 ||
      performance.now() - same < 400 ||
      os.out.length - still < 3;
    while (performance.now() - t0 < 12_000 && waiting()) {
      const a = JSON.stringify(os.out.at(-1));
      await new Promise((done) => setTimeout(done, 100));
      if (JSON.stringify(os.out.at(-1)) !== a) {
        same = performance.now();
        still = os.out.length;
      }
    }
    os.on = false;
  });
  const { start, out } = await frame.evaluate(() => (window as any).__os);
  const end = out.at(-1) as number[];
  return end.map((e, i) => {
    const dir = Math.sign(e - start[i]);
    return {
      start: start[i],
      end: e,
      over: Math.max(0, ...out.map((v: number[]) => (v[i] - e) * dir)),
    };
  });
}

test.describe(
  "T4 overshoot",
  { tag: ["@core-motion", "@chrome", "@field", "@lineage-workflow"] },
  () => {
    test("T4 beam, thumb, rail highlight, workflow track and ring never pass their final value", async ({
      page,
    }) => {
      const frame = await open(page, { width: 1440, height: 900 });
      await settle(frame);
      const pseudo = (selector: string, part: string, keys: string) => `() => {
      const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)}), ${JSON.stringify(part)});
      const t = (s.translate === "none" ? "0px 0px" : s.translate).split(" ").map(parseFloat);
      return ${keys};
    }`;
      const checks: Record<string, Awaited<ReturnType<typeof overshoot>>> = {};
      checks.beam = await overshoot(
        frame,
        `() => [parseFloat(getComputedStyle(document.querySelector(".pj-radar-beam")).rotate) || 0]`,
        () => frame.locator("#frontier-rail > button").nth(3).click(),
      );
      checks.rail = await overshoot(
        frame,
        pseudo(
          "#frontier-rail",
          "::before",
          "[t[0] || 0, t[1] || 0, parseFloat(s.width) || 0, parseFloat(s.height) || 0]",
        ),
        () => frame.locator("#frontier-rail > button").nth(6).click(),
      );
      checks.thumb = await overshoot(
        frame,
        pseudo(
          ".lens-switch",
          "::before",
          "[t[0] || 0, parseFloat(s.width) || 0]",
        ),
        () => frame.locator('.lens-switch [data-lens="helix"]').click(),
      );
      expect(
        Math.abs(checks.beam[0].end - checks.beam[0].start),
        "the beam turned",
      ).toBeGreaterThan(10);
      expect(
        Math.abs(checks.thumb[0].end - checks.thumb[0].start),
        "the thumb slid",
      ).toBeGreaterThan(10);
      // The workflow: the track fills to the stage in hand and the ring glides
      // to it, step by step; neither ever runs past where it is going.
      await go(frame, 6);
      await frame.evaluate(() => {
        const w = window as any,
          graph = document.querySelector("#workflow-graph") as HTMLElement;
        w.__wf = { worst: [0, 0], seen: 0, on: true };
        const tick = () => {
          const after = getComputedStyle(graph, "::after"),
            before = getComputedStyle(graph, "::before");
          const flow = Number(graph.style.getPropertyValue("--pj-flow")) || 0;
          const scale = after.scale === "none" ? 1 : parseFloat(after.scale);
          const width = parseFloat(after.width) || 0;
          w.__wf.worst[0] = Math.max(w.__wf.worst[0], (scale - flow) * width);
          if (graph.hasAttribute("data-pj-ring")) {
            const target =
              parseFloat(graph.style.getPropertyValue("--pj-ring-x")) - 12;
            const x = parseFloat(
              (before.translate === "none" ? "0px" : before.translate).split(
                " ",
              )[0],
            );
            w.__wf.worst[1] = Math.max(w.__wf.worst[1], x - target);
            w.__wf.seen++;
          }
          if (w.__wf.on) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await frame.locator("#run-play").click();
      await expect(frame.locator("#run-status")).toHaveText(
        /COMPLETE|BLOCKED/,
        { timeout: 30_000 },
      );
      await settle(frame);
      const wf = await frame.evaluate(() => {
        const w = window as any;
        w.__wf.on = false;
        return w.__wf;
      });
      expect(wf.seen, "the ring was sampled").toBeGreaterThan(0);
      expect(wf.worst[0], "the track passed its fill (px)").toBeLessThanOrEqual(
        0.5,
      );
      expect(wf.worst[1], "the ring passed its stage (px)").toBeLessThanOrEqual(
        0.5,
      );
      for (const [name, parts] of Object.entries(checks))
        for (const [i, p] of parts.entries())
          expect(
            p.over,
            `${name}[${i}] ${p.start} → ${p.end}`,
          ).toBeLessThanOrEqual(0.5);
    });

    test("T4 the studio stepper's indicator never passes its chapter", async ({
      page,
    }) => {
      const frame = await open(page, {
        where: "studio",
        width: 1440,
        height: 900,
      });
      await settle(frame);
      const parts = await overshoot(
        frame,
        `() => { const s = getComputedStyle(document.querySelector(".side-index"), "::before"); const t = (s.translate === "none" ? "0px 0px" : s.translate).split(" ").map(parseFloat); return [t[0] || 0, t[1] || 0, parseFloat(s.width) || 0, parseFloat(s.height) || 0]; }`,
        () => frame.evaluate(() => (window as any).__CONTINUUM__.go(3)),
      );
      expect(
        parts.some((p) => Math.abs(p.end - p.start) > 10),
        "the indicator moved",
      ).toBe(true);
      for (const [i, p] of parts.entries())
        expect(
          p.over,
          `stepper[${i}] ${p.start} → ${p.end}`,
        ).toBeLessThanOrEqual(0.5);
    });
  },
);

/* ---- T5 the field's verbs ------------------------------------------------ */

// Presses a control that rearranges the field and samples every frame the
// story draws for 1.2 s (optionally scrolling 4 px a frame for the first
// 400 ms). Each sample is read right after the story's own draw and timed
// at its start, the clock the morph itself reads. The live target of each
// sample is measured afterwards at that sample's scroll position, once the
// morph is over, so a stalled morph cannot hide behind its own formula.
async function morph(frame: Frame, selector: string, scroll: boolean) {
  return frame.evaluate(
    async ({ selector, scroll }) => {
      const app = (window as any).__CONTINUUM__;
      const W = innerWidth,
        H = innerHeight;
      const read = () =>
        app.getFrame().map((p: any) => [p.x * W, p.y * H]) as number[][];
      const samples: { now: number; y: number; F: number[][] }[] = [];
      const native = window.requestAnimationFrame;
      let last = app.getFrame();
      window.requestAnimationFrame = function (callback: FrameRequestCallback) {
        if (callback?.name !== "draw") return native.call(window, callback);
        return native.call(window, (ts) => {
          const at = performance.now();
          callback(ts);
          const frame = app.getFrame();
          if (frame === last) return; // another loop's draw: the field did not change
          last = frame;
          samples.push({ now: at, y: scrollY, F: read() });
        });
      };
      const S = read(),
        y0 = scrollY;
      const t0 = performance.now();
      try {
        (document.querySelector(selector) as HTMLElement).click();
        await new Promise<void>((done) => {
          const tick = (now: number) => {
            if (scroll && now - t0 < 400)
              scrollBy({ top: 4, behavior: "instant" as ScrollBehavior });
            if (performance.now() - t0 < 1200) native.call(window, tick);
            else done();
          };
          native.call(window, tick);
        });
        await new Promise((done) => setTimeout(done, 900));
      } finally {
        window.requestAnimationFrame = native;
      }
      // The live target at each scroll position, the morph long over.
      const targets = new Map<number, number[][]>();
      const drawn = () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => setTimeout(done, 0)),
          ),
        );
      for (const y of [y0, ...samples.map((s) => s.y)]) {
        if (targets.has(y)) continue;
        scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
        await drawn();
        await drawn();
        targets.set(y, read());
      }
      scrollTo({ top: y0, behavior: "instant" as ScrollBehavior });
      const d = (a: number[], b: number[]) =>
        Math.hypot(a[0] - b[0], a[1] - b[1]);
      const mean = (F: number[][], T: number[][]) =>
        F.reduce((m, f, i) => m + d(f, T[i]), 0) / F.length;
      const startMean = mean(S, targets.get(y0)!);
      const series = [{ now: t0, y: y0, F: S }, ...samples];
      // (a) One frame's step against a quarter of the mark's path, plus how
      // far its own target moved in that frame. A starved frame (longer than
      // the 100 ms in which smoothstep's steepest stretch covers a quarter of
      // the path) is allowed what the clock covered in it.
      let worst = 0,
        worstAt = "";
      for (let k = 1; k < series.length; k++) {
        const a = series[k - 1],
          c = series[k];
        const Ta = targets.get(a.y)!,
          Tc = targets.get(c.y)!;
        const share = Math.max(0.25, (1.5 * (c.now - a.now)) / 600);
        c.F.forEach((f, i) => {
          const allowed = share * d(S[i], Tc[i]) + d(Ta[i], Tc[i]) + 0.5;
          const ratio = d(f, a.F[i]) / allowed;
          if (ratio > worst) {
            worst = ratio;
            worstAt = `frame ${k} (${Math.round(a.now - t0)}-${Math.round(c.now - t0)} ms), mark ${i}: step ${d(f, a.F[i]).toFixed(1)} px, path ${d(S[i], Tc[i]).toFixed(1)} px`;
          }
        });
      }
      // What is on screen at a moment: the first frame drawn from then on, or,
      // once the story has stopped drawing (the morph is over), its last.
      const after = (ms: number) =>
        samples.find((s) => s.now - t0 >= ms) ?? samples.at(-1);
      const s300 = after(300),
        s650 = after(650),
        s1 = samples[0];
      return {
        frames: samples.length,
        startMean,
        worst,
        worstAt,
        times: series.map((x) => Math.round(x.now - t0)).join(","),
        // (b) What is left of the path at +300 ms (smoothstep is at .5): the
        // mean distance to the live target, over the mean distance from the
        // start to that same target (the start's own distance when nothing
        // scrolls).
        ratio300: s300
          ? mean(s300.F, targets.get(s300.y)!) / mean(S, targets.get(s300.y)!)
          : null,
        at300: s300 ? Math.round(s300.now - t0) : null,
        max650: s650
          ? Math.max(...s650.F.map((f, i) => d(f, targets.get(s650.y)![i])))
          : null,
        first: s1
          ? Math.max(...s1.F.map((f, i) => d(f, targets.get(s1.y)![i])))
          : null,
        scrolled: samples.some((s) => s.y !== y0),
      };
    },
    { selector, scroll },
  );
}

test.describe(
  "T5 field verbs",
  { tag: ["@core-motion", "@origins-absence"] },
  () => {
    test("T5 a lens morph keeps its clock under scroll, the Origins switch morphs, and reduced motion snaps", async ({
      page,
    }) => {
      const frame = await open(page, { width: 1440, height: 900 });
      await go(frame, 0);
      const lens = await morph(
        frame,
        '.lens-switch [data-lens="sphere"]',
        true,
      );
      test.info().annotations.push({
        type: "lens morph",
        description: JSON.stringify({
          frames: lens.frames,
          worst: lens.worst,
          ratio300: lens.ratio300,
          at300: lens.at300,
          max650: lens.max650,
        }),
      });
      expect(lens.scrolled, "the page scrolled during the morph").toBe(true);
      expect(lens.startMean).toBeGreaterThan(20);
      expect(
        lens.worst,
        `(a) no mark leaps in one frame: ${lens.worstAt}; frames at ${lens.times}`,
      ).toBeLessThanOrEqual(1);
      expect(
        lens.ratio300,
        "(b) mean distance to the live target at +300 ms",
      ).not.toBeNull();
      expect(lens.ratio300!).toBeLessThanOrEqual(0.6);
      expect(
        lens.max650,
        "(c) every mark on its live target at +650 ms",
      ).not.toBeNull();
      expect(lens.max650!).toBeLessThanOrEqual(0.5);
      await go(frame, 1);
      const origins = await morph(
        frame,
        "[data-origin-view]:not([aria-pressed='true'])",
        false,
      );
      test.info().annotations.push({
        type: "Origins switch",
        description: JSON.stringify({
          frames: origins.frames,
          worst: origins.worst,
          ratio300: origins.ratio300,
          at300: origins.at300,
          max650: origins.max650,
        }),
      });
      expect(origins.startMean).toBeGreaterThan(20);
      expect(
        origins.worst,
        `(a) Origins: ${origins.worstAt}; frames at ${origins.times}`,
      ).toBeLessThanOrEqual(1);
      expect(origins.ratio300!, "(b) Origins").toBeLessThanOrEqual(0.6);
      expect(origins.max650!, "(c) Origins").toBeLessThanOrEqual(0.5);
      // Reduced motion: the first frame drawn after the press is the target.
      const reduced = await open(page, {
        motion: "system",
        width: 1440,
        height: 900,
      });
      await go(reduced, 0);
      const snap = await morph(
        reduced,
        '.lens-switch [data-lens="helix"]',
        false,
      );
      expect(snap.startMean).toBeGreaterThan(20);
      expect(
        snap.first,
        "reduced: the first frame is the target",
      ).not.toBeNull();
      expect(snap.first!).toBeLessThanOrEqual(0.5);
    });
  },
);

/* ---- T6 pace and T7 budget -------------------------------------------------- */

test.describe("T6 pace", { tag: "@core-motion" }, () => {
  test("T6 five quick Next presses start fewer than 150 animations, pass through at quick pace, and the last chapter settles", async ({
    page,
  }) => {
    const frame = await open(page, { width: 1440, height: 900 });
    await settle(frame);
    const press = () =>
      frame.evaluate(async () => {
        const starts: string[] = [];
        const native = Element.prototype.animate;
        Element.prototype.animate = function (...args: any[]) {
          starts.push("waapi");
          return native.apply(this, args as any);
        };
        const listen = (event: AnimationEvent) =>
          starts.push(event.animationName);
        document.addEventListener("animationstart", listen, true);
        // Each arrival with its pace, when it started (the kit announces it at
        // the end of the chapter change, the moment the pace is decided) and
        // whether it started any count.
        const w = window as any;
        const arrivals: {
          act: number;
          pace: string;
          at: number;
          counts: number;
        }[] = [];
        let listening = true;
        w.__PULSE_KIT__.on(
          "arrive",
          ({
            act,
            pace,
            panel,
          }: {
            act: number;
            pace: string;
            panel: Element;
          }) => {
            if (listening)
              arrivals.push({
                act,
                pace,
                at: performance.now(),
                counts: panel.querySelectorAll(".pj-count-exact").length,
              });
          },
        );
        // Five presses, each as soon as the story has taken the one before
        // (its arrival announced; 1.5 s at most): as fast as the page can take
        // them, well inside a second on a page that keeps up. Timed presses
        // would let a starved page fold several into one scroll, leaving no
        // chapter change to pass through.
        const t0 = performance.now();
        const pressed: number[] = [];
        for (let i = 0; i < 5; i++) {
          const before = arrivals.length;
          pressed.push(performance.now() - t0);
          (document.querySelector("#next-act") as HTMLElement).click();
          const t = performance.now();
          while (arrivals.length === before && performance.now() - t < 1500)
            await new Promise((done) => setTimeout(done, 0));
        }
        const took = pressed.at(-1)!;
        // The last chapter settles: it lets go of its arrival, its pace and
        // every finite animation (polled: a busy page releases late).
        const state = () => {
          const panel = document.querySelectorAll(".panel")[
            Number(document.body.dataset.act)
          ] as HTMLElement;
          return {
            act: document.body.dataset.act,
            enter: panel.classList.contains("pulse-enter"),
            pace: panel.dataset.pjPace ?? null,
            running: panel
              .getAnimations({ subtree: true })
              .filter(
                (run) =>
                  run.playState === "running" &&
                  Number.isFinite(
                    Number(run.effect?.getComputedTiming().endTime),
                  ),
              ).length,
          };
        };
        const t1 = performance.now();
        let now = state();
        while (
          performance.now() - t1 < 10_000 &&
          (now.act !== "5" || now.enter || now.pace !== null || now.running)
        ) {
          await new Promise((done) => setTimeout(done, 100));
          now = state();
        }
        Element.prototype.animate = native;
        document.removeEventListener("animationstart", listen, true);
        listening = false;
        // Each arrival against the chapter change before it (the first press's
        // against the settled page, more than 700 ms back).
        const paced = arrivals.map((a, i) => ({
          ...a,
          gap: i ? Math.round(a.at - arrivals[i - 1].at) : null,
        }));
        return {
          took,
          started: starts.length,
          settledAfter: Math.round(performance.now() - t1),
          paced,
          ...now,
        };
      });
    // A change less than 700 ms after the previous one passes through (spec
    // §4.4): quick, with no counts; one 700 ms or more after it is a full
    // arrival. The two ends of the story are never passed through. Gaps
    // within 100 ms of the line are left alone (the page decides on its
    // own clock, a few ms from the one read here).
    const ends = [0, ACTS.length - 1];
    const tell = (x: Awaited<ReturnType<typeof press>>) =>
      x.paced
        .map(
          (a) =>
            `${a.act}:${a.pace}${a.gap === null ? "" : `+${a.gap}`}${a.counts ? ` (${a.counts} counts)` : ""}`,
        )
        .join(" ");
    let r = await press();
    let short = r.paced.filter(
      (a) => a.gap !== null && a.gap < 600 && !ends.includes(a.act),
    );
    // A page that draws no two chapters within 600 ms of each other (a
    // starved runner, frames a second apart) passes nothing through, and
    // rightly arrives in full each time: there is no pace to judge. Back to
    // the start, settled, and again, three times at most.
    for (let attempt = 2; !short.length && attempt <= 3; attempt++) {
      test.info().annotations.push({
        type: "pace",
        description: `no two chapters drawn within 600 ms (${tell(r)}); pressed again`,
      });
      await go(frame, 0);
      await sleep(frame, 900);
      r = await press();
      short = r.paced.filter(
        (a) => a.gap !== null && a.gap < 600 && !ends.includes(a.act),
      );
    }
    const story = tell(r);
    test.info().annotations.push({
      type: "presses",
      description: `five presses issued over ${Math.round(r.took)} ms; ${r.started} animations; arrivals ${story}; settled ${r.settledAfter} ms after the last`,
    });
    if (!short.length)
      test.info().annotations.push({
        type: "pace not judged",
        description: `the page drew no two chapters within 600 ms in three bursts (${story}); a pass-through cannot happen at that frame rate`,
      });
    expect(r.act).toBe("5");
    expect(r.started).toBeLessThan(150);
    expect(r.paced[0]?.pace, `the first press arrives in full: ${story}`).toBe(
      "full",
    );
    for (const a of r.paced.slice(1)) {
      if (a.gap === null) continue;
      if (a.gap < 600 && !ends.includes(a.act)) {
        expect(
          a.pace,
          `chapter ${a.act}, ${a.gap} ms after the last change, passes through: ${story}`,
        ).toBe("quick");
        expect(
          a.counts,
          `chapter ${a.act} passed through runs no count: ${story}`,
        ).toBe(0);
      }
      if (a.gap > 800 || ends.includes(a.act))
        expect(a.pace, `chapter ${a.act} arrives in full: ${story}`).toBe(
          "full",
        );
    }
    expect(r.enter, "the last chapter let go of its arrival").toBe(false);
    expect(r.pace).toBeNull();
    expect(r.running).toBe(0);
  });
});

// One arrival of chapter k by go(k), measured as §4.4 defines it: every
// finite animation the arriving chapter and the horizon start from the call
// on (the horizon's glide is the arrival's first step), each kept with its
// start on the document timeline, so a motion that starts late in the
// arrival is judged where it ends, not by its own length. Also the counts
// as each frame paints them, and what is still attached 1 s after.
async function arrival(frame: Frame, k: number) {
  return frame.evaluate(async (k) => {
    const w = window as any;
    const app = w.__CONTINUUM__;
    const counts = ".coverage-big strong, .hero-stats b, .policy-stat b";
    const panel = document.querySelectorAll(".panel")[k];
    const horizon = document.querySelector(".pj-horizon");
    const called = Number(document.timeline.currentTime ?? performance.now());
    const seen = new Map<Animation, { start: number; end: number }>();
    // Every frame's time: a start that comes in a frame drawn after a stall
    // was late by that stall at most.
    const frames: number[] = [called];
    const look = (now: number) => {
      frames.push(now);
      for (const run of [
        ...panel.getAnimations({ subtree: true }),
        ...(horizon?.getAnimations({ subtree: true }) ?? []),
      ]) {
        const timing = run.effect?.getComputedTiming();
        if (
          !timing ||
          !Number.isFinite(Number(timing.endTime)) ||
          run.startTime === null
        )
          continue;
        const start = Number(run.startTime);
        if (start < called - 1) continue;
        seen.set(run, { start, end: Number(timing.endTime) });
      }
    };
    // The counts as each frame paints them: a ResizeObserver callback runs
    // after every animation-frame callback of its frame (the counts' own
    // steps included), right before the paint.
    const figures: { now: number; text: string }[] = [];
    let on = true,
      flip = false;
    const dummy = document.createElement("i");
    dummy.style.cssText =
      "position:fixed;left:0;top:0;height:1px;width:1px;pointer-events:none;visibility:hidden";
    document.documentElement.append(dummy);
    const ro = new ResizeObserver(() => {
      figures.push({
        now: performance.now(),
        text: [...panel.querySelectorAll(counts)]
          .map((f) => f.textContent)
          .join("|"),
      });
    });
    ro.observe(dummy);
    const tick = (now: number) => {
      look(now);
      flip = !flip;
      dummy.style.width = flip ? "2px" : "1px";
      if (on) requestAnimationFrame(tick);
    };
    const t0 = performance.now();
    app.go(k);
    requestAnimationFrame(tick);
    // At least 1.2 s, and until the chapter has stopped moving (a busy page
    // starts its arrival late) and three frames have been painted since it
    // arrived, 6 s at most.
    const moving = () =>
      [
        ...panel.getAnimations({ subtree: true }),
        ...(horizon?.getAnimations({ subtree: true }) ?? []),
      ].some(
        (run) =>
          run.playState === "running" &&
          Number.isFinite(Number(run.effect?.getComputedTiming().endTime)),
      );
    const announced = () =>
      w.__arrivals.filter((a: any) => a.act === k && a.at >= t0 - 1).at(-1);
    const paintedSince = () => {
      const at = announced()?.at;
      return at === undefined ? 0 : figures.filter((f) => f.now > at).length;
    };
    while (
      performance.now() - t0 < 6000 &&
      (performance.now() - t0 < 1200 || moving() || paintedSince() < 3)
    )
      await new Promise((done) => setTimeout(done, 100));
    await new Promise((done) => setTimeout(done, 200));
    on = false;
    ro.disconnect();
    dummy.remove();
    const arrived = announced();
    const final = figures.at(-1)?.text ?? "";
    // A count ends by +800 ms, counted from its arrival, and starts from its
    // first painted frame, which shows 10 however late that frame comes
    // (spec §4.4; the arrival's own frame and the count's first step may
    // both be that late on a starved runner). Every frame after those two,
    // from +820 ms, shows the final value.
    const after = arrived ? figures.filter((f) => f.now > arrived.at) : [];
    const late = arrived
      ? after
          .slice(2)
          .filter((f) => f.now >= arrived.at + 820 && f.text !== final)
          .map((f) => `${Math.round(f.now - arrived.at)}: ${f.text}`)
      : [];
    const firstFrames = arrived
      ? after
          .slice(0, 2)
          .map((f) => `${Math.round(f.now - arrived.at)}: ${f.text}`)
      : [];
    // The designed end of each motion, from the arrival's first animation.
    // A motion that started in a frame drawn more than 50 ms after the one
    // before (a 60 Hz frame is 17 ms) may have been due that much earlier,
    // so that stall, and only that one, is taken back from its start: once
    // started, a motion runs on the clock, not on frames.
    const lostBefore = (start: number) => {
      const i = frames.findIndex((f) => f >= start - 1);
      return i > 0 ? Math.max(0, frames[i] - frames[i - 1] - 50) : 0;
    };
    const runs = [...seen.entries()];
    const first = Math.min(...runs.map(([, r]) => r.start));
    const label = (run: Animation) => {
      const target = (run.effect as KeyframeEffect | null)
        ?.target as Element | null;
      const where = target
        ? target.id ||
          (target.getAttribute("class") || target.tagName).split(" ")[0]
        : "?";
      return `${(run as CSSAnimation).animationName || (run as CSSTransition).transitionProperty || "script"} on ${where}`;
    };
    // A transition names its travel, so a late correction says how far it goes.
    const travel = (run: Animation) => {
      const property = (run as CSSTransition).transitionProperty;
      if (!property) return "";
      try {
        const key = property.startsWith("--")
          ? property
          : property.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        return ` (${(run.effect as KeyframeEffect)
          .getKeyframes()
          .map((f) => String(f[key] ?? "?"))
          .join(" → ")})`;
      } catch {
        return "";
      }
    };
    const ends = runs.map(([run, r]) => {
      const start =
        r.start === first
          ? 0
          : Math.max(0, r.start - lostBefore(r.start) - first);
      return {
        name: label(run) + travel(run),
        start: Math.round(r.start - first),
        end: Math.round(start + r.end),
      };
    });
    await new Promise((done) => setTimeout(done, 1000));
    const finished = document
      .getAnimations()
      .filter((run) => run.playState === "finished")
      .map(
        (run) =>
          (run as CSSAnimation).animationName ||
          (run as CSSTransition).transitionProperty ||
          "script",
      );
    const gaps = frames.slice(1).map((f, i) => Math.round(f - frames[i]));
    return {
      act: document.body.dataset.act,
      arrived: Boolean(arrived),
      ends,
      late,
      firstFrames,
      frames: after.length,
      finished,
      gaps,
    };
  }, k);
}

test.describe("T7 budget", { tag: ["@core-motion", "@all-units"] }, () => {
  test("T7 every chapter arrives within 800 ms, counts included, and lets go of its finished animations", async ({
    page,
  }) => {
    const frame = await open(page, { width: 1440, height: 900 });
    await settle(frame);
    await frame.evaluate(() => {
      const w = window as any;
      w.__arrivals = [];
      w.__PULSE_KIT__.on("arrive", ({ act }: { act: number }) =>
        w.__arrivals.push({ act, at: performance.now() }),
      );
    });
    for (const act of ACTS.slice(1)) {
      let r = await arrival(frame, act);
      // A starved runner can draw a whole arrival between two of its frames,
      // or none of it before the chapter lets go of it, leaving nothing to
      // judge; that chapter is entered again from the one before, twice at
      // most. An arrival that was seen is judged as it is.
      for (let again = 0; again < 2 && r.arrived && !r.ends.length; again++) {
        test.info().annotations.push({
          type: "arrival",
          description: `chapter ${act}: no motion seen (frame gaps ${r.gaps.join(" ")}), entered again`,
        });
        await go(frame, act - 1);
        await sleep(frame, 1200);
        r = await arrival(frame, act);
      }
      expect(r.act).toBe(String(act));
      expect(r.arrived, `chapter ${act} arrived`).toBe(true);
      expect(
        r.ends.length,
        `chapter ${act}: the arrival's motions were seen (frame gaps ${r.gaps.join(" ")})`,
      ).toBeGreaterThan(0);
      const last = r.ends.reduce((a, b) => (b.end > a.end ? b : a));
      test.info().annotations.push({
        type: "arrival",
        description: `chapter ${act}: ends at +${last.end} ms (${last.name}, started +${last.start})`,
      });
      const over = r.ends
        .filter((e) => e.end > 800)
        .map((e) => `${e.name}: +${e.start} to +${e.end}`);
      expect(
        over,
        `chapter ${act}: designed ends past 800 ms from the arrival's first motion`,
      ).toEqual([]);
      expect(
        r.frames,
        `chapter ${act}: frames painted after the arrival`,
      ).toBeGreaterThan(2);
      expect(
        r.late,
        `chapter ${act}: counts still moving after 800 ms (first frames ${r.firstFrames.join(", ")})`,
      ).toEqual([]);
      expect(
        r.finished,
        `chapter ${act}: finished animations still attached`,
      ).toEqual([]);
    }
  });
});

/* ---- T8 overlays ------------------------------------------------------------- */

test.describe("T8 overlays", { tag: "@chrome" }, () => {
  test("T8 a dialog exits, reopening mid-exit ends open with focus inside, and the toast exits", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const frame = await open(page, { width: 1440, height: 900 });
    await settle(frame);
    await frame.locator("#notebook-open").click();
    await expect(frame.locator("#tool-dialog")).toHaveAttribute("open", "");
    expect(
      await frame.evaluate(
        () =>
          getComputedStyle(document.querySelector("#tool-dialog")!)
            .animationName,
      ),
    ).toBe("pj-dialog-in");
    await settle(frame);
    // Watches an element leave: the transitions it runs, until it is gone.
    // Each one is caught by its transitionrun event (dispatched even when a
    // starved runner paints no frame while it runs) and on every frame.
    const leaving = (selector: string) =>
      frame.evaluate(async (selector) => {
        const el = document.querySelector(selector) as HTMLElement;
        const seen = new Set<string>();
        const heard = (event: TransitionEvent) => {
          if (event.target === el && !event.pseudoElement)
            seen.add(event.propertyName);
        };
        el.addEventListener("transitionrun", heard);
        const t0 = performance.now();
        await new Promise<void>((done) => {
          const tick = () => {
            for (const run of el.getAnimations())
              seen.add(
                (run as CSSTransition).transitionProperty ||
                  (run as CSSAnimation).animationName,
              );
            if (
              (getComputedStyle(el).display === "none" &&
                !el.getAnimations().length) ||
              performance.now() - t0 > 4000
            )
              done();
            else requestAnimationFrame(tick);
          };
          tick();
        });
        el.removeEventListener("transitionrun", heard);
        return { seen: [...seen], display: getComputedStyle(el).display };
      }, selector);
    const closing = leaving("#tool-dialog");
    await frame.evaluate(() => (window as any).__CONTINUUM__.close());
    const exit = await closing;
    expect(exit.seen, "the close runs an exit transition").toContain("opacity");
    expect(exit.display).toBe("none");
    await expect(frame.locator("#tool-dialog")).not.toHaveAttribute("open", "");
    // Open, close, and open again while the exit is still running. The exit
    // is started by reading the closed dialog's style (no frame is awaited,
    // so a starved runner cannot let it finish first); the reopen comes once
    // the page's own observers have seen the close.
    const midExit = await frame.evaluate(async () => {
      const app = (window as any).__CONTINUUM__,
        dialog = document.querySelector("#tool-dialog")!;
      app.open("notebook");
      await new Promise((done) => setTimeout(done, 260));
      app.close();
      void getComputedStyle(dialog).opacity;
      await Promise.resolve();
      const exiting =
        !dialog.hasAttribute("open") &&
        dialog
          .getAnimations()
          .some(
            (run) =>
              (run as CSSTransition).transitionProperty === "opacity" &&
              run.playState !== "finished",
          );
      app.open("notebook");
      return exiting;
    });
    expect(midExit, "the reopen came mid-exit").toBe(true);
    await settle(frame);
    const reopen = await frame.evaluate(() => {
      const dialog = document.querySelector("#tool-dialog")!;
      return {
        open: document.querySelectorAll("dialog[open]").length,
        focus: dialog.contains(document.activeElement),
        opacity: getComputedStyle(dialog).opacity,
      };
    });
    expect(reopen).toEqual({ open: 1, focus: true, opacity: "1" });
    await frame.evaluate(() => (window as any).__CONTINUUM__.close());
    await settle(frame);
    // The toast: the real one, from Copy link.
    await frame
      .getByRole("button", { name: "Copy a link to this exact view" })
      .click();
    await expect(frame.locator("#toast")).toHaveText(
      "Link to this view copied.",
    );
    // The story hides it after 2.8 s; only what runs once it is hidden is
    // its exit, heard by its transitionrun events (load-proof: they are sent
    // even when no frame is painted while the 200 ms exit runs) and seen on
    // every frame.
    const toast = await frame.evaluate(async () => {
      const el = document.querySelector("#toast") as HTMLElement;
      const seen = new Set<string>();
      const heard = (event: TransitionEvent) => {
        if (el.hidden && event.target === el) seen.add(event.propertyName);
      };
      el.addEventListener("transitionrun", heard);
      const t0 = performance.now();
      await new Promise<void>((done) => {
        const tick = () => {
          if (el.hidden)
            for (const run of el.getAnimations())
              seen.add(
                (run as CSSTransition).transitionProperty ||
                  (run as CSSAnimation).animationName,
              );
          if (
            (el.hidden &&
              getComputedStyle(el).display === "none" &&
              !el.getAnimations().length) ||
            performance.now() - t0 > 10_000
          )
            done();
          else requestAnimationFrame(tick);
        };
        tick();
      });
      // One more frame: a transition that ran between two frames sends its
      // events at the next one.
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      el.removeEventListener("transitionrun", heard);
      return { seen: [...seen], display: getComputedStyle(el).display };
    });
    expect(toast.seen, "the toast runs an exit").toContain("opacity");
    expect(toast.display).toBe("none");
  });
});

/* ---- T9 reduced motion from every source ---------------------------------- */

// What must be the same picture with motion on (once settled) and off.
function geometry() {
  const r = (el: Element | null) => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return [b.left, b.top, b.width, b.height];
  };
  const ps = (el: Element | null, p: string) => {
    if (!el) return null;
    const s = getComputedStyle(el, p);
    const t = (s.translate === "none" ? "0px 0px" : s.translate)
      .split(" ")
      .map(parseFloat);
    const scale =
      s.scale === "none" ? [1, 1] : s.scale.split(" ").map(parseFloat);
    return [
      t[0] || 0,
      t[1] || 0,
      parseFloat(s.width) || 0,
      parseFloat(s.height) || 0,
      scale[0],
    ];
  };
  const panel = document.querySelector(".panel.active")!;
  return {
    // Hidden, it keeps the last place it had: only a line that shows counts.
    horizon: r(document.querySelector(".pj-horizon:not([data-pj-off])")),
    bars: [...panel.querySelectorAll("#comparison-chart .bar-fill")]
      .slice(0, 8)
      .map(r),
    split: [...panel.querySelectorAll(".pj-split-bar > i")].map(r),
    trace: [...panel.querySelectorAll(".trace-path")].map(
      (p) => parseFloat(getComputedStyle(p).strokeDashoffset) || 0,
    ),
    rail: ps(panel.querySelector("#frontier-rail"), "::before"),
    track: ps(panel.querySelector("#workflow-graph"), "::after"),
    ring: ps(panel.querySelector("#workflow-graph"), "::before"),
    gate: r(panel.querySelector(".pj-sc-rule")),
  };
}

function pseudoProbe() {
  const out: Record<string, string> = {};
  const probe = (name: string, el: Element | null, p: string) => {
    if (!el) return void (out[name] = "missing");
    const s = getComputedStyle(el, p);
    out[name] = [
      s.animationDuration,
      s.animationIterationCount,
      s.transitionDuration,
    ].join("/");
  };
  probe(
    "radar ping ::after",
    document.querySelector(".pj-radar .reactor-node"),
    "::after",
  );
  probe(
    "radar ping ::before",
    document.querySelector(".pj-radar .reactor-node"),
    "::before",
  );
  probe(
    ".frontier-rail::before",
    document.querySelector(".frontier-rail"),
    "::before",
  );
  probe(
    ".side-index::before",
    document.querySelector(".side-index"),
    "::before",
  );
  probe(".masthead::after", document.querySelector(".masthead"), "::after");
  probe(".eyebrow::after", document.querySelector(".eyebrow"), "::after");
  probe(".hero::before", document.querySelector(".hero"), "::before");
  return out;
}

const close = (a: unknown, b: unknown): boolean => {
  if (typeof a === "number" && typeof b === "number")
    return Math.abs(a - b) <= 0.5;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => close(v, b[i]));
  return a === b;
};

test.describe(
  "T9 reduced motion",
  { tag: ["@core-motion", "@all-units"] },
  () => {
    for (const source of ["system", "switch", "menu", "read"] as const)
      test(`T9 reduced from the ${source === "read" ? "reading mode" : source === "menu" ? "story's motion menu" : source === "switch" ? "dashboard switch" : "system setting"}: off, announced once, nothing runs, the same picture`, async ({
        page,
        context,
      }) => {
        const frame = await open(page, { width: 1440, height: 900 });
        await settle(frame);
        const baseline: any[] = [];
        for (const act of ACTS) {
          await go(frame, act);
          await sleep(frame, 300);
          baseline.push(await frame.evaluate(geometry));
        }
        await go(frame, 0);
        await frame.evaluate(() => {
          const w = window as any;
          w.__motionEvents = [];
          w.__PULSE_KIT__.on("motion", (detail: unknown) =>
            w.__motionEvents.push(detail),
          );
        });
        if (source === "system")
          await page.emulateMedia({ reducedMotion: "reduce" });
        if (source === "switch") {
          // Another tab flips the dashboard's switch; this page hears it.
          const other = await context.newPage();
          await other.goto(NEUTRAL);
          await other.evaluate(() =>
            localStorage.setItem("unibench-motion", "reduced"),
          );
          await other.close();
        }
        if (source === "menu") {
          await frame.locator("#motion-open").click();
          await frame.locator("#motion-toggle").click();
          await page.keyboard.press("Escape");
        }
        if (source === "read")
          await frame
            .getByRole("button", { name: "Read as article" })
            .first()
            .click();
        await expect(frame.locator("body")).toHaveAttribute(
          "data-pj-motion",
          "off",
        );
        await sleep(frame, 600);
        expect(
          await frame.evaluate(() => (window as any).__motionEvents),
          "the kit's motion event, once",
        ).toEqual([{ off: true }]);
        for (const act of ACTS) {
          await frame.evaluate((a) => (window as any).__CONTINUUM__.go(a), act);
          await expect(frame.locator("body")).toHaveAttribute(
            "data-act",
            String(act),
          );
          // 1 s after the chapter is current; a busy page may still be
          // drawing it then, so the empty list is awaited a little longer.
          await sleep(frame, 1000);
          await frame
            .waitForFunction(
              () => document.getAnimations().length === 0,
              undefined,
              { timeout: 3000 },
            )
            .catch(() => undefined);
          const r = await frame.evaluate(() => ({
            motion: document.body.dataset.pjMotion,
            running: document
              .getAnimations()
              .map(
                (run) =>
                  `${(run as CSSAnimation).animationName || (run as CSSTransition).transitionProperty || "script"}${run.effect && (run.effect as KeyframeEffect).pseudoElement ? (run.effect as KeyframeEffect).pseudoElement : ""}:${run.playState}`,
              ),
          }));
          expect(r.motion, `chapter ${act}`).toBe("off");
          expect(
            r.running,
            `chapter ${act}: animations 1 s after arrival`,
          ).toEqual([]);
          if (source !== "read") {
            // Reading mode is the article: a different layout by design.
            const g = await frame.evaluate(geometry);
            for (const key of Object.keys(g) as (keyof typeof g)[])
              expect(
                close(g[key], baseline[act][key]),
                `chapter ${act} ${key}: ${JSON.stringify(g[key])} vs motion on ${JSON.stringify(baseline[act][key])}`,
              ).toBe(true);
          }
        }
        const probe = await frame.evaluate(pseudoProbe);
        for (const [name, value] of Object.entries(probe)) {
          if (value === "missing") continue;
          const [duration, iterations, transition] = value.split("/");
          expect(
            duration.split(", ").every((v) => v === "0s"),
            `${name} animation-duration ${duration}`,
          ).toBe(true);
          expect(
            iterations.split(", ").every((v) => v === "1"),
            `${name} iterations ${iterations}`,
          ).toBe(true);
          expect(
            transition.split(", ").every((v) => v === "0s"),
            `${name} transition-duration ${transition}`,
          ).toBe(true);
        }
        expect(
          Object.values(probe).filter((v) => v !== "missing").length,
        ).toBeGreaterThanOrEqual(5);
        expect(
          await frame.evaluate(
            () =>
              document
                .getAnimations()
                .filter(
                  (run) => (run.effect as KeyframeEffect | null)?.pseudoElement,
                ).length,
          ),
        ).toBe(0);
      });

    // The studio's stepper draws its indicator on .side-index::before, a
    // pseudo-element §4.9 names for the probe; the standalone story has the
    // chapter rail there instead.
    test("T9 reduced in the studio from the dashboard switch: the stepper's indicator is still and in the same place", async ({
      page,
      context,
    }) => {
      const frame = await open(page, {
        where: "studio",
        width: 1440,
        height: 900,
      });
      await settle(frame);
      const indicator = () =>
        frame.evaluate(() => {
          const s = getComputedStyle(
            document.querySelector(".side-index")!,
            "::before",
          );
          const t = (s.translate === "none" ? "0px 0px" : s.translate)
            .split(" ")
            .map(parseFloat);
          const scale = s.scale === "none" ? 1 : parseFloat(s.scale);
          return [
            t[0] || 0,
            t[1] || 0,
            parseFloat(s.width) || 0,
            parseFloat(s.height) || 0,
            scale,
          ];
        });
      const baseline: Record<number, number[]> = {};
      for (const act of [4, 3]) {
        await go(frame, act);
        await sleep(frame, 300);
        baseline[act] = await indicator();
      }
      expect(
        Math.abs(baseline[4][1] - baseline[3][1]) +
          Math.abs(baseline[4][0] - baseline[3][0]),
        "the indicator marks the chapter",
      ).toBeGreaterThan(4);
      await frame.evaluate(() => {
        const w = window as any;
        w.__motionEvents = [];
        w.__PULSE_KIT__.on("motion", (detail: unknown) =>
          w.__motionEvents.push(detail),
        );
      });
      // Another tab flips the dashboard's switch; the studio hears it.
      const other = await context.newPage();
      await other.goto(NEUTRAL);
      await other.evaluate(() =>
        localStorage.setItem("unibench-motion", "reduced"),
      );
      await other.close();
      await expect(frame.locator("body")).toHaveAttribute(
        "data-pj-motion",
        "off",
      );
      await sleep(frame, 600);
      expect(
        await frame.evaluate(() => (window as any).__motionEvents),
        "the kit's motion event, once",
      ).toEqual([{ off: true }]);
      expect(
        close(await indicator(), baseline[3]),
        "the indicator stays on chapter 03",
      ).toBe(true);
      for (const act of [4, 0]) {
        await frame.evaluate((a) => (window as any).__CONTINUUM__.go(a), act);
        await expect(frame.locator("body")).toHaveAttribute(
          "data-act",
          String(act),
        );
        await sleep(frame, 1000);
        await frame
          .waitForFunction(
            () => document.getAnimations().length === 0,
            undefined,
            { timeout: 3000 },
          )
          .catch(() => undefined);
        const running = await frame.evaluate(() =>
          document
            .getAnimations()
            .map(
              (run) =>
                `${(run as CSSAnimation).animationName || (run as CSSTransition).transitionProperty || "script"}${(run.effect as KeyframeEffect | null)?.pseudoElement ?? ""}:${run.playState}`,
            ),
        );
        expect(
          running,
          `studio chapter ${act}: animations 1 s after arrival`,
        ).toEqual([]);
        if (act === 4)
          expect(
            close(await indicator(), baseline[4]),
            `the indicator on chapter 04: ${await indicator()} vs motion on ${baseline[4]}`,
          ).toBe(true);
      }
      const probe = await frame.evaluate(pseudoProbe);
      expect(probe[".side-index::before"], "the stepper's indicator").not.toBe(
        "missing",
      );
      for (const [name, value] of Object.entries(probe)) {
        if (value === "missing") continue;
        const [duration, iterations, transition] = value.split("/");
        expect(
          duration.split(", ").every((v) => v === "0s"),
          `studio ${name} animation-duration ${duration}`,
        ).toBe(true);
        expect(
          iterations.split(", ").every((v) => v === "1"),
          `studio ${name} iterations ${iterations}`,
        ).toBe(true);
        expect(
          transition.split(", ").every((v) => v === "0s"),
          `studio ${name} transition-duration ${transition}`,
        ).toBe(true);
      }
    });
  },
);

/* ---- T10 layout audits ------------------------------------------------------ */

test.describe("T10 layout audits", { tag: "@all-units" }, () => {
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [1920, 1080],
  ] as const)
    test(`T10 A1-A5 at ${width}x${height}, every chapter (reduced)`, async ({
      page,
    }) => {
      const found: string[] = [];
      const frame = await open(page, { motion: "switch", width, height });
      for (const act of ACTS) {
        await go(frame, act);
        const f = await audits.layout(frame, audits.VIEW);
        const at = `${act}`;
        if (f.overflow > 1) found.push(`${at} A1 overflow ${f.overflow}px`);
        for (const x of f.overlap) found.push(`${at} A2 ${x}`);
        for (const x of f.crop) found.push(`${at} A3 ${x}`);
        for (const x of f.floor) found.push(`${at} A4 ${x}`);
        for (const x of f.targets) found.push(`${at} A5 ${x}`);
      }
      expect(found, found.join("\n")).toEqual([]);
    });
});

/* ---- T11 amber ------------------------------------------------------------------ */

// The accent is the LOCK, cream with a shape (docs/COSMIC.md): the reader's
// place, choice, focus and the primary action. Two marks stand before any
// choice and in every state: the field's primary action, and the one pressed
// tab of a chapter that has tabs. The budgets count what comes on top.
const STANDING: Record<number, number> = { 0: 2, 1: 1, 2: 1, 4: 1 };
const PLACED = /\.pj-cta$|\.primary$|\.pj-seg\b.*::before$/;
const BEFORE: Record<number, number> = {
  0: 0,
  1: 0,
  2: 0,
  3: 0,
  4: 0,
  5: 1,
  6: 1,
  7: 1,
};
const AFTER: Record<number, number> = {
  0: 3,
  1: 2,
  2: 0,
  3: 2,
  4: 3,
  5: 2,
  6: 2,
  7: 1,
};

test.describe("T11 amber", { tag: "@all-units" }, () => {
  test(`T11 amber marks what the reader did: none for the story's defaults, within budget after each kind of choice`, async ({
    page,
  }) => {
    const frame = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    const census = async () => {
      await page.mouse.move(1, 1);
      const panel = await audits.amber(frame, ".panel.active");
      const closing = await audits.amber(
        frame,
        ".panel.active :is(.pj-sources, .pj-dock, .pj-series)",
      );
      await page.mouse.move(720, 450);
      const chrome = await audits.amber(
        frame,
        ".masthead, .transport, .side-index",
      );
      return { panel, closing, chrome };
    };
    const accent = await frame.evaluate(() => {
      const i = document.createElement("i");
      i.style.color = "var(--accent)";
      document.body.append(i);
      const rgb = (getComputedStyle(i).color.match(/[\d.]+/g) || [])
        .slice(0, 3)
        .map((c) => String(Math.round(Number(c))))
        .join(",");
      i.remove();
      return rgb;
    });
    const ink = () =>
      frame.evaluate(() => ({
        cursor: (window as any).__PULSE_INK__().cursor ?? null,
        mark: (window as any).__PULSE_INK__().mark,
      }));
    // Before any input.
    expect(
      await frame.evaluate(() => document.body.dataset.pjChosen ?? null),
    ).toBeNull();
    expect((await ink()).cursor).toBeNull();
    for (const act of ACTS) {
      await go(frame, act);
      const c = await census();
      expect(
        c.panel.length,
        `chapter ${act} before input: ${c.panel.join(", ")}`,
      ).toBeLessThanOrEqual(BEFORE[act] + (STANDING[act] ?? 0));
      expect(
        c.panel.filter((x) => !PLACED.test(x) && !c.closing.includes(x)),
        `chapter ${act} before input: only a primary action or a pressed tab`,
      ).toEqual([]);
      if (act === 7)
        expect(
          c.panel.length - c.closing.length,
          `Scenario before input: ${c.panel}`,
        ).toBe(0);
      if (act === 5)
        expect(c.panel.join(" ")).toMatch(
          c.panel.length ? /#follow-trace/ : /^$/,
        );
      if (act === 6)
        expect(c.panel.join(" ")).toMatch(c.panel.length ? /#run-play/ : /^$/);
      expect(
        c.chrome.length,
        `chrome on chapter ${act}: ${c.chrome.join(", ")}`,
      ).toBeLessThanOrEqual(4);
      expect((await ink()).mark).not.toBe(accent);
    }
    // One choice of each kind, by the reader's own hand.
    await go(frame, 0);
    await frame
      .locator("#frontier-rail > button:not(.selected)")
      .first()
      .click();
    await go(frame, 1);
    const card = frame
      .locator(
        ".source-card[data-source]:not(.selected):not([aria-pressed='true'])",
      )
      .first();
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await go(frame, 4);
    await frame
      .locator(".panel.active .bar-row[data-ob]:not(.pj-selected)")
      .first()
      .click();
    await page.keyboard.press("Escape");
    await frame.locator('.panel.active [data-chart="distribution"]').click();
    await settle(frame);
    await frame.locator(".panel.active [data-bin]").first().click();
    await page.keyboard.press("Escape");
    await frame.locator('.panel.active [data-chart="bars"]').click();
    await expect(frame.locator("body")).toHaveAttribute(
      "data-pj-chosen",
      /cell/,
    );
    const chosen = (
      await frame.evaluate(() => document.body.dataset.pjChosen ?? "")
    )
      .split(" ")
      .sort();
    expect(chosen).toEqual(["bin", "cell", "release", "report"]);
    expect(
      (await ink()).cursor,
      "the field's cursor turns amber once a cell is chosen",
    ).toBe(accent);
    for (const act of ACTS) {
      await go(frame, act);
      const c = await census();
      expect(
        c.panel.length,
        `chapter ${act} after the choices: ${c.panel.join(", ")}`,
      ).toBeLessThanOrEqual(AFTER[act] + (STANDING[act] ?? 0));
      // What stands is counted apart, so nothing else hides in its allowance.
      const chosenHere = c.panel.filter((x) => !PLACED.test(x));
      expect(
        chosenHere.length,
        `chapter ${act} after the choices, on top: ${chosenHere.join(", ")}`,
      ).toBeLessThanOrEqual(AFTER[act]);
      // The census sees a choice: the chosen release in the field and the
      // chosen row in Compare are now amber.
      if (act === 0 || act === 4)
        expect(
          chosenHere.length,
          `chapter ${act} shows the reader's choice`,
        ).toBeGreaterThan(0);
      if (act === 7)
        expect(
          c.panel.length - c.closing.length,
          `Scenario at rest: ${c.panel}`,
        ).toBe(0);
      expect(
        c.chrome.length,
        `chrome on chapter ${act}: ${c.chrome.join(", ")}`,
      ).toBeLessThanOrEqual(4);
      expect((await ink()).mark).not.toBe(accent);
    }
    // Hovering a release draws a neutral tether (hover is not a choice).
    await go(frame, 0);
    const row = frame.locator("#frontier-rail > button:not(.selected)").nth(1);
    await row.hover();
    await expect(frame.locator(".pj-tether")).toHaveAttribute(
      "data-state",
      /on|reset/,
    );
    expect(await audits.amber(frame, ".pj-tether, .pj-tether *")).toEqual([]);
  });

  test("T11 an entry URL that names a cell other than its report's first starts with that cell chosen", async ({
    page,
  }) => {
    const frame = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    const hash = await frame.evaluate(() => {
      const app = (window as any).__CONTINUUM__;
      const { report, cell } = app.getState();
      const cells = app.index.bySource.get(report) as { id: string }[];
      const other = cells.find(
        (c) => c.id !== cell && c.id !== cells[0].id,
      )!.id;
      const params = new URLSearchParams(location.hash.slice(1));
      params.set("cell", other);
      return `#${params}`;
    });
    const again = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
      hash,
    });
    await expect(again.locator("body")).toHaveAttribute(
      "data-pj-chosen",
      /\bcell\b/,
    );
  });
});

/* ---- T12 Compare truth and T13 precision ------------------------------------------ */

// Selects a report and an evaluation and waits for Compare's head to name it.
async function cohort(frame: Frame, report: string, benchmark: string) {
  await frame.evaluate(
    ([report, benchmark]) => {
      const app = (window as any).__CONTINUUM__;
      app.selectReport(report);
      const select = document.querySelector(
        "#metric-select",
      ) as HTMLSelectElement;
      select.value = benchmark;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    },
    [report, benchmark] as const,
  );
  await expect(
    frame.locator("#comparison-chart > p.pj-ev-head"),
  ).toHaveAttribute(
    "data-key",
    new RegExp(`\\|${benchmark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\|`),
  );
  await settle(frame);
}

// Every row of the chart on screen against the dashboard's own scale.
function compareRows() {
  const app = (window as any).__CONTINUUM__,
    C = (window as any).__UB_COHORT__,
    idx = app.index;
  const { report, cell } = app.getState();
  const o0 = idx.maps.observations.get(cell);
  const bench = idx.maps.benchmarks.get(o0.benchmarkId);
  const rows = (idx.bySource.get(report) || []).filter(
    (o: any) => o.benchmarkId === bench.id,
  );
  const num = (o: any) => o.value !== null && Number.isFinite(o.value);
  const scale = C.scaleFor(
    bench.unit,
    bench.direction,
    rows.filter(num).map((o: any) => o.value),
  );
  const chart = document.querySelector("#comparison-chart")!;
  const head = chart.firstElementChild as HTMLElement;
  const bad: string[] = [];
  const words =
    bench.direction === "lower" ? "lower is better" : "higher is better";
  if (
    !head.textContent!.includes(bench.unit) ||
    !head.textContent!.includes(words)
  )
    bad.push(`head words: ${head.textContent}`);
  const labels = [...head.querySelectorAll(".pj-ev-label")].map(
    (l) => l.textContent,
  );
  let bars = 0,
    negatives = 0,
    missing = 0;
  for (const row of chart.querySelectorAll<HTMLElement>(".bar-row[data-ob]")) {
    const o = idx.maps.observations.get(row.dataset.ob);
    const fill = row.querySelector(".bar-fill"),
      rail = row.querySelector(".bar-rail");
    const place = row.querySelector(".pj-ev-place");
    const drawn =
      fill &&
      getComputedStyle(fill).display !== "none" &&
      fill.getBoundingClientRect().width > 0;
    if (!num(o)) {
      missing++;
      if (place) bad.push(`missing ${o.id} has a rank`);
      if (drawn) bad.push(`missing ${o.id} has a bar`);
      continue;
    }
    if (scale.kind === "none") {
      if (drawn) bad.push(`kind none: ${o.id} has a bar`);
      if (place) bad.push(`kind none: ${o.id} has a rank`);
      continue;
    }
    bars++;
    const fr = fill!.getBoundingClientRect(),
      rr = rail!.getBoundingClientRect();
    const at = C.positionOn(scale, o.value);
    if (scale.kind === "range") {
      const cx = fr.left + fr.width / 2 - rr.left;
      if (Math.abs(cx - at * rr.width) > 1 || fr.width > 12)
        bad.push(
          `range dot ${o.displayValue}: ${cx.toFixed(1)} vs ${(at * rr.width).toFixed(1)}`,
        );
    } else {
      const zero = scale.kind === "signed" ? C.positionOn(scale, 0) : 0;
      const L = Math.min(zero, at) * rr.width,
        R = Math.max(zero, at) * rr.width;
      if (
        Math.abs(fr.left - rr.left - L) > 1 ||
        Math.abs(fr.right - rr.left - R) > 1
      )
        bad.push(
          `bar ${o.displayValue}: [${(fr.left - rr.left).toFixed(1)}, ${(fr.right - rr.left).toFixed(1)}] vs [${L.toFixed(1)}, ${R.toFixed(1)}]`,
        );
      if (Math.abs(fr.width / rr.width - Math.abs(at - zero)) * rr.width > 1)
        bad.push(
          `bar ${o.displayValue}: width ratio ${(fr.width / rr.width).toFixed(4)} vs ${Math.abs(at - zero).toFixed(4)}`,
        );
      if (scale.kind === "signed" && o.value < 0) {
        negatives++;
        const zl = row.querySelector(".ev-zero-line")?.getBoundingClientRect();
        if (!zl || Math.abs(fr.right - (zl.left + zl.width / 2)) > 1)
          bad.push(`negative ${o.displayValue} does not touch the zero line`);
      }
    }
    const rank = C.competitionRank(
      o,
      rows,
      bench,
      (id: string) => idx.maps.models.get(id)?.name || id,
    );
    const expected = `${rank.tied ? "=" : ""}${rank.position}`;
    if (place?.textContent !== expected)
      bad.push(
        `rank of ${o.displayValue}: ${place?.textContent} vs ${expected}`,
      );
  }
  const ticks =
    scale.kind === "none"
      ? []
      : scale.ticks.map((t: number) =>
          new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
            t,
          ),
        );
  return {
    kind: scale.kind,
    caption: scale.caption ?? null,
    head: head.textContent,
    headKind: head.dataset.kind,
    labels,
    ticks,
    bars,
    negatives,
    missing,
    bad,
    tracks: chart.querySelectorAll(".ev-track, .pj-cx-track").length,
  };
}

test.describe("T12 Compare truth", { tag: "@context-compare" }, () => {
  test("T12 bars sit on the cohort's own scale: zero, signed, range and none; a selection stays steady and a view switch arrives", async ({
    page,
  }) => {
    const frame = await open(page, { width: 1440, height: 900 });
    await go(frame, 4);
    // Find the cohorts in the snapshot with the dashboard's own scale.
    const pick = await frame.evaluate(() => {
      const app = (window as any).__CONTINUUM__,
        C = (window as any).__UB_COHORT__,
        idx = app.index;
      const num = (o: any) => o.value !== null && Number.isFinite(o.value);
      const cohorts = new Map<string, any[]>();
      for (const o of idx.data.observations) {
        const key = `${o.sourceId}|${o.benchmarkId}`;
        (cohorts.get(key) || cohorts.set(key, []).get(key))!.push(o);
      }
      const all = [...cohorts.entries()].map(([key, rows]) => {
        const [source, benchmark] = key.split("|");
        const bench = idx.maps.benchmarks.get(benchmark);
        const scale = C.scaleFor(
          bench.unit,
          bench.direction,
          rows.filter(num).map((o: any) => o.value),
        );
        return {
          source,
          benchmark,
          name: bench.name,
          report:
            idx.maps.sources.get(source)?.title ??
            idx.maps.sources.get(source)?.name ??
            source,
          kind: scale.kind,
          numbers: rows.filter(num).length,
          negative: rows.some((o: any) => num(o) && o.value < 0),
          unit: bench.unit,
        };
      });
      const banker = all.find(
        (c) => c.source === "minimax-m3" && /BankerToolBench/.test(c.name),
      )!;
      const signed =
        all.find(
          (c) =>
            c.kind === "signed" &&
            c.negative &&
            /Inkling/i.test(c.report) &&
            /Omniscience/i.test(c.name),
        ) || all.find((c) => c.kind === "signed" && c.negative)!;
      const range =
        all.find((c) => c.kind === "range" && /elo/i.test(c.unit)) ||
        all.find((c) => c.kind === "range")!;
      const none = all.find((c) => c.kind === "none" && c.numbers === 1)!;
      return {
        banker,
        signed,
        range,
        none,
        counts: {
          none1: all.filter((c) => c.kind === "none" && c.numbers === 1).length,
          none0: all.filter((c) => c.kind === "none" && c.numbers === 0).length,
        },
      };
    });
    expect(pick.counts, "kind none cohorts in the snapshot").toEqual({
      none1: 14,
      none0: 3,
    });
    for (const [name, c] of Object.entries({
      banker: pick.banker,
      signed: pick.signed,
      range: pick.range,
    })) {
      await cohort(frame, c.source, c.benchmark);
      const r = await frame.evaluate(compareRows);
      expect(r.bad, `${name} (${c.report} · ${c.name})`).toEqual([]);
      expect(r.kind).toBe(name === "banker" ? "zero" : name);
      expect(r.labels, `${name}: the head's ticks are niceTicks`).toEqual(
        r.ticks,
      );
      expect(r.bars).toBeGreaterThan(1);
      if (name === "signed") expect(r.negatives).toBeGreaterThan(0);
    }
    // Kind none: no bar, no track, no rank, no ticks, and the words.
    await cohort(frame, pick.none.source, pick.none.benchmark);
    const none = await frame.evaluate(compareRows);
    expect(none.kind).toBe("none");
    expect(none.bad).toEqual([]);
    expect(none.labels).toEqual([]);
    expect(none.tracks).toBe(0);
    expect(none.head).toContain("Only result in this report");
    // The same cohort in Context's matrix has no track under its value.
    await go(frame, 3);
    const matrix = await frame.evaluate(async (benchmark) => {
      const next = document.querySelector(
        "#matrix-next",
      ) as HTMLButtonElement | null;
      for (let page = 0; page < 30; page++) {
        const cell = [
          ...document.querySelectorAll<HTMLElement>(
            "#matrix td button[data-ob]",
          ),
        ].find(
          (b) =>
            (window as any).__CONTINUUM__.index.maps.observations.get(
              b.dataset.ob,
            )?.benchmarkId === benchmark,
        );
        if (cell) {
          const row = cell.closest("tr")!;
          return {
            tracks: row.querySelectorAll(".ev-track, .pj-cx-track").length,
            words:
              row.textContent +
              " " +
              [
                ...row.querySelectorAll(
                  "[data-pj-note-words], [data-pj-unit-words]",
                ),
              ]
                .map((e) => (e as HTMLElement).dataset.pjNoteWords || "")
                .join(" "),
          };
        }
        if (!next || next.disabled) break;
        next.click();
        await new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        );
      }
      return null;
    }, pick.none.benchmark);
    expect(matrix, "the kind-none cohort's row in Context").not.toBeNull();
    expect(matrix!.tracks).toBe(0);
    // Steady redraw: a selection keeps the chart steady and plays nothing; a
    // view switch plays the arrival.
    await go(frame, 4);
    await cohort(frame, pick.banker.source, pick.banker.benchmark);
    await frame.evaluate(() => {
      const w = window as any;
      w.__grow = [];
      document.addEventListener(
        "animationstart",
        (e) => {
          // A line of dots runs out from zero; a negative one still grows.
          if (["pj-cc-run", "pj-grow-x"].includes(e.animationName))
            w.__grow.push(performance.now());
        },
        true,
      );
    });
    const row = frame
      .locator("#comparison-chart .bar-row[data-ob]:not(.pj-selected)")
      .first();
    const ob = (await row.getAttribute("data-ob"))!;
    await row.click();
    await page.keyboard.press("Escape");
    await expect(
      frame.locator(`#comparison-chart .bar-row[data-ob="${ob}"]`),
    ).toHaveClass(/pj-selected/);
    await settle(frame);
    await sleep(frame, 300);
    await expect(frame.locator("#comparison-chart")).toHaveClass(/pj-steady/);
    expect(
      await frame.evaluate(() => (window as any).__grow.length),
      "a selection plays no arrival",
    ).toBe(0);
    await frame.locator('.panel.active [data-chart="spectrum"]').click();
    await expect(frame.locator("#comparison-chart")).not.toHaveClass(
      /pj-steady/,
    );
    await settle(frame);
    await frame.locator('.panel.active [data-chart="bars"]').click();
    await expect
      .poll(() => frame.evaluate(() => (window as any).__grow.length), {
        message: "a view switch plays the arrival",
      })
      .toBeGreaterThan(0);
  });
});

test.describe("T13 precision", { tag: "@context-compare" }, () => {
  test("T13 the Brier score cohort prints its ends and bin edges in its reported precision", async ({
    page,
  }) => {
    const frame = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    await go(frame, 4);
    const brier = await frame.evaluate(() => {
      const idx = (window as any).__CONTINUUM__.index;
      // Brier score (0.1155-0.1276), not the Brier Index cohorts (56.2 ...).
      const o = idx.data.observations.find(
        (o: any) =>
          idx.maps.benchmarks.get(o.benchmarkId)?.unit === "Brier score" &&
          /^inkling-small$/.test(o.sourceId),
      );
      return o ? { source: o.sourceId, benchmark: o.benchmarkId } : null;
    });
    expect(brier, "the Inkling-Small Brier score cohort").not.toBeNull();
    await cohort(frame, brier!.source, brier!.benchmark);
    await frame.locator('.panel.active [data-chart="spectrum"]').click();
    await settle(frame);
    const decimals = (s: string) => /\d+\.(\d+)/.exec(s)?.[1].length ?? 0;
    // The axis ends ("lowest 0.1155", "highest 0.1276"), never "0.1 … 0.1".
    const ends = await frame.evaluate(() =>
      [...document.querySelectorAll("#comparison-chart .spectrum-axis > span")]
        .map((l) => l.textContent!.trim())
        .filter(Boolean),
    );
    expect(ends.length, "spectrum ends").toBe(2);
    for (const end of ends)
      expect(decimals(end), `spectrum end ${end}`).toBe(4);
    expect(
      new Set(ends.map((end) => /[\d.]+$/.exec(end)?.[0])).size,
      `ends ${ends.join(" … ")}`,
    ).toBe(2);
    await frame.locator('.panel.active [data-chart="distribution"]').click();
    await settle(frame);
    const bins = await frame.evaluate(() =>
      [
        ...document.querySelectorAll("#comparison-chart .hist-column small"),
      ].map((s) => s.textContent!.trim()),
    );
    expect(bins.length).toBeGreaterThan(1);
    for (const bin of bins) {
      const edges = bin.match(/\d+\.\d+/g) || [];
      expect(edges.length, `bin ${bin}`).toBeGreaterThan(0);
      for (const edge of edges) expect(decimals(edge), `bin ${bin}`).toBe(4);
    }
    expect(new Set(bins).size, `bins ${bins.join(" | ")}`).toBe(bins.length);
  });
});

/* ---- T14 missing kinds ------------------------------------------------------ */

test.describe(
  "T14 missing kinds",
  { tag: ["@origins-absence", "@context-compare"] },
  () => {
    test("T14 each missing kind keeps its own words: Absence's kinds line, every matrix cell's mark, and the uncaptured dash", async ({
      page,
    }) => {
      const frame = await open(page, {
        motion: "switch",
        width: 1440,
        height: 900,
      });
      const kinds = await frame.evaluate(() => {
        const C = (window as any).__UB_COHORT__;
        const counts: Record<string, number> = {};
        for (const o of (window as any).__CONTINUUM__.index.data.observations) {
          const state = C.cellState(o);
          counts[state] = (counts[state] || 0) + 1;
        }
        return counts;
      });
      const missingKinds = Object.entries(kinds).filter(
        ([kind]) => kind !== "numeric",
      );
      expect(missingKinds.reduce((sum, [, n]) => sum + n, 0)).toBe(358);
      await go(frame, 2);
      const line = (await frame.locator(".pj-split-kinds").innerText()).replace(
        /\s+/g,
        " ",
      );
      for (const [kind, label] of [
        ["not-reported", "not reported"],
        ["unlabeled-chart-point", "plotted without a number"],
        ["not-applicable", "not applicable"],
      ] as const) {
        const n = kinds[kind];
        expect(n, `cellState count for ${label}`).toBeGreaterThan(0);
        expect(line, `the kinds line names ${n} ${label}`).toContain(
          `${n} ${label}`,
        );
      }
      expect(line).toMatch(/296 not reported/);
      expect(line).toMatch(/60 plotted without a number/);
      expect(line).toMatch(/2 not applicable/);
      // Every nonnumeric matrix cell, in every report, on every page.
      await go(frame, 3);
      const matrix = await frame.evaluate(async () => {
        const app = (window as any).__CONTINUUM__,
          C = (window as any).__UB_COHORT__,
          idx = app.index;
        const wait = () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(done)),
          );
        const bad: string[] = [];
        let cells = 0,
          absent = 0,
          absentWords = 0;
        for (const source of idx.data.sources) {
          app.selectReport(source.id);
          await wait();
          const seen = new Set<string>();
          for (let page = 0; page < 40; page++) {
            const key = [
              ...document.querySelectorAll<HTMLElement>(
                "#matrix td button[data-ob]",
              ),
            ]
              .map((b) => b.dataset.ob)
              .join(",");
            if (seen.has(key)) break;
            seen.add(key);
            for (const button of document.querySelectorAll<HTMLElement>(
              "#matrix td button.nonnumeric",
            )) {
              const o = idx.maps.observations.get(button.dataset.ob);
              const mark = button.querySelector<HTMLElement>(
                ".ev-mark[data-state]",
              );
              cells++;
              if (!mark || mark.dataset.state !== C.cellState(o))
                bad.push(
                  `${o.id}: ${mark?.dataset.state} vs ${C.cellState(o)}`,
                );
            }
            for (const dash of document.querySelectorAll<HTMLElement>(
              '#matrix span[title="No captured combination"]',
            )) {
              absent++;
              if (dash.textContent !== "—")
                bad.push(`dash text ${dash.textContent}`);
              if (
                /Not captured in this report/.test(
                  dash.parentElement!.textContent || "",
                )
              )
                absentWords++;
            }
            const next = document.querySelector(
              "#matrix-next",
            ) as HTMLButtonElement | null;
            if (!next || next.disabled) break;
            next.click();
            await wait();
          }
        }
        return { bad: bad.slice(0, 20), cells, absent, absentWords };
      });
      expect(
        matrix.cells,
        "nonnumeric cells seen in the matrix",
      ).toBeGreaterThan(50);
      expect(matrix.bad).toEqual([]);
      expect(matrix.absent, "uncaptured combinations seen").toBeGreaterThan(0);
      expect(matrix.absentWords, "each dash keeps its words beside it").toBe(
        matrix.absent,
      );
    });
  },
);

/* ---- T15 identities and units ------------------------------------------------- */

test.describe("T15 identities and units", { tag: "@field" }, () => {
  test("T15 configurations, chip units, undated releases and the snapshot date are the truth", async ({
    page,
  }) => {
    const frame = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    const deepseek = frame.locator("#frontier-rail > button", {
      hasText: "DeepSeek V4.1 Flash",
    });
    await expect(deepseek.locator(".pj-rail-configs")).toHaveText(
      /9 configurations/,
    );
    // The chip's count carries its unit (computed, not textContent).
    const units = await frame.evaluate(() =>
      [...document.querySelectorAll("#provider-orbit button small")].map(
        (s) => getComputedStyle(s, "::after").content,
      ),
    );
    expect(units.length).toBeGreaterThan(3);
    for (const unit of units) expect(unit).toBe('" cells"');
    const undated = await frame.evaluate(() => {
      const data = JSON.parse(
        document.querySelector("#frontier-data")!.textContent!,
      );
      return (data.models as { releaseDate?: string | null }[]).filter(
        (release) => !release.releaseDate,
      ).length;
    });
    expect(undated).toBe(5);
    await expect(frame.locator(".frontier-rail-head")).toContainText(
      `${undated} undated`,
    );
    const chip = (await frame
      .locator(".pj-snapshot time")
      .textContent())!.trim();
    // The dashboard's own snapshot pill.
    await page.goto("/dashboard");
    const pill = page.locator(".status-pill").first();
    await expect(pill).toBeVisible({ timeout: 60_000 });
    expect((await pill.textContent())!).toContain(chip);
  });
});

/* ---- T15b marks under words ----------------------------------------------------- */

test.describe("T15b marks under words", { tag: "@field" }, () => {
  test("T15b a mark under a word sinks to a glimmer, and every mark keeps its cell for the pointer", async ({
    page,
  }) => {
    const frame = await open(page, { width: 1440, height: 900 });
    await settle(frame);
    const marks = () =>
      frame.evaluate(async () => {
        const w = window as any,
          drawn = w.__PULSE_MARKS_DRAWN__;
        let points: any[] = [];
        w.__PULSE_MARKS_DRAWN__ = (list: any[], s: unknown) => {
          drawn(list, s);
          points = list.map(({ x, y, a, lit, id }) => ({ x, y, a, lit, id }));
        };
        await w.__PULSE_KIT__.measureQuiet();
        window.dispatchEvent(new Event("scroll"));
        await new Promise((done) => setTimeout(done, 400));
        w.__PULSE_MARKS_DRAWN__ = drawn;
        const words = [
          ...document.querySelectorAll(
            ".panel.active :is(.type-line, .hero-note p, .pj-hero-actions > *, .hero-stats > *, h2)",
          ),
        ].map((el) => el.getBoundingClientRect());
        const FREE =
          "button,a,select,input,textarea,label,output,summary,details,h1,h2,p,table,.policy-panel,.scenario-output,.scan-selects,.pj-surface";
        const open = (x: number, y: number) => {
          const top = document.elementFromPoint(x, y);
          return top !== null && !top.closest(FREE);
        };
        return points.map((p) => ({
          ...p,
          under: words.some(
            (r) =>
              p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom,
          ),
          free: open(p.x, p.y),
        }));
      });
    const field = await marks();
    const under = field.filter((p) => p.under);
    expect(under.length, "the field has marks behind words").toBeGreaterThan(0);
    for (const p of under)
      expect(p.a, `${p.id} under a word`).toBeLessThanOrEqual(p.lit * 0.081);
    expect(
      field.filter((p) => p.a === p.lit).length,
      "marks clear of the words keep their light",
    ).toBeGreaterThan(field.length / 4);
    // In a chapter where the field is only ground, a mark still opens its cell.
    await go(frame, 5);
    const mark = (await marks()).find((p) => p.free && p.lit >= 0.15);
    expect(mark, "a mark in Lineage's open ground").toBeTruthy();
    await page.mouse.move(mark!.x, mark!.y);
    await expect(frame.locator("#hover-card")).toBeVisible();
  });
});

/* ---- T16 the horizon ----------------------------------------------------------- */

test.describe("T16 horizon", { tag: ["@chrome", "@all-units"] }, () => {
  test("T16 one ground line under the field: on each chapter's anchor, under every mark and text, gliding only with motion", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (!location.pathname.startsWith("/continuum/pulse.html")) return;
      const w = window as any;
      w.__boot = [];
      const tick = () => {
        const b = document.body,
          h = document.querySelector(".pj-horizon");
        if (
          b &&
          h &&
          b.classList.contains("pj-boot") &&
          !b.classList.contains("pj-pending")
        )
          w.__boot.push(getComputedStyle(h).visibility);
        if (performance.now() < 30_000 && !b?.hasAttribute("data-pj-lifted"))
          requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const frame = await open(page, { width: 1440, height: 900 });
    expect(
      await frame.evaluate(() =>
        (window as any).__boot.filter((v: string) => v !== "hidden"),
      ),
      "hidden under pj-boot",
    ).toEqual([]);
    await settle(frame);
    const base = await frame.evaluate(() => {
      const h = document.querySelector(".pj-horizon")!;
      return {
        aria: h.getAttribute("aria-hidden"),
        events: getComputedStyle(h).pointerEvents,
        parent: h.parentElement!.tagName,
        next: h.nextElementSibling?.id ?? null,
        // The canvas paints over the line: a ground of its own would hide it.
        over: [
          getComputedStyle(document.querySelector("#world")!).backgroundColor,
          getComputedStyle(document.querySelector("#world")!).backgroundImage,
        ],
      };
    });
    expect(base).toEqual({
      aria: "true",
      events: "none",
      parent: "BODY",
      next: "world",
      over: ["rgba(0, 0, 0, 0)", "none"],
    });
    for (const act of ACTS) {
      await go(frame, act);
      const r = await frame.evaluate(() => {
        const kit = (window as any).__PULSE_KIT__,
          h = document.querySelector(".pj-horizon") as HTMLElement;
        const { act, panel } = kit.current();
        const resolve = kit.anchors().get(act);
        const value = resolve ? resolve() : null;
        let y =
          value === null || value === undefined
            ? null
            : typeof value === "object"
              ? value.y
              : value;
        const m = /translateY\((-?[\d.]+)px\)/.exec(
          panel.style.transform || "",
        );
        if (y !== null && m) y -= Number(m[1]);
        const shown =
          getComputedStyle(h).visibility === "visible" &&
          getComputedStyle(h).display !== "none" &&
          Number(getComputedStyle(h).opacity) > 0;
        const box = h.getBoundingClientRect();
        const force = document.createElement("style");
        force.textContent =
          "*, *::before, *::after { pointer-events: auto !important; }";
        document.head.append(force);
        const order: string[] = [];
        if (shown)
          for (
            let x = box.left + 8;
            x < box.right - 8;
            x += Math.max(24, box.width / 24)
          ) {
            const list = document.elementsFromPoint(x, box.top + 0.5);
            const hi = list.indexOf(h);
            if (hi < 0) continue; // a frame with its own surface covers it (ground over ground)
            const wi = list.findIndex(
              (e) => e.id === "world" || Boolean(e.closest("#world")),
            );
            // The field (its canvases) paints over the line, never under it.
            if (wi < 0 || wi > hi)
              order.push(`x ${Math.round(x)}: #world under the horizon`);
          }
        // A text the line runs through is painted over it.
        const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n && shown; n = walker.nextNode()) {
          if (!n.textContent!.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const rect = range.getClientRects()[0];
          if (
            !rect ||
            rect.top > box.top ||
            rect.bottom < box.top + 1 ||
            rect.width < 1
          )
            continue;
          const el = n.parentElement!;
          if (getComputedStyle(el).visibility !== "visible") continue;
          const x = rect.left + rect.width / 2;
          const list = document.elementsFromPoint(x, box.top + 0.5);
          const hi = list.indexOf(h),
            ti = list.findIndex((e) => e === el || e.contains(el));
          if (hi >= 0 && ti >= 0 && hi < ti)
            order.push(
              `"${n.textContent!.trim().slice(0, 20)}" under the horizon`,
            );
        }
        force.remove();
        return { act, y, shown, top: box.top, order };
      });
      if (r.y === null) {
        expect(r.shown, `chapter ${act}: no anchor, no line`).toBe(false);
        continue;
      }
      expect(r.shown, `chapter ${act}: shown`).toBe(true);
      expect(
        Math.abs(r.top - r.y),
        `chapter ${act}: on its anchor (${r.top} vs ${r.y})`,
      ).toBeLessThanOrEqual(1);
      expect(r.order, `chapter ${act}: paint order`).toEqual([]);
    }
    // It glides with motion on, and jumps with it off.
    const glide = async () =>
      frame.evaluate(async () => {
        const h = document.querySelector(".pj-horizon")!;
        const seen = new Set<string>();
        (window as any).__CONTINUUM__.go(4);
        const t0 = performance.now();
        await new Promise<void>((done) => {
          const tick = () => {
            for (const run of h.getAnimations())
              seen.add(
                (run as CSSTransition).transitionProperty ||
                  (run as CSSAnimation).animationName ||
                  "script",
              );
            if (performance.now() - t0 < 800) requestAnimationFrame(tick);
            else done();
          };
          tick();
        });
        return [...seen];
      });
    await go(frame, 3);
    expect(
      (await glide()).length,
      "a glide on a chapter change",
    ).toBeGreaterThan(0);
    const still = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    await go(still, 3);
    expect(await glide(), "no glide with motion off").toEqual([]);
    // Hidden in reading mode and on phones.
    await still
      .getByRole("button", { name: "Read as article" })
      .first()
      .click();
    await expect(still.locator("body")).toHaveClass(/read-mode/);
    expect(
      await still.evaluate(
        () =>
          getComputedStyle(document.querySelector(".pj-horizon")!)
            .visibility === "visible" &&
          getComputedStyle(document.querySelector(".pj-horizon")!).display !==
            "none",
      ),
    ).toBe(false);
    const phone = await open(page, {
      motion: "switch",
      width: 390,
      height: 844,
    });
    for (const act of [0, 3]) {
      await go(phone, act);
      expect(
        await phone.evaluate(() => {
          const h = document.querySelector(".pj-horizon");
          return (
            Boolean(h) &&
            getComputedStyle(h!).display !== "none" &&
            getComputedStyle(h!).visibility === "visible" &&
            h!.getBoundingClientRect().width > 0
          );
        }),
        `phone chapter ${act}`,
      ).toBe(false);
    }
  });
});

/* ---- T17 chrome ------------------------------------------------------------------- */

function mastheadAudit() {
  const m = document.querySelector(".masthead")!;
  const items = [...m.querySelectorAll(":scope > *, nav > *")].filter(
    (e) =>
      e.tagName !== "NAV" &&
      e.getClientRects().length &&
      getComputedStyle(e).visibility === "visible" &&
      getComputedStyle(e).display !== "none",
  );
  const boxes = items.map((e) => ({
    e,
    r: e.getBoundingClientRect(),
    name: e.id || String(e.getAttribute("class") || e.tagName).split(" ")[0],
  }));
  const bad: string[] = [];
  for (const { e, r, name } of boxes) {
    if (
      r.left < -0.5 ||
      r.right > innerWidth + 0.5 ||
      r.top < 0 ||
      r.bottom > innerHeight
    )
      bad.push(`${name} outside the viewport`);
    if (r.width < 24) bad.push(`${name} ${r.width.toFixed(1)}px wide`);
    const hit = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2,
    );
    if (!hit || !(hit === e || e.contains(hit)))
      bad.push(`${name} covered by ${hit?.className || hit?.tagName}`);
  }
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r,
        b = boxes[j].r;
      if (
        a.left < b.right - 0.5 &&
        b.left < a.right - 0.5 &&
        a.top < b.bottom - 0.5 &&
        b.top < a.bottom - 0.5
      )
        bad.push(`${boxes[i].name} overlaps ${boxes[j].name}`);
    }
  // DOM order is the visual order (rows of the bar read left to right).
  const order = boxes.map((b) => b.r.left);
  if (
    order.some(
      (x, i) =>
        i &&
        x < order[i - 1] - 0.5 &&
        Math.abs(boxes[i].r.top - boxes[i - 1].r.top) < 4,
    )
  )
    bad.push(
      `DOM order is not left to right: ${boxes.map((b) => b.name).join(", ")}`,
    );
  return bad;
}

// No two visible controls share an accessible name.
function duplicateNames() {
  const seen = new Map<string, number>();
  for (const el of document.querySelectorAll<HTMLElement>(
    "button, a[href], [role=button], [role=switch], select, input",
  )) {
    if (
      !el.getClientRects().length ||
      getComputedStyle(el).visibility !== "visible" ||
      el.closest("[aria-hidden='true'], [inert]")
    )
      continue;
    const r = el.getBoundingClientRect();
    if (
      r.bottom < 0 ||
      r.top > innerHeight ||
      r.right < 0 ||
      r.left > innerWidth
    )
      continue;
    const name = (el.getAttribute("aria-label") || el.textContent || "")
      .trim()
      .replace(/\s+/g, " ");
    if (name) seen.set(name, (seen.get(name) || 0) + 1);
  }
  return [...seen.entries()].filter(([, n]) => n > 1).map(([name]) => name);
}

test.describe("T17 chrome", { tag: "@chrome" }, () => {
  test("T17 the masthead fits every width tier: inside, uncovered, unique and in reading order", async ({
    page,
  }) => {
    const found: string[] = [];
    for (const width of [1101, 1200, 1279, 1280, 1366, 1440, 1920]) {
      const frame = await open(page, { motion: "switch", width, height: 900 });
      for (const x of await frame.evaluate(mastheadAudit))
        found.push(`${width}: ${x}`);
      for (const x of await frame.evaluate(duplicateNames))
        found.push(`${width}: two visible controls named "${x}"`);
      const search = frame.locator("#search-open");
      await expect(search).toHaveAccessibleName(/Find evidence/);
      if (width >= 1280) await expect(search.locator("kbd")).toHaveText("/");
      const scrub = await frame.locator("#story-scrub").boundingBox();
      if (scrub && (scrub.width < 24 || scrub.height < 24))
        found.push(`${width}: #story-scrub ${scrub.width}x${scrub.height}`);
    }
    expect(found, found.join("\n")).toEqual([]);
  });

  test("T17 phones: the chapter strip's buttons, the search button and the scrub are full targets", async ({
    page,
  }) => {
    const found: string[] = [];
    for (const width of [320, 390]) {
      const frame = await open(page, {
        motion: "switch",
        width,
        height: width === 320 ? 640 : 844,
      });
      const r = await frame.evaluate(() => {
        const bad: string[] = [];
        for (const b of document.querySelectorAll<HTMLElement>(
          ".side-index [data-go]",
        )) {
          // The strip holds every chapter at once, each a whole target with
          // its number and its name for assistive technology; the open one
          // shows its name (at 320 the line under the strip says it).
          const name = b.querySelector(".pulse-index-name");
          const open = b.getAttribute("aria-current") === "true";
          if (open && innerWidth > 340 && !name?.getClientRects().length)
            bad.push(`[data-go=${b.dataset.go}] has no visible name`);
          if (!/[a-z]{3}/i.test(b.getAttribute("aria-label") ?? ""))
            bad.push(`[data-go=${b.dataset.go}] has no accessible name`);
          const r = b.getBoundingClientRect();
          if (r.width < 34 || r.height < 32)
            bad.push(
              `[data-go=${b.dataset.go}] ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
            );
          if (
            r.left < -0.5 ||
            r.right > innerWidth + 0.5 ||
            r.top < 0 ||
            r.bottom > innerHeight
          )
            bad.push(`[data-go=${b.dataset.go}] outside`);
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          if (!hit || !(hit === b || b.contains(hit)))
            bad.push(`[data-go=${b.dataset.go}] covered by ${hit?.className}`);
        }
        for (const sel of ["#search-open", "#story-scrub"]) {
          const r = document.querySelector(sel)!.getBoundingClientRect();
          if (r.width < 24 || r.height < 24)
            bad.push(`${sel} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        }
        return bad;
      });
      for (const x of r) found.push(`${width}: ${x}`);
      await expect(frame.locator("#search-open")).toHaveAccessibleName(
        /Find evidence/,
      );
      for (const x of await frame.evaluate(duplicateNames))
        found.push(`${width}: two visible controls named "${x}"`);
    }
    expect(found, found.join("\n")).toEqual([]);
  });

  test("T17 below 1101 px Story tools holds the transport's tools, and they work", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const frame = await open(page, {
      motion: "switch",
      width: 1024,
      height: 768,
    });
    const tools = frame.locator(".pj-story-tools");
    const openTools = async () => {
      if (!(await frame.locator("#tool-dialog[open]").count()))
        await frame.locator("#motion-open").click();
      await expect(tools).toBeVisible();
    };
    await openTools();
    for (const name of [
      /^Read as article$/,
      /Copy (a )?link/,
      /^Keyboard shortcuts$/,
      /^Play tour$/,
    ])
      await expect(tools.getByRole("button", { name }).first()).toBeVisible();
    expect(await frame.evaluate(duplicateNames)).toEqual([]);
    await tools
      .getByRole("button", { name: /Copy (a )?link/ })
      .first()
      .click();
    await expect(frame.locator("#toast")).toHaveText(
      "Link to this view copied.",
    );
    await openTools();
    await tools.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await expect(
      frame
        .locator("#pj-story-keys, #pulse-shortcuts")
        .filter({ visible: true })
        .first(),
    ).toContainText("Next / previous chapter");
    await page.keyboard.press("Escape");
    await openTools();
    await tools.getByRole("button", { name: "Read as article" }).click();
    await expect(frame.locator("body")).toHaveClass(/read-mode/);
    await openTools();
    await tools.getByRole("button", { name: "Interactive story" }).click();
    await expect(frame.locator("body")).not.toHaveClass(/read-mode/);
    // The tour is refused under reduced motion; with motion on it plays.
    const moving = await open(page, { width: 1024, height: 768 });
    await moving.locator("#motion-open").click();
    await moving
      .locator(".pj-story-tools")
      .getByRole("button", { name: "Play tour" })
      .click();
    await expect(moving.locator("#tour-button")).toHaveText(/Stop/i);
    await moving
      .locator("#tour-button")
      .evaluate((b) => (b as HTMLElement).click());
  });
});

/* ---- T18 Lineage and Workflow ------------------------------------------------------- */

test.describe("T18 lineage and workflow", { tag: "@lineage-workflow" }, () => {
  test("T18 trace dialogs speak sentence case, a complete run leaves one ring, and the verifier sits in its own lane", async ({
    page,
  }) => {
    const frame = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    await go(frame, 5);
    for (const kind of ["source", "model", "evaluation", "observation"]) {
      await frame.locator(`.panel.active [data-trace="${kind}"]`).click();
      await expect(frame.locator("#tool-dialog")).toHaveAttribute("open", "");
      await settle(frame);
      const r = await frame.evaluate(() => {
        const d = document.querySelector("#tool-dialog")!;
        const visible: string[] = [];
        const walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const el = n.parentElement!;
          if (!n.textContent!.trim()) continue;
          const s = getComputedStyle(el);
          if (
            s.display === "none" ||
            s.visibility !== "visible" ||
            el.closest(".sr-only") ||
            !el.getBoundingClientRect().width
          )
            continue;
          visible.push(n.textContent!.trim());
        }
        const keys = [...d.querySelectorAll("dt, th")].map((k) =>
          k.textContent!.trim(),
        );
        return { text: visible.join(" | "), keys };
      });
      expect(r.text, `${kind}: "null"`).not.toMatch(/\bnull\b/);
      expect(
        r.keys.filter((k) => /^[a-z]+[A-Z]\w*$/.test(k)),
        `${kind}: camelCase keys`,
      ).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(frame.locator("#tool-dialog")).not.toHaveAttribute(
        "open",
        "",
      );
    }
    await go(frame, 6);
    const lanes = await frame.evaluate(() => {
      const nodes = [
        ...document.querySelectorAll<HTMLElement>(
          "#workflow-graph > .workflow-node",
        ),
      ];
      const verifier = nodes[4].getBoundingClientRect();
      return {
        verifierTop: verifier.top,
        contractBottom: Math.max(
          ...nodes
            .filter((_, i) => i !== 4)
            .map((n) => n.getBoundingClientRect().bottom),
        ),
      };
    });
    expect(
      lanes.verifierTop,
      "the verifier lane is below the contract lane",
    ).toBeGreaterThanOrEqual(lanes.contractBottom);
    await frame.locator("#run-play").click();
    await expect(frame.locator("#run-status")).toHaveText(/COMPLETE/, {
      timeout: 30_000,
    });
    await settle(frame);
    await page.mouse.move(1, 1);
    const inGraph = await audits.amber(frame, "#workflow-graph");
    expect(
      inGraph,
      "one amber element in the graph after a complete run (the ring)",
    ).toHaveLength(1);
    // The next move is the one ember pill, and it wears no cursor colour.
    await expect(frame.locator("#run-play")).toHaveCSS(
      "background-color",
      "rgb(255, 122, 26)",
    );
    expect(await audits.amber(frame, "#run-play")).toEqual([]);
  });
});

/* ---- T19 Scenario and the close ----------------------------------------------------- */

test.describe("T19 scenario and closing", { tag: "@scenario-closing" }, () => {
  test("T19 the gate rule follows the drag on its scale, short cells stay as ghosts, and the close lists every report", async ({
    page,
  }) => {
    const frame = await open(page, { width: 1440, height: 900 });
    await go(frame, 7);
    await frame.evaluate(() => {
      const w = window as any,
        C = w.__UB_COHORT__;
      const input = document.querySelector(
        '#scenario-studio [data-policy="gate"]',
      ) as HTMLInputElement;
      w.__gate = {
        worst: 0,
        frames: 0,
        transition: [] as string[],
        ghostMismatch: 0,
        on: true,
      };
      const tick = () => {
        const rule = document.querySelector<HTMLElement>(".pj-sc-rule"),
          scale = document.querySelector(".pj-sc-scale");
        const r = w.__LAB__.stats().result,
          b = r.evaluation;
        const vals = r.cohort
          .filter((o: any) => o.value !== null && Number.isFinite(o.value))
          .map((o: any) => o.value);
        const sc = C.scaleFor(b.unit, b.direction, vals);
        if (rule && scale && !rule.hidden && sc.kind !== "none") {
          const lo = Math.min(...vals),
            hi = Math.max(...vals),
            g = Number(input.value);
          const cut =
            b.direction === "lower"
              ? hi - ((hi - lo) * g) / 100
              : lo + ((hi - lo) * g) / 100;
          const box = scale.getBoundingClientRect(),
            rb = rule.getBoundingClientRect();
          w.__gate.worst = Math.max(
            w.__gate.worst,
            Math.abs(
              box.left +
                C.positionOn(sc, cut) * box.width -
                (rb.left + rb.width / 2),
            ),
          );
          w.__gate.frames++;
          if (rule.getAnimations().length)
            w.__gate.transition.push(
              rule
                .getAnimations()
                .map((a: any) => a.transitionProperty || a.animationName)
                .join(","),
            );
          const ghosts = document.querySelectorAll(
            ".pj-sc-dot[data-pj-ghost]",
          ).length;
          const short =
            r.cohort.filter((o: any) => o.value !== null).length -
            r.eligible.length;
          if (ghosts !== short) w.__gate.ghostMismatch++;
        }
        if (w.__gate.on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const gate = frame.locator('#scenario-studio [data-policy="gate"]');
    await gate.scrollIntoViewIfNeeded();
    const box = (await gate.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.5, y);
    await page.mouse.down();
    for (let i = 0; i <= 20; i++)
      await page.mouse.move(box.x + box.width * (0.5 + (0.45 * i) / 20), y);
    for (let i = 20; i >= 0; i--)
      await page.mouse.move(box.x + box.width * (0.05 + (0.9 * i) / 20), y);
    await page.mouse.up();
    await page.mouse.move(1, 1);
    await sleep(frame, 300);
    const g = await frame.evaluate(() => {
      const w = window as any;
      w.__gate.on = false;
      return w.__gate;
    });
    expect(g.frames, "the rule was sampled while dragging").toBeGreaterThan(5);
    expect(
      g.worst,
      "the rule's x against positionOn(gate)",
    ).toBeLessThanOrEqual(1);
    expect(g.transition, "the rule follows input with no transition").toEqual(
      [],
    );
    expect(g.ghostMismatch, "every short cell is a ghost, none removed").toBe(
      0,
    );
    // The close.
    const close = await frame.evaluate(() => {
      const rows = [
        ...document.querySelectorAll("section.pj-sources .pj-src-row"),
      ];
      return {
        rows: rows.length,
        bad: rows
          .filter(
            (row) =>
              !/^\[\d{2}\]$/.test(
                row.querySelector(".pj-src-n")?.textContent?.trim() || "",
              ) ||
              !/^(\d{1,2} [A-Z][a-z]{2} \d{4}|Undated)$/.test(
                row.querySelector(".pj-src-date")?.textContent?.trim() || "",
              ),
          )
          .map((row) => row.textContent),
        opens: document.querySelectorAll(".panel .pj-open").length,
      };
    });
    expect(close.rows).toBe(18);
    expect(close.bad).toEqual([]);
    expect(close.opens, "the seven chapter deep links").toBe(7);
  });
});

/* ---- T20 noscript --------------------------------------------------------------------- */

test.describe("T20 noscript", { tag: "@core-motion" }, () => {
  test("T20 without scripts the page lists all 18 reports and their 2,022 cells", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1024, height: 768 },
    });
    const page = await context.newPage();
    await page.goto(URLS.standalone);
    const items = page.locator(".nojs li");
    await expect(items).toHaveCount(18);
    const texts = await items.allTextContents();
    const cells = texts.map((t) =>
      Number(
        /: ([\d,]+) original cells?\.$/.exec(t)?.[1].replace(/,/g, "") ?? NaN,
      ),
    );
    expect(cells.every(Number.isFinite), texts.join("\n")).toBe(true);
    expect(cells.reduce((a, b) => a + b, 0)).toBe(2022);
    await context.close();
  });
});

/* ---- T21 the field's layout and keyboard path ---------------------------------------- */

// `lower`: read down to the figures, the companies, the releases and the dial.
function fieldLayout(lower: boolean) {
  const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
  const t = box(".transport");
  const selected = document
    .querySelector("#frontier-rail > button.selected")
    ?.getBoundingClientRect();
  const meets = (a: DOMRect, b: DOMRect) =>
    !(
      a.right <= b.left ||
      a.left >= b.right ||
      a.bottom <= b.top ||
      a.top >= b.bottom
    );
  const bad: string[] = [];
  const parts = lower
    ? [".hero-stats", "#provider-orbit", "#frontier-rail", "#frontier-reactor"]
    : [".hero-title", ".hero-note p", ".pj-cta", ".pj-door", ".lens-switch"];
  const top = document.querySelector(".masthead")!.getBoundingClientRect();
  parts.forEach((part, i) => {
    const b = box(part);
    if (!b.height) return void bad.push(`${part} does not show`);
    // Read down to the releases, the figures may already be leaving.
    if (t.top - b.bottom < 8)
      bad.push(
        `${part} ends ${(t.top - b.bottom).toFixed(1)}px above the transport`,
      );
    if (!lower && top.bottom && b.top < top.bottom)
      bad.push(`${part} starts under the masthead`);
    if (b.left < 0 || b.right > innerWidth) bad.push(`${part} is cut`);
    for (const other of parts.slice(0, i))
      if (meets(b, box(other))) bad.push(`${part} meets ${other}`);
  });
  if (!lower) return bad;
  const rail = box("#frontier-rail"),
    radar = box("#frontier-reactor");
  if (radar.width < 260 - 0.5 || radar.width > 320 + 0.5)
    bad.push(`the radar is ${radar.width.toFixed(1)}px`);
  if (
    !selected ||
    selected.top < rail.top - 0.5 ||
    selected.bottom > rail.bottom + 0.5
  )
    bad.push("the selected release is outside the rail's view");
  return bad;
}

test.describe("T21 field layout", { tag: "@field" }, () => {
  for (const where of ["home", "studio"] as const)
    test(`T21 ${where}: the first screen and the releases fit five laptop and desktop sizes`, async ({
      page,
    }) => {
      const found: string[] = [];
      for (const [width, height] of [
        [1024, 640],
        [1280, 720],
        [1366, 768],
        [1440, 900],
        [1920, 1080],
      ]) {
        const frame = await open(page, {
          where,
          motion: "switch",
          width,
          height,
        });
        for (const share of [0, 0.85]) {
          await readDown(frame, share);
          for (const x of await frame.evaluate(fieldLayout, share > 0))
            found.push(`${width}x${height} at ${share}: ${x}`);
        }
      }
      expect(found, found.join("\n")).toEqual([]);
    });

  test("T21 Tab reads the hero column by column and never visits the radar", async ({
    page,
  }) => {
    const frame = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    await go(frame, 0);
    await expect(frame.locator(".pj-live")).toBeVisible();
    expect(
      await frame.locator("#frontier-reactor").getAttribute("aria-hidden"),
    ).toBe("true");
    const first = await frame.evaluate(() => {
      const hero = document.querySelector(".panel.hero")!;
      const all = [
        ...hero.querySelectorAll<HTMLElement>(
          "a[href], button, input, select, [tabindex]",
        ),
      ].filter(
        (el) =>
          el.tabIndex >= 0 &&
          el.getClientRects().length &&
          getComputedStyle(el).visibility === "visible",
      );
      return all[0]?.outerHTML.slice(0, 80) ?? null;
    });
    expect(first).not.toBeNull();
    await frame.evaluate(() => {
      const hero = document.querySelector(".panel.hero")!;
      const all = [
        ...hero.querySelectorAll<HTMLElement>(
          "a[href], button, input, select, [tabindex]",
        ),
      ].filter(
        (el) =>
          el.tabIndex >= 0 &&
          el.getClientRects().length &&
          getComputedStyle(el).visibility === "visible",
      );
      all[0].focus();
    });
    const stops: {
      name: string;
      cls: string;
      x: number;
      y: number;
      right: number;
      bottom: number;
      lane: boolean;
      radar: boolean;
      group: string;
    }[] = [];
    for (let i = 0; i < 40; i++) {
      const s = await frame.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        if (!a || !a.closest(".panel.hero")) return null;
        const r = a.getBoundingClientRect();
        const group = a.closest(".hero-note")
          ? "note"
          : a.closest(".hero-coordinate")
            ? "lens"
            : a.closest(".hero-stats")
              ? "figures"
              : a.closest("#provider-orbit")
                ? "chips"
                : a.closest("#frontier-rail")
                  ? "rail"
                  : a.closest(".pj-live")
                    ? "live"
                    : "other";
        return {
          name: (a.getAttribute("aria-label") || a.textContent || "")
            .trim()
            .replace(/\s+/g, " ")
            .slice(0, 40),
          cls: String(a.className),
          x: r.left,
          // On the page: the opening scrolls to what has the focus.
          y: r.top + a.closest(".panel.hero")!.scrollTop,
          right: r.right,
          bottom: r.bottom + a.closest(".panel.hero")!.scrollTop,
          lane: Boolean(a.closest("#frontier-rail")),
          radar: Boolean(a.closest("#frontier-reactor")),
          group,
        };
      });
      if (!s) break;
      stops.push(s);
      await page.keyboard.press("Tab");
    }
    const groups = stops
      .map((s) => s.group)
      .filter((g, i, all) => g !== all[i - 1]);
    expect(
      stops.filter((s) => s.radar),
      "radar stops",
    ).toEqual([]);
    expect(
      groups,
      stops.map((s) => `${s.group}: ${s.name}`).join("\n"),
    ).toEqual(["live", "note", "lens", "figures", "chips", "rail"]);
    expect(
      stops.filter((s) => s.group === "note"),
      "the note's two actions",
    ).toHaveLength(2);
    expect(
      stops.filter((s) => s.group === "lens").length,
      "the lens buttons",
    ).toBeGreaterThanOrEqual(2);
    expect(
      stops.filter((s) => s.group === "chips"),
      "the chips are one tab stop",
    ).toHaveLength(1);
    expect(
      stops.filter((s) => s.group === "rail").length,
      "the rail head and its rows",
    ).toBeGreaterThanOrEqual(2);
    expect(
      stops.some(
        (s) => s.group === "figures" && /evidence ledger/i.test(s.name),
      ),
      "Open the evidence ledger",
    ).toBe(true);
    // Within a column each stop is below or to the right of the one before.
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1],
        b = stops[i];
      if (a.lane !== b.lane) continue;
      expect(
        b.y >= a.bottom - 1 ||
          b.x >= a.right - 1 ||
          (Math.abs(b.y - a.y) < 4 && b.x > a.x),
        `${a.name} → ${b.name}`,
      ).toBe(true);
    }
  });
});

/* ---- Regression: Absence on phones ------------------------------------------------------ */

test.describe(
  "Regression: phones reach Absence",
  { tag: "@origins-absence" },
  () => {
    for (const [width, height] of [
      [390, 844],
      [320, 640],
    ] as const)
      test(`phones ${width}x${height}: go(1) then go(2) answers within 5 s and names the three missing kinds`, async ({
        page,
      }) => {
        const frame = await open(page, { width, height });
        await settle(frame);
        await frame.evaluate(() => (window as any).__CONTINUUM__.go(1));
        await expect(frame.locator("body")).toHaveAttribute("data-act", "1");
        await frame.evaluate(() => (window as any).__CONTINUUM__.go(2));
        const t0 = Date.now();
        await expect
          .poll(
            () =>
              frame.evaluate(
                () => (window as any).__CONTINUUM__.getState().act,
              ),
            { timeout: 5000 },
          )
          .toBe(2);
        expect(Date.now() - t0).toBeLessThan(5000);
        await expect(frame.locator(".pj-split-kinds")).toHaveText(
          /296 not reported\s*·?\s*60 plotted without a number\s*·?\s*2 not applicable/,
        );
      });
  },
);

/* ---- The labels the Journal quotes (spec §1.3) ---------------------------------------- */

// The Journal's chapter essays, its "What's new" and the studio's chapter
// guide quote these story labels, so each stays on screen exactly as
// written, in the case it is drawn in (innerText applies text-transform).
// Words may be added beside a label, in an element of their own, and its
// decorations may come and go: a trailing arrow (↗, →, ↓) and a leading
// kind glyph such as "[::]" or "[!=]". The element that draws it must say
// nothing else, so a longer caption that happens to contain a label (the
// 1,664 figure's "Numeric observations ↗" holds "Numeric") never stands in
// for the control the Journal names. A rename fails here. The radar's core
// reads "Verified releases"; "tracked releases" is the Journal's prose
// about it, not a label on the page.
const QUOTED: Record<number, (string | RegExp)[]> = {
  0: [
    "Explore the dashboard",
    "Start the story",
    "Open registry",
    "registry only",
    /\b\d[\d,]* evidence cells\b/,
    // §1.3 also lists "tracked releases": the Journal's prose names the
    // core's count so, but the page never draws those words. The caption
    // it quotes is this one.
    "Verified releases",
  ],
  1: ["Report columns", "Coverage landscape"],
  2: ["All evidence", "Numeric", "Nonnumeric"],
  3: ["Original matrix", "Protocol scanner"],
  4: ["Pair two evaluations"],
  5: ["Follow the evidence"],
};

test.describe("§1.3 quoted labels", { tag: "@all-units" }, () => {
  test("§1.3 every label the Journal and the chapter guide quote is on screen, exactly as written", async ({
    page,
  }) => {
    const frame = await open(page, {
      motion: "switch",
      width: 1440,
      height: 900,
    });
    const missing: string[] = [];
    for (const [act, labels] of Object.entries(QUOTED)) {
      // The field is read downwards: a label counts where the reader meets it.
      let absent = labels.map((l) => (typeof l === "string" ? l : l.source));
      for (const share of act === "0" ? [0, 0.4, 0.85] : [0]) {
        if (act === "0") await readDown(frame, share);
        else await go(frame, Number(act));
        const unseen = await frame.evaluate(
          (labels) => {
            // Painted and in the viewport: a box, visibility visible, an
            // effective opacity (its own times every ancestor's) of at least
            // 0.05, and not the page's screen-reader-only copy.
            const shown = (el: Element) => {
              const r = el.getBoundingClientRect();
              if (
                !(
                  r.width > 0 &&
                  r.height > 0 &&
                  r.bottom > 0 &&
                  r.top < innerHeight &&
                  r.right > 0 &&
                  r.left < innerWidth
                )
              )
                return false;
              if (
                getComputedStyle(el).visibility !== "visible" ||
                el.closest(".sr-only, dialog:not([open])")
              )
                return false;
              let opacity = 1;
              for (let e: Element | null = el; e; e = e.parentElement)
                opacity *= Number(getComputedStyle(e).opacity);
              return opacity >= 0.05 && inked(el);
            };
            // Some of its words are drawn in ink a reader can see: the text's
            // fill colour (its colour unless -webkit-text-fill-color says
            // otherwise) has an alpha of at least 0.05.
            const alpha = (c: string) => {
              if (c === "transparent") return 0;
              const m = /(?:rgba?|color)\(([^)]+)\)/.exec(c);
              if (!m) return 1;
              const parts = m[1].split(/[\s,/]+/).filter(Boolean);
              const n = c.startsWith("color(") ? 5 : 4;
              return parts.length >= n ? Number(parts[n - 1]) : 1;
            };
            const inked = (el: Element) => {
              const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
              for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                if (!n.textContent!.trim() || !n.parentElement) continue;
                const s = getComputedStyle(n.parentElement);
                if (alpha(s.webkitTextFillColor || s.color) >= 0.05)
                  return true;
              }
              return false;
            };
            const all = [
              ...document.querySelectorAll<HTMLElement>(".panel.active *"),
            ];
            return labels
              .filter(({ source, text }) => {
                // Chrome is set in capitals by CSS alone (docs/COSMIC.md): there
                // the label is judged in capitals on screen, and its own text
                // must still say it as written.
                const drawn = (el: Element) => {
                  const t = (el as HTMLElement).innerText || "";
                  return !t.includes(text) && el.textContent!.includes(text)
                    ? text.toUpperCase()
                    : text;
                };
                const has = (el: Element) => {
                  const t = (el as HTMLElement).innerText || "";
                  return source
                    ? new RegExp(source).test(t)
                    : t.includes(drawn(el));
                };
                // The holder's own words once its permitted decorations are
                // taken off: a leading kind glyph ("[::]", "[!=]") and a
                // trailing arrow, with whitespace closed up.
                const bare = (el: Element) =>
                  ((el as HTMLElement).innerText || "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .replace(/^\[[^\]\s]{1,3}\]\s*/, "")
                    .replace(/\s*[↗→↓]$/, "")
                    .trim();
                const exact = (el: Element) =>
                  source
                    ? new RegExp(`^(?:${source})$`).test(bare(el))
                    : bare(el) === drawn(el);
                // Judged where the words are drawn: the deepest element that
                // holds the whole label (no child holds it too). An ancestor's
                // innerText still carries the words of a child at opacity 0,
                // so a label could pass on its container while unseen. That
                // element must say the label and nothing more.
                const holders = all.filter(
                  (el) => has(el) && ![...el.children].some(has) && exact(el),
                );
                return !holders.some(shown);
              })
              .map(({ source, text }) => source || text);
          },
          labels.map((l) =>
            typeof l === "string"
              ? { source: "", text: l }
              : { source: l.source, text: "" },
          ),
        );
        absent = absent.filter((label) => unseen.includes(label));
      }
      for (const label of absent) missing.push(`chapter ${act}: "${label}"`);
    }
    expect(missing, "quoted labels not on screen as written").toEqual([]);
  });
});
