import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { classifyBenchmark } from "../../src/data/classify";
import { domains } from "../../src/data/ontology";
import type { RawBenchmark } from "../../src/lib/catalog";
import {
  amberPixels,
  amberScan,
  contrastOf,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// The benchmark galaxy after the upgrade: twelve capability systems (the
// unresolved records keep their planets but get no sun), names that sit
// beside what is drawn of their system (a few tight projected circles) or
// further out with a leader to its nearest planet, hide in place when they
// would cover a planet, and hold still while the galaxy turns; stage words
// in rails off the canvas, a systems index that lists every capability with
// its count, one finger for the page and two for the galaxy, amber only on
// the selected planet's ring, pressed controls and focus, and chrome in
// sentence case.

test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const catalog = JSON.parse(
  readFileSync(new URL("../../data/raw/atlas.json", import.meta.url), "utf8"),
) as { benchmarks: RawBenchmark[] };
const records = catalog.benchmarks.map((record) => ({
  ...record,
  classification: classifyBenchmark(record),
}));
const knownDomains = new Set<string>(domains.map((domain) => domain.id));
const capabilitySystems = domains
  .map((domain) => {
    const members = records.filter(
      (record) => record.classification.primaryDomain === domain.id,
    );
    return {
      id: domain.id,
      shortLabel: domain.shortLabel,
      primary: members.length,
      reportOnly: members.filter(
        (record) => record.verification_status === "report-only",
      ).length,
    };
  })
  .filter((system) => system.primary > 0);
const unresolvedCount = records.filter(
  (record) => !knownDomains.has(record.classification.primaryDomain),
).length;

async function openGalaxy(
  page: Page,
  options: {
    width?: number;
    height?: number;
    query?: string;
    theme?: "dark" | "light";
    reduced?: boolean;
  } = {},
) {
  const {
    width = 1440,
    height = 1000,
    query = "",
    theme = "dark",
    reduced = true,
  } = options;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript((value) => {
    try {
      localStorage.setItem("unibench-theme-v2", value);
    } catch {
      /* The theme falls back to dark. */
    }
  }, theme);
  await page.goto(`/?view=explore&map=galaxy${query}`);
  const scene = page.getByTestId("galaxy-scene");
  await expect(scene).toBeVisible({ timeout: 30_000 });
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-state", "ready", {
    timeout: 45_000,
  });
  await expect
    .poll(async () => Number(await scene.getAttribute("data-render-count")))
    .toBeGreaterThan(0);
  return { scene, errors };
}

/** Brings the whole field into view, below the sticky top bar. */
async function showField(page: Page) {
  await page.evaluate(() => {
    const viewport = document.querySelector(".galaxy-viewport")!;
    const bar = document.querySelector(".topbar")?.getBoundingClientRect();
    const top = viewport.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top - (bar ? bar.bottom : 0) - 8);
  });
}

type Disc = { id: string; x: number; y: number; r: number };
type Leader = { id: string; x1: number; y1: number; x2: number; y2: number };

/**
 * Every leader against every name: no leader crosses another leader, and
 * none passes through a name other than its own (whose edge it ends on).
 */
async function leaderAudit(page: Page) {
  return page.evaluate(() => {
    const scene = document.querySelector('[data-testid="galaxy-scene"]')!;
    const canvas = scene
      .querySelector(".galaxy-canvas canvas")!
      .getBoundingClientRect();
    const leaders = JSON.parse(
      scene.getAttribute("data-leaders") || "[]",
    ) as Leader[];
    const discs = JSON.parse(
      scene.getAttribute("data-system-discs") || "[]",
    ) as Disc[];
    const names = [
      ...scene.querySelectorAll<HTMLElement>(
        ".galaxy-system-label, .galaxy-selected-label",
      ),
    ]
      .filter((name) => getComputedStyle(name).visibility !== "hidden")
      .map((name) => {
        const box = name.getBoundingClientRect();
        return {
          id: name.dataset.system ?? "selected",
          l: box.left - canvas.left,
          t: box.top - canvas.top,
          r: box.right - canvas.left,
          b: box.bottom - canvas.top,
        };
      });
    // A segment against a rectangle shrunk by 1px (the leader ends on its
    // own name's edge), sampled every half pixel.
    const hits = (leader: Leader, rect: (typeof names)[number]) => {
      const steps = Math.ceil(
        Math.hypot(leader.x2 - leader.x1, leader.y2 - leader.y1) * 2,
      );
      for (let step = 0; step <= steps; step++) {
        const x = leader.x1 + ((leader.x2 - leader.x1) * step) / steps;
        const y = leader.y1 + ((leader.y2 - leader.y1) * step) / steps;
        if (
          x > rect.l + 1 &&
          x < rect.r - 1 &&
          y > rect.t + 1 &&
          y < rect.b - 1
        )
          return true;
      }
      return false;
    };
    const side = (a: number[], b: number[], c: number[]) =>
      Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const problems: string[] = [];
    leaders.forEach((leader, index) => {
      if (!names.some((name) => name.id === leader.id))
        problems.push(`${leader.id}: a leader to a name that is not shown`);
      if (leader.id !== "selected") {
        // It starts at a planet of its own system (3px short of it, so
        // within a few pixels of that system's circles)...
        if (
          !discs.some(
            (disc) =>
              disc.id === leader.id &&
              Math.hypot(leader.x1 - disc.x, leader.y1 - disc.y) <= disc.r + 4,
          )
        )
          problems.push(
            `${leader.id}: the leader does not start in its system`,
          );
        // ...and never runs through another system, which would make the
        // name seem to belong there.
        const dx = leader.x2 - leader.x1;
        const dy = leader.y2 - leader.y1;
        const length = dx * dx + dy * dy || 1;
        for (const disc of discs) {
          if (disc.id === leader.id) continue;
          const t = Math.max(
            0,
            Math.min(
              1,
              ((disc.x - leader.x1) * dx + (disc.y - leader.y1) * dy) / length,
            ),
          );
          if (
            Math.hypot(
              leader.x1 + t * dx - disc.x,
              leader.y1 + t * dy - disc.y,
            ) <
            disc.r - 0.5
          )
            problems.push(`${leader.id} runs through ${disc.id}`);
        }
      }
      for (const name of names)
        if (name.id !== leader.id && hits(leader, name))
          problems.push(`${leader.id} passes through the name of ${name.id}`);
      for (const other of leaders.slice(index + 1)) {
        const a = [leader.x1, leader.y1];
        const b = [leader.x2, leader.y2];
        const c = [other.x1, other.y1];
        const d = [other.x2, other.y2];
        if (
          side(a, b, c) * side(a, b, d) < 0 &&
          side(c, d, a) * side(c, d, b) < 0
        )
          problems.push(`${leader.id} crosses ${other.id}`);
      }
    });
    return { count: leaders.length, problems };
  });
}

/**
 * Each leader's contrast on the field, read from the drawn pixels: along the
 * middle of the line, the brightest pixel across it against the ground 6px
 * to either side. The median per leader, so a sample where the line passes
 * beneath a planet or an orbit ring does not decide it.
 */
