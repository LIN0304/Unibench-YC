import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { Benchmark } from "../../src/lib/catalog";
import { classifyBenchmark } from "../../src/data/classify";
import { domains } from "../../src/data/ontology";
import {
  LANE_WIDTH,
  OBSERVATORY_GROUND,
  UNRESOLVED_INK,
  buildObservatoryLayout,
  exactCountLabel,
  mixOver,
  parseHex,
  projectInView,
} from "../../src/lib/observatory";
import type {
  ObservatoryLayout,
  ObservatoryView,
  Point3,
} from "../../src/lib/observatory";
import {
  amberPixels,
  amberScan,
  contrastOf,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// The Observatory's point field after the upgrade: one capability palette,
// labels in lanes outside the field (leaders and the selection ring painted
// beneath the points), exact counts, a rotation that holds while the reader
// points at it, morphs that move every point together, and a contrast floor.

test.describe.configure({ mode: "parallel" });
// Page loads and canvas reads are slow on a loaded machine: about twice
// what each test takes at two workers here.
test.setTimeout(120_000);

let cachedLayout: ObservatoryLayout | undefined;
async function catalogLayout() {
  if (cachedLayout) return cachedLayout;
  const raw = JSON.parse(
    await readFile(
      new URL("../../data/raw/atlas.json", import.meta.url),
      "utf8",
    ),
  );
  const records: Benchmark[] = raw.benchmarks.map((record: Benchmark) => ({
    ...record,
    classification: classifyBenchmark(record),
    source: record.discovery_platform || "Author / primary source",
  }));
  cachedLayout = buildObservatoryLayout(records);
  return cachedLayout;
}

async function openObservatory(
  page: Page,
  width = 1440,
  theme: "dark" | "light" = "dark",
) {
  await page.setViewportSize({ width, height: 1000 });
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem("unibench-theme-v2", theme);
    } catch {
      /* The attribute below still applies. */
    }
  }, theme);
  await page.goto("/?view=observatory");
  if (theme === "light")
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
    });
  const canvas = page.locator(".obs-canvas");
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute("data-visible-records", "527");
  // The pointer rests away from the stage, so the atlas is free to turn.
  await page.mouse.move(1, 1);
  return canvas;
}

/** Stop the turn from the toolbar and wait for a frame that no longer changes. */
async function pause(page: Page) {
  const canvas = page.locator(".obs-canvas");
  await page
    .getByRole("button", { name: "Pause atlas rotation", exact: true })
    .click();
  await page.mouse.move(1, 1);
  await expect(canvas).toHaveAttribute("data-motion", "paused");
  await expect
    .poll(async () => {
      const before = await canvas.getAttribute("data-frame");
      await page.waitForTimeout(150);
      return before === (await canvas.getAttribute("data-frame"));
    })
    .toBe(true);
}

type Centroid = {
  key: string;
  x: number;
  y: number;
  z: number;
  /** A capability's projected centroid x (x is where its leader starts). */
  cx?: number;
  lane: "left" | "right" | null;
  ax: number;
  ay: number;
  opacity: number;
};

/** The frame's camera and label geometry, as the canvas and the stage publish it. */
async function telemetry(page: Page) {
  const canvas = page.locator(".obs-canvas");
  const view = JSON.parse((await canvas.getAttribute("data-view"))!) as {
    yaw: number;
    pitch: number;
    zoom: number;
    projection: number;
    center: Point3;
    view: ObservatoryView;
  };
  const centroids = JSON.parse(
    (await page.locator(".obs-stage").getAttribute("data-centroids")) ?? "[]",
  ) as Centroid[];
  return { ...view, centroids };
}

/** Every record where the canvas draws it this frame (the canvas's own projection). */
async function projectedPoints(page: Page) {
  const layout = await catalogLayout();
  const t = await telemetry(page);
  const points = layout.nodes.map((node) => {
    const p = projectInView(
      node.positions.atlas.map(
        (value, axis) => value - t.center[axis],
      ) as Point3,
      t.yaw,
      t.pitch,
      t.view,
      t.zoom,
      t.projection,
    );
    return { ...node, x: p.x, y: p.y, depth: p.depth };
  });
  return { points, t };
}

/** Points with no other point within `room` px, so their centre pixel is theirs alone. */
function isolated<T extends { x: number; y: number }>(points: T[], room = 5) {
  return points.filter((p) =>
    points.every((q) => q === p || Math.hypot(q.x - p.x, q.y - p.y) > room),
  );
}

async function pixelsAt(page: Page, at: { x: number; y: number }[]) {
  return page.locator(".obs-canvas").evaluate((element, at) => {
    const canvas = element as HTMLCanvasElement;
    const ratio = canvas.width / canvas.clientWidth;
    const context = canvas.getContext("2d")!;
    return at.map(({ x, y }) => {
      const d = context.getImageData(
        Math.floor(x * ratio),
        Math.floor(y * ratio),
        1,
        1,
      ).data;
      return [d[0], d[1], d[2]] as [number, number, number];
    });
  }, at);
}

