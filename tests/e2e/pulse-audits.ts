/*
 * Frontier Pulse upgrade: the shared audits (spec
 * .cache/pulse-design/PULSE-SPEC.md, Appendix A), one copy for every test.
 *
 *   A1 overflow   the page never scrolls sideways (≤ 1 px)
 *   A2 overlap    law 2, in two passes: every visible control is the hit at
 *                 its centre (click safety), and, with every element and
 *                 pseudo-element made hit-testable, nothing that paints lies
 *                 above a visible text at ¼, ½ and ¾ of its width (paint
 *                 safety; aria-hidden and pointer-events: none text included)
 *   A3 crop       law 1: no text is cut by a clipping ancestor or the
 *                 viewport's sides
 *   A4 floor      the three type tiers of spec §1.7: metadata 12 px, row
 *                 names 13 px, action labels 14 px (13 px at ≤ 760), other
 *                 text 12 px
 *   A5 targets    every control ≥ 24×24 (range inputs included); row targets
 *                 ≥ 40 px tall
 *   A6 amber      the census of spec §3.3: every painted colour normalised
 *                 (rgb(), rgba(), color(srgb …)), gradients and shadows
 *                 included, the accent family at any alpha plus the
 *                 near-accent test (provider ink is exempt from it). Since
 *                 the cosmic system the accent is the cream LOCK, and the
 *                 near test is the window of helpers/audit.ts amberScan:
 *                 within ΔE 12 and 30° of the accent's hue in OKLab. Ember
 *                 chrome is decoration and stays outside it; display type
 *                 painted through background-clip: text is ink, not a box.
 *
 * The functions are Appendix A's, unchanged in behaviour when called with
 * no view options. `VIEW` adds three refinements that units asked for
 * (requests-upgrade-tests-docs.json), each forced by what the reader can
 * actually see rather than by a wish to pass:
 *   - clip: a text, or a sample point, that its own scrolling or clipping
 *     ancestor hides is not on screen, so nothing lies over it there and it
 *     is not cropped; a row half-scrolled under a scroller's edge fade is
 *     the scroll affordance, not a crop (context-compare, origins-absence);
 *   - edge: a text centre within 1 px of a fixed bar's edge is rounded into
 *     the bar by elementsFromPoint; content scrolling under the floating
 *     transport is not an overlap (scenario-closing, lineage-workflow);
 *   - strip: at ≤ 760 px the chapter strip is chrome under the masthead,
 *     like the masthead itself (lineage-workflow).
 * The self-test in tests/e2e/pulse-upgrade.spec.ts plants what each audit
 * must catch.
 */
import type { Frame, Page } from "@playwright/test";

export type View = { clip?: boolean; edge?: number; strip?: boolean };
/** The refinements the layout audit (T10) runs with. */
export const VIEW: View = { clip: true, edge: 1, strip: true };

export const SCOPE = ".panel.active, .masthead, .transport";

export type Findings = {
  overflow: number;
  overlap: string[];
  crop: string[];
  floor: string[];
  targets: string[];
};

/* ---- The in-page library -------------------------------------------------
   Self-contained: it is serialised with toString() and rebuilt in the page,
   so it may use nothing from this module's scope. */