async function leaderContrast(page: Page) {
  const canvas = page.locator(".galaxy-canvas canvas");
  const png = await canvas.screenshot();
  return page.evaluate(async (b64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${b64}`;
    await image.decode();
    const sample = document.createElement("canvas");
    sample.width = image.width;
    sample.height = image.height;
    const context = sample.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, sample.width, sample.height).data;
    const scene = document.querySelector('[data-testid="galaxy-scene"]')!;
    const box = scene
      .querySelector(".galaxy-canvas canvas")!
      .getBoundingClientRect();
    const scale = sample.width / box.width;
    const channel = (value: number) => {
      const v = value / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (x: number, y: number) => {
      const i =
        (Math.round(y * scale) * sample.width + Math.round(x * scale)) * 4;
      return (
        0.2126 * channel(data[i]) +
        0.7152 * channel(data[i + 1]) +
        0.0722 * channel(data[i + 2])
      );
    };
    const leaders = JSON.parse(scene.getAttribute("data-leaders") || "[]") as {
      id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }[];
    return leaders.map((leader) => {
      const dx = leader.x2 - leader.x1;
      const dy = leader.y2 - leader.y1;
      const length = Math.hypot(dx, dy);
      const nx = -dy / length;
      const ny = dx / length;
      const ratios: number[] = [];
      for (let t = 0.3; t <= 0.701; t += 0.05) {
        const x = leader.x1 + dx * t;
        const y = leader.y1 + dy * t;
        let line = 0;
        for (let offset = -1.5; offset <= 1.5; offset += 0.5)
          line = Math.max(line, luminance(x + nx * offset, y + ny * offset));
        const ground = Math.min(
          luminance(x + nx * 6, y + ny * 6),
          luminance(x - nx * 6, y - ny * 6),
        );
        ratios.push((line + 0.05) / (ground + 0.05));
      }
      ratios.sort((a, b) => a - b);
      return { id: leader.id, median: ratios[Math.floor(ratios.length / 2)] };
    });
  }, png.toString("base64"));
}

/**
 * The stage's own words (the field tag, the camera readout, the hint and the
 * hovered planet) against the canvas: the words sit in rails off the canvas,
 * so not one pixel of a planet can be drawn beneath them.
 */
async function stageWordsAudit(page: Page) {
  return page.evaluate(() => {
    const scene = document.querySelector('[data-testid="galaxy-scene"]')!;
    const canvas = scene
      .querySelector(".galaxy-canvas canvas")!
      .getBoundingClientRect();
    const words: string[] = [];
    const over: string[] = [];
    for (const element of scene.querySelectorAll<HTMLElement>(
      ".galaxy-field-tag, .galaxy-camera-place, .galaxy-hint, .galaxy-hover, .galaxy-selected-echo",
    )) {
      const range = document.createRange();
      range.selectNodeContents(element);
      for (const box of range.getClientRects()) {
        if (!box.width || !box.height) continue;
        words.push(element.className);
        // Grown by a 3px halo, as the text checks read every text box.
        if (
          box.right + 3 > canvas.left &&
          box.left - 3 < canvas.right &&
          box.bottom + 3 > canvas.top &&
          box.top - 3 < canvas.bottom
        )
          over.push(`${element.className}: "${element.innerText}"`);
      }
    }
    return { words: words.length, over };
  });
}

/** Every system label against every projected system circle, in canvas pixels. */
async function labelAudit(page: Page) {
  return page.evaluate(() => {
    const scene = document.querySelector('[data-testid="galaxy-scene"]')!;
    const canvas = scene
      .querySelector(".galaxy-canvas canvas")!
      .getBoundingClientRect();
    const discs = JSON.parse(
      scene.getAttribute("data-system-discs") || "[]",
    ) as Disc[];
    const labels = [
      ...scene.querySelectorAll<HTMLButtonElement>(".galaxy-system-label"),
    ];
    const shown = labels.filter(
      (label) => getComputedStyle(label).visibility !== "hidden",
    );
    const hidden = labels.filter(
      (label) => getComputedStyle(label).visibility === "hidden",
    );
    const hits: string[] = [];
    const outside: string[] = [];
    for (const label of shown) {
      const box = label.getBoundingClientRect();
      const rect = {
        left: box.left - canvas.left,
        top: box.top - canvas.top,
        right: box.right - canvas.left,
        bottom: box.bottom - canvas.top,
      };
      if (
        rect.left < -0.5 ||
        rect.top < -0.5 ||
        rect.right > canvas.width + 0.5 ||
        rect.bottom > canvas.height + 0.5
      )
        outside.push(label.textContent ?? "");
      for (const disc of discs) {
        const x = Math.max(rect.left, Math.min(disc.x, rect.right));
        const y = Math.max(rect.top, Math.min(disc.y, rect.bottom));
        if (Math.hypot(disc.x - x, disc.y - y) < disc.r - 0.5)
          hits.push(`${label.textContent} covers ${disc.id}`);
      }
    }
    return {
      discs: discs.length,
      total: labels.length,
      shown: shown.map((label) => label.textContent ?? ""),
      hidden: hidden.length,
      hiddenFocusable: hidden.filter((label) => label.tabIndex !== -1).length,
      displayNone: labels.filter(
        (label) => getComputedStyle(label).display === "none",
      ).length,
      detached: labels.filter((label) => !label.isConnected).length,
      hits,
      outside,
    };
  });
}

/** Asks the scene for its drawn planet circles (a test hook) and waits for them. */
async function probePlanets(page: Page) {
  const scene = page.getByTestId("galaxy-scene");
  await scene.evaluate((element) => {
    element.removeAttribute("data-planet-points");
    element.setAttribute("data-probe-points", "");
  });
  await expect(scene).toHaveAttribute("data-planet-points", /\[/);
}

/**
 * Every name on the field (each system's and the selected record's)
 * against every drawn planet: each text line box grown by the 3px halo,
 * and the name's whole box, must leave every planet uncovered.
 */
async function planetAudit(page: Page) {
  await probePlanets(page);
  return page.evaluate(() => {
    const scene = document.querySelector('[data-testid="galaxy-scene"]')!;
    const canvas = scene
      .querySelector(".galaxy-canvas canvas")!
      .getBoundingClientRect();
    const points = JSON.parse(
      scene.getAttribute("data-planet-points") || "[]",
    ) as [number, number, number][];
    const covered: string[] = [];
    for (const name of scene.querySelectorAll<HTMLElement>(
      ".galaxy-system-label, .galaxy-selected-label",
    )) {
      if (getComputedStyle(name).visibility === "hidden") continue;
      const range = document.createRange();
      range.selectNodeContents(name);
      const boxes = [...range.getClientRects()].map((box) => ({
        l: box.left - 3,
        t: box.top - 3,
        r: box.right + 3,
        b: box.bottom + 3,
      }));
      const whole = name.getBoundingClientRect();
      boxes.push({
        l: whole.left,
        t: whole.top,
        r: whole.right,
        b: whole.bottom,
      });
      const count = points.filter(([px, py, radius]) =>
        boxes.some((box) => {
          const x = canvas.left + px;
          const y = canvas.top + py;
          return (
            radius -
              Math.hypot(
                x - Math.max(box.l, Math.min(x, box.r)),
                y - Math.max(box.t, Math.min(y, box.b)),
              ) >
            0.5
          );
        }),
      ).length;
      if (count)
        covered.push(
          `${name.dataset.system ?? "selected"} covers ${count} planets`,
        );
    }
    return { points: points.length, covered };
  });
}

/** The selected name against every drawn planet circle (asked for through the test hook). */
async function selectedNameAudit(page: Page) {
  await probePlanets(page);
  return page.evaluate(() => {
    const scene = document.querySelector('[data-testid="galaxy-scene"]')!;
    const canvas = scene
      .querySelector(".galaxy-canvas canvas")!
      .getBoundingClientRect();
    const points = JSON.parse(
      scene.getAttribute("data-planet-points") || "[]",
    ) as [number, number, number][];
    const name = scene.querySelector<HTMLElement>(".galaxy-selected-label")!;
    if (getComputedStyle(name).visibility === "hidden")
      return { shown: false, points: points.length, covered: 0 };
    const box = name.getBoundingClientRect();
    const rect = {
      left: box.left - canvas.left,
      top: box.top - canvas.top,
      right: box.right - canvas.left,
      bottom: box.bottom - canvas.top,
    };
    const covered = points.filter(([px, py, r]) => {
      const x = Math.max(rect.left, Math.min(px, rect.right));
      const y = Math.max(rect.top, Math.min(py, rect.bottom));
      return Math.hypot(px - x, py - y) < r - 0.5;
    }).length;
    return { shown: true, points: points.length, covered };
  });
}

test("every galaxy control stays inside the panel on phones", async ({
  page,
}) => {
  const { errors } = await openGalaxy(page, { width: 320 });
  for (const width of [320, 360, 376, 390, 414, 430, 700]) {
    await page.setViewportSize({ width, height: 900 });
    await page
      .locator(".galaxy-control-bar")
      .evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
    const escaped = await page.evaluate(() => {
      const panel = document
        .querySelector(".benchmark-galaxy")!
        .getBoundingClientRect();
      return [
        ...document.querySelectorAll<HTMLElement>(
          ".galaxy-control-bar button, .galaxy-control-bar a",
        ),
      ]
        .filter((control) => control.getClientRects().length > 0)
        .flatMap((control) => {
          const box = control.getBoundingClientRect();
          return box.left < panel.left - 0.5 ||
            box.right > panel.right + 0.5 ||
            box.top < panel.top - 0.5 ||
            box.bottom > panel.bottom + 0.5
            ? [
                `${control.getAttribute("aria-label") ?? control.textContent}: ${Math.round(box.left)}–${Math.round(box.right)} outside ${Math.round(panel.left)}–${Math.round(panel.right)}`,
              ]
            : [];
        });
    });
    expect(escaped, `controls outside the galaxy at ${width}px`).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      `no page-level horizontal scroll at ${width}px`,
    ).toBe(true);
    expect(await targets(page, ".galaxy-control-bar")).toEqual([]);
    // Focus planet and Overview share a row; the bar never takes four.
    const bar = await page.evaluate(() => {
      const buttons = [
        ...document.querySelectorAll<HTMLElement>(".galaxy-control-bar button"),
      ];
      const top = (element: HTMLElement) =>
        Math.round(element.getBoundingClientRect().top);
      return {
        rows: new Set(buttons.map(top)).size,
        together: top(buttons[0]) === top(buttons[1]),
      };
    });
    expect(bar.together, `camera actions share a row at ${width}px`).toBe(true);
    expect(bar.rows, `control rows at ${width}px`).toBeLessThanOrEqual(3);
    // An index row never starts a line with a separator: its counts share
    // one line, or stack with the separator out of sight.
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll(".galaxy-system-count")].flatMap(
        (count) => {
          const phrases = [...count.children] as HTMLElement[];
          const lines = new Set(
            phrases.map((phrase) =>
              Math.round(phrase.getBoundingClientRect().top),
            ),
          ).size;
          const separator =
            count.querySelector<HTMLElement>(".galaxy-count-sep");
          const visibleSeparator =
            !!separator && separator.getBoundingClientRect().width > 2;
          return lines > 1 && visibleSeparator
            ? [count.closest("button")!.textContent ?? ""]
            : [];
        },
      ),
    );
    expect(rows, `index rows at ${width}px`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("unresolved records are not drawn as a capability system", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page);
  expect(capabilitySystems).toHaveLength(12);
  expect(unresolvedCount).toBe(5);
  await expect(scene).toHaveAttribute("data-count", "527");
  await expect(scene).toHaveAttribute("data-planets-in-view", "527");
  // Twelve suns: one per capability with records, none for Unresolved.
  await expect(scene).toHaveAttribute("data-suns", "12");
  const masthead = scene.locator(".galaxy-masthead");
  await expect(masthead).toContainText("12 capability systems");
  await expect(masthead).toContainText("5 unresolved records");
  await expect(scene).not.toContainText(/ontology core/i);
  // The unresolved planets keep a plain label that counts records, never
  // "primary" records of a capability.
  const label = scene.locator('.galaxy-system-label[data-system="unresolved"]');
  await expect(label).toHaveClass(/is-unresolved/);
  await expect(label).toHaveText("Unresolved · 5 records");

  // Filtered to them: five planets, and not a single sun.
  await scene
    .locator(".galaxy-systems-index")
    .getByRole("button", {
      name: "Unresolved · 5 records · no capability",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/domain=unresolved/);
  await expect(scene).toHaveAttribute("data-count", "5");
  await expect(scene).toHaveAttribute("data-suns", "0");
  await expect(masthead).toContainText("5 unresolved records");
  // Said once, and never as "0 capability systems".
  await expect(masthead.locator(".galaxy-totals")).toHaveText(
    "No capability system · drawn apart, with no sun",
  );
  await expect(page.getByLabel("Choose a star system")).toHaveValue(
    "unresolved",
  );
  expect(errors).toEqual([]);
});

test("the system selector offers capability systems, and the unresolved records apart", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page);
  const select = scene.getByLabel("Choose a star system");
  // The visible label is the name's first words; the name keeps "star
  // system", the drawing's word, which the method note defines.
  await expect(select).toHaveAccessibleName(
    "Choose a star system (capability system)",
  );
  await expect(
    scene.locator(
      ".galaxy-navigation label:has(select[aria-label^='Choose a star system']) > span",
    ),
  ).toHaveText("Capability system");
  await expect(scene.locator(".galaxy-method-note").first()).toContainText(
    "Each capability system is drawn as a star system",
  );
  const options = await select.locator("option").evaluateAll((list) =>
    list.map((option) => ({
      group:
        option.parentElement instanceof HTMLOptGroupElement
          ? option.parentElement.label
          : "",
      text: option.textContent ?? "",
    })),
  );
  expect(options[0]).toEqual({ group: "", text: "All capability systems" });
  expect(
    options
      .filter((option) => option.group === "Capability systems")
      .map((option) => option.text),
  ).toEqual(
    capabilitySystems.map(
      (system) => `${system.shortLabel} · ${system.primary} primary`,
    ),
  );
  expect(
    options.filter((option) => option.group === "No resolved capability"),
  ).toEqual([
    {
      group: "No resolved capability",
      text: "Unresolved · 5 records · no capability",
    },
  ]);
  // Unresolved records are never "primary", and no system without records
  // is offered as one with none.
  expect(options.filter((option) => / 0 primary/.test(option.text))).toEqual(
    [],
  );
  expect(options).toHaveLength(capabilitySystems.length + 2);

  // A capability with assigned records but no primary ones (Efficiency) is
  // not offered; reached from another view, it appears while it is the
  // filter, worded as what the filter shows.
  await expect(select.locator('option[value="efficiency"]')).toHaveCount(0);
  const efficiency = records.filter((record) =>
    record.classification.domains.includes("efficiency"),
  ).length;
  expect(efficiency).toBeGreaterThan(0);
  await page.goto("/?view=explore&map=galaxy&domain=efficiency");
  await expect(scene).toHaveAttribute("data-count", String(efficiency));
  await expect(select).toHaveValue("efficiency");
  await expect(select.locator('option[value="efficiency"]')).toHaveText(
    `Efficiency · ${efficiency} assigned, none primary`,
  );
  // The masthead reads the filter's systems as where its records sit.
  await expect(scene.locator(".galaxy-totals")).toHaveText(
    /^in \d+ capability systems?$/,
  );

  // Under a filter the counts are the records in view, and say so:
  // choosing a system shows all of its own records, which can be more.
  const coding = records.filter((record) =>
    record.classification.domains.includes("coding"),
  );
  await page.goto("/?view=explore&map=galaxy&domain=coding");
  await expect(scene).toHaveAttribute("data-count", String(coding.length));
  const agentsInView = coding.filter(
    (record) => record.classification.primaryDomain === "agents",
  ).length;
  expect(agentsInView).toBeLessThan(
    capabilitySystems.find((system) => system.id === "agents")!.primary,
  );
  await expect(select.locator('option[value="agents"]')).toHaveText(
    `Agents · ${agentsInView} primary in view`,
  );
  await expect(
    select.locator("option").filter({ hasText: /in view/ }),
  ).toHaveCount(capabilitySystems.length + 1);
  // The names on the field say so too: short on the field, in full in the
  // name a screen reader hears.
  const agentsName = scene.locator(
    '.galaxy-system-label[data-system="agents"]',
  );
  await expect(agentsName).toHaveText(`Agents · ${agentsInView} in view`);
  await expect(agentsName).toHaveAttribute(
    "aria-label",
    `Agents · ${agentsInView} primary in view. Show every record assigned to Agentic execution`,
  );
  expect(errors).toEqual([]);
});

for (const width of [390, 1024, 1440]) {
  test(`system labels never cover planets and collided labels keep their place in the DOM at ${width}px`, async ({
    page,
  }) => {
    const { scene, errors } = await openGalaxy(page, { width });
    await showField(page);
    const check = async (moment: string) => {
      await expect
        .poll(async () => (await labelAudit(page)).discs)
        .toBeGreaterThan(0);
      const audit = await labelAudit(page);
      // One label per system in the layout, all still in the document.
      expect(audit.total, moment).toBe(domains.length + 1);
      expect(audit.detached, moment).toBe(0);
      expect(audit.displayNone, moment).toBe(0);
      expect(audit.hiddenFocusable, moment).toBe(0);
      expect(audit.hits, `${moment}: labels over system circles`).toEqual([]);
      expect(audit.outside, `${moment}: labels outside the field`).toEqual([]);
      for (const text of audit.shown)
        expect(text, moment).toMatch(
          /^(\S.* · \d+ primary|Unresolved · \d+ records?)$/,
        );
      // No text over other text: names, the selected name and the rails.
      expect(
        await overlaps(page, ".galaxy-viewport", {
          texts:
            ".galaxy-system-label, .galaxy-selected-label, .galaxy-field-tag, .galaxy-camera-place, .galaxy-hint, .galaxy-hover",
          halo: 3,
        }),
        moment,
      ).toEqual([]);
      // Leaders tie names set apart to their systems, crossing nothing.
      expect((await leaderAudit(page)).problems, moment).toEqual([]);
      // Measured against the drawn planets themselves, not only the
      // circles the scene keeps clear: no name covers a planet.
      const drawn = await planetAudit(page);
      expect(drawn.points, moment).toBeGreaterThan(0);
      expect(drawn.covered, `${moment}: names over planets`).toEqual([]);
      const name = await selectedNameAudit(page);
      expect(name.covered, `${moment}: selected name over planets`).toBe(0);
      return { audit, name };
    };
    const overview = await check("overview");
    // In the overview every system with records is named on the field (the
    // central ones further out, with a leader); a phone field names most.
    if (width === 390)
      expect(overview.audit.shown.length).toBeGreaterThanOrEqual(9);
    else expect(overview.audit.shown.length).toBe(capabilitySystems.length + 1);
    expect(overview.audit.shown).toEqual(
      expect.arrayContaining(
        width === 390
          ? ["Coding · 91 primary"]
          : ["Coding · 91 primary", "Agents · 71 primary"],
      ),
    );

    // Close in, each system's names sit beside what is drawn of it: a
    // system seen at a slant is held by a few tight circles, so its name
    // hugs its planets and still covers none.
    const zoomIn = page.getByRole("button", {
      name: "Zoom into galaxy",
      exact: true,
    });
    for (let step = 1; step <= 4; step++) {
      await zoomIn.click();
      if (step % 2 === 0) {
        const zoomed = await check(`zoomed in ${step} steps`);
        expect(zoomed.audit.shown.length).toBeGreaterThanOrEqual(
          width === 390 ? 3 : 6,
        );
      }
    }
    await page
      .getByRole("button", { name: "Reset galaxy view", exact: true })
      .click();
    await expect(scene).toHaveAttribute("data-camera", "overview");

    // After a selection the camera flies (here: cuts) to the planet, whose
    // name has room beside it.
    await page.getByLabel("Choose a benchmark planet").selectOption("B0007");
    await expect(scene).toHaveAttribute("data-camera", "focus");
    await expect(scene).toHaveAttribute("data-selected", "B0007");
    const focused = await check("focused on B0007");
    // The selected name is on the field or, when its neighbours leave it no
    // room there, in the lower rail beside the ring's echo.
    const echo = scene.locator(".galaxy-selected-echo");
    if (focused.name.shown) await expect(echo).toBeEmpty();
    else
      await expect(echo).toHaveText(/^SWE-bench Pro — Public/, {
        useInnerText: true,
      });
    // Inside a system, its name has no room on the field: the rail says it.
    await expect(scene).toHaveAttribute("data-camera-place", "coding");
    await expect(scene.locator(".galaxy-camera-place")).toHaveText(
      width === 390 ? "Inside Coding" : "Inside the Coding system",
      { useInnerText: true },
    );
    await page
      .getByRole("button", { name: "Reset galaxy view", exact: true })
      .click();
    await expect(scene).toHaveAttribute("data-camera", "overview");
    await check("overview with B0007 selected");
    expect(errors).toEqual([]);
  });
}

test("names hold still while the galaxy turns on a phone", async ({ page }) => {
  const { scene, errors } = await openGalaxy(page, {
    width: 390,
    reduced: false,
  });
  await showField(page);
  await probePlanets(page);
  await page
    .getByRole("button", { name: "Start auto-orbit", exact: true })
    .click();
  await expect(scene).toHaveAttribute("data-auto-orbit", "true");
  // Every frame drawn while the galaxy turns through 3 degrees (the same
  // turn however fast the machine draws; a busy one may stop short): which names are shown, where,
  // and whether any covers a drawn planet. A name may lose its room (or
  // find some) once as the galaxy turns; one that flickers on and off, or
  // jumps back and forth between places, fails.
  const record = await page.evaluate(
    () =>
      new Promise<{
        frames: number;
        turned: number;
        toggles: Record<string, number>;
        hops: Record<string, number>;
        covered: string[];
      }>((resolve) => {
        const scene = document.querySelector('[data-testid="galaxy-scene"]')!;
        const canvas = scene.querySelector(".galaxy-canvas canvas")!;
        const labels = [
          ...scene.querySelectorAll<HTMLElement>(".galaxy-system-label"),
        ];
        const toggles: Record<string, number> = {};
        const hops: Record<string, number> = {};
        const covered: string[] = [];
        let previous = new Map<
          string,
          { shown: boolean; x: number; y: number }
        >();
        let last = "";
        let frames = 0;
        const start = performance.now();
        // How far round the camera has turned, from its drawn position.
        const azimuth = () => {
          const [x, , z] = (scene.getAttribute("data-camera-position") ?? "")
            .split(",")
            .map(Number);
          return (Math.atan2(x, z) * 180) / Math.PI;
        };
        let heading = azimuth();
        let turned = 0;
        const step = () => {
          const count = scene.getAttribute("data-render-count") ?? "";
          if (count !== last) {
            last = count;
            frames++;
            const now = azimuth();
            turned += Math.abs(((now - heading + 540) % 360) - 180);
            heading = now;
            const box = canvas.getBoundingClientRect();
            const points = JSON.parse(
              scene.getAttribute("data-planet-points") || "[]",
            ) as [number, number, number][];
            const placed = new Map<
              string,
              { shown: boolean; x: number; y: number }
            >();
            for (const label of labels) {
              const id = label.dataset.system!;
              const shown = label.dataset.hidden === undefined;
              const [x, y] = (label.style.translate || "0px 0px")
                .split(" ")
                .map(parseFloat);
              placed.set(id, { shown, x, y });
              const before = previous.get(id);
              if (before && before.shown !== shown)
                toggles[id] = (toggles[id] ?? 0) + 1;
              if (
                before?.shown &&
                shown &&
                Math.hypot(before.x - x, before.y - y) > 24
              )
                hops[id] = (hops[id] ?? 0) + 1;
              if (!shown) continue;
              const rect = label.getBoundingClientRect();
              if (
                points.some(([px, py, radius]) => {
                  const cx = box.left + px;
                  const cy = box.top + py;
                  return (
                    radius -
                      Math.hypot(
                        cx - Math.max(rect.left, Math.min(cx, rect.right)),
                        cy - Math.max(rect.top, Math.min(cy, rect.bottom)),
                      ) >
                    0.5
                  );
                })
              )
                covered.push(`${id} at frame ${frames}`);
            }
            previous = placed;
          }
          // A busy machine draws few frames: it may take a while to turn.
          if (turned >= 3 || performance.now() - start > 30_000)
            resolve({ frames, turned, toggles, hops, covered });
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
  expect(record.frames).toBeGreaterThanOrEqual(4);
  expect(record.turned).toBeGreaterThan(0.5);
  for (const [id, times] of Object.entries(record.toggles))
    expect(times, `${id} shown and hidden by turns`).toBeLessThanOrEqual(1);
  for (const [id, times] of Object.entries(record.hops))
    expect(times, `${id} jumping between places`).toBeLessThanOrEqual(1);
  expect(record.covered).toEqual([]);
  await page
    .getByRole("button", { name: "Pause auto-orbit", exact: true })
    .click();
  expect(errors).toEqual([]);
});

test("each camera change draws one frame, and its names are placed in that frame", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page, { width: 1024 });
  await showField(page);
  const count = async () =>
    Number(await scene.getAttribute("data-render-count"));
  // The scene draws nothing once nothing moves: wait until it is still.
  const still = async () => {
    let last = -1;
    for (let attempt = 0; attempt < 60; attempt++) {
      const now = await count();
      if (now === last) return now;
      last = now;
      await page.waitForTimeout(300);
    }
    return last;
  };
  const names = () =>
    scene
      .locator(".galaxy-system-label")
      .evaluateAll((list) =>
        (list as HTMLElement[])
          .map(
            (label) =>
              `${label.dataset.system}:${label.dataset.hidden === undefined ? label.style.translate : "hidden"}`,
          )
          .join("|"),
      );
  const box = (await scene.locator("canvas").boundingBox())!;

  // A drag (no glide under reduced motion): at most one frame for each move
  // of the pointer, and none once it ends. The names its last frame placed
  // are the names that stay.
  const drag = async () => {
    await page.mouse.move(box.x + 40, box.y + box.height * 0.6);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + box.height * 0.6 - 30, {
      steps: 8,
    });
  };
  const beforeDrag = await still();
  await drag();
  const atRelease = await still();
  const placedByDrag = await names();
  await page.mouse.up();
  await page.waitForTimeout(900);
  expect(atRelease - beforeDrag).toBeGreaterThan(0);
  expect(atRelease - beforeDrag).toBeLessThanOrEqual(8);
  expect(await count(), "no frame after a drag ends").toBe(atRelease);
  expect(await names()).toBe(placedByDrag);

  // A zoom and a reset are cuts: one frame each, and the names that frame
  // places are the names that stay (no second frame arranges them).
  for (const name of ["Zoom into galaxy", "Reset galaxy view"]) {
    const before = await count();
    await page.getByRole("button", { name, exact: true }).click();
    await expect.poll(count).toBeGreaterThan(before);
    const placed = await names();
    await page.waitForTimeout(900);
    expect(await count(), name).toBe(before + 1);
    expect(await names(), name).toBe(placed);
  }

  expect(errors).toEqual([]);
});

test("a drag held until the galaxy is still draws nothing more when it ends", async ({
  page,
}) => {
  // With motion on, a drag held still lets its glide end before the
  // pointer lifts: lifting it then draws no frame, and moves no name.
  const { scene, errors } = await openGalaxy(page, {
    width: 1024,
    reduced: false,
  });
  await showField(page);
  const count = async () =>
    Number(await scene.getAttribute("data-render-count"));
  const still = async () => {
    let last = -1;
    for (let attempt = 0; attempt < 80; attempt++) {
      const now = await count();
      if (now === last) return now;
      last = now;
      await page.waitForTimeout(300);
    }
    return last;
  };
  const names = () =>
    scene
      .locator(".galaxy-system-label")
      .evaluateAll((list) =>
        (list as HTMLElement[])
          .map(
            (label) =>
              `${label.dataset.system}:${label.dataset.hidden === undefined ? label.style.translate : "hidden"}`,
          )
          .join("|"),
      );
  const box = (await scene.locator("canvas").boundingBox())!;
  await still();
  await page.mouse.move(box.x + 40, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + box.height * 0.6 - 20, {
    steps: 4,
  });
  const held = await still();
  const placedWhileHeld = await names();
  await page.mouse.up();
  await page.waitForTimeout(900);
  expect(await count(), "no frame after a held drag ends").toBe(held);
  expect(await names()).toBe(placedWhileHeld);
  expect(errors).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`the stage's words sit off the canvas, so no planet passes beneath them at ${width}px`, async ({
    page,
  }) => {
    const { scene, errors } = await openGalaxy(page, { width });
    await showField(page);
    // The canvas fills the stage between the two rails of words.
    const layout = await page.evaluate(() => {
      const rect = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect();
      const stage = rect(".galaxy-stage");
      const canvas = rect(".galaxy-canvas canvas");
      const top = rect('.galaxy-stage-rail[data-rail="top"]');
      const bottom = rect('.galaxy-stage-rail[data-rail="bottom"]');
      return {
        fills:
          Math.abs(stage.top - canvas.top) < 1 &&
          Math.abs(stage.bottom - canvas.bottom) < 1,
        between:
          top.bottom <= canvas.top + 0.5 && bottom.top >= canvas.bottom - 0.5,
      };
    });
    expect(layout).toEqual({ fills: true, between: true });
    const check = async (moment: string) => {
      const audit = await stageWordsAudit(page);
      expect(audit.words, moment).toBeGreaterThan(0);
      expect(audit.over, `${moment}: words over the canvas`).toEqual([]);
    };
    await check("overview");
    // Close in, planets fill the field edge to edge: still none under a word.
    await page.getByLabel("Choose a benchmark planet").selectOption("B0007");
    await expect(scene).toHaveAttribute("data-camera", "focus");
    await expect(scene.locator(".galaxy-camera-place")).not.toBeEmpty();
    await check("focused on B0007");
    const zoomIn = page.getByRole("button", {
      name: "Zoom into galaxy",
      exact: true,
    });
    for (let step = 0; step < 3; step++) await zoomIn.click();
    await check("zoomed in");
    // The hovered planet takes the hint's place in the bottom rail, and the
    // rail keeps its height, so the canvas never moves under the pointer.
    const canvasBefore = await scene.locator("canvas").boundingBox();
    await page
      .getByRole("button", { name: "Reset galaxy view", exact: true })
      .click();
    await expect(scene).toHaveAttribute("data-camera", "overview");
    const box = (await scene.locator("canvas").boundingBox())!;
    await page.mouse.move(
      box.x + Number(await scene.getAttribute("data-selected-x")),
      box.y + Number(await scene.getAttribute("data-selected-y")),
    );
    await expect(scene.locator(".galaxy-hover")).toBeVisible();
    await check("hovering B0007");
    expect(await scene.locator("canvas").boundingBox()).toEqual(canvasBefore);
    expect(errors).toEqual([]);
  });
}