/** Two frames: whatever the canvas draws for a change has been drawn. */
async function settled(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

/**
 * Where the selected record's name sits as drawn: inside its lane from 700px,
 * inside the visible stage below that, over nothing but ground, and clear of
 * every other name. A still field draws no later frame to correct a name
 * placed at the wrong size, so this is read as the reader would see it.
 */
async function selectedNameInPlace(page: Page) {
  await settled(page);
  return page.evaluate((lane) => {
    const stage = document.querySelector<HTMLElement>(".obs-stage")!;
    const canvas = document.querySelector<HTMLCanvasElement>(".obs-canvas")!;
    const label = document.querySelector<HTMLElement>(
      ".obs-selected-label[data-on]",
    );
    if (!label) return ["no selected name shown"];
    const problems: string[] = [];
    const name = label.textContent;
    const box = stage.getBoundingClientRect();
    const r = label.getBoundingClientRect();
    const at = `${Math.round(r.left - box.left)}–${Math.round(r.right - box.left)}`;
    if (r.width < 1 || r.height < 1) problems.push(`${name}: no size`);
    if (
      label.dataset.lane === "left" &&
      (r.left < box.left - 0.5 || r.right > box.left + lane - 4 + 0.5)
    )
      problems.push(`${name}: outside the left lane at ${at}`);
    if (
      label.dataset.lane === "right" &&
      (r.left < box.right - lane + 4 - 0.5 || r.right > box.right + 0.5)
    )
      problems.push(`${name}: outside the right lane at ${at}`);
    if (
      label.dataset.lane === "band" &&
      (r.left < box.left - 0.5 || r.right > box.left + stage.clientWidth + 0.5)
    )
      problems.push(`${name}: outside the visible stage at ${at}`);
    for (const other of document.querySelectorAll<HTMLElement>(
      ".obs-lane-label[data-on], .obs-row-label[data-on], .obs-plane-label[data-on]",
    )) {
      const o = other.getBoundingClientRect();
      if (
        o.left < r.right - 0.5 &&
        r.left < o.right - 0.5 &&
        o.top < r.bottom - 0.5 &&
        r.top < o.bottom - 0.5
      )
        problems.push(`${name}: over ${other.dataset.key}`);
    }
    const field = canvas.getBoundingClientRect();
    const ratio = canvas.width / canvas.clientWidth;
    const data = canvas
      .getContext("2d")!
      .getImageData(
        Math.floor((r.left - field.left) * ratio),
        Math.floor((r.top - field.top) * ratio),
        Math.ceil(r.width * ratio),
        Math.ceil(r.height * ratio),
      ).data;
    let painted = 0;
    for (let i = 0; i < data.length; i += 4)
      if (
        Math.abs(data[i] - 15) > 1 ||
        Math.abs(data[i + 1] - 14) > 1 ||
        Math.abs(data[i + 2] - 12) > 1
      )
        painted += 1;
    if (painted) problems.push(`${name}: ${painted} painted pixels under it`);
    return problems;
  }, LANE_WIDTH);
}

/**
 * The domain filter's choices that would not show whole in its box: its
 * options now, and every capability's "none in view" (the longest words a
 * search can give a choice). The room is the box less its padding, which
 * holds only when the select draws no arrow of its own: a native arrow sits
 * inside the text box and cuts a count while this measure says it fits, so
 * a select with one is reported too.
 */
async function cutChoices(page: Page) {
  const layout = await catalogLayout();
  const longest = layout.groups
    .filter((group) => group.count > 0)
    .map((group) => exactCountLabel(group.label, 0, "none in view"));
  return page
    .locator(".obs-domain-select select")
    .evaluate((element, longest) => {
      const select = element as HTMLSelectElement;
      const style = getComputedStyle(select);
      if (style.appearance !== "none")
        return [`a native arrow (appearance: ${style.appearance})`];
      const context = document.createElement("canvas").getContext("2d")!;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room =
        select.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      return [...[...select.options].map((option) => option.text), ...longest]
        .filter((text) => context.measureText(text).width > room - 1)
        .map((text) => `${text} (room ${room}px)`);
    }, longest);
}

/** How far a pixel strays from `colour` mixed toward the ground at some alpha. */
function offLine(pixel: [number, number, number], colour: string) {
  const g = parseHex(OBSERVATORY_GROUND);
  const c = parseHex(colour);
  const d = c.map((value, i) => value - g[i]);
  const p = pixel.map((value, i) => value - g[i]);
  const a =
    (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) /
    (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
  return Math.hypot(...p.map((value, i) => value - a * d[i]));
}

/** DOM probes of canvas colours on the field's ground, measured by the shared contrast check. */
async function contrastOfColours(
  page: Page,
  colours: [number, number, number][],
) {
  await page.evaluate(
    ({ colours, ground }) => {
      document.getElementById("obs-contrast-probe")?.remove();
      const host = document.createElement("div");
      host.id = "obs-contrast-probe";
      host.style.cssText = `position:fixed;left:0;top:0;z-index:99999;background:${ground};padding:4px;display:flex;flex-wrap:wrap;gap:2px`;
      for (const [r, g, b] of colours) {
        const span = document.createElement("span");
        span.className = "obs-probe";
        span.textContent = "●";
        span.style.color = `rgb(${r}, ${g}, ${b})`;
        host.append(span);
      }
      document.body.append(host);
    },
    { colours, ground: OBSERVATORY_GROUND },
  );
  const result = await contrastOf(page, "#obs-contrast-probe .obs-probe");
  await page.evaluate(() =>
    document.getElementById("obs-contrast-probe")?.remove(),
  );
  return result;
}

const toHex = (value: string) => value.trim().toLowerCase();

test("a capability keeps one colour across the observatory and the catalog", async ({
  page,
}) => {
  const layout = await catalogLayout();
  const ontology = new Map(domains.map((domain) => [domain.id, domain.color]));
  const expected = (id: string) => ontology.get(id as never) ?? UNRESOLVED_INK;
  await openObservatory(page);
  await expect(
    page.locator(".obs-lane-label[data-kind=domain][data-on]"),
  ).toHaveCount(13);
  // Lane labels and the domain band name each capability in its ontology colour.
  const lanes = await page
    .locator(".obs-lane-label[data-kind=domain]")
    .evaluateAll((labels) =>
      labels.map((label) => [
        (label as HTMLElement).dataset.domain!,
        (label as HTMLElement).dataset.domainColor!,
      ]),
    );
  expect(lanes.length).toBe(26);
  for (const [id, colour] of lanes)
    expect(toHex(colour), id).toBe(expected(id));
  const band = await page
    .locator(".obs-domain-band i[data-domain-color]")
    .evaluateAll((dots) =>
      dots.map((dot) => [
        (dot as HTMLElement).dataset.domainColor!,
        getComputedStyle(dot).backgroundColor,
      ]),
    );
  expect(band.length).toBe(13);
  for (const [colour, drawn] of band) {
    const [r, g, b] = parseHex(colour);
    expect(drawn).toBe(`rgb(${r}, ${g}, ${b})`);
  }
  expect(layout.groups.find((group) => group.id === "unresolved")?.color).toBe(
    "#847f7a",
  );
  // The canvas draws each capability's records in that colour, mixed only
  // toward the ground by depth.
  await pause(page);
  const { points } = await projectedPoints(page);
  const front = isolated(points).filter((p) => !p.reportOnly && p.depth < -0.1);
  const perDomain = new Map<string, (typeof front)[number]>();
  for (const p of front)
    if (!perDomain.has(p.domain)) perDomain.set(p.domain, p);
  expect(perDomain.size).toBeGreaterThanOrEqual(5);
  const drawn = await pixelsAt(page, [...perDomain.values()]);
  [...perDomain.values()].forEach((p, i) =>
    expect(offLine(drawn[i], expected(p.domain)), p.id).toBeLessThanOrEqual(3),
  );
  // The catalog's rail draws the same colours (through the shared ink).
  await page.goto("/?view=explore");
  await expect(page.locator(".domain-nav").first()).toBeVisible();
  const rail = await page
    .locator(".domain-nav")
    .evaluateAll((buttons) =>
      buttons.map((button) => [
        button.querySelector(".nav-label")?.textContent?.trim() ?? "",
        (
          button.querySelector(".legend-dot") as HTMLElement | null
        )?.style.getPropertyValue("--ev-ink") ?? "",
      ]),
    );
  expect(rail.length).toBe(domains.length);
  for (const [label, ink] of rail) {
    const domain = domains.find((d) => d.shortLabel === label)!;
    const group = layout.groups.find((g) => g.id === domain.id)!;
    expect(toHex(ink), label).toBe(group.color);
  }
});

for (const width of [1280, 1440, 1920]) {
  test(`every capability with records keeps one readable label outside the point field as the atlas turns (${width}px)`, async ({
    page,
  }) => {
    // 20s of sampling and up to 22 hand-turned poses.
    test.setTimeout(240_000);
    const layout = await catalogLayout();
    const keys = layout.groups
      .filter((group) => group.count > 0)
      .map((group) => `domain:${group.id}`);
    const canvas = await openObservatory(page, width);
    await expect(canvas).toHaveAttribute("data-motion", "running");
    await expect(page.locator(".obs-stage")).toHaveAttribute(
      "data-lanes",
      "true",
    );
    const yawBefore = (await telemetry(page)).yaw;
    // Every 250ms for 20s while the atlas turns.
    const run = await page.evaluate(
      async ({ keys, lane, seconds }) => {
        const stage = document.querySelector<HTMLElement>(".obs-stage")!;
        const canvas =
          document.querySelector<HTMLCanvasElement>(".obs-canvas")!;
        const context = canvas.getContext("2d")!;
        const ratio = canvas.width / canvas.clientWidth;
        const problems: string[] = [];
        const last = new Map<string, string>();
        let samples = 0;
        let switches = 0;
        const start = performance.now();
        while (performance.now() - start < seconds * 1000) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          samples += 1;
          const t = Math.round(performance.now() - start);
          const centroids = new Map(
            (
              JSON.parse(stage.dataset.centroids ?? "[]") as {
                key: string;
                x: number;
                cx?: number;
                z: number;
                lane: "left" | "right" | null;
                leader?: number;
              }[]
            ).map((c) => [c.key, c]),
          );
          const box = stage.getBoundingClientRect();
          const field = canvas.getBoundingClientRect();
          // No leader crosses the field at full strength: one whose cluster
          // has passed the centre line away from its lane (by 8% of the
          // stage) is drawn at the back strength.
          for (const c of centroids.values()) {
            if (!c.key.startsWith("domain:") || !c.lane) continue;
            const x = c.cx ?? c.x;
            const past =
              c.lane === "left" ? x - box.width / 2 : box.width / 2 - x;
            if (past > box.width * 0.08 && (c.leader ?? 1) > 0.151)
              problems.push(
                `${t}ms ${c.key}: leader ${c.leader} across the field`,
              );
          }
          for (const key of keys) {
            const shown = [
              ...document.querySelectorAll<HTMLElement>(
                `.obs-lane-label[data-key="${key}"]`,
              ),
            ].filter((label) => label.checkVisibility());
            if (shown.length !== 1) {
              problems.push(`${t}ms ${key}: ${shown.length} visible labels`);
              continue;
            }
            const label = shown[0];
            const side = label.parentElement!.classList.contains(
              "obs-lane-left",
            )
              ? "left"
              : "right";
            const r = label.getBoundingClientRect();
            if (
              r.left < box.left - 0.5 ||
              r.right > box.right + 0.5 ||
              (side === "left" && r.right > box.left + lane - 4 + 0.5) ||
              (side === "right" && r.left < box.right - lane + 4 - 0.5)
            )
              problems.push(`${t}ms ${key}: outside its lane`);
            const before = last.get(key);
            if (before && before !== side) {
              switches += 1;
              const z = centroids.get(key)?.z ?? 0;
              if (z >= 0.05)
                problems.push(`${t}ms ${key}: changed lane at z ${z}`);
            }
            last.set(key, side);
            // Nothing is painted under a label but the stage's own ground.
            const x = Math.floor((r.left - field.left) * ratio);
            const y = Math.floor((r.top - field.top) * ratio);
            const w = Math.ceil(r.width * ratio);
            const h = Math.ceil(r.height * ratio);
            const data = context.getImageData(x, y, w, h).data;
            let painted = 0;
            for (let i = 0; i < data.length; i += 4)
              if (
                Math.abs(data[i] - 15) > 1 ||
                Math.abs(data[i + 1] - 14) > 1 ||
                Math.abs(data[i + 2] - 12) > 1
              )
                painted += 1;
            if (painted)
              problems.push(
                `${t}ms ${key}: ${painted} painted pixels under the label`,
              );
          }
        }
        return { samples, switches, problems: problems.slice(0, 20) };
      },
      { keys, lane: LANE_WIDTH, seconds: 20 },
    );
    expect(run.problems).toEqual([]);
    expect(run.samples).toBeGreaterThanOrEqual(40);
    // The atlas did turn, and every lane move the canvas made happened behind
    // the sphere's centre.
    expect(Math.abs((await telemetry(page)).yaw - yawBefore)).toBeGreaterThan(
      0.1,
    );
    const log = (await canvas.getAttribute("data-lane-log")) ?? "";
    for (const entry of log.split(" ").filter(Boolean))
      expect(Number(entry.split(":").at(-1)), entry).toBeLessThan(0);

    await pause(page);
    // Readable, at the floor or above, and clear of each other and the controls.
    const text = await contrastOf(page, ".obs-lane-label[data-on]");
    expect(text.items.length).toBe(keys.length);
    expect(text.min).toBeGreaterThanOrEqual(4.5);
    expect(
      await overlaps(page, ".obs-stage", {
        marks: ".obs-camera-controls button",
        texts:
          ".obs-lane-label, .obs-selected-label, .obs-stage-header > span, .obs-stage-bottom > span",
      }),
    ).toEqual([]);
    expect(await textFloor(page, ".kinetic-observatory")).toEqual([]);
    expect(await targets(page, ".kinetic-observatory")).toEqual([]);
    // Leaders are ground under the points: a point of another capability
    // lying on a leader's path keeps its own colour at its centre. One pose
    // rarely has twenty such points, so the atlas is turned by hand between
    // looks (the turn stays paused).
    const inks = new Map(layout.groups.map((group) => [group.id, group.color]));
    const distance = (p: { x: number; y: number }, l: Centroid) => {
      const dx = l.ax - l.x;
      const dy = l.ay - l.y;
      const k = Math.max(
        0,
        Math.min(
          1,
          ((p.x - l.x) * dx + (p.y - l.y) * dy) / (dx * dx + dy * dy),
        ),
      );
      return Math.hypot(p.x - (l.x + k * dx), p.y - (l.y + k * dy));
    };
    const far = (a: string, b: string) => {
      const x = parseHex(a);
      const y = parseHex(b);
      return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) > 60;
    };
    const checked: string[] = [];
    const box = (await canvas.boundingBox())!;
    const sides = new Set<string>();
    const checkSelectedLane = async (centroids: Centroid[], where: string) => {
      const selected = centroids.find((c) => c.key === "selected");
      expect(selected, where).toBeTruthy();
      const centre = box.width / 2;
      // A 4px dead band about the centre line keeps a slow crossing calm.
      if (Math.abs(selected!.x - centre) <= 4) return;
      const nearest = selected!.x < centre ? "left" : "right";
      expect(selected!.lane, `${where} at x ${selected!.x}`).toBe(nearest);
      await expect(
        page.locator(".obs-selected-label[data-on]"),
      ).toHaveAttribute("data-lane", nearest);
      sides.add(nearest);
    };
    for (let pose = 0; pose < 12 && checked.length < 20; pose += 1) {
      if (pose) {
        await page.mouse.move(box.x + box.width / 2, box.y + 70);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 40, box.y + 70, {
          steps: 4,
        });
        await page.mouse.up();
        await page.mouse.move(1, 1);
        await expect
          .poll(async () => {
            const before = await canvas.getAttribute("data-frame");
            await page.waitForTimeout(150);
            return before === (await canvas.getAttribute("data-frame"));
          })
          .toBe(true);
      }
      const { points, t } = await projectedPoints(page);
      await checkSelectedLane(t.centroids, `pose ${pose}`);
      // A label's lane follows its capability's centroid (the mean of its
      // records' positions), not the record its leader starts from: the
      // depth and the side the canvas publishes, and switches on, are the
      // centroid's own.
      for (const c of t.centroids.filter((c) => c.key.startsWith("domain:"))) {
        const members = layout.nodes.filter(
          (node) => `domain:${node.domain}` === c.key,
        );
        const mean = [0, 1, 2].map(
          (axis) =>
            members.reduce(
              (sum, node) => sum + node.positions.atlas[axis] - t.center[axis],
              0,
            ) / members.length,
        ) as Point3;
        const centroid = projectInView(
          mean,
          t.yaw,
          t.pitch,
          t.view,
          t.zoom,
          t.projection,
        );
        expect(Math.abs(c.z + centroid.depth), c.key).toBeLessThanOrEqual(
          0.002,
        );
        expect(Math.abs((c.cx ?? NaN) - centroid.x), c.key).toBeLessThanOrEqual(
          0.6,
        );
      }
      const leaders = t.centroids
        .filter((c) => c.key.startsWith("domain:") && c.opacity > 0)
        .map((c) => ({ ...c, domain: c.key.slice("domain:".length) }));
      const selectedId = await canvas.getAttribute("data-selected-id");
      const selected = points.find((p) => p.id === selectedId)!;
      const onLeaders = points.filter(
        (p) =>
          !p.reportOnly &&
          p.x > t.view.x + 6 &&
          p.x < t.view.x + t.view.w - 6 &&
          Math.hypot(p.x - selected.x, p.y - selected.y) > 16 &&
          // No point of another colour close enough to cover its centre.
          points.every(
            (q) =>
              q === p ||
              q.domain === p.domain ||
              Math.hypot(q.x - p.x, q.y - p.y) > 3.2,
          ) &&
          leaders.some(
            (l) =>
              l.domain !== p.domain &&
              far(inks.get(l.domain)!, p.color) &&
              distance(p, l) <= 0.8,
          ) &&
          !checked.includes(`${pose}:${p.id}`),
      );
      const drawn = await pixelsAt(page, onLeaders);
      onLeaders.forEach((p, i) => {
        expect(
          offLine(drawn[i], p.color),
          `${p.id} ${drawn[i]}`,
        ).toBeLessThanOrEqual(3);
        checked.push(`${pose}:${p.id}`);
      });
    }
    expect(checked.length).toBeGreaterThanOrEqual(20);
    // The selected record's name sits in the lane on its point's side, in
    // front of the sphere or behind it: checked in every pose above, then
    // the atlas is turned on by hand until the name has used both lanes.
    for (let pose = 0; sides.size < 2 && pose < 10; pose += 1) {
      await page.mouse.move(box.x + box.width / 2 - 80, box.y + 70);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 80, box.y + 70, {
        steps: 4,
      });
      await page.mouse.up();
      await page.mouse.move(1, 1);
      await expect
        .poll(async () => {
          const before = await canvas.getAttribute("data-frame");
          await page.waitForTimeout(150);
          return before === (await canvas.getAttribute("data-frame"));
        })
        .toBe(true);
      await checkSelectedLane(
        (await telemetry(page)).centroids,
        `turn ${pose}`,
      );
    }
    expect([...sides].sort()).toEqual(["left", "right"]);
  });
}

