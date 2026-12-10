import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  amberPixels,
  amberScan,
  chromeOnDataScan,
  contrastOf,
  cursorShape,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
  toSrgb,
  weightAudit,
} from "./helpers/audit";

// The audit helper's own proof: each check is run against a planted fixture
// and must catch the regression it exists for, and pass the clean case.
test.describe.configure({ mode: "parallel" });

// An amber accent pair (the pre-cosmic dark theme). The scan reads whatever
// --accent and --accent-dark hold, so these fixtures prove the algorithm
// itself; the cosmic fixtures at the end of the file use the LOCK tokens.
const THEME = `<style>
  :root { --accent: #ffa24c; --accent-dark: #ffb46b; }
  body { margin: 0; background: #ffffff; font: 14px/1.4 sans-serif; }
</style>`;
// setContent alone keeps the page's global realm and its running loops, so
// each fixture starts from a fresh document (and its scripts are block
// scoped besides).
const fixture = async (page: Page, body: string) => {
  await page.goto("about:blank");
  await page.setContent(
    `<!doctype html><html><head>${THEME}</head><body>${body}</body></html>`,
  );
};

test("colours are normalised through the canvas, whatever their CSS form", async ({
  page,
}) => {
  await fixture(page, "<p>colours</p>");
  expect(await toSrgb(page, "#ffa24c")).toEqual({
    r: 255,
    g: 162,
    b: 76,
    a: 1,
  });
  const near = (
    c: { r: number; g: number; b: number; a: number } | null,
    a: number,
  ) => {
    expect(c).not.toBeNull();
    expect(Math.abs(c!.r - 255)).toBeLessThanOrEqual(3);
    expect(Math.abs(c!.g - 162)).toBeLessThanOrEqual(3);
    expect(Math.abs(c!.b - 76)).toBeLessThanOrEqual(3);
    expect(c!.a).toBeCloseTo(a, 1);
  };
  near(await toSrgb(page, "color(srgb 1 0.635 0.298 / 0.22)"), 0.22);
  near(await toSrgb(page, "oklab(0.791 0.0733 0.1292)"), 1);
  near(await toSrgb(page, "oklch(0.791 0.1485 60.45)"), 1);
  near(await toSrgb(page, "rgb(255 162 76 / 50%)"), 0.5);
  near(await toSrgb(page, "color-mix(in srgb, #ffa24c 50%, transparent)"), 0.5);
  expect((await toSrgb(page, "transparent"))?.a).toBe(0);
  expect(await toSrgb(page, "not-a-colour")).toBeNull();
  expect(await toSrgb(page, "none")).toBeNull();
});

test("the amber scan flags every planted amber and excuses only the element carrying the state", async ({
  page,
}) => {
  await fixture(
    page,
    `<style>
      .after::after { content: ""; display: block; width: 10px; height: 10px; border: 1px solid #ffb46b; }
      .selected-link { color: #ffb46b; }
      .pressed { color: #ffa24c; border: 1px solid #ffa24c; }
    </style>
    <main id="root">
      <p id="bg" style="background: color(srgb 1 0.635 0.298 / 0.22)">translucent amber wash</p>
      <svg width="40" height="40"><path id="stroke" d="M2 2L30 30" style="fill: none; stroke: oklab(0.791 0.0733 0.1292); stroke-width: 2"/></svg>
      <div id="after" class="after">pseudo border</div>
      <div id="gradient" style="background-image: linear-gradient(90deg, #333, #ffa24c); height: 10px"></div>
      <div class="is-selected" id="selected" style="background: #ffa24c">
        selected row
        <span id="child" style="background: #ffb46b">a child with its own amber</span>
      </div>
      <button class="pressed" aria-pressed="true">
        <svg width="12" height="12" stroke="currentColor"><path d="M1 1L11 11"/></svg> Pressed
      </button>
      <a class="selected-link" href="#x" aria-current="page"><span id="inherits">inherited ink</span></a>
      <div id="allowed" class="ladder-cursor" style="background: #ffa24c">cursor</div>
      <div id="green" style="background: #53bd7a">green domain</div>
      <div id="hidden" style="display: none; background: #ffa24c">hidden</div>
    </main>`,
  );
  const offenders = await amberScan(page, "#root", { allow: ".ladder-cursor" });
  const flagged = (id: string) =>
    offenders.filter((o) => o.path.endsWith(`#${id}`));
  // A translucent color(srgb …) background, an oklab() stroke, a ::after
  // border and a gradient stop are each seen.
  expect(flagged("bg").map((o) => o.prop)).toEqual(["background-color"]);
  expect(flagged("bg")[0].alpha).toBeCloseTo(0.22, 1);
  expect(flagged("stroke").map((o) => o.prop)).toEqual(["stroke"]);
  expect(flagged("after").every((o) => o.pseudo === "::after")).toBe(true);
  expect(
    flagged("after")
      .map((o) => o.prop)
      .sort(),
  ).toEqual([
    "border-bottom-color",
    "border-left-color",
    "border-right-color",
    "border-top-color",
  ]);
  expect(flagged("gradient").map((o) => o.prop)).toEqual(["background-image"]);
  // A child of a selected row is not excused by its row.
  expect(flagged("child").map((o) => o.prop)).toEqual(["background-color"]);
  // The element carrying the state, its inherited ink, a declared state
  // element, a non-amber colour and hidden elements pass.
  for (const clean of ["selected", "inherits", "allowed", "green", "hidden"])
    expect(flagged(clean), clean).toEqual([]);
  expect(offenders.some((o) => o.path.includes("button.pressed"))).toBe(false);
  expect(offenders).toHaveLength(8);
  // Without the declaration, the cursor is an offender.
  const strict = await amberScan(page, "#root");
  expect(strict.some((o) => o.path.endsWith("#allowed"))).toBe(true);
});