test("the systems index lists every capability with its primary count", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page);
  const index = scene.locator("ol.galaxy-systems-index");
  await expect(index).toHaveAttribute("role", "list");
  await expect(
    scene.getByRole("heading", { name: "Capability systems", exact: true }),
  ).toBeVisible();
  const buttons = index.locator("li > button");
  await expect(buttons).toHaveCount(13);
  const names = capabilitySystems.map(
    (system) =>
      `${system.shortLabel} · ${system.primary} primary${system.reportOnly ? ` · ${system.reportOnly} report only` : ""}`,
  );
  for (const [i, name] of names.entries())
    await expect(buttons.nth(i)).toHaveAccessibleName(name);
  // Unresolved comes last, after a rule of its own.
  await expect(buttons.last()).toHaveAccessibleName(
    "Unresolved · 5 records · no capability",
  );
  const rule = await index
    .locator("li")
    .last()
    .evaluate((item) => ({
      last: item === item.parentElement!.lastElementChild,
      border: parseFloat(getComputedStyle(item).borderTopWidth),
      style: getComputedStyle(item).borderTopStyle,
    }));
  expect(rule).toEqual({ last: true, border: 1, style: "solid" });
  expect(await targets(page, ".galaxy-systems-index")).toEqual([]);
  // The index follows the field in the document.
  expect(
    await page.evaluate(
      () =>
        document
          .querySelector(".galaxy-viewport")!
          .compareDocumentPosition(
            document.querySelector(".galaxy-systems-index")!,
          ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ),
  ).toBeTruthy();
  // The keyboard path runs from the camera controls through every system,
  // each stop with a visible ring below the sticky top bar.
  await page
    .getByRole("button", { name: "Reset galaxy view", exact: true })
    .focus();
  const stops = await focusAudit(page, { tabs: 16 });
  for (const stop of stops) {
    expect(stop, "focus stayed in the galaxy").not.toBeNull();
    expect(stop!.ring, stop!.name).toBe(true);
    expect(stop!.opacity, stop!.name).toBe(1);
    expect(stop!.belowTopBar, stop!.name).toBe(true);
  }
  expect(
    stops.some((stop) =>
      /^Unresolved · 5 records · no capability/.test(stop!.name),
    ),
  ).toBe(true);

  // A system filters the view to every record assigned to it.
  const coding = capabilitySystems.find((system) => system.id === "coding")!;
  const assigned = records.filter(
    (record) =>
      record.classification.domains.includes("coding") ||
      record.classification.primaryDomain === "coding",
  ).length;
  await buttons.first().click();
  await expect(page).toHaveURL(/domain=coding/);
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
  await expect(scene).toHaveAttribute("data-count", String(assigned));
  await expect(scene.locator(".galaxy-masthead")).toContainText(
    `${assigned} planets assigned to Coding (${coding.primary} primary)`,
  );
  await expect(
    scene.locator('.galaxy-system-label[data-system="coding"]'),
  ).toHaveAttribute("aria-pressed", "true");
  // Pressing it again shows every system.
  await buttons.first().click();
  await expect(page).not.toHaveURL(/domain=coding/);
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
  await expect(scene).toHaveAttribute("data-count", "527");
  expect(errors).toEqual([]);
});

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("one finger scrolls the page over the galaxy", async ({ page }) => {
    const { scene, errors } = await openGalaxy(page, {
      width: 390,
      height: 800,
    });
    const canvas = scene.locator("canvas");
    expect(
      await canvas.evaluate((element) => getComputedStyle(element).touchAction),
    ).toBe("pan-y");
    // A coarse pointer is told how to turn the galaxy.
    await expect(scene.locator(".galaxy-hint")).toHaveText(
      "Use two fingers to turn the galaxy",
      { useInnerText: true },
    );
    await canvas.scrollIntoViewIfNeeded();
    const client = await page.context().newCDPSession(page);
    const box = (await canvas.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + Math.min(box.height / 2, 180);
    const camera = await scene.getAttribute("data-camera-position");

    // One finger, dragged up the canvas: the page scrolls, the camera stays.
    const before = await page.evaluate(() => window.scrollY);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y, id: 1 }],
    });
    for (let step = 1; step <= 12; step++)
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y - step * 14, id: 1 }],
      });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(before + 40);
    await expect(scene).toHaveAttribute("data-camera-position", camera!);

    // One finger across it does not turn the galaxy either.
    await canvas.scrollIntoViewIfNeeded();
    const across = (await canvas.boundingBox())!;
    const ax = across.x + across.width / 2;
    const ay = across.y + Math.min(across.height / 2, 180);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: ax - 60, y: ay, id: 1 }],
    });
    for (let step = 1; step <= 8; step++)
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: ax - 60 + step * 15, y: ay, id: 1 }],
      });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await page.waitForTimeout(200);
    await expect(scene).toHaveAttribute("data-camera-position", camera!);
    await expect(scene).toHaveAttribute("data-camera", "overview");

    // Two fingers turn it.
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: ax - 40, y: ay, id: 1 },
        { x: ax + 40, y: ay, id: 2 },
      ],
    });
    for (let step = 1; step <= 10; step++)
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          { x: ax - 40 + step * 12, y: ay, id: 1 },
          { x: ax + 40 + step * 12, y: ay, id: 2 },
        ],
      });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(scene).not.toHaveAttribute("data-camera-position", camera!);
    await expect(scene).toHaveAttribute("data-camera", "orbit");
    expect(errors).toEqual([]);
  });
});