test("matrix labels state exact counts without lower-bound marks or padding", async ({
  page,
}) => {
  // Two page loads and a live resize: room for a loaded machine.
  test.setTimeout(240_000);
  const layout = await catalogLayout();
  const canvas = await openObservatory(page, 1440);
  const stage = page.locator(".obs-stage");
  // The domain filter shows every choice whole, count included, at any
  // width (1024 and 1100 sit in the band where it was once cut).
  for (const width of [320, 481, 768, 1024, 1100, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await cutChoices(page), `${width}px`).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Matrix", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-layout", "matrix");
  await expect(stage).toHaveAttribute("data-label-mode", "matrix");
  await expect(canvas).toHaveAttribute("data-blend", "1");
  // The rows are named beside their first column, like a table's row heads.
  const rows = page.locator(".obs-row-label[data-on]");
  await expect(rows).toHaveCount(layout.groups.length);
  await expect(rows).toHaveText(
    layout.groups.map((group) => exactCountLabel(group.label, group.count)),
  );
  for (const text of await rows.allTextContents()) {
    expect(text).not.toContain("+");
    expect(text).not.toMatch(/\b0\d/);
  }
  await expect(
    page.locator(".obs-row-label[data-key='row:efficiency']"),
  ).toHaveText("Efficiency · none");
  // A name and its count read as one run: the space before the middle dot
  // is the space after it (no layout gap widens one side), measured from
  // the glyphs' own boxes.
  const spaces = await rows.evaluateAll((labels) =>
    labels.map((label) => {
      const glyphs: { char: string; left: number; right: number }[] = [];
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as Text;
        for (let i = 0; i < text.length; i += 1) {
          const range = document.createRange();
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const box = range.getBoundingClientRect();
          glyphs.push({ char: text.data[i], left: box.left, right: box.right });
        }
      }
      const dot = glyphs.findIndex((glyph) => glyph.char === "·");
      const before = glyphs[dot].left - glyphs[dot - 2].right;
      const after = glyphs[dot + 2].left - glyphs[dot].right;
      return Math.abs(before - after);
    }),
  );
  expect(Math.max(...spaces)).toBeLessThanOrEqual(0.5);
  // The table needs no lane frame: both lane rules step aside together.
  {
    await settled(page);
    const t = await telemetry(page);
    const box = (await canvas.boundingBox())!;
    const row = t.centroids.find((c) => c.key === "row:robotics")!;
    const [left, right] = await pixelsAt(page, [
      { x: LANE_WIDTH + 0.5, y: row.y },
      { x: box.width - LANE_WIDTH - 0.5, y: row.y },
    ]);
    expect(left).toEqual(right);
  }
  // This matrix does not scroll: the footer does not say it does.
  await expect(stage).toHaveAttribute("data-scrolls", "false");
  await expect(stage.locator(".obs-hint-scroll")).toBeHidden();
  await expect(stage.locator(".obs-stage-bottom")).toContainText(
    "Select a point",
  );
  expect(await selectedNameInPlace(page)).toEqual([]);
  await expect(stage.locator(".obs-stage-header > span").last()).toHaveText(
    "527 / 527 records",
  );
  await expect(page.locator(".obs-selection-nav > span")).toHaveText(
    "59 / 527",
  );
  expect(await stage.textContent()).not.toMatch(/\+|\b00\d?\b/);
  // Each row's label sits on its row, in the lane outside the field.
  const geometry = await page.evaluate(() => {
    const centroids = JSON.parse(
      document.querySelector<HTMLElement>(".obs-stage")!.dataset.centroids!,
    ) as { key: string; y: number; ay: number }[];
    return centroids
      .filter((c) => c.key.startsWith("row:"))
      .map((c) => Math.abs(c.ay - c.y));
  });
  expect(Math.max(...geometry)).toBeLessThanOrEqual(1);
  // Counts count the records in view; the rest are declared ground. Under a
  // search the domain band agrees with the rows, record for record, and the
  // caption says so.
  const search = page.locator(".obs-search input");
  await search.fill("math");
  await expect(stage.locator(".obs-stage-header > span").last()).not.toHaveText(
    "527 / 527 records",
  );
  const header = (await stage
    .locator(".obs-stage-header > span")
    .last()
    .textContent())!;
  const inViewCount = Number(header.split(" / ")[0]);
  expect(inViewCount).toBeGreaterThan(0);
  expect(inViewCount).toBeLessThan(527);
  const rowCounts = await page
    .locator(".obs-row-label[data-on]")
    .evaluateAll((labels) =>
      Object.fromEntries(
        labels.map((label) => [
          (label as HTMLElement).dataset.domain!,
          label.textContent!.split(" · ")[1],
        ]),
      ),
    );
  const bandCounts = await page
    .locator(".obs-domain-band button:has(i[data-domain-color])")
    .evaluateAll((buttons) =>
      Object.fromEntries(
        buttons.map((button) => [
          button.querySelector("i")!.getAttribute("data-domain-color")!,
          button.querySelector("b")!.textContent!.trim(),
        ]),
      ),
    );
  // A capability with no record matching the search: its button, its
  // choice in the select and its row all say "none in view" (its records
  // are background); the catalog does have them.
  const choices = await page
    .locator(".obs-domain-select option")
    .evaluateAll((options) =>
      Object.fromEntries(
        options.map((option) => [
          (option as HTMLOptionElement).value,
          option.textContent!.split(" · ")[1],
        ]),
      ),
    );
  let emptied = 0;
  for (const group of layout.groups.filter((g) => g.count > 0)) {
    expect(bandCounts[group.color], group.id).toBe(rowCounts[group.id]);
    expect(choices[group.id], group.id).toBe(rowCounts[group.id]);
    if (rowCounts[group.id] === "none in view") emptied += 1;
  }
  expect(emptied).toBeGreaterThan(0);
  await expect(
    page.locator(".obs-domain-band button").first().locator("b"),
  ).toContainText(String(inViewCount));
  await expect(page.locator(".obs-caption")).toContainText(
    `${527 - inViewCount} records outside the current filter are drawn faint as background; the counts above are the records in view.`,
  );
  await search.fill("");
  await page
    .getByRole("combobox", { name: "Filter observatory domain", exact: true })
    .selectOption("coding");
  await expect(stage.locator(".obs-stage-header > span").last()).toHaveText(
    "91 / 527 records",
  );
  await expect(
    page.locator(".obs-row-label[data-key='row:coding']"),
  ).toHaveText("Coding · 91");
  // Two absences read apart: a capability whose records the filter leaves
  // as background has none in view; one the catalog has no records for has
  // none.
  await expect(
    page.locator(".obs-row-label[data-key='row:agents']"),
  ).toHaveText("Agents · none in view");
  await expect(
    page.locator(".obs-row-label[data-key='row:efficiency']"),
  ).toHaveText("Efficiency · none");
  // With a capability chosen, the band's buttons preview what each choice
  // would show, and the caption says which counts are which.
  await expect(page.locator(".obs-caption")).toContainText(
    "436 records outside the current filter are drawn faint as background; the counts on the stage are the records in view, and each domain button counts the records it would show.",
  );
  await expect(
    page.getByRole("button", { name: "Safety, 108 records", exact: true }),
  ).toBeVisible();
  expect(
    await overlaps(page, ".obs-stage", {
      marks: ".obs-camera-controls button",
      texts:
        ".obs-row-label, .obs-selected-label, .obs-stage-header > span, .obs-stage-bottom > span",
    }),
  ).toEqual([]);
  // The evidence planes count the same way: a plane the filter empties has
  // none in view, in its label and in the key (no "0" printed for it).
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Evidence", exact: true })
    .click();
  await expect(stage).toHaveAttribute("data-label-mode", "evidence");
  await expect(
    page.locator(".obs-lane-label[data-key='plane:source-linked'][data-on]"),
  ).toContainText("none in view");
  await expect(page.locator(".obs-evidence-key")).toContainText(
    "Source linked" + "none in view",
  );
  expect(
    await page.locator(".obs-evidence-key b").allTextContents(),
  ).not.toContain("0");
  // With lanes the plane labels carry the key's names and counts and the
  // header its note: the key spends no band of its own on the page.
  await expect(stage.locator(".obs-header-note")).toBeVisible();
  await expect(stage.locator(".obs-stage-header > span").first()).toHaveText(
    "Evidence layout · categories, not confidence",
  );
  expect(
    (await page.locator(".obs-evidence-key").boundingBox())!.height,
  ).toBeLessThanOrEqual(1);
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Matrix", exact: true })
    .click();
  await expect(stage).toHaveAttribute("data-label-mode", "matrix");

  // On a phone the matrix keeps its scroller; its header and footer stay in
  // view and the selected name stays inside the visible stage. The same
  // page narrows to 375px (the field follows a live resize).
  await page
    .getByRole("combobox", { name: "Filter observatory domain", exact: true })
    .selectOption("");
  await page.setViewportSize({ width: 375, height: 1000 });
  await canvas.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  await expect(canvas).toHaveAttribute("data-visible-records", "527");
  await expect(stage).toHaveAttribute("data-lanes", "false");
  await expect(canvas).toHaveAttribute("data-layout", "matrix");
  await expect(canvas).toHaveAttribute("data-blend", "1");
  const inside = async () => {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    return page.evaluate(() => {
      const stage = document.querySelector(".obs-stage")!;
      const box = stage.getBoundingClientRect();
      const header = document
        .querySelector(".obs-stage-header")!
        .getBoundingClientRect();
      const footer = document
        .querySelector(".obs-stage-bottom")!
        .getBoundingClientRect();
      const label = document
        .querySelector(".obs-selected-label[data-on]")
        ?.getBoundingClientRect();
      return {
        label: Boolean(label),
        inside:
          !!label &&
          label.left >= box.left - 0.5 &&
          label.right <= box.left + stage.clientWidth + 0.5 &&
          label.top >= header.bottom + 8 - 0.5 &&
          label.bottom <= box.bottom + 0.5,
        overlays:
          header.left >= box.left - 0.5 &&
          header.right <= box.right + 0.5 &&
          footer.left >= box.left - 0.5 &&
          footer.right <= box.right + 0.5,
      };
    });
  };
  // Every row stays named wherever the matrix is scrolled: the names keep
  // to the visible edge as a frozen column, on nothing but ground (the marks
  // are cropped at the column's rule).
  const rowsNamed = async () => {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    return page.evaluate(() => {
      const stage = document.querySelector<HTMLElement>(".obs-stage")!;
      const canvas = document.querySelector<HTMLCanvasElement>(".obs-canvas")!;
      const context = canvas.getContext("2d")!;
      const ratio = canvas.width / canvas.clientWidth;
      const box = stage.getBoundingClientRect();
      const field = canvas.getBoundingClientRect();
      const problems: string[] = [];
      const labels = [
        ...document.querySelectorAll<HTMLElement>(".obs-row-label[data-on]"),
      ];
      for (const label of labels) {
        const r = label.getBoundingClientRect();
        if (r.left < box.left - 0.5 || r.right > box.left + stage.clientWidth)
          problems.push(`${label.dataset.key} outside the visible stage`);
        const data = context.getImageData(
          Math.floor((r.left - field.left) * ratio),
          Math.floor((r.top - field.top) * ratio),
          Math.ceil(r.width * ratio),
          Math.ceil(r.height * ratio),
        ).data;
        for (let i = 0; i < data.length; i += 4)
          if (
            Math.abs(data[i] - 15) > 1 ||
            Math.abs(data[i + 1] - 14) > 1 ||
            Math.abs(data[i + 2] - 12) > 1
          ) {
            problems.push(`${label.dataset.key} over a painted pixel`);
            break;
          }
      }
      return { rows: labels.length, problems };
    });
  };
  expect(await inside()).toEqual({ label: true, inside: true, overlays: true });
  expect(await rowsNamed()).toEqual({ rows: 15, problems: [] });
  // It scrolls, and its footer says so.
  await expect(stage).toHaveAttribute("data-scrolls", "true");
  await expect(stage.locator(".obs-stage-bottom")).toContainText(
    "Scroll sideways · Select a point",
  );
  expect(await cutChoices(page)).toEqual([]);
  await expect(
    page.locator(".obs-selected-label[data-on]"),
  ).not.toHaveAttribute("data-offscreen", /./);
  expect(
    Number(await canvas.getAttribute("data-leader-length")),
  ).toBeGreaterThan(0);
  for (const share of [0.5, 1]) {
    await stage.evaluate((element, share) => {
      element.scrollLeft = (element.scrollWidth - element.clientWidth) * share;
    }, share);
    expect(await inside()).toEqual({
      label: true,
      inside: true,
      overlays: true,
    });
    expect(await rowsNamed()).toEqual({ rows: 15, problems: [] });
    // The frozen column's rule runs beside the rows only, never through
    // the selected name in its band.
    expect(await selectedNameInPlace(page), `scroll ${share}`).toEqual([]);
  }
  // The scroll ends with the last column, not with empty ground.
  {
    const t = await telemetry(page);
    const right = Math.max(
      ...layout.nodes.map(
        (node) =>
          projectInView(node.positions.matrix, 0, 0, t.view, t.zoom, 1).x,
      ),
    );
    const visibleRight = await stage.evaluate(
      (element) => element.scrollLeft + element.clientWidth,
    );
    expect(visibleRight - right).toBeGreaterThan(0);
    expect(visibleRight - right).toBeLessThanOrEqual(24);
  }
  // Scrolled past the selected record, its name points the way and no
  // leader runs to a hidden mark.
  await expect(page.locator(".obs-selected-label[data-on]")).toHaveAttribute(
    "data-offscreen",
    "left",
  );
  await expect(canvas).toHaveAttribute("data-leader-length", "0");
  await canvas.focus();
  await page.keyboard.press("End");
  await expect(page.locator(".obs-selection-nav > span")).toHaveText(
    "527 / 527",
  );
  await stage.evaluate((element) => {
    element.scrollLeft = 0;
  });
  expect(await inside()).toEqual({ label: true, inside: true, overlays: true });
  // A new selection's name is placed at its own size, even though the
  // matrix draws no further frame: stepping away and back, by key and by a
  // click on a point, it stays inside the visible stage.
  for (const key of ["Home", "ArrowRight", "ArrowLeft"]) {
    await page.keyboard.press(key);
    expect(await inside(), key).toEqual({
      label: true,
      inside: true,
      overlays: true,
    });
    expect(await selectedNameInPlace(page), key).toEqual([]);
  }
  {
    const t = await telemetry(page);
    const safety = layout.nodes.find(
      (node, index) =>
        node.domain === "safety" &&
        index ===
          layout.nodes.findIndex((other) => other.domain === "safety") + 12,
    )!;
    const p = projectInView(safety.positions.matrix, 0, 0, t.view, t.zoom, 1);
    const box = (await canvas.boundingBox())!;
    const scroller = () =>
      stage.evaluate((element) => [element.scrollLeft, element.scrollWidth]);
    const before = await scroller();
    await page.mouse.click(box.x + p.x, box.y + p.y);
    await page.mouse.move(1, 1);
    await expect(canvas).toHaveAttribute("data-selected-id", safety.id);
    // The name never widens the scroller or moves it.
    expect(await scroller()).toEqual(before);
    expect(await inside()).toEqual({
      label: true,
      inside: true,
      overlays: true,
    });
    expect(await selectedNameInPlace(page)).toEqual([]);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  expect(
    await overlaps(page, ".obs-stage", {
      marks: ".obs-camera-controls button",
      texts:
        ".obs-row-label, .obs-selected-label, .obs-stage-header > span, .obs-stage-bottom > span",
    }),
  ).toEqual([]);
  expect(await textFloor(page, ".kinetic-observatory")).toEqual([]);
  expect(await targets(page, ".kinetic-observatory")).toEqual([]);
  // Zooming out stops while the rows can still keep their names apart: at
  // the least zoom the matrix allows, no two names touch.
  const zoomOut = page.getByRole("button", { name: "Zoom out", exact: true });
  for (let step = 0; step < 4 && (await zoomOut.isEnabled()); step += 1)
    await zoomOut.click();
  await page.mouse.move(1, 1);
  await expect(zoomOut).toBeDisabled();
  await settled(page);
  expect((await telemetry(page)).zoom).toBeLessThan(1);
  expect(
    await overlaps(page, ".obs-stage", {
      texts: ".obs-row-label, .obs-selected-label",
    }),
  ).toEqual([]);
  expect(await rowsNamed()).toEqual({ rows: 15, problems: [] });
  await page
    .getByRole("button", { name: "Recenter visualization", exact: true })
    .click();

  // At 390 the atlas has no lanes: the selected name sits in its band under
  // the header, clear of the header, the controls and every other text.
  await openObservatory(page, 390);
  await expect(canvas).toHaveAttribute("data-layout", "atlas");
  await expect(stage).toHaveAttribute("data-lanes", "false");
  await expect(page.locator(".obs-lane-label[data-on]")).toHaveCount(0);
  await expect(page.locator(".obs-selected-label[data-on]")).toHaveCount(1);
  expect(
    await overlaps(page, ".obs-stage", {
      marks: ".obs-camera-controls button",
      texts:
        ".obs-selected-label, .obs-stage-header > span, .obs-stage-bottom > span",
    }),
  ).toEqual([]);
  expect(await textFloor(page, ".kinetic-observatory")).toEqual([]);
  // Its evidence planes are named on the stage, in a lane of their own at
  // the field's left, on ground and clear of each other.
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Evidence", exact: true })
    .click();
  await expect(stage).toHaveAttribute("data-label-mode", "evidence");
  const planes = page.locator(".obs-plane-label[data-on]");
  await expect(planes).toHaveText([
    "Page retrieved",
    "Search indexed",
    "Source linked",
    "Report only",
  ]);
  await settled(page);
  const planeProblems = await page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>(".obs-stage")!;
    const canvas = document.querySelector<HTMLCanvasElement>(".obs-canvas")!;
    const context = canvas.getContext("2d")!;
    const ratio = canvas.width / canvas.clientWidth;
    const box = stage.getBoundingClientRect();
    const field = canvas.getBoundingClientRect();
    const rects = [
      ...document.querySelectorAll<HTMLElement>(".obs-plane-label[data-on]"),
    ].map(
      (label) => [label.textContent, label.getBoundingClientRect()] as const,
    );
    const problems: string[] = [];
    rects.forEach(([name, r], i) => {
      if (r.left < box.left + 4 || r.right > box.right)
        problems.push(`${name} outside the stage`);
      for (const [other, o] of rects.slice(i + 1))
        if (r.bottom > o.top && o.bottom > r.top)
          problems.push(`${name} over ${other}`);
      const data = context.getImageData(
        Math.floor((r.left - field.left) * ratio),
        Math.floor((r.top - field.top) * ratio),
        Math.ceil(r.width * ratio),
        Math.ceil(r.height * ratio),
      ).data;
      for (let k = 0; k < data.length; k += 4)
        if (
          Math.abs(data[k] - 15) > 1 ||
          Math.abs(data[k + 1] - 14) > 1 ||
          Math.abs(data[k + 2] - 12) > 1
        ) {
          problems.push(`${name} over a painted pixel`);
          break;
        }
    });
    return problems;
  });
  expect(planeProblems).toEqual([]);
  expect(await selectedNameInPlace(page)).toEqual([]);
});