function pulseAuditLib() {
  // Every element under a scope list, the roots included.
  const scoped = (scopeSelector: string): Element[] =>
    [...document.querySelectorAll(scopeSelector)].flatMap((root) => [
      root,
      ...root.querySelectorAll("*"),
    ]);
  const within = (scopeSelector: string, inner: string) =>
    scopeSelector
      .split(",")
      .map((s) => `${s.trim()} :is(${inner})`)
      .join(",");
  const nameOf = (el: Element) =>
    `${el.tagName}${el.id ? "#" + el.id : ""}.${String(
      el.getAttribute("class") || "",
    )
      .trim()
      .replace(/\s+/g, ".")}`;

  // The product of an element's and its ancestors' opacities.
  function effectiveOpacity(el: Element) {
    let o = 1;
    for (let a: Element | null = el; a && a.nodeType === 1; a = a.parentElement)
      o *= +getComputedStyle(a).opacity;
    return o;
  }

  // Every colour in a computed value, normalised to [r, g, b, a] with 0-255
  // channels. Chrome serialises color-mix() as color(srgb r g b / a) with
  // 0-1 channels, and gradients and shadows list several colours.
  function parseColors(value: string): number[][] {
    const out: number[][] = [];
    for (const m of String(value).matchAll(
      /rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/g,
    )) {
      const parts = (m[1] || m[2])
        .split(/[\s,/]+/)
        .filter(Boolean)
        .map(Number);
      const [r, g, b, a = 1] = parts;
      out.push(m[1] ? [r, g, b, a] : [r * 255, g * 255, b * 255, a]);
    }
    return out;
  }
  function hsl([r, g, b]: number[]) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      l = (max + min) / 2,
      d = max - min;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h =
      max === r
        ? ((g - b) / d) % 6
        : max === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, s, l];
  }

  // Text tiers (spec §1.7).
  const CONTROLS =
    "button, a[href], select, input:not([type=hidden]), summary, label, [role=button], [role=tab]";
  const TARGETS =
    "button, a[href], select, input:not([type=hidden]), summary, [role=button], [role=tab], [data-pj-row]";
  const META = "kbd, small, time, code, sup, sub, [data-pj-meta]";
  const ROWS =
    "[data-pj-row], .bar-row, .source-card, #frontier-rail > button, #matrix td, #matrix th, .pj-dock-card, .pj-series-card, .pulse-jump, .trace-node, .workflow-node";

  type View = { clip?: boolean; edge?: number; strip?: boolean };

  // View refinement "clip": the rect is not wholly inside the visible box of
  // a scrolling ancestor that has room to scroll (it is half under that
  // scroller's edge, or scrolled out of it).
  function scrolledOut(el: Element, r: DOMRect) {
    for (
      let a = el.parentElement;
      a && a !== document.body;
      a = a.parentElement
    ) {
      const s = getComputedStyle(a);
      if (!/auto|scroll/.test(s.overflowX + s.overflowY)) continue;
      if (
        a.scrollHeight <= a.clientHeight + 1 &&
        a.scrollWidth <= a.clientWidth + 1
      )
        continue;
      const b = a.getBoundingClientRect();
      const top = b.top + a.clientTop,
        left = b.left + a.clientLeft;
      if (
        r.top < top - 1 ||
        r.bottom > top + a.clientHeight + 1 ||
        r.left < left - 1 ||
        r.right > left + a.clientWidth + 1
      )
        return true;
    }
    return false;
  }
  // View refinement "clip": a point a clipping or scrolling ancestor hides.
  function clippedAt(el: Element, x: number, y: number) {
    for (
      let a = el.parentElement;
      a && a !== document.body;
      a = a.parentElement
    ) {
      const s = getComputedStyle(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const b = a.getBoundingClientRect();
      if (x < b.left || x > b.right || y < b.top || y > b.bottom) return true;
    }
    return false;
  }

  // A1 overflow: must be ≤ 1.
  const overflow = () => document.documentElement.scrollWidth - innerWidth;

  // Visible text nodes under a scope, with their first client rect.
  // aria-hidden and pointer-events: none text is included (hung glyphs,
  // [n], folio numbers); screen-reader copies, clipped to nothing, are not.
  const clippedAway = (el: Element | null) => {
    for (let a = el; a && a !== document.body; a = a.parentElement)
      if (getComputedStyle(a).clipPath === "inset(50%)") return true;
    return false;
  };
  function texts(scopeSelector: string, view: View = {}) {
    const out: {
      node: Node;
      el: Element;
      r: DOMRect;
      style: CSSStyleDeclaration;
    }[] = [];
    for (const scope of document.querySelectorAll(scopeSelector)) {
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement;
        if (
          !node.textContent!.trim() ||
          !el ||
          el.closest(".sr-only, .pulse-sr, .pj-count-exact") ||
          clippedAway(el)
        )
          continue;
        const style = getComputedStyle(el);
        if (
          style.visibility !== "visible" ||
          style.display === "none" ||
          effectiveOpacity(el) < 0.05
        )
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getClientRects()[0];
        if (!r || r.width < 1 || r.height < 1) continue;
        if (view.clip && scrolledOut(el, r)) continue;
        out.push({ node, el, r, style });
      }
    }
    return out;
  }

  // Does el paint at (x, y)? Used with every element made hit-testable.
  function paints(el: Element, x: number, y: number) {
    if (el.closest("#world")) return true; // the field: text is never under it
    const s = getComputedStyle(el);
    if (s.visibility !== "visible" || effectiveOpacity(el) < 0.05) return false;
    if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) return true; // shapes are hit where they paint
    if (/^(CANVAS|IMG|VIDEO)$/.test(el.tagName)) return true;
    if (
      s.backgroundImage !== "none" ||
      parseColors(s.backgroundColor).some((c) => c[3] > 0.05)
    )
      return true;
    for (const child of el.childNodes) {
      if (child.nodeType !== 3 || !child.textContent!.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(child);
      for (const r of range.getClientRects())
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
          return true;
    }
    return false;
  }

  // A2 overlap (law 2). Pass 1, click safety: every visible control is the
  // elementFromPoint hit at its centre. Pass 2, paint safety: with every
  // element and pseudo-element made hit-testable, nothing that paints lies
  // above a visible text at a quarter, a half and three quarters of its width.
  function overlap(
    scopeSelector = ".panel.active, .masthead, .transport",
    view: View = {},
  ) {
    const floorY =
      document.querySelector(".transport")?.getBoundingClientRect().top ??
      innerHeight;
    const strip =
      view.strip && innerWidth <= 760
        ? (document.querySelector(".side-index")?.getBoundingClientRect()
            .bottom ?? 0)
        : 0;
    const ceiling = Math.max(
      document.querySelector(".masthead")?.getBoundingClientRect().bottom ?? 0,
      strip,
    );
    const edge = view.edge || 0;
    const inView = (el: Element, y: number) =>
      Boolean(el.closest(".masthead, .transport")) ||
      (y >= ceiling + edge && y <= floorY - edge);
    const hidden = (el: Element, x: number, y: number) =>
      Boolean(view.clip) && clippedAt(el, x, y);
    const found: string[] = [];
    for (const c of document.querySelectorAll(
      within(scopeSelector, CONTROLS),
    )) {
      const r = c.getBoundingClientRect(),
        s = getComputedStyle(c);
      if (
        !r.width ||
        !r.height ||
        s.visibility !== "visible" ||
        s.pointerEvents === "none" ||
        effectiveOpacity(c) < 0.05
      )
        continue;
      const x = r.left + r.width / 2,
        y = r.top + r.height / 2;
      if (
        x < 0 ||
        x > innerWidth ||
        y < 0 ||
        y > innerHeight ||
        !inView(c, y) ||
        hidden(c, x, y)
      )
        continue;
      const hit = document.elementFromPoint(x, y);
      const control = (c as HTMLLabelElement).control;
      if (
        !hit ||
        !(
          hit === c ||
          c.contains(hit) ||
          (c.matches("label") &&
            control &&
            (hit === control || control.contains(hit)))
        )
      )
        found.push(
          `control ${nameOf(c)} under ${hit ? nameOf(hit) : "nothing"}`,
        );
    }
    const force = document.createElement("style");
    force.textContent =
      "*, *::before, *::after { pointer-events: auto !important; }";
    document.head.append(force);
    try {
      for (const { node, el, r } of texts(scopeSelector, view)) {
        for (const f of [0.25, 0.5, 0.75]) {
          const x = r.left + r.width * f,
            y = r.top + r.height / 2;
          if (
            x < 0 ||
            x > innerWidth ||
            y < 0 ||
            y > innerHeight ||
            !inView(el, y) ||
            hidden(el, x, y)
          )
            continue;
          for (const top of document.elementsFromPoint(x, y)) {
            if (top === el || top.contains(el)) break; // reached the text's element or an ancestor
            if (el.contains(top)) continue; // inline markup inside the text's element
            if (paints(top, x, y)) {
              found.push(
                `"${node.textContent!.trim().slice(0, 28)}" (${nameOf(el)}) under ${nameOf(top)}`,
              );
              break;
            }
          }
        }
      }
    } finally {
      force.remove();
    }
    return [...new Set(found)];
  }

  // A3 crop (law 1): no text is cut by a clipping ancestor or the viewport's sides.
  function crop(scopeSelector = ".panel.active", view: View = {}) {
    return texts(scopeSelector, view).flatMap(({ node, el, r }) => {
      if (el.closest('[data-pj-axis="x"]')) return []; // sideways lists with edge fades
      if (r.left < -1 || r.right > innerWidth + 1)
        return [`off-screen "${node.textContent!.trim().slice(0, 28)}"`];
      for (
        let a = el.parentElement;
        a && a !== document.body;
        a = a.parentElement
      ) {
        const s = getComputedStyle(a);
        if (!/hidden|clip/.test(s.overflowX + s.overflowY)) continue;
        const b = a.getBoundingClientRect();
        if (
          r.left < b.left - 1 ||
          r.right > b.right + 1 ||
          r.top < b.top - 1 ||
          r.bottom > b.bottom + 1
        )
          return [
            `cropped "${node.textContent!.trim().slice(0, 28)}" by ${nameOf(a)}`,
          ];
      }
      return [];
    });
  }

  // A4 type floor, three tiers: metadata 12, row names 13, action labels 14 (13 at ≤760), other text 12.
  function floor(
    scopeSelector = ".panel.active, .masthead, .transport",
    view: View = {},
  ) {
    const narrow = innerWidth <= 760;
    return texts(scopeSelector, view).flatMap(({ el, style }) => {
      const size = parseFloat(style.fontSize);
      const min = el.closest(META)
        ? 12
        : el.closest(ROWS)
          ? 13
          : el.closest(CONTROLS)
            ? narrow
              ? 13
              : 14
            : 12;
      return size > 0 && size < min - 0.01
        ? [`${nameOf(el)} ${size}px (< ${min})`]
        : [];
    });
  }

  // A5 targets: every control ≥ 24×24 (range inputs included); row targets ≥ 40 tall.
  // Inline links in running text are exempt (WCAG 2.5.8). A report in the story
  // is a numbered cell of a grid, not a row: it is held to 24×24.
  function targets(scopeSelector = ".panel.active, .masthead, .transport") {
    const found: string[] = [];
    for (const el of document.querySelectorAll(
      within(scopeSelector, TARGETS),
    )) {
      const s = getComputedStyle(el);
      if (
        !el.getClientRects().length ||
        s.visibility !== "visible" ||
        s.display === "none" ||
        effectiveOpacity(el) < 0.05
      )
        continue;
      if (el.matches("p a, li a")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24)
        found.push(
          `${nameOf(el)} ${Math.round(r.width)}×${Math.round(r.height)} (< 24)`,
        );
      else if (
        el.matches(ROWS) &&
        r.height < 40 &&
        !(el.matches(".source-card") && r.width < 60)
      )
        found.push(`row ${nameOf(el)} ${Math.round(r.height)} px tall (< 40)`);
    }
    return found;
  }

  // A6 amber census (spec §3.3). Blur first so the focus ring is excluded;
  // keep the pointer outside the scope so hover is excluded.
  function amber(scopeSelector = ".panel.active") {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const probe = document.createElement("i");
    document.body.append(probe);
    const family = [
      "--accent",
      "--accent-dark",
      "--accent-soft",
      "--mp-accent-soft",
      "--accent-glow",
      "--accent-hairline",
    ].flatMap((name) => {
      probe.style.color = "";
      probe.style.color = `var(${name}, transparent)`;
      return parseColors(getComputedStyle(probe).color)
        .filter((c) => c[3] > 0)
        .map((c) => c.slice(0, 3));
    });
    probe.style.color = "var(--accent)";
    const oklab = (rgb: number[]) => {
      const [r, g, b] = rgb
        .slice(0, 3)
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      const l = Math.cbrt(
        0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
      );
      const m = Math.cbrt(
        0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
      );
      const s = Math.cbrt(
        0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
      );
      return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
      ];
    };
    const accent = oklab(parseColors(getComputedStyle(probe).color)[0]);
    probe.remove();
    const inFamily = ([r, g, b]: number[]) =>
      family.some(
        ([R, G, B]) => Math.abs(r - R) + Math.abs(g - G) + Math.abs(b - B) <= 6,
      );
    const turn = 180 / Math.PI;
    const near = (c: number[]) => {
      const [L, a, b] = oklab(c);
      const apart = Math.abs(
        Math.atan2(b, a) * turn - Math.atan2(accent[2], accent[1]) * turn,
      );
      return (
        Math.hypot(a, b) >= 0.05 &&
        Math.min(apart, 360 - apart) <= 30 &&
        100 * Math.hypot(L - accent[0], a - accent[1], b - accent[2]) <= 12
      );
    };
    const found: string[] = [];
    for (const el of scoped(scopeSelector)) {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || effectiveOpacity(el) < 0.05) continue;
      const own = getComputedStyle(el);
      const provider = Boolean(
        own.getPropertyValue("--ev-ink").trim() ||
          own.getPropertyValue("--pj-provider").trim(),
      );
      for (const pseudo of [null, "::before", "::after"]) {
        const s = pseudo ? getComputedStyle(el, pseudo) : own;
        if (
          s.visibility !== "visible" ||
          s.display === "none" ||
          +s.opacity === 0
        )
          continue;
        if (pseudo && (s.content === "none" || s.content === "normal"))
          continue;
        const hasText = pseudo
          ? !/^(""|'')$/.test(s.content)
          : [...el.childNodes].some(
              (n) => n.nodeType === 3 && n.textContent!.trim(),
            );
        const colours = [
          ...(hasText ? parseColors(s.webkitTextFillColor || s.color) : []),
          ...parseColors(s.backgroundColor),
          ...(s.backgroundClip.split(", ").every((v) => v === "text")
            ? []
            : parseColors(s.backgroundImage)),
          ...(["Top", "Right", "Bottom", "Left"] as const).flatMap((k) =>
            parseFloat(s[`border${k}Width`]) > 0 &&
            s[`border${k}Style`] !== "none"
              ? parseColors(s[`border${k}Color`])
              : [],
          ),
          ...(s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0
            ? parseColors(s.outlineColor)
            : []),
          ...(el instanceof SVGElement && s.fill !== "none"
            ? parseColors(s.fill)
            : []),
          ...(el instanceof SVGElement && s.stroke !== "none"
            ? parseColors(s.stroke)
            : []),
          ...(s.boxShadow !== "none" ? parseColors(s.boxShadow) : []),
          ...(hasText && s.textDecorationLine !== "none"
            ? parseColors(s.textDecorationColor)
            : []),
        ];
        if (
          colours.some(
            (c) => c[3] >= 0.06 && (inFamily(c) || (!provider && near(c))),
          )
        ) {
          found.push(nameOf(el) + (pseudo || ""));
          break;
        }
      }
    }
    return found;
  }

  return {
    scoped,
    within,
    nameOf,
    effectiveOpacity,
    parseColors,
    hsl,
    overflow,
    texts,
    paints,
    overlap,
    crop,
    floor,
    targets,
    amber,
    scrolledOut,
    clippedAt,
    CONTROLS,
    TARGETS,
    META,
    ROWS,
  };
}