for (const theme of ["dark"] as const) {
  test(`amber marks only the selected planet and focus (${theme})`, async ({
    page,
  }) => {
    const { scene, errors } = await openGalaxy(page, { theme });
    await showField(page);
    expect(await amberScan(page, ".benchmark-galaxy")).toEqual([]);

    // The ring is the only amber drawn on the canvas: no more near-amber
    // pixels than its own annulus.
    await expect(scene).toHaveAttribute("data-selected-ring", /area/);
    const ring = JSON.parse(
      (await scene.getAttribute("data-selected-ring"))!,
    ) as { area: number; r: number };
    const withRing = await amberPixels(
      page,
      scene.locator("canvas"),
      "--ember-text",
    );
    expect(withRing).toBeLessThanOrEqual(ring.area);
    if (theme === "dark") expect(withRing).toBeGreaterThan(ring.area * 0.25);

    // A pressed system and a focused control may carry amber; nothing else.
    const math = scene
      .locator(".galaxy-systems-index")
      .getByRole("button", { name: /^Math · \d+ primary/ });
    await math.click();
    await expect(math).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("Search galaxy records").focus();
    expect(await amberScan(page, ".benchmark-galaxy")).toEqual([]);
    // B0125 is not a Math record: no selection in view, so no ring and no amber.
    await expect(scene).not.toHaveAttribute("data-selected-ring", /.+/);
    // Focusing the search field scrolled the page; bring the field back
    // below the sticky top bar before photographing the canvas.
    await showField(page);
    // Data is warm too, so a lit planet's edge may hold a pixel or two of
    // it: far fewer than the smallest ring.
    expect(
      await amberPixels(page, scene.locator("canvas"), "--ember-text"),
    ).toBeLessThan(12);

    // Text and form boundaries hold their contrast on the dark field.
    const text = await contrastOf(
      page,
      ".galaxy-kicker, .galaxy-headline, .galaxy-totals span, .galaxy-field-tag, .galaxy-hint span, .galaxy-system-name, .galaxy-system-count, .galaxy-systems-head p, .galaxy-navigation label > span, .galaxy-record-name > *, .galaxy-legend span, .galaxy-method-note",
    );
    expect(text.min).toBeGreaterThanOrEqual(4.5);
    const fields = await contrastOf(
      page,
      ".galaxy-navigation input, .galaxy-navigation select",
      { part: "border" },
    );
    expect(fields.min).toBeGreaterThanOrEqual(3);
    // Marks: the index dots, the quieter ones of systems with nothing in view
    // (Math is the filter, so most rows are empty now) and the hollow ring of
    // the unresolved records, at 3:1.
    const dots = await contrastOf(
      page,
      ".galaxy-systems-index li:not(.galaxy-systems-unresolved) button > i",
      { part: "background" },
    );
    expect(dots.items.length).toBe(capabilitySystems.length);
    expect(dots.min).toBeGreaterThanOrEqual(3);
    const hollow = await contrastOf(
      page,
      ".galaxy-systems-unresolved button > i",
      { part: "border" },
    );
    expect(hollow.min).toBeGreaterThanOrEqual(3);
    // The leaders, read from the drawn pixels of the overview.
    await math.click();
    await expect(scene).toHaveAttribute("data-count", "527");
    await showField(page);
    await expect(scene).toHaveAttribute("data-leaders", /"id"/);
    const leaders = await leaderContrast(page);
    expect(leaders.length).toBeGreaterThan(1);
    for (const leader of leaders)
      expect(leader.median, `leader to ${leader.id}`).toBeGreaterThanOrEqual(3);
    expect(errors).toEqual([]);
  });
}