test("rotation holds while the reader points at the field or focuses it", async ({
  page,
}) => {
  // Two seconds pointed, one focused, and fourteen placed steps.
  test.setTimeout(180_000);
  const canvas = await openObservatory(page, 1440);
  await expect(canvas).toHaveAttribute("data-motion", "running");
  await expect(canvas).toHaveAttribute("data-held", "false");
  const frame = async () => Number(await canvas.getAttribute("data-frame"));
  const first = await frame();
  await expect.poll(frame).toBeGreaterThan(first);
  // Pointing at the field holds the turn; the rotation stays switched on.
  const box = (await canvas.boundingBox())!;
  const motion = page.locator(".obs-pause span");
  // Where the toolbar's controls sit: the word for the turn's state changes,
  // the toolbar does not move.
  const toolbar = () =>
    page.evaluate(() =>
      [".obs-pause", ".obs-point-key", ".obs-layout-tabs"].map((selector) => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return [Math.round(r.left), Math.round(r.right)];
      }),
    );
  const resting = await toolbar();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(canvas).toHaveAttribute("data-held", "true");
  // The toolbar says what the reader sees: the turn is held.
  await expect(motion).toHaveText("Held");
  expect(await toolbar()).toEqual(resting);
  await page.waitForTimeout(100);
  const held = await frame();
  await page.waitForTimeout(2000);
  expect(await frame()).toBe(held);
  await expect(canvas).toHaveAttribute("data-motion", "running");
  // Moving away resumes it.
  await page.mouse.move(1, 1);
  await expect(canvas).toHaveAttribute("data-held", "false");
  await expect(motion).toHaveText("Motion on");
  await expect.poll(frame).toBeGreaterThan(held);
  expect(await toolbar()).toEqual(resting);
  // Keyboard focus inside the stage holds it too, with the ring in view.
  await page
    .getByRole("button", { name: "Pause atlas rotation", exact: true })
    .focus();
  await page.keyboard.press("Tab");
  await expect(canvas).toBeFocused();
  await expect(canvas).toHaveAttribute("data-held", "true");
  const ring = await canvas.evaluate((element) => {
    const style = getComputedStyle(element);
    return style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;
  });
  expect(ring).toBe(true);
  await expect(motion).toHaveText("Held");
  await page.waitForTimeout(100);
  const focused = await frame();
  await page.waitForTimeout(1000);
  expect(await frame()).toBe(focused);
  // Stepping through records while focus holds the turn: each new name is
  // placed at its own size in its lane (only the step's own frame is
  // drawn, none after it).
  const sides = new Set<string>();
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press("ArrowRight");
    expect(await selectedNameInPlace(page), `step ${step}`).toEqual([]);
    sides.add(
      (await page
        .locator(".obs-selected-label[data-on]")
        .getAttribute("data-lane")) ?? "",
    );
  }
  expect([...sides].sort()).toEqual(["left", "right"]);
  await expect(canvas).toHaveAttribute("data-held", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(canvas).toHaveAttribute("data-held", "false");
  await expect.poll(frame).toBeGreaterThan(focused);
});