export type PulseAuditLib = ReturnType<typeof pulseAuditLib>;
type AuditWindow = Window & { __pulseAudits?: PulseAuditLib };
type Target = Page | Frame;

/** Installs the library in the page (once per document). */
export async function installAudits(target: Target) {
  await target.evaluate((src) => {
    const w = window as AuditWindow;
    if (!w.__pulseAudits) w.__pulseAudits = new Function(`return (${src})()`)();
  }, pulseAuditLib.toString());
}

/** A1: how far the page scrolls sideways (≤ 1 passes). */
export async function overflow(target: Target) {
  await installAudits(target);
  return target.evaluate(() =>
    (window as AuditWindow).__pulseAudits!.overflow(),
  );
}

/** A2: controls not hit at their centre, and texts something paints over. */
export async function overlap(target: Target, scope = SCOPE, view: View = {}) {
  await installAudits(target);
  return target.evaluate(
    ([scope, view]) =>
      (window as AuditWindow).__pulseAudits!.overlap(scope, view),
    [scope, view] as const,
  );
}

/** A3: texts cut by a clipping ancestor or the viewport's sides. */
export async function crop(
  target: Target,
  scope = ".panel.active",
  view: View = {},
) {
  await installAudits(target);
  return target.evaluate(
    ([scope, view]) => (window as AuditWindow).__pulseAudits!.crop(scope, view),
    [scope, view] as const,
  );
}