test("the ring's lock-on frame stays within its own annulus", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page, { reduced: false });
  await showField(page);
  // The lock-on (1.5x to 1x) lasts --motion-disclose, read every frame:
  // slowed here so a screenshot lands inside it, after the camera lands.
  const slow = await page.addStyleTag({
    content: ":root:root { --motion-disclose: 30000ms; }",
  });
  await page.getByLabel("Choose a benchmark planet").selectOption("B0007");
  await expect(scene).toHaveAttribute("data-selected", "B0007");
  await page.waitForTimeout(1500);
  // The ring only shrinks while it locks on, so the area read now bounds
  // the frame the screenshot takes a moment later.
  const during = JSON.parse(
    (await scene.getAttribute("data-selected-ring"))!,
  ) as {
    area: number;
  };
  const pixels = await amberPixels(
    page,
    scene.locator("canvas"),
    "--ember-text",
  );
  expect(pixels).toBeGreaterThan(0);
  expect(pixels).toBeLessThanOrEqual(during.area);
  // Back to the real token, the lock-on ends on the next frame, and the
  // ring is smaller: the frame measured was a lock-on frame.
  await slow.evaluate((element) => element.remove());
  await expect
    .poll(
      async () =>
        (
          JSON.parse((await scene.getAttribute("data-selected-ring"))!) as {
            area: number;
          }
        ).area,
      { timeout: 20_000 },
    )
    .toBeLessThan(during.area / 1.05);
  expect(await amberScan(page, ".benchmark-galaxy")).toEqual([]);
  expect(errors).toEqual([]);
});