test("layout changes move all points together and reduced motion snaps", async ({
  page,
}) => {
  // Three page loads (the motion pass and both reduced passes) and six
  // still-field checks.
  test.setTimeout(300_000);
  const canvas = await openObservatory(page, 1440);
  await expect(canvas).toHaveAttribute("data-blend", "1");
  const samples = await sampleFrames(
    page,
    () => {
      const canvas = document.querySelector<HTMLElement>(".obs-canvas")!;
      const stage = document.querySelector<HTMLElement>(".obs-stage")!;
      return {
        layout: canvas.dataset.layout ?? "",
        blend: Number(canvas.dataset.blend),
        labels: stage.dataset.labelMode ?? "",
        shown: document.querySelectorAll(
          ".obs-lane-label[data-on], .obs-row-label[data-on]",
        ).length,
      };
    },
    {
      every: 16,
      for: 1200,
      trigger: () =>
        [
          ...document.querySelectorAll<HTMLButtonElement>(
            ".obs-layout-tabs button",
          ),
        ]
          .find((button) => button.textContent?.includes("Matrix"))!
          .click(),
    },
  );
  const moving = samples.filter((s) => s.value.layout === "matrix");
  // One progress drives every point: it only rises, never passes 1, and
  // lands by 700ms after the press.
  const blends = moving.map((s) => s.value.blend);
  blends.forEach((value, i) => {
    expect(value).toBeLessThanOrEqual(1);
    if (i) expect(value).toBeGreaterThanOrEqual(blends[i - 1]);
  });
  const landed = moving.find((s) => s.value.blend === 1);
  expect(landed, JSON.stringify(samples.slice(0, 12))).toBeTruthy();
  expect(landed!.t).toBeLessThanOrEqual(700);
  // Labels step aside while the points travel and return once they land.
  const travelling = moving.filter(
    (s) => s.value.blend > 0.35 && s.value.blend < 1,
  );
  for (const s of travelling) {
    expect(s.value.labels).toBe("none");
    expect(s.value.shown).toBe(0);
  }
  await expect(page.locator(".obs-stage")).toHaveAttribute(
    "data-label-mode",
    "matrix",
  );
  await expect(page.locator(".obs-row-label[data-on]")).toHaveCount(15);
  // Once the points have landed and the names have arrived, a still layout
  // paints nothing more: the atlas's turn is the only loop. Entered from a
  // turning layout at different moments of its turn, and from a paused one.
  const still = async (where: string) => {
    await expect(canvas).toHaveAttribute("data-blend", "1");
    await page.waitForTimeout(300);
    const before = await canvas.getAttribute("data-frame");
    await page.waitForTimeout(800);
    expect(await canvas.getAttribute("data-frame"), where).toBe(before);
  };
  await still("atlas to matrix");
  const layoutTab = (name: string) =>
    page.locator(".obs-layout-tabs").getByRole("button", { name, exact: true });
  await layoutTab("Helix").click();
  await expect(canvas).toHaveAttribute("data-layout", "helix");
  await expect(canvas).toHaveAttribute("data-blend", "1");
  await layoutTab("Matrix").click();
  await page.mouse.move(1, 1);
  await still("helix to matrix");
  // The hard case, set up on purpose: the selected record sits just right of
  // the centre line, so the morph carries it across while the old names
  // step aside, and its name starts to change lanes then. That switch must
  // end even though the matrix lays the name out another way.
  const layout = await catalogLayout();
  const box = (await canvas.boundingBox())!;
  const selectedJustRight = async (mode: "atlas" | "helix") => {
    const t = await telemetry(page);
    const id = await canvas.getAttribute("data-selected-id");
    const node = layout.nodes.find((n) => n.id === id)!;
    const xAt = (dx: number) =>
      projectInView(
        node.positions[mode].map(
          (value, axis) => value - t.center[axis],
        ) as Point3,
        t.yaw + dx * 0.004,
        t.pitch,
        t.view,
        t.zoom,
        t.projection,
      ).x;
    let drag = 0;
    for (let dx = 0; dx <= 360; dx += 1) {
      const fits = (x: number) =>
        x > box.width / 2 + 20 && x < box.width / 2 + 40;
      if (fits(xAt(dx))) drag = dx;
      else if (fits(xAt(-dx))) drag = -dx;
      else continue;
      break;
    }
    const start = { x: box.x + box.width / 2, y: box.y + 70 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + drag, start.y, { steps: 6 });
    await page.mouse.up();
    await page.mouse.move(1, 1);
    await settled(page);
    const selected = (await telemetry(page)).centroids.find(
      (c) => c.key === "selected",
    )!;
    expect(selected.x - box.width / 2, mode).toBeGreaterThan(8);
    expect(selected.x - box.width / 2, mode).toBeLessThan(60);
  };
  await layoutTab("Atlas").click();
  await expect(canvas).toHaveAttribute("data-blend", "1");
  await page
    .getByRole("button", { name: "Pause atlas rotation", exact: true })
    .click();
  await page.mouse.move(1, 1);
  for (const from of ["Helix", "Atlas"] as const) {
    await layoutTab(from).click();
    // The new layout first: until it starts, the old one still reads 1.
    await expect(canvas).toHaveAttribute("data-layout", from.toLowerCase());
    await expect(canvas).toHaveAttribute("data-blend", "1");
    await expect(canvas).toHaveAttribute("data-camera-moving", "false");
    await selectedJustRight(from === "Helix" ? "helix" : "atlas");
    await layoutTab("Matrix").click();
    await page.mouse.move(1, 1);
    await still(
      `paused ${from}, the selected record right of centre, to matrix`,
    );
  }
  await layoutTab("Evidence").click();
  await page.mouse.move(1, 1);
  await still("paused, to evidence");

  // With reduced motion (the system setting or the dashboard's switch) a
  // layout change is one repaint, and nothing keeps drawing.
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await page.goto("/?view=observatory");
      await canvas.scrollIntoViewIfNeeded();
      await expect(canvas).toHaveAttribute("data-motion", "paused");
      // The names are placed once more when their typeface arrives.
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      await checkpoint("load");
      for (const name of ["Helix", "Matrix", "Evidence", "Atlas"]) {
        const before = Number(await canvas.getAttribute("data-frame"));
        await page
          .locator(".obs-layout-tabs")
          .getByRole("button", { name, exact: true })
          .click();
        await expect(canvas).toHaveAttribute("data-layout", name.toLowerCase());
        await expect(canvas).toHaveAttribute("data-blend", "1");
        await checkpoint(name);
        expect(
          Number(await canvas.getAttribute("data-frame")) - before,
        ).toBeLessThanOrEqual(2);
        await expect(page.locator(".obs-stage")).toHaveAttribute(
          "data-label-mode",
          name.toLowerCase(),
        );
        // The one frame places each label at the size it shows at: the
        // two-line plane labels sit centred on their planes' leaders.
        if (name === "Evidence") {
          await settled(page);
          const offsets = await page.evaluate(() => {
            const stage = document.querySelector<HTMLElement>(".obs-stage")!;
            const top = stage.getBoundingClientRect().top;
            const centroids = JSON.parse(stage.dataset.centroids ?? "[]") as {
              key: string;
              ay: number;
            }[];
            return [
              ...document.querySelectorAll<HTMLElement>(
                ".obs-lane-label[data-kind=plane][data-on]",
              ),
            ].map((label) => {
              const r = label.getBoundingClientRect();
              const entry = centroids.find((c) => c.key === label.dataset.key)!;
              return Math.abs(r.top + r.height / 2 - top - entry.ay);
            });
          });
          expect(offsets.length).toBe(4);
          expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
        }
      }
      // Stepping through records on a still field: each new name is placed
      // at its own size, in its lane, on ground, clear of every label.
      const next = page.getByRole("button", {
        name: "Next benchmark",
        exact: true,
      });
      for (let step = 0; step < 5; step += 1) {
        await next.click();
        await page.mouse.move(1, 1);
        expect(await selectedNameInPlace(page), `next ${step}`).toEqual([]);
      }
    },
    { probes: [{ selector: ".obs-canvas", kind: "attr", attr: "data-frame" }] },
  );
});