test("amber pixels are counted in an element screenshot", async ({ page }) => {
  await fixture(
    page,
    `<canvas id="c" width="100" height="50"></canvas>
    <script>{
      const ctx = document.getElementById("c").getContext("2d");
      ctx.fillStyle = "#1c2029"; ctx.fillRect(0, 0, 100, 50);
      ctx.fillStyle = "#ffa24c"; ctx.fillRect(10, 10, 20, 10);
      ctx.fillStyle = "#53bd7a"; ctx.fillRect(50, 10, 20, 10);
    }</script>`,
  );
  expect(await amberPixels(page, "#c")).toBe(200);
});

test("overlaps intersects rectangles, so a halo that covers a dot's edge is caught", async ({
  page,
}) => {
  await fixture(
    page,
    `<div id="root" style="position: relative; width: 600px; height: 300px">
      <span id="label" class="label" style="position: absolute; left: 40px; top: 100px; font: 12px/1 monospace">Label</span>
      <i id="dot" class="dot" style="position: absolute; width: 8px; height: 8px; border-radius: 50%; background: #333"></i>
      <span class="label" style="position: absolute; left: 400px; top: 200px">Far away</span>
      <span class="control" style="position: absolute; left: 40px; top: 250px">
        <span class="label">Name</span><span class="label" style="margin-left: -6px">12</span>
      </span>
    </div>`,
  );
  // Put the dot 3px right of the label's last glyph, level with it: its
  // centre is well outside the label, only a 4px halo reaches it.
  await page.evaluate(() => {
    const label = document.getElementById("label")!;
    const range = document.createRange();
    range.selectNodeContents(label);
    const box = [...range.getClientRects()].at(-1)!;
    const root = document.getElementById("root")!.getBoundingClientRect();
    const dot = document.getElementById("dot")!;
    dot.style.left = `${box.right - root.left + 3}px`;
    dot.style.top = `${box.top - root.top + 2}px`;
  });
  const withHalo = await overlaps(page, "#root", {
    marks: ".dot",
    texts: ".label",
    halo: 4,
    sameControl: ".control",
  });
  expect(withHalo).toHaveLength(1);
  expect(withHalo[0].a.path).toMatch(/#dot$/);
  expect(withHalo[0].b.text).toBe("Label");
  // Without the halo the boxes only come within 2px: no intersection.
  expect(
    await overlaps(page, "#root", {
      marks: ".dot",
      texts: ".label",
      sameControl: ".control",
    }),
  ).toEqual([]);
  // A label and its own count, declared one control, are not a collision;
  // undeclared, the overlapping pair is reported.
  const undeclared = await overlaps(page, "#root", {
    marks: ".dot",
    texts: ".label",
  });
  expect(undeclared.some((p) => p.a.text === "Name" && p.b.text === "12")).toBe(
    true,
  );
});

test("the text floor measures rendered size, scaled SVG and transformed text included, rounding excluded", async ({
  page,
}) => {
  await fixture(
    page,
    `<div id="root">
      <p style="font-size: 10px">tiny</p>
      <p style="font-size: 14px">fine</p>
      <svg aria-hidden="true" width="100" height="20" viewBox="0 0 1000 200"><text x="0" y="100" font-size="40">scaled</text></svg>
      <div style="transform: scale(0.5); transform-origin: 0 0; font-size: 16px">halved</div>
      <div style="scale: 0.5; transform-origin: 0 0"><span style="font-size: 16px">nested</span></div>
      <span style="display: inline-block; width: 21.6px; font-size: 12px; white-space: nowrap">chip</span>
      <span class="sr-only" style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); font-size: 8px">screen reader only</span>
    </div>`,
  );
  const small = await textFloor(page, "#root");
  expect(small.map((s) => s.text).sort()).toEqual([
    "halved",
    "nested",
    "scaled",
    "tiny",
  ]);
  expect(small.find((s) => s.text === "scaled")!.size).toBeCloseTo(4, 1);
  expect(small.find((s) => s.text === "halved")!.size).toBeCloseTo(8, 1);
  expect(small.find((s) => s.text === "nested")!.size).toBeCloseTo(8, 1);
});

test("targets reports controls under 24×24 but not links inside a sentence", async ({
  page,
}) => {
  await fixture(
    page,
    `<div id="root">
      <button id="small" style="width: 16px; height: 16px; padding: 0">x</button>
      <button id="ok" style="width: 24px; height: 24px; padding: 0">y</button>
      <p>Read <a href="#s">the source</a> for details.</p>
    </div>`,
  );
  const small = await targets(page, "#root");
  expect(small.map((s) => s.path)).toEqual([expect.stringMatching(/#small$/)]);
});

test("contrast is measured against what is painted behind, through alpha and opacity", async ({
  page,
}) => {
  await fixture(
    page,
    `<p id="grey" style="color: #777777; background: #ffffff">grey</p>
    <div style="background: rgba(0, 0, 0, 0.5)"><span id="on-wash" style="color: #ffffff">on a wash</span></div>
    <span id="faded" style="color: #000000; opacity: 0.5">faded</span>
    <svg><rect id="mark" width="10" height="10" style="fill: #767676"/></svg>`,
  );
  expect((await contrastOf(page, "#grey")).min).toBeCloseTo(4.48, 1);
  expect((await contrastOf(page, "#on-wash")).min).toBeCloseTo(3.98, 1);
  expect((await contrastOf(page, "#faded")).min).toBeCloseTo(3.98, 1);
  expect((await contrastOf(page, "#mark", { part: "fill" })).min).toBeCloseTo(
    4.54,
    1,
  );
});

// Legend dots, distribution bars and count bars are drawn with
// background-color: the mark is the element's own background, and what is
// behind it is what its ancestors paint.
const MARKS = `<style>
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; }
</style>
<div id="legend" style="color: #111111">
  <span class="item"><i id="faint" class="dot" style="background: #b7b7b7"></i> faint</span>
  <span class="item"><i id="firm" class="dot" style="background: #7f7f7f"></i> firm</span>
</div>
<div id="band" style="background: #1c2029; padding: 8px">
  <i id="sunk" class="dot" style="background: #333333"></i>
  <span id="chip" style="color: #777777; background: #ffffff">chip</span>
</div>
<i id="half" class="dot" style="background: rgba(0, 0, 0, 0.5)"></i>
<i id="faded-dot" class="dot" style="background: #000000; opacity: 0.5"></i>
<div id="wash" style="background: rgba(0, 0, 0, 0.75); padding: 8px">
  <i id="glass" class="dot" style="background: rgba(255, 255, 255, 0.6)"></i>
</div>
<div id="tint-band" style="background: rgba(83, 189, 122, 0.25); padding: 8px">
  <i id="tint" class="dot" style="background: rgba(28, 32, 41, 0.4)"></i>
</div>`;
const idOf = (path: string) => path.split("#").at(-1);

test("a background mark: a 2:1 dot is reported and a 4:1 dot passes, each against the page", async ({
  page,
}) => {
  await fixture(page, MARKS);
  const dots = await contrastOf(page, "#legend .dot", { part: "background" });
  expect(dots.items.map((i) => [idOf(i.path), i.fg, i.bg])).toEqual([
    ["faint", "#b7b7b7", "#ffffff"],
    ["firm", "#7f7f7f", "#ffffff"],
  ]);
  expect(dots.items[0].ratio).toBeCloseTo(2.01, 2);
  expect(dots.items[1].ratio).toBeCloseTo(4, 2);
  // Held to the 3:1 floor for marks, only the faint dot is an offender.
  expect(
    dots.items.filter((i) => i.ratio < 3).map((i) => idOf(i.path)),
  ).toEqual(["faint"]);
  expect(dots.min).toBeCloseTo(2.01, 2);
});

test("a background mark inside a tinted band is measured against the band, not the page", async ({
  page,
}) => {
  await fixture(page, MARKS);
  const sunk = await contrastOf(page, "#sunk", { part: "background" });
  expect(sunk.items).toHaveLength(1);
  expect(sunk.items[0].fg).toBe("#333333");
  expect(sunk.items[0].bg).toBe("#1c2029");
  // #333 on the band is 1.29:1; against the white page it would read 12.6:1.
  expect(sunk.min).toBeCloseTo(1.29, 2);
  // An element that is both: its box is a mark against the band.
  const chip = await contrastOf(page, "#chip", { part: "background" });
  expect(chip.items[0].bg).toBe("#1c2029");
  expect(chip.min).toBeCloseTo(16.3, 1);
});

test("a translucent background mark is composited through its alpha, its opacity and a translucent band", async ({
  page,
}) => {
  await fixture(page, MARKS);
  // Black at 50% alpha over white is mid grey. Colours keep their alpha in
  // 8 bits, as the browser paints them (0.5 is 128/255, so #7f7f7f); an
  // opacity is applied as given (#808080). Both are about 4:1, not 21:1.
  const half = await contrastOf(page, "#half", { part: "background" });
  expect(half.items.map((i) => [i.fg, i.bg])).toEqual([["#7f7f7f", "#ffffff"]]);
  expect(half.min).toBeCloseTo(4, 2);
  const faded = await contrastOf(page, "#faded-dot", { part: "background" });
  expect(faded.items.map((i) => [i.fg, i.bg])).toEqual([
    ["#808080", "#ffffff"],
  ]);
  expect(faded.min).toBeCloseTo(3.98, 2);
  // White at 60% over a 75% black wash over the page: #b3b3b3 on #404040.
  const glass = await contrastOf(page, "#glass", { part: "background" });
  expect(glass.items.map((i) => [i.fg, i.bg])).toEqual([
    ["#b3b3b3", "#404040"],
  ]);
  expect(glass.min).toBeCloseTo(4.92, 2);
  // A 40% ink dot in a 25% green tint: both composited, then compared.
  const tint = await contrastOf(page, "#tint", { part: "background" });
  expect(tint.items.map((i) => [i.fg, i.bg])).toEqual([["#8a9c95", "#d4eede"]]);
  expect(tint.min).toBeCloseTo(2.36, 2);
});

test("text contrast is unchanged beside the background part", async ({
  page,
}) => {
  await fixture(page, MARKS);
  // Text is still ink over the element's own background: #777 on the
  // chip's white, whatever band the chip sits in.
  const chip = await contrastOf(page, "#chip");
  expect(chip.items.map((i) => [i.fg, i.bg])).toEqual([["#777777", "#ffffff"]]);
  expect(chip.min).toBeCloseTo(4.48, 2);
  expect(await contrastOf(page, "#chip", { part: "text" })).toEqual(chip);
  // Read as text, a dot's own background is what is behind its (inherited)
  // ink: the reason a background mark needs its own part.
  const asText = await contrastOf(page, "#faint");
  expect(asText.items.map((i) => [i.fg, i.bg])).toEqual([
    ["#111111", "#b7b7b7"],
  ]);
  const items = await contrastOf(page, "#legend .item");
  expect(items.items.map((i) => [i.fg, i.bg])).toEqual([
    ["#111111", "#ffffff"],
    ["#111111", "#ffffff"],
  ]);
});

test("ink and fills are read settled too: an ancestor still rising into view is waited out", async ({
  page,
}) => {
  await fixture(
    page,
    `<style>
      #panel.go { animation: rise 1500ms linear both; }
      @keyframes rise { from { opacity: 0.1; } to { opacity: 1; } }
    </style>
    <div id="panel" style="background: #ffffff">
      <span id="ink" style="color: #767676">ink</span>
      <svg><rect id="fill" width="10" height="10" style="fill: #767676"/></svg>
    </div>`,
  );
  await page.evaluate(() =>
    document.getElementById("panel")!.classList.add("go"),
  );
  // Read during the rise, either would composite through ~0.1 opacity and
  // come out near 1:1; settled, both are #767676 on white.
  expect((await contrastOf(page, "#ink")).min).toBeCloseTo(4.54, 1);
  expect((await contrastOf(page, "#fill", { part: "fill" })).min).toBeCloseTo(
    4.54,
    1,
  );
});

test("a background mark is read settled: transitions and finite fades are waited out, an endless pulse is set aside and keeps running", async ({
  page,
}) => {
  await fixture(
    page,
    `<style>
      .dot { display: inline-block; width: 10px; height: 10px; }
      #swap { background: #b7b7b7; transition: background-color 1500ms linear; }
      #swap.firm { background: #7f7f7f; }
      #fading.go { animation: to-half 1500ms linear forwards; }
      @keyframes to-half { to { opacity: 0.5; } }
      #band { background: #ffffff; padding: 8px; transition: background-color 1500ms linear; }
      #band.dark { background: #1c2029; }
      #pulse {
        background: #7f7f7f;
        animation: pulse 800ms linear infinite;
        transition: background-color 300ms, opacity 300ms;
      }
      @keyframes pulse { 50% { background-color: #ffffff; opacity: 0.2; } }
    </style>
    <i id="swap" class="dot"></i>
    <i id="fading" class="dot" style="background: #000000"></i>
    <div id="band"><i id="sunk" class="dot" style="background: #333333"></i></div>
    <i id="pulse" class="dot"></i>
    <script>{
      const pulse = document.getElementById("pulse");
      window.pulseEvents = [];
      for (const type of ["animationstart", "animationcancel", "animationend", "transitionrun", "transitioncancel"])
        pulse.addEventListener(type, (e) => window.pulseEvents.push(type));
    }</script>`,
  );
  // Let the pulse's own start event land, then start every change at once.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  const started = await page.evaluate(() => {
    const w = window as unknown as {
      pulseEvents: string[];
      pulseAnimation: Animation;
      startedAt: number;
    };
    w.pulseEvents.length = 0;
    document.getElementById("swap")!.classList.add("firm");
    document.getElementById("fading")!.classList.add("go");
    document.getElementById("band")!.classList.add("dark");
    const pulse = document.getElementById("pulse")!.getAnimations();
    w.pulseAnimation = pulse[0];
    w.startedAt = performance.now();
    return {
      moving: ["swap", "fading", "band"].map(
        (id) => document.getElementById(id)!.getAnimations().length,
      ),
      pulse: pulse.length,
      pulseTime: Number(pulse[0].currentTime),
    };
  });
  expect(started.moving).toEqual([1, 1, 1]);
  expect(started.pulse).toBe(1);

  // Each linear change would read anywhere between its ends halfway through.
  const swap = await contrastOf(page, "#swap", { part: "background" });
  expect(swap.items[0].fg).toBe("#7f7f7f");
  expect(swap.min).toBeCloseTo(4, 2);
  const fading = await contrastOf(page, "#fading", { part: "background" });
  expect(fading.items[0].fg).toBe("#808080");
  expect(fading.min).toBeCloseTo(3.98, 2);
  const sunk = await contrastOf(page, "#sunk", { part: "background" });
  expect(sunk.items[0].bg).toBe("#1c2029");
  expect(sunk.min).toBeCloseTo(1.29, 2);
  // The endless pulse never settles: it is measured as the still picture.
  const pulse = await contrastOf(page, "#pulse", { part: "background" });
  expect(pulse.items.map((i) => [i.fg, i.bg])).toEqual([
    ["#7f7f7f", "#ffffff"],
  ]);
  expect(pulse.min).toBeCloseTo(4, 2);

  const after = await page.evaluate(async () => {
    const w = window as unknown as {
      pulseEvents: string[];
      pulseAnimation: Animation;
      startedAt: number;
    };
    // Animation events are dispatched on the next frames.
    for (let i = 0; i < 3; i++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
    const pulse = document.getElementById("pulse")!.getAnimations();
    return {
      elapsed: performance.now() - w.startedAt,
      moving: ["swap", "fading", "band"].map(
        (id) => document.getElementById(id)!.getAnimations().length,
      ),
      // The fade holds its end (fill: forwards), still attached.
      fadingOpacity: getComputedStyle(document.getElementById("fading")!)
        .opacity,
      samePulse: pulse.length === 1 && pulse[0] === w.pulseAnimation,
      pulseState: pulse[0]?.playState,
      pulseTime: Number(pulse[0]?.currentTime),
      pulseEvents: w.pulseEvents,
    };
  });
  // The changes ran their full 1.5 s, and each read above was their end,
  // never a point on the way: the waits were real.
  expect(after.elapsed).toBeGreaterThanOrEqual(1500);
  expect(after.moving).toEqual([0, 1, 0]);
  expect(after.fadingOpacity).toBe("0.5");
  // Lifting the pulse for the read neither restarted, cancelled nor
  // transitioned it: the same animation runs on from where it was.
  expect(after.samePulse).toBe(true);
  expect(after.pulseState).toBe("running");
  expect(after.pulseTime).toBeGreaterThan(started.pulseTime);
  expect(after.pulseEvents).toEqual([]);
});

test("a background mark is settled through what feeds it: a currentColor dot's colour, a var() pulse, a mark on its way out", async ({
  page,
}) => {
  await fixture(
    page,
    `<style>
      @property --mark { syntax: "<color>"; inherits: true; initial-value: #7f7f7f; }
      .dot { display: inline-block; width: 10px; height: 10px; }
      /* currentColor marks follow color, set on the dot or eased on its row. */
      #ink { background: currentColor; color: #b7b7b7; transition: color 1500ms linear; }
      #row { color: #b7b7b7; transition: color 1500ms linear; }
      #row .dot { background: currentColor; }
      #ink.firm, #row.firm { color: #7f7f7f; }
      /* Endless pulses of a registered colour that feeds the background.
         Chromium lists no property for the first and only the transform
         for the second: the custom property is left out of both. */
      #var-dot { background: var(--mark); animation: var-pulse 800ms linear infinite; }
      @keyframes var-pulse { 50% { --mark: #ffffff; } }
      #var-row { animation: var-drift 800ms linear infinite; }
      #var-row .dot { background: var(--mark); }
      @keyframes var-drift { 50% { --mark: #ffffff; transform: translateX(1px); } }
      /* Marks leaving through visibility or display stay drawn until the end. */
      #leaving { background: #7f7f7f; transition: visibility 1500ms; }
      #closing { background: #7f7f7f; transition: display 1500ms allow-discrete; }
      #leaving.gone { visibility: hidden; }
      #closing.gone { display: none; }
    </style>
    <i id="ink" class="dot"></i>
    <div id="row"><i id="row-dot" class="dot"></i></div>
    <i id="var-dot" class="dot"></i>
    <div id="var-row"><i id="var-row-dot" class="dot"></i></div>
    <i id="leaving" class="dot"></i>
    <i id="closing" class="dot"></i>`,
  );
  // Each change starts on its own just before its read, so every read has
  // to wait for its own change rather than ride on an earlier wait.
  const change = async (ids: string[], cls: string, selector: string) => {
    const started = await page.evaluate(
      ([ids, cls]) => {
        const els = ids.map((id) => document.getElementById(id)!);
        for (const el of els) el.classList.add(cls);
        return {
          at: performance.now(),
          moving: els.map((el) => el.getAnimations().length),
        };
      },
      [ids, cls] as const,
    );
    expect(started.moving).toEqual(ids.map(() => 1));
    const read = await contrastOf(page, selector, { part: "background" });
    const waited = await page.evaluate(
      (at) => performance.now() - at,
      started.at,
    );
    return { read, waited };
  };

  // A colour easing from 2:1 to 4:1 would read anywhere between them.
  for (const [id, selector] of [
    ["ink", "#ink"],
    ["row", "#row-dot"],
  ]) {
    const { read, waited } = await change([id], "firm", selector);
    expect(read.items.map((i) => [i.fg, i.bg])).toEqual([
      ["#7f7f7f", "#ffffff"],
    ]);
    expect(read.min).toBeCloseTo(4, 2);
    expect(waited).toBeGreaterThanOrEqual(1500);
  }

  // A var() pulse is measured as the still picture on every read, whether
  // it runs on the dot or on its row, and keeps running afterwards.
  const pulses = await page.evaluate(() => {
    const w = window as unknown as { varPulses: Animation[] };
    w.varPulses = ["var-dot", "var-row"].map(
      (id) => document.getElementById(id)!.getAnimations()[0],
    );
    return w.varPulses.filter(Boolean).length;
  });
  expect(pulses).toBe(2);
  for (let round = 0; round < 3; round++) {
    const read = await contrastOf(page, "#var-dot, #var-row-dot", {
      part: "background",
    });
    expect(read.items.map((i) => [idOf(i.path), i.fg, i.bg])).toEqual([
      ["var-dot", "#7f7f7f", "#ffffff"],
      ["var-row-dot", "#7f7f7f", "#ffffff"],
    ]);
  }
  const still = await page.evaluate(() => {
    const w = window as unknown as { varPulses: Animation[] };
    return ["var-dot", "var-row"].map((id, i) => {
      const running = document.getElementById(id)!.getAnimations();
      return [
        running.length,
        running[0] === w.varPulses[i],
        running[0]?.playState,
      ];
    });
  });
  expect(still).toEqual([
    [1, true, "running"],
    [1, true, "running"],
  ]);

  // Halfway out, both marks are still drawn; settled, neither is there.
  const leaving = await change(
    ["leaving", "closing"],
    "gone",
    "#leaving, #closing",
  );
  expect(leaving.read.items).toEqual([]);
  expect(leaving.waited).toBeGreaterThanOrEqual(1500);
});

test("the focus audit reports opacity, the ring and the sticky top bar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await fixture(
    page,
    `<header class="topbar" style="position: sticky; top: 0; height: 60px; background: #eee; z-index: 2">bar</header>
    <button id="d" tabindex="4" style="position: fixed; top: 10px; left: 300px">under the bar</button>
    <div style="height: 2000px"></div>
    <button id="a" tabindex="1">plain</button>
    <div style="opacity: 0.4"><button id="b" tabindex="2">faded</button></div>
    <button id="c" tabindex="3" style="outline: none !important; box-shadow: none">no ring</button>`,
  );
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const steps = await focusAudit(page, { tabs: 4 });
  expect(steps.map((s) => s?.path.split("#").at(-1))).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
  expect(steps[0]!.opacity).toBe(1);
  expect(steps[0]!.ring).toBe(true);
  expect(steps[1]!.opacity).toBeCloseTo(0.4, 2);
  expect(steps[2]!.ring).toBe(false);
  // A control drawn under the sticky bar is reported as such.
  expect(steps[3]!.belowTopBar).toBe(false);
  expect(steps[0]!.belowTopBar).toBe(true);
});

test("frames are sampled every frame, and a moving value is seen moving", async ({
  page,
}) => {
  await fixture(
    page,
    `<span id="moving">0</span><span id="still">42</span>
    <script>{
      let n = 0;
      const tick = () => { document.getElementById("moving").textContent = String(++n); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }</script>`,
  );
  const samples = await sampleFrames(
    page,
    () => ({
      moving: document.getElementById("moving")!.textContent,
      still: document.getElementById("still")!.textContent,
    }),
    { every: 16, for: 300 },
  );
  expect(samples.length).toBeGreaterThan(8);
  expect(new Set(samples.map((s) => s.value.moving)).size).toBeGreaterThan(5);
  expect(new Set(samples.map((s) => s.value.still))).toEqual(new Set(["42"]));
  expect(samples.at(-1)!.t).toBeGreaterThanOrEqual(300);
});

// A sheet whose exit waits for animationend never closes under reduced
// motion (the kill rules remove the animation, so the event never fires);
// one that closes on a motionMs-style timer does.
const SHEET = (closeBy: "event" | "timer", extra = "") => `
  <style>
    dialog[open] { animation: sheet-in 340ms both; }
    dialog[open][data-leaving] { animation: sheet-out 200ms both; }
    @keyframes sheet-in { from { translate: 0 100%; } }
    @keyframes sheet-out { to { translate: 0 100%; } }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
    :root.motion-reduced *, :root.motion-reduced *::before, :root.motion-reduced *::after {
      animation: none !important; transition: none !important;
    }
  </style>
  <button id="open">Open</button>
  <dialog id="sheet"><button id="close">Close</button></dialog>
  ${extra}
  <script>{
    const sheet = document.getElementById("sheet");
    const reduced = () =>
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.classList.contains("motion-reduced");
    const done = () => { sheet.close(); delete sheet.dataset.leaving; };
    document.getElementById("open").onclick = () => { delete sheet.dataset.leaving; sheet.showModal(); };
    document.getElementById("close").onclick = () => {
      sheet.dataset.leaving = "";
      ${closeBy === "timer" ? "setTimeout(done, reduced() ? 0 : 200);" : 'sheet.addEventListener("animationend", done, { once: true });'}
    };
  }</script>`;

const openAndClose =
  (page: Page) =>
  async (
    checkpoint: (label?: string, o?: { closed?: string }) => Promise<void>,
  ) => {
    await page.click("#open");
    await checkpoint("opened");
    await page.click("#close");
    await checkpoint("closed", { closed: "#sheet" });
  };

test("reduced motion: a sheet closed by animationend fails, a timer-driven close passes", async ({
  page,
}) => {
  await fixture(page, SHEET("event"));
  await expect(reducedMotionPass(page, openAndClose(page))).rejects.toThrow(
    /system query[\s\S]*still open a frame after it was closed[\s\S]*dialog waiting to leave/,
  );
  await fixture(page, SHEET("timer"));
  await reducedMotionPass(page, openAndClose(page));
});

test("reduced motion: an animation that ignores the preference and a script that keeps moving are caught", async ({
  page,
}) => {
  // CSS that the kill rules do not reach (an inline !important animation).
  await fixture(
    page,
    SHEET(
      "timer",
      `<i id="spinner" style="display: block; width: 8px; height: 8px; animation: spin 1s linear infinite !important"></i><style>@keyframes spin { to { rotate: 1turn; } }</style>`,
    ),
  );
  await expect(reducedMotionPass(page, openAndClose(page))).rejects.toThrow(
    /running animation "spin"/,
  );
  // A replay that keeps stepping by itself under reduced motion.
  const replay = (honours: boolean) => `<span id="frame" data-frame="0"></span>
    <script>{
      let n = 0;
      const reducedNow = () =>
        matchMedia("(prefers-reduced-motion: reduce)").matches ||
        document.documentElement.classList.contains("motion-reduced");
      const step = () => {
        if (!${honours} || !reducedNow()) document.getElementById("frame").dataset.frame = String(++n);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }</script>`;
  const probes = [
    { selector: "#frame", kind: "attr" as const, attr: "data-frame" },
  ];
  await fixture(page, SHEET("timer", replay(false)));
  await expect(
    reducedMotionPass(page, openAndClose(page), { probes }),
  ).rejects.toThrow(/probe #frame \(attr\) changed/);
  await fixture(page, SHEET("timer", replay(true)));
  await reducedMotionPass(page, openAndClose(page), { probes });
});

/* ---- The cosmic rules (docs/COSMIC.md: LOCK, chrome on data, shapes) ---- */

// The cosmic tokens as src/cosmic/tokens.css defines them: the legacy
// accents point at the cream cursor, and the chrome ramp is ember.
const COSMIC = `<style>
  :root {
    --lock: #ffd08a; --accent: var(--lock); --accent-dark: var(--lock);
    --ember: #ff7a1a; --flare: #ff8a22; --gold: #ffb057; --ember-text: #ff8f3a;
    --ink-display: linear-gradient(168deg, #fffdf9 30%, #ffdca6 62%, #ff9a45 98%);
  }
  body { margin: 0; background: #0e0804; color: #f3e9dc; font: 14px/1.4 sans-serif; }
</style>`;
const cosmic = async (page: Page, body: string) => {
  await page.goto("about:blank");
  await page.setContent(
    `<!doctype html><html><head>${COSMIC}</head><body>${body}</body></html>`,
  );
};

test("cosmic 1: a gold 1px border on a plain div fails the cursor scan (gold never paints a box)", async ({
  page,
}) => {
  await cosmic(
    page,
    `<main id="root">
      <div id="gold" style="border: 1px solid var(--gold); padding: 4px">gold box</div>
      <div id="ember" style="border: 1px solid var(--ember); padding: 4px">ember rule</div>
      <div id="kicker" style="color: var(--ember-text)">kicker ink</div>
    </main>`,
  );
  const offenders = await amberScan(page, "#root");
  expect(
    offenders
      .filter((o) => o.path.endsWith("#gold"))
      .map((o) => o.prop)
      .sort(),
  ).toEqual([
    "border-bottom-color",
    "border-left-color",
    "border-right-color",
    "border-top-color",
  ]);
  // Ember chrome and ember-text kickers sit outside the cursor's window.
  expect(offenders.filter((o) => !o.path.endsWith("#gold"))).toEqual([]);
});

test("cosmic 2 and 3: cream on a plain element fails; cream on the current place passes", async ({
  page,
}) => {
  await cosmic(
    page,
    `<main id="root">
      <span id="plain" style="color: var(--lock)">not a state</span>
      <a id="current" href="#x" aria-current="page" style="color: var(--lock); box-shadow: inset 0 -2px 0 var(--lock)">current place</a>
      <span id="reticle" data-cursor style="outline: 2px solid var(--lock)"></span>
    </main>`,
  );
  const offenders = await amberScan(page, "#root");
  expect(
    offenders.filter((o) => o.path.endsWith("#plain")).map((o) => o.prop),
  ).toEqual(["color"]);
  expect(offenders.filter((o) => !o.path.endsWith("#plain"))).toEqual([]);
});

test("cosmic 4 and 5: an ember LCD inside [data-single-series] passes; ember on an evidence mark or a state fails", async ({
  page,
}) => {
  await cosmic(
    page,
    `<main id="root">
      <div data-count data-single-series>
        <span class="cs-lcd"><i id="lcd" data-series="count" style="display: block; height: 12px; width: 40px; background: var(--ember)"></i></span>
        <span data-state="retired" id="state" style="color: var(--flare)">Unavailable</span>
      </div>
      <svg width="40" height="20"><rect class="ev-mark" id="mark" width="10" height="10" style="fill: var(--ember)"/></svg>
      <svg width="40" height="20"><g data-series="openai"><path id="series" d="M0 0L20 10" style="stroke: #ff8f3a; stroke-width: 2; fill: none"/></g></svg>
      <span class="cs-unavailable" id="word" style="border-bottom: 1px dashed #ffb057">retired</span>
      <rect id="calm" class="ev-mark" style="display: block; width: 10px; height: 10px; background: #53bd7a"></rect>
      <svg width="40" height="20"><g data-series="anthropic" class="is-selected"><rect id="picked" width="10" height="10" style="fill: #6aa5e0; stroke: var(--lock); stroke-width: 2"/></g></svg>
      <button data-ink="openai" class="button primary" id="primary" style="background: var(--lock); color: #140b06; border: 2px solid var(--lock)">Plan</button>
      <div data-series="gold"><i id="goldbox" style="display: block; width: 10px; height: 10px; background: var(--gold)"></i></div>
    </main>`,
  );
  const offenders = await chromeOnDataScan(page, "#root");
  // The cream cursor marks a selected series and a primary fill (D-5): it
  // sits inside gold's window, but nearer to the cursor, so it is left to
  // the cursor scan. Gold itself still fails on data.
  const ids = (o: { path: string }) => o.path.split("#").at(-1);
  expect(new Set(offenders.map(ids))).toEqual(
    new Set(["state", "mark", "series", "word", "goldbox"]),
  );
  expect(offenders.find((o) => ids(o) === "mark")!.prop).toBe("fill");
  expect(offenders.find((o) => ids(o) === "series")!.prop).toBe("stroke");
  expect(offenders.find((o) => ids(o) === "state")!.prop).toBe("color");
  expect(offenders.find((o) => ids(o) === "word")!.prop).toBe(
    "border-bottom-color",
  );
});

test("cosmic 6: display ink painted with background-clip:text passes the cursor scan; the same gradient on a box does not", async ({
  page,
}) => {
  await cosmic(
    page,
    `<main id="root">
      <h1 id="ink" style="font-size: 48px; background-image: var(--ink-display); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent">Benchmark graph</h1>
      <div id="box" style="height: 20px; background-image: var(--ink-display)"></div>
    </main>`,
  );
  const offenders = await amberScan(page, "#root");
  expect(offenders.filter((o) => o.path.endsWith("#ink"))).toEqual([]);
  // #ffdca6, the middle stop, is ΔE 3.6 from the cursor: on a box it is one.
  expect(
    offenders.filter((o) => o.path.endsWith("#box")).map((o) => o.prop),
  ).toContain("background-image");
});

test("cosmic 7: a state shown by colour alone fails cursorShape; each shape passes", async ({
  page,
}) => {
  await cosmic(
    page,
    `<style>
      .bar::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 2px; background: var(--lock); }
      .tab::after { content: ""; display: block; height: 2px; background: repeating-linear-gradient(90deg, var(--lock) 0 5px, transparent 5px 11px); }
    </style>
    <main id="root">
      <a id="colour-only" href="#a" aria-current="page" style="color: var(--lock)">colour only</a>
      <a id="thin" href="#b" aria-current="true" style="color: var(--lock); outline: 1px solid var(--lock)">1px outline</a>
      <button id="outline" aria-pressed="true" style="outline: 2px solid var(--lock)">outline</button>
      <div id="edge" class="selected-row" style="box-shadow: inset 2px 0 0 var(--lock)">row edge</div>
      <div id="pseudo" class="is-selected bar" style="position: relative; padding-left: 8px">pseudo bar</div>
      <button id="underline" role="tab" class="tab" aria-selected="true">tab</button>
      <button id="primary" class="button primary" style="background: var(--lock); color: #140b06; border: 0">Plan a task</button>
      <span id="host" aria-current="location"><span data-cursor style="outline: 2px solid var(--lock)"></span>reticle</span>
      <a id="soft" href="#c" aria-current="page" style="color: var(--lock); box-shadow: 0 18px 48px -18px rgba(0, 0, 0, 0.8)">drop shadow</a>
      <a id="glow" href="#d" aria-current="page" style="color: var(--lock); box-shadow: 0 0 12px 3px rgba(255, 208, 138, 0.5)">glow</a>
      <a id="ring" href="#e" aria-current="page" style="color: var(--lock); box-shadow: 0 0 0 2px #0e0804, 0 0 0 4px var(--lock)">focus ring</a>
    </main>`,
  );
  const bare = await cursorShape(page, "#root");
  // A soft drop shadow and a glow are depth, not shape; a hard ring is one.
  expect(bare.map((b) => b.path.split("#").at(-1)).sort()).toEqual([
    "colour-only",
    "glow",
    "soft",
    "thin",
  ]);
  expect(bare.find((b) => b.path.endsWith("#colour-only"))!.state).toBe(
    '[aria-current]:not([aria-current="false"])',
  );
});

test("cosmic 8: a 500-weight Plex Mono label fails weightAudit; 400 and 700 pass", async ({
  page,
}) => {
  await cosmic(
    page,
    `<main id="root" style="font-family: 'IBM Plex Mono', monospace">
      <span id="w400" style="font-weight: 400">regular</span>
      <span id="w500" style="font-weight: 500">medium</span>
      <strong id="w700">bold</strong>
      <span id="inter" style="font-family: 'Inter Variable', sans-serif; font-weight: 600">prose</span>
    </main>`,
  );
  const found = await weightAudit(page, "#root");
  expect(found.map((f) => f.path.split("#").at(-1))).toEqual(["w500"]);
  expect(found[0].weight).toBe("500");
});

test("cosmic: glyph art is exempt from the text floor only when aria-hidden", async ({
  page,
}) => {
  await cosmic(
    page,
    `<main id="root">
      <span id="art" data-glyph-art aria-hidden="true" style="font-size: 8px">.:-=+*#%@</span>
      <span id="loud" data-glyph-art style="font-size: 8px">.:-=+*#%@</span>
    </main>`,
  );
  const small = await textFloor(page, "#root");
  expect(small.map((s) => s.path.split("#").at(-1))).toEqual(["loud"]);
});

test("cosmic: sampleFrames hides finite [data-ambient] decoration only while it plays in its arrival window", async ({
  page,
}) => {
  await cosmic(
    page,
    `<style>
      @keyframes blink { 50% { opacity: 0; } }
      .bit { display: inline-block; width: 8px; height: 12px; background: var(--ember); }
    </style>
    <span id="cursor" class="bit" data-ambient style="animation: blink 400ms steps(1) 3"></span>
    <span id="loop" class="bit" data-ambient style="animation: blink 400ms steps(1) infinite"></span>
    <span id="still" class="bit" data-ambient></span>
    <span id="scripted" class="bit" data-ambient></span>`,
  );
  const seen = (id: string) =>
    sampleFrames(
      page,
      (id) => getComputedStyle(document.getElementById(id)!).visibility,
      { every: 16, for: 100, arg: id },
    ).then((samples) => new Set(samples.map((s) => s.value)));
  // Three blinks after arrival: hidden while sampling, restored after.
  expect(await seen("cursor")).toEqual(new Set(["hidden"]));
  expect(
    await page.evaluate(
      () => getComputedStyle(document.getElementById("cursor")!).visibility,
    ),
  ).toBe("visible");
  // An endless loop, a still mark and a frame-by-frame script are never
  // masked, so a stillness sample sees them.
  for (const id of ["loop", "still", "scripted"])
    expect(await seen(id)).toEqual(new Set(["visible"]));
  // The window closes 14 s after the animation started: a finite effect
  // still playing then is sampled, not hidden.
  await page.evaluate(() => {
    const a = document.getElementById("cursor")!.getAnimations()[0];
    a.effect!.updateTiming({ iterations: 100 });
    a.startTime = Number(document.timeline.currentTime) - 15000;
  });
  expect(await seen("cursor")).toEqual(new Set(["visible"]));
});