test("galaxy chrome reads in sentence case", async ({ page }) => {
  for (const width of [390, 1440]) {
    const { scene, errors } = await openGalaxy(page, { width });
    await expect(scene.locator(".galaxy-kicker")).toHaveText("Ontology atlas");
    await expect(scene.locator(".galaxy-field-tag")).toHaveText(
      "Spatial explorer",
    );
    await expect(scene.locator(".galaxy-record-name > span")).toHaveText(
      /^B\d{4} · \S/,
    );
    const chrome = await page.evaluate(() => {
      const root = document.querySelector(".benchmark-galaxy")!;
      const offenders: string[] = [];
      for (const element of [root, ...root.querySelectorAll("*")]) {
        const own = [...element.childNodes]
          .filter((node) => node.nodeType === 3)
          .map((node) => node.textContent ?? "")
          .join("")
          .trim();
        if (!own || element.closest(".sr-only")) continue;
        const style = getComputedStyle(element);
        if (!element.getClientRects().length) continue;
        if (style.textTransform !== "none")
          offenders.push(`${own}: text-transform ${style.textTransform}`);
        if (/mono/i.test(style.fontFamily.split(",")[0]))
          offenders.push(`${own}: ${style.fontFamily.split(",")[0]}`);
        if (/\b[A-Z]{2,}\s+[A-Z/]{2,}/.test(own))
          offenders.push(`${own}: upper-case words`);
      }
      const kicker = getComputedStyle(root.querySelector(".galaxy-kicker")!);
      const tag = getComputedStyle(root.querySelector(".galaxy-field-tag")!);
      return {
        offenders,
        kicker: [
          kicker.fontSize,
          kicker.color,
          kicker.fontFamily.split(",")[0],
        ],
        tag: [tag.fontSize, tag.color, tag.fontFamily.split(",")[0]],
      };
    });
    expect(chrome.offenders).toEqual([]);
    expect(chrome.kicker).toEqual([
      "12px",
      "rgb(176, 163, 154)",
      '"Inter Variable"',
    ]);
    expect(chrome.tag).toEqual(chrome.kicker);
    expect(await textFloor(page, ".benchmark-galaxy")).toEqual([]);
    expect(await targets(page, ".benchmark-galaxy")).toEqual([]);
    expect(errors).toEqual([]);
  }
});