/** A4: texts under their tier's floor. */
export async function floor(target: Target, scope = SCOPE, view: View = {}) {
  await installAudits(target);
  return target.evaluate(
    ([scope, view]) =>
      (window as AuditWindow).__pulseAudits!.floor(scope, view),
    [scope, view] as const,
  );
}

/** A5: controls under 24×24, rows under 40 px tall. */
export async function targets(target: Target, scope = SCOPE) {
  await installAudits(target);
  return target.evaluate(
    (scope) => (window as AuditWindow).__pulseAudits!.targets(scope),
    scope,
  );
}

/** A6: the elements (and pseudo-elements) that paint amber. */
export async function amber(target: Target, scope = ".panel.active") {
  await installAudits(target);
  return target.evaluate(
    (scope) => (window as AuditWindow).__pulseAudits!.amber(scope),
    scope,
  );
}

/** A1–A5 in one round trip, for the layout sweep. */
export async function layout(
  target: Target,
  view: View = VIEW,
): Promise<Findings> {
  await installAudits(target);
  return target.evaluate((view) => {
    const a = (window as AuditWindow).__pulseAudits!;
    return {
      overflow: a.overflow(),
      overlap: a.overlap(".panel.active, .masthead, .transport", view),
      crop: a.crop(".panel.active", view),
      floor: a.floor(".panel.active, .masthead, .transport", view),
      targets: a.targets(".panel.active, .masthead, .transport"),
    };
  }, view);
}

/** The number of findings, for one-line messages. */
export const count = (f: Findings) =>
  (f.overflow > 1 ? 1 : 0) +
  f.overlap.length +
  f.crop.length +
  f.floor.length +
  f.targets.length;