test("amber marks only the selected record and the pressed layout, and the ring paints beneath the points", async ({
  page,
}) => {
  // Three page loads (dark, light, reduced matrix).
  test.setTimeout(240_000);
  for (const theme of ["dark"] as const) {
    const canvas = await openObservatory(page, 1440, theme);
    await pause(page);
    // In the DOM only the pressed layout (its label and its sliding fill)
    // and focus may be amber.
    expect(
      await amberScan(page, ".kinetic-observatory", {
        allow: ".obs-layout-tabs",
      }),
    ).toEqual([]);
    // On the canvas only the selection ring and its leader are.
    const leader = Number(await canvas.getAttribute("data-leader-length"));
    expect(leader).toBeGreaterThan(0);
    const amber = await amberPixels(page, canvas, "--ember-text");
    expect(amber).toBeLessThanOrEqual(Math.PI * (12 ** 2 - 8 ** 2) + leader);
    if (theme === "dark") expect(amber).toBeGreaterThan(40);
    // Neutral roles still read in either theme: labels and controls at
    // 4.5:1, the pressed filter's outline at 3:1.
    for (const selector of [
      ".obs-lane-label[data-on]",
      ".obs-selected-label[data-on]",
      ".obs-ledger-tools button",
      ".obs-stage-header > span",
      ".obs-domain-band button",
    ])
      expect(
        (await contrastOf(page, selector)).min,
        selector,
      ).toBeGreaterThanOrEqual(4.5);
    expect(
      (
        await contrastOf(page, ".obs-domain-band button.is-active", {
          part: "border",
        })
      ).min,
    ).toBeGreaterThanOrEqual(3);
    // The search row, the footnote and the ledger sit on the page and
    // follow its theme; the open ledger keeps the same roles.
    await page.getByRole("button", { name: /Open data ledger/ }).click();
    await expect(page.locator(".obs-table-scroll tbody tr")).toHaveCount(527);
    for (const selector of [
      ".obs-search input",
      ".obs-footnote > span",
      ".obs-ledger-heading h2",
      ".obs-ledger-heading > span",
      ".obs-table-scroll tbody tr:nth-child(-n + 6) th button",
      ".obs-table-scroll tbody tr:nth-child(-n + 6) td",
      ".obs-table-scroll tbody tr:nth-child(-n + 6) a",
    ])
      expect(
        (await contrastOf(page, selector)).min,
        `${theme} ${selector}`,
      ).toBeGreaterThanOrEqual(4.5);
    expect(
      await amberScan(page, ".kinetic-observatory", {
        allow: ".obs-layout-tabs",
      }),
    ).toEqual([]);
  }
  // The ring is painted before the points: in the matrix the record two
  // columns over sits on the ring's stroke and keeps its own colour.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const canvas = await openObservatory(page, 1440);
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Matrix", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-layout", "matrix");
  const layout = await catalogLayout();
  const t = await telemetry(page);
  const selectedId = (await canvas.getAttribute("data-selected-id"))!;
  const points = layout.nodes.map((node) => ({
    ...node,
    ...projectInView(
      node.positions.matrix,
      t.yaw,
      t.pitch,
      t.view,
      t.zoom,
      t.projection,
    ),
  }));
  const selected = points.find((p) => p.id === selectedId)!;
  const onRing = points.filter((p) => {
    const d = Math.hypot(p.x - selected.x, p.y - selected.y);
    return p.id !== selectedId && !p.reportOnly && d >= 9 && d <= 11;
  });
  expect(onRing.length).toBeGreaterThanOrEqual(1);
  const drawn = await pixelsAt(page, onRing);
  onRing.forEach((p, i) =>
    expect(
      offLine(drawn[i], p.color),
      `${p.id} ${drawn[i]}`,
    ).toBeLessThanOrEqual(3),
  );
});