test("hovering a planet changes no live region", async ({ page }) => {
  const { scene, errors } = await openGalaxy(page);
  await showField(page);
  await page.evaluate(() => {
    const w = window as Window & { liveChanges?: string[] };
    w.liveChanges = [];
    const observer = new MutationObserver((entries) =>
      entries.forEach((entry) => {
        const target =
          entry.target instanceof Element
            ? entry.target
            : entry.target.parentElement;
        if (
          target?.closest('[role="status"], [role="alert"], [aria-live]') ||
          [...entry.addedNodes].some(
            (node) =>
              node instanceof Element &&
              node.matches('[role="status"], [role="alert"], [aria-live]'),
          )
        )
          w.liveChanges!.push(target?.outerHTML.slice(0, 120) ?? "");
      }),
    );
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  const box = (await scene.locator("canvas").boundingBox())!;
  await expect(scene).toHaveAttribute("data-selected-x", /\d/);
  await page.mouse.move(
    box.x + Number(await scene.getAttribute("data-selected-x")),
    box.y + Number(await scene.getAttribute("data-selected-y")),
  );
  const hover = scene.locator(".galaxy-hover");
  await expect(hover).toBeVisible();
  await expect(hover).toContainText("Terminal-Bench 4.0");
  await expect(hover).toHaveAttribute("aria-hidden", "true");
  await page.mouse.move(box.x + 4, box.y + box.height - 4);
  await expect(hover).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as Window & { liveChanges?: string[] }).liveChanges,
    ),
  ).toEqual([]);
  // The one announcement is the selection, in the selected detail.
  await expect(
    scene.getByTestId("galaxy-selected-detail").getByRole("status"),
  ).toHaveText("Selected: Terminal-Bench 4.0");
  await expect(scene.locator(".galaxy-labels")).toHaveAttribute(
    "role",
    "group",
  );
  expect(errors).toEqual([]);
});

test("a camera flight eases on the standard curve and reduced motion cuts it", async ({
  page,
}) => {
  const { scene, errors } = await openGalaxy(page, { reduced: false });
  await showField(page);
  const samples = await sampleFrames(
    page,
    () =>
      document
        .querySelector('[data-testid="galaxy-scene"]')!
        .getAttribute("data-camera-position"),
    {
      for: 1400,
      trigger: () =>
        (
          [...document.querySelectorAll("button")].find(
            (button) =>
              button.getAttribute("aria-label") === "Focus selected planet",
          ) as HTMLButtonElement
        ).click(),
    },
  );
  const points = samples.map(({ t, value }) => ({
    t,
    p: (value ?? "0,0,0").split(",").map(Number),
  }));
  const end = points.at(-1)!.p;
  const distance = (p: number[]) =>
    Math.hypot(p[0] - end[0], p[1] - end[1], p[2] - end[2]);
  // Never past the target and back: the distance only shrinks.
  for (let i = 1; i < points.length; i++)
    expect(distance(points[i].p)).toBeLessThanOrEqual(
      distance(points[i - 1].p) + 1e-3,
    );
  // A flight, not a cut: the camera moves on the wall clock, so however few
  // frames a busy machine draws, it reaches the planet only after ~680ms.
  const total = distance(points[0].p);
  expect(total).toBeGreaterThan(1);
  const arrived = points.find((point) => distance(point.p) < total * 1e-3)!;
  expect(arrived.t).toBeGreaterThanOrEqual(600);
  // Any frame drawn on the way sits between the start and the planet.
  for (const point of points.filter((point) => point.t < 600))
    expect(distance(point.p)).toBeGreaterThan(total * 1e-3);
  await expect(scene).toHaveAttribute("data-camera", "focus");

  // Under either reduced path every camera move is a cut, and the scene is
  // still a frame later.
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await page
        .getByRole("button", { name: "Reset galaxy view", exact: true })
        .click();
      await expect(scene).toHaveAttribute("data-camera", "overview");
      await checkpoint("overview");
      await page
        .getByRole("button", { name: "Focus selected planet", exact: true })
        .click();
      await expect(scene).toHaveAttribute("data-camera", "focus");
      await checkpoint("focus");
      await page.getByLabel("Choose a benchmark planet").selectOption("B0007");
      await expect(scene).toHaveAttribute("data-selected", "B0007");
      await checkpoint("select");
      await scene
        .locator(".galaxy-systems-index")
        .getByRole("button", { name: /^Coding · \d+ primary/ })
        .click();
      await expect(scene).toHaveAttribute("data-camera", "overview");
      await checkpoint("filter");
      await scene
        .locator(".galaxy-systems-index")
        .getByRole("button", { name: /^Coding · \d+ primary/ })
        .click();
      await expect(scene).toHaveAttribute("data-count", "527");
      await checkpoint("clear");
    },
    {
      probes: [
        {
          selector: '[data-testid="galaxy-scene"]',
          kind: "attr",
          attr: "data-camera-position",
        },
        {
          selector: '[data-testid="galaxy-scene"]',
          kind: "attr",
          attr: "data-selected-ring",
        },
      ],
    },
  );
  expect(errors).toEqual([]);
});