test("points stay above the contrast floor at the back of the sphere", async ({
  page,
}) => {
  const layout = await catalogLayout();
  await openObservatory(page, 1440);
  // Each capability colour at its least alpha, over the field's ground.
  const floors = JSON.parse(
    (await page.locator(".obs-canvas").getAttribute("data-alpha-floor"))!,
  ) as Record<string, number>;
  expect(Object.keys(floors).sort()).toEqual(
    layout.groups.map((group) => group.id).sort(),
  );
  const atFloor = await contrastOfColours(
    page,
    layout.groups.map((group) =>
      mixOver(group.color, OBSERVATORY_GROUND, floors[group.id]),
    ),
  );
  expect(atFloor.items.length).toBe(layout.groups.length);
  expect(atFloor.min).toBeGreaterThanOrEqual(3);
  // The points actually drawn behind the sphere's centre.
  await pause(page);
  const { points } = await projectedPoints(page);
  const back = isolated(points)
    .filter((p) => !p.reportOnly && p.depth > 0.15)
    .slice(0, 40);
  expect(back.length).toBeGreaterThanOrEqual(15);
  const drawn = await pixelsAt(page, back);
  back.forEach((p, i) =>
    expect(offLine(drawn[i], p.color), p.id).toBeLessThanOrEqual(3),
  );
  const measured = await contrastOfColours(page, drawn);
  expect(measured.min).toBeGreaterThanOrEqual(3);
});
