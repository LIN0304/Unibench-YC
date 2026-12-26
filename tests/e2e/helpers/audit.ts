/*
 * One audit helper for every view's upgrade spec (read-only for the units:
 * import it, never copy or edit it). Each check measures what the browser
 * actually drew, so a spec proves the rule instead of restating the CSS:
 *
 *   toSrgb / parseColour  any CSS Color 4 string → sRGB through a 1×1 canvas
 *   amberScan             the cursor scan (LOCK, docs/COSMIC.md; formerly the
 *                         amber rule I-10), pseudo-elements included
 *   amberPixels           near-cursor pixels in an element screenshot
 *   chromeOnDataScan      ember chrome painting a data mark or a state
 *   cursorShape           a state shown by colour alone, with no shape
 *   weightAudit           Plex Mono at a weight other than 400 or 700
 *   contrastOf            contrast against the background actually behind;
 *                         part "background" measures a mark drawn with its
 *                         own background (a legend dot, a bar) against what
 *                         its ancestors paint, settled
 *   overlaps              rectangle intersections of marks and text (I-8)
 *   textFloor             rendered text below 12px (I-11); aria-hidden glyph
 *                         art ([data-glyph-art]) is exempt
 *   targets               interactive elements under 24×24 (I-11)
 *   focusAudit            where Tab lands and whether its ring shows
 *   reducedMotionPass     an interaction under both reduced paths (I-12)
 *   sampleFrames          a value sampled every frame (I-6); finite
 *                         [data-ambient] decoration still inside its 14 s
 *                         arrival window is hidden while it samples
 *
 * Near-amber (near the cursor): within ΔE 12 (OKLab × 100) of --accent or
 * --accent-dark and within 30° of its OKLCH hue, with chroma ≥ 0.05, at any
 * alpha above zero. Both names point at --lock, the cream cursor, since the
 * cosmic redesign; the window is unchanged, and the palette keeps every
 * other colour out of it (gold never paints a box, kickers use
 * --ember-text). Display ink painted with background-clip:text is type, not
 * a box, so its gradient stops are not judged. Inherited ink (text colour, an icon's currentColor) is
 * judged at the element it comes from; a colour an element sets itself is
 * judged at that element, so a child of a selected row is never excused by
 * its row. `tests/e2e/audit-helpers.spec.ts` plants each regression.
 *
 * Settled (contrastOf's "background" part): a transition or finite animation
 * on the mark or an ancestor that can change the reading is waited out (up
 * to 3 s), so a hover band or theme swap in flight is not read halfway. That
 * is one moving a background colour, opacity, visibility or display, the
 * colour a currentColor mark follows, color-scheme, or a custom property;
 * every CSS animation counts, because Chromium leaves custom properties out
 * of its keyframes. An endless one (a pulse) never settles: it is lifted off
 * for the one synchronous read and put straight back, so the mark is
 * measured as the still picture reduced motion shows and the page never
 * sees a frame of it.
 */
import type { Locator, Page } from "@playwright/test";

export type RGBA = { r: number; g: number; b: number; a: number };

export type AmberOffender = {
  path: string;
  pseudo?: "::before" | "::after";
  prop: string;
  value: string;
  deltaE: number;
  hue: number;
  alpha: number;
  /** Where an inherited colour comes from, when that is not the element. */
  origin?: string;
};

/** What contrastOf measures: the element's ink, or the mark its own box draws. */
export type ContrastPart = "text" | "fill" | "stroke" | "border" | "background";

export type ContrastItem = {
  path: string;
  ratio: number;
  fg: string;
  bg: string;
};

export type Box = {
  kind: "mark" | "text";
  path: string;
  text?: string;
  rect: { left: number; top: number; right: number; bottom: number };
};

export type OverlapPair = { a: Box; b: Box; x: number; y: number };

export type FocusStep = {
  path: string;
  name: string;
  opacity: number;
  outline: { style: string; width: number; color: string };
  boxShadow: string;
  ring: boolean;
  rect: { left: number; top: number; right: number; bottom: number };
  belowTopBar: boolean;
};

export type MotionProbe = {
  selector: string;
  /** "text" (default), an attribute, a canvas's pixels, or an element screenshot. */
  kind?: "text" | "attr" | "canvas" | "screenshot";
  attr?: string;
};

export type Checkpoint = (
  label?: string,
  options?: { closed?: string },
) => Promise<void>;

/* ---- The in-page library ------------------------------------------------
   Self-contained: it is serialised with toString() and rebuilt in the page,
   so it may not use anything from this module's scope. */
function auditLib() {
  type Colour = { r: number; g: number; b: number; a: number };
  type Rect = { left: number; top: number; right: number; bottom: number };

  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const parsed = new Map<string, Colour | null>();

  /** Any CSS colour string → sRGB 0–255 with alpha 0–1, or null if it is not a colour. */
  function parseColour(css: string): Colour | null {
    const key = String(css ?? "").trim();
    if (parsed.has(key)) return parsed.get(key)!;
    let out: Colour | null = null;
    if (key && key !== "none" && !key.startsWith("url(")) {
      // An invalid colour leaves fillStyle as it was: try two sentinels.
      ctx.fillStyle = "#010203";
      ctx.fillStyle = key;
      const first = ctx.fillStyle;
      ctx.fillStyle = "#040506";
      ctx.fillStyle = key;
      const second = ctx.fillStyle;
      if (!(first === "#010203" && second === "#040506")) {
        ctx.globalCompositeOperation = "copy";
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        out = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
      }
    }
    parsed.set(key, out);
    return out;
  }

  /** Colour tokens inside a composite value (gradients, shadows). */
  const TOKEN =
    /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\((?:[^()]|\([^()]*\))*\)|#[0-9a-fA-F]{3,8}\b/g;
  const tokens = (value: string) => value.match(TOKEN) ?? [];

  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  function oklab(c: Colour): [number, number, number] {
    const r = lin(c.r);
    const g = lin(c.g);
    const b = lin(c.b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }
  const hueOf = (lab: number[]) =>
    ((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360;

  function accents(): Colour[] {
    const root = getComputedStyle(document.documentElement);
    return ["--accent", "--accent-dark"]
      .map((name) => parseColour(root.getPropertyValue(name)))
      .filter((c): c is Colour => Boolean(c && c.a > 0));
  }

  /** Near-amber against the given accents: the nearest accent's ΔE and hue distance. */
  function nearAmber(c: Colour | null, against: Colour[]) {
    if (!c || c.a <= 0) return null;
    const lab = oklab(c);
    const chroma = Math.hypot(lab[1], lab[2]);
    let best: { deltaE: number; hue: number } | null = null;
    for (const accent of against) {
      const alab = oklab(accent);
      const deltaE =
        100 * Math.hypot(lab[0] - alab[0], lab[1] - alab[1], lab[2] - alab[2]);
      const d = Math.abs(hueOf(lab) - hueOf(alab)) % 360;
      const hue = Math.min(d, 360 - d);
      if (deltaE <= 12 && hue < 30 && chroma >= 0.05)
        if (!best || deltaE < best.deltaE) best = { deltaE, hue };
    }
    return best;
  }

  function pathOf(el: Element | null): string {
    const parts: string[] = [];
    for (
      let n = el;
      n && n !== document.documentElement && parts.length < 6;
      n = n.parentElement
    ) {
      let part = n.tagName.toLowerCase();
      if (n.id) {
        parts.unshift(`${part}#${n.id}`);
        break;
      }
      const classes = [...n.classList].slice(0, 2);
      if (classes.length) part += `.${classes.join(".")}`;
      const parent = n.parentElement;
      if (parent) {
        const same = [...parent.children].filter(
          (c) => c.tagName === n!.tagName,
        );
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(n) + 1})`;
      }
      parts.unshift(part);
    }
    return parts.join(" > ");
  }

  const visible = (el: Element) =>
    typeof el.checkVisibility === "function"
      ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      : el.getClientRects().length > 0;

  const STATE = [
    ":focus-visible",
    '[aria-current]:not([aria-current="false"])',
    '[aria-pressed="true"]',
    '[aria-selected="true"]',
    ".is-selected",
    ".selected-row",
    ".button.primary",
    ".fl-primary",
    ".live-primary",
    "input:checked",
    // The hover or focus reticle on an interactive mark (TargetLock).
    "[data-cursor]",
  ].join(", ");

  /** The element an inherited value comes from. */
  function originOf(el: Element, prop: string): Element {
    let o = el;
    const value = getComputedStyle(el).getPropertyValue(prop);
    while (
      o.parentElement &&
      getComputedStyle(o.parentElement).getPropertyValue(prop) === value
    )
      o = o.parentElement;
    // An icon's currentColor stroke or fill comes from its colour.
    if (prop !== "color" && getComputedStyle(o).color === value)
      return originOf(o, "color");
    return o;
  }

  const SHAPES = new Set([
    "path",
    "circle",
    "ellipse",
    "rect",
    "line",
    "polyline",
    "polygon",
    "text",
    "tspan",
    "textPath",
    "use",
  ]);
  const hasOwnText = (el: Element) =>
    [...el.childNodes].some(
      (n) => n.nodeType === 3 && (n.textContent ?? "").trim(),
    );

  /** Painted with background-clip:text (display ink, cosmic/base.css). */
  // A layered background reports one clip per layer ("text, text").
  const clipsText = (value: string) =>
    value !== "" && value.split(",").every((v) => v.trim() === "text");
  const textClipped = (cs: CSSStyleDeclaration) =>
    clipsText(cs.backgroundClip) ||
    clipsText(cs.getPropertyValue("-webkit-background-clip"));

  function amberScan(rootSelector: string, allow = "") {
    const root = document.querySelector(rootSelector);
    if (!root) throw new Error(`amberScan: no element matches ${rootSelector}`);
    const against = accents();
    const offenders: {
      path: string;
      pseudo?: string;
      prop: string;
      value: string;
      deltaE: number;
      hue: number;
      alpha: number;
      origin?: string;
    }[] = [];
    const excused = (el: Element) =>
      el.matches(STATE) || (allow ? el.matches(allow) : false);
    const judge = (
      el: Element,
      owner: Element,
      prop: string,
      value: string,
      pseudo?: string,
    ) => {
      const colour = parseColour(value);
      const near = nearAmber(colour, against);
      if (!near || excused(owner)) return;
      offenders.push({
        path: pathOf(el),
        pseudo,
        prop,
        value,
        deltaE: Math.round(near.deltaE * 10) / 10,
        hue: Math.round(near.hue),
        alpha: colour!.a,
        origin: owner === el ? undefined : pathOf(owner),
      });
    };
    const boxChecks = (
      el: Element,
      cs: CSSStyleDeclaration,
      pseudo?: string,
    ) => {
      judge(el, el, "background-color", cs.backgroundColor, pseudo);
      // Display ink: a gradient clipped to the glyphs is type, not a box.
      if (
        cs.backgroundImage &&
        cs.backgroundImage !== "none" &&
        !textClipped(cs)
      )
        for (const t of tokens(cs.backgroundImage))
          judge(el, el, "background-image", t, pseudo);
      for (const side of ["top", "right", "bottom", "left"]) {
        const width = parseFloat(cs.getPropertyValue(`border-${side}-width`));
        const style = cs.getPropertyValue(`border-${side}-style`);
        if (width > 0 && style !== "none" && style !== "hidden")
          judge(
            el,
            el,
            `border-${side}-color`,
            cs.getPropertyValue(`border-${side}-color`),
            pseudo,
          );
      }
      if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0)
        judge(el, el, "outline-color", cs.outlineColor, pseudo);
      if (cs.boxShadow && cs.boxShadow !== "none")
        for (const t of tokens(cs.boxShadow))
          judge(el, el, "box-shadow", t, pseudo);
    };
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      const tag = el.tagName;
      const ownText = hasOwnText(el);
      if (ownText && !(el instanceof SVGElement))
        judge(el, originOf(el, "color"), "color", cs.color);
      if (ownText && cs.textDecorationLine !== "none")
        judge(el, el, "text-decoration-color", cs.textDecorationColor);
      boxChecks(el, cs);
      if (el instanceof SVGElement) {
        if (SHAPES.has(tag)) {
          if (cs.fill !== "none" && parseFloat(cs.fillOpacity) > 0)
            judge(el, originOf(el, "fill"), "fill", cs.fill);
          if (
            cs.stroke !== "none" &&
            parseFloat(cs.strokeWidth) > 0 &&
            parseFloat(cs.strokeOpacity) > 0
          )
            judge(el, originOf(el, "stroke"), "stroke", cs.stroke);
        }
        if (tag === "stop")
          judge(el, el, "stop-color", cs.getPropertyValue("stop-color"));
      }
      for (const pseudo of ["::before", "::after"]) {
        const ps = getComputedStyle(el, pseudo);
        if (!ps.content || ps.content === "none" || ps.content === "normal")
          continue;
        if (
          ps.display === "none" ||
          ps.visibility === "hidden" ||
          ps.opacity === "0"
        )
          continue;
        boxChecks(el, ps, pseudo);
        if (ps.content !== '""' && ps.content !== "''")
          judge(
            el,
            ps.color === cs.color ? originOf(el, "color") : el,
            "color",
            ps.color,
            pseudo,
          );
      }
    }
    // One line per element, property and side.
    const seen = new Set<string>();
    return offenders.filter((o) => {
      const key = `${o.path}|${o.pseudo ?? ""}|${o.prop}|${o.value}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /* ---- Ember chrome on data (docs/COSMIC.md, the LOCK rule) -------------
     Ember, flare, gold and ember text decorate chrome; they never paint a
     categorical series, a state or an availability word. Ember-family is
     the cursor scan's window around any of those stops. The cream cursor
     sits inside gold's window (ΔE 7.9), and D-5 lets it mark a selected
     series, a ring or a primary fill, so a colour nearer to the cursor
     than to every chrome stop is left to the cursor scan, which judges it
     against the state rules (a cream "unavailable" word still fails there,
     because [data-state] is not a STATE). Gold itself is nearer to gold,
     so a gold box on data still fails here. */
  const CHROME_FALLBACK: Record<string, string> = {
    "--ember": "#ff7a1a",
    "--flare": "#ff8a22",
    "--gold": "#ffb057",
    "--ember-text": "#ff8f3a",
  };
  function chromeStops(): Colour[] {
    const root = getComputedStyle(document.documentElement);
    return Object.entries(CHROME_FALLBACK)
      .map(([name, fallback]) =>
        parseColour(root.getPropertyValue(name).trim() || fallback),
      )
      .filter((c): c is Colour => Boolean(c && c.a > 0));
  }
  const DATA_MARKS =
    "[data-series], [data-ink], .ev-mark, [data-state], .cs-availability, .cs-unavailable";
  const NEVER_EXEMPT = "[data-state], .cs-availability, .cs-unavailable";

  function chromeOnDataScan(rootSelector: string) {
    const root = document.querySelector(rootSelector);
    if (!root)
      throw new Error(`chromeOnDataScan: no element matches ${rootSelector}`);
    const stops = chromeStops();
    const cursor = accents().map(oklab);
    const nearestCursor = (c: Colour) => {
      const lab = oklab(c);
      return Math.min(
        Infinity,
        ...cursor.map(
          (a) => 100 * Math.hypot(lab[0] - a[0], lab[1] - a[1], lab[2] - a[2]),
        ),
      );
    };
    const offenders: {
      path: string;
      prop: string;
      value: string;
      deltaE: number;
      hue: number;
    }[] = [];
    const marks = new Set<Element>();
    for (const mark of [root, ...root.querySelectorAll(DATA_MARKS)])
      if (mark.matches(DATA_MARKS))
        for (const el of [mark, ...mark.querySelectorAll("*")]) marks.add(el);
    for (const el of marks) {
      if (!visible(el)) continue;
      // A single-series count meter may be ember; a state never is.
      const mark = el.closest(DATA_MARKS)!;
      if (el.closest("[data-single-series]") && !mark.closest(NEVER_EXEMPT))
        continue;
      const cs = getComputedStyle(el);
      const judge = (prop: string, value: string) => {
        const colour = parseColour(value);
        const near = nearAmber(colour, stops);
        // The cursor, not chrome: the cursor scan judges it.
        if (near && colour && nearestCursor(colour) < near.deltaE) return;
        if (near)
          offenders.push({
            path: pathOf(el),
            prop,
            value,
            deltaE: Math.round(near.deltaE * 10) / 10,
            hue: Math.round(near.hue),
          });
      };
      if (hasOwnText(el) && !(el instanceof SVGElement))
        judge("color", cs.color);
      judge("background-color", cs.backgroundColor);
      if (cs.backgroundImage !== "none" && !textClipped(cs))
        for (const t of tokens(cs.backgroundImage))
          judge("background-image", t);
      for (const side of ["top", "right", "bottom", "left"])
        if (
          parseFloat(cs.getPropertyValue(`border-${side}-width`)) > 0 &&
          !["none", "hidden"].includes(
            cs.getPropertyValue(`border-${side}-style`),
          )
        )
          judge(
            `border-${side}-color`,
            cs.getPropertyValue(`border-${side}-color`),
          );
      if (el instanceof SVGElement && SHAPES.has(el.tagName)) {
        if (cs.fill !== "none" && parseFloat(cs.fillOpacity) > 0)
          judge("fill", cs.fill);
        if (
          cs.stroke !== "none" &&
          parseFloat(cs.strokeWidth) > 0 &&
          parseFloat(cs.strokeOpacity) > 0
        )
          judge("stroke", cs.stroke);
      }
    }
    const seen = new Set<string>();
    return offenders.filter((o) => {
      const key = `${o.path}|${o.prop}|${o.value}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /* ---- A cursor is never colour alone (WCAG 1.4.1, forced colours) -------
     Each visible state element must also carry a shape: an outline or ring
     of 2px or more, an edge or bar of 2px or more (a border side, an inset
     shadow edge, a pseudo-element), the bracket arms, an underline of 2px
     or more, an inverted fill (dark ink on a light block), or a
     [data-cursor] reticle inside it. A shadow counts only when it is hard
     (no blur): a soft drop shadow or a glow is depth, not a shape, and the
     site's --shadow on a colour-only state would otherwise pass. */
  const px = (value: string) => parseFloat(value) || 0;
  function shadowCue(shadow: string) {
    if (!shadow || shadow === "none") return false;
    // Split layers on commas outside parentheses.
    const layers = shadow.split(/,(?![^(]*\))/);
    return layers.some((layer) => {
      const colour = parseColour((layer.match(TOKEN) ?? [""])[0]);
      if (!colour || colour.a <= 0) return false;
      const lengths = (layer.replace(TOKEN, "").match(/-?[\d.]+px/g) ?? []).map(
        (v) => Math.abs(parseFloat(v)),
      );
      const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
      return blur === 0 && Math.max(x, y, spread) >= 2;
    });
  }
  function boxCue(cs: CSSStyleDeclaration) {
    if (cs.outlineStyle !== "none" && px(cs.outlineWidth) >= 2)
      return "outline";
    for (const side of ["top", "right", "bottom", "left"])
      if (
        px(cs.getPropertyValue(`border-${side}-width`)) >= 2 &&
        !["none", "hidden"].includes(
          cs.getPropertyValue(`border-${side}-style`),
        )
      )
        return `border-${side}`;
    if (shadowCue(cs.boxShadow)) return "ring or edge";
    const gradients = (cs.backgroundImage.match(/linear-gradient\(/g) ?? [])
      .length;
    if (gradients >= 8 && !textClipped(cs)) return "bracket arms";
    if (
      cs.textDecorationLine.includes("underline") &&
      px(cs.textDecorationThickness) >= 2
    )
      return "underline";
    return "";
  }
  function inverted(cs: CSSStyleDeclaration) {
    const bg = parseColour(cs.backgroundColor);
    const fg = parseColour(cs.color);
    if (!bg || !fg || bg.a < 0.95) return false;
    return luminance(bg) > luminance(fg) && ratio(bg, fg) >= 4.5;
  }
  function pseudoCue(el: Element) {
    for (const pseudo of ["::before", "::after"]) {
      const ps = getComputedStyle(el, pseudo);
      if (!ps.content || ps.content === "none" || ps.content === "normal")
        continue;
      if (
        ps.display === "none" ||
        ps.visibility === "hidden" ||
        ps.opacity === "0"
      )
        continue;
      const painted =
        (parseColour(ps.backgroundColor)?.a ?? 0) > 0 ||
        ps.backgroundImage !== "none" ||
        boxCue(ps) !== "";
      const w = px(ps.width);
      const h = px(ps.height);
      if (painted && (w >= 2 || h >= 2)) return `${pseudo} bar`;
    }
    return "";
  }
  /** The filled pill that slides under the chosen button of a row. */
  function slidingPill(el: Element) {
    const row = el.parentElement?.closest(
      '.has-sliding-indicator:is([data-indicator="placed"], [data-indicator="ready"])',
    );
    if (!row) return "";
    const pill = getComputedStyle(row, "::after");
    const [fill, ink] = [
      parseColour(pill.backgroundColor),
      parseColour(getComputedStyle(el).color),
    ];
    return fill &&
      ink &&
      fill.a >= 0.95 &&
      pill.opacity !== "0" &&
      px(pill.width) >= 2 &&
      ratio(fill, ink) >= 4.5
      ? "sliding pill"
      : "";
  }
  function cursorShape(rootSelector: string) {
    const root = document.querySelector(rootSelector);
    if (!root)
      throw new Error(`cursorShape: no element matches ${rootSelector}`);
    const bare: { path: string; state: string }[] = [];
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (!el.matches(STATE) || !visible(el)) continue;
      // The reticle itself is the shape.
      if (el.matches("[data-cursor]")) continue;
      const cs = getComputedStyle(el);
      const cue =
        boxCue(cs) ||
        pseudoCue(el) ||
        (inverted(cs) ? "inverted fill" : "") ||
        slidingPill(el) ||
        (el.querySelector("[data-cursor]") ? "reticle" : "");
      if (!cue)
        bare.push({
          path: pathOf(el),
          state:
            STATE.split(", ").find((selector) => el.matches(selector)) ?? "",
        });
    }
    return bare;
  }

  /* ---- Mono weights -------------------------------------------------------
     Plex Mono ships 400 and 700 only; any other weight is synthesised or
     falls back, and smears the instrument's strokes. */
  function weightAudit(rootSelector: string) {
    const root = document.querySelector(rootSelector);
    if (!root)
      throw new Error(`weightAudit: no element matches ${rootSelector}`);
    const found: { path: string; text: string; weight: string }[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || seen.has(parent) || !(node.textContent ?? "").trim())
        continue;
      seen.add(parent);
      if (!visible(parent)) continue;
      const cs = getComputedStyle(parent);
      const first = cs.fontFamily.split(",")[0].trim().replace(/["']/g, "");
      if (first !== "IBM Plex Mono") continue;
      if (cs.fontWeight !== "400" && cs.fontWeight !== "700")
        found.push({
          path: pathOf(parent),
          text: (node.textContent ?? "").trim().slice(0, 60),
          weight: cs.fontWeight,
        });
    }
    return found;
  }

  /** With an `ink` (a token's name), counts that one ink and its soft edge. */
  async function pngAmberPixels(png: string, ink = "") {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const sample = document.createElement("canvas");
    sample.width = image.naturalWidth;
    sample.height = image.naturalHeight;
    const context = sample.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const rgba = context.getImageData(0, 0, sample.width, sample.height).data;
    const against = accents();
    const one = ink
      ? parseColour(
          getComputedStyle(document.documentElement).getPropertyValue(ink),
        )
      : null;
    if (ink && !one) throw new Error(`amberPixels: no colour in ${ink}`);
    const isInk = (c: Colour, to: Colour) => {
      const [a, b] = [oklab(c), oklab(to)];
      return 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= 8;
    };
    const memo = new Map<number, boolean>();
    let count = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] === 0) continue;
      const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
      let near = memo.get(key);
      if (near === undefined) {
        const c = { r: rgba[i], g: rgba[i + 1], b: rgba[i + 2], a: 1 };
        near = one ? isInk(c, one) : Boolean(nearAmber(c, against));
        memo.set(key, near);
      }
      if (near) count += 1;
    }
    return count;
  }

  /* Contrast: the element's layers painted as the browser composites them
     (backgrounds under content, each group faded by its own opacity), over
     the white canvas. Flat colours only; background images are not read.
     Ink (text, fill, stroke, border) is drawn over the element's own
     background, so that background is part of what is behind it. A mark
     drawn by its own background (a legend dot, a count bar) is that
     background, so what is behind it starts at its parent. */
  type Premultiplied = { r: number; g: number; b: number; a: number };
  const pm = (c: Colour): Premultiplied => ({
    r: (c.r / 255) * c.a,
    g: (c.g / 255) * c.a,
    b: (c.b / 255) * c.a,
    a: c.a,
  });
  const over = (top: Premultiplied, bottom: Premultiplied): Premultiplied => ({
    r: top.r + bottom.r * (1 - top.a),
    g: top.g + bottom.g * (1 - top.a),
    b: top.b + bottom.b * (1 - top.a),
    a: top.a + bottom.a * (1 - top.a),
  });
  const scale = (p: Premultiplied, k: number): Premultiplied => ({
    r: p.r * k,
    g: p.g * k,
    b: p.b * k,
    a: p.a * k,
  });
  function paint(el: Element | null, fg: Colour | null): Colour {
    let layer: Premultiplied = fg ? pm(fg) : { r: 0, g: 0, b: 0, a: 0 };
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const bg = parseColour(cs.backgroundColor);
      if (bg && bg.a > 0) layer = over(layer, pm(bg));
      const opacity = parseFloat(cs.opacity);
      if (opacity < 1) layer = scale(layer, opacity);
    }
    const final = over(layer, { r: 1, g: 1, b: 1, a: 1 });
    return { r: final.r * 255, g: final.g * 255, b: final.b * 255, a: 1 };
  }
  const luminance = (c: Colour) =>
    0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a: Colour, b: Colour) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const hex = (c: Colour) =>
    `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

  /* Settling, for marks drawn by their own background. Only motion that can
     change the reading matters: what paint() and visible() read (a box's
     background colour, opacity, visibility and display) and what feeds a
     background colour (color through currentColor, color-scheme through
     light-dark(), a custom property through var()). The element and every
     ancestor are looked at, because a band fading behind a dot, or a row's
     colour easing under a currentColor dot, is as much a half-drawn picture
     as the dot itself. */
  const PAINTED =
    /^(?:background(?:-color)?|opacity|visibility|display|color|color-scheme|--.+)$/;
  const cssName = (p: string) =>
    p.startsWith("--") ? p : p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  function movesPaint(a: Animation) {
    if (a.playState !== "running" || !(a.effect instanceof KeyframeEffect))
      return false;
    // A transition moves one property and names it.
    if (a instanceof CSSTransition) return PAINTED.test(a.transitionProperty);
    // Chromium leaves custom properties out of a CSS animation's keyframes,
    // even beside the properties it does list, so a pulse of a var() that
    // feeds a background reads as no paint at all. What a CSS animation
    // lists can never rule it out.
    if (a instanceof CSSAnimation) return true;
    // A script animation lists exactly the keyframes it was given.
    return a.effect
      .getKeyframes()
      .some((k) => Object.keys(k).some((p) => PAINTED.test(cssName(p))));
  }
  const ends = (a: Animation) =>
    Number.isFinite(Number(a.effect?.getComputedTiming().endTime));
  function lineage(selector: string) {
    const nodes = new Set<Element>();
    for (const el of document.querySelectorAll(selector))
      for (let n: Element | null = el; n && !nodes.has(n); n = n.parentElement)
        nodes.add(n);
    return [...nodes];
  }
  const moving = (nodes: Element[]) =>
    nodes.flatMap((n) => n.getAnimations()).filter(movesPaint);

  /** Waits out every transition or finite animation that is still moving
      what the matches and their ancestors paint, for at most `budget` ms. */
  async function settle(selector: string, budget = 3000) {
    const deadline = performance.now() + budget;
    for (;;) {
      const left = deadline - performance.now();
      // Re-read each round: a finished transition can hand over to another.
      const finite = moving(lineage(selector)).filter(ends);
      if (!finite.length || left <= 0) return;
      let timer = 0;
      await Promise.race([
        // A cancelled animation rejects `finished`; it has stopped all the same.
        Promise.all(finite.map((a) => a.finished.catch(() => undefined))),
        new Promise((resolve) => (timer = window.setTimeout(resolve, left))),
      ]);
      clearTimeout(timer);
    }
  }

  /* Whatever still moves after settle() (an endless pulse, or one that
     outlasted the budget) is lifted off its element for one synchronous read
     and put back before the page can draw a frame: the animation keeps its
     time and its CSS ownership, and no transition starts. */
  function withoutMotion<T>(nodes: Element[], read: () => T): T {
    const lifted: [KeyframeEffect, Element][] = [];
    for (const a of moving(nodes)) {
      const effect = a.effect as KeyframeEffect;
      if (!effect.target) continue;
      lifted.push([effect, effect.target]);
      effect.target = null;
    }
    try {
      return read();
    } finally {
      for (const [effect, target] of lifted) effect.target = target;
    }
  }

  function contrastOf(
    selector: string,
    part: "text" | "fill" | "stroke" | "border" | "background",
  ) {
    const items: { path: string; ratio: number; fg: string; bg: string }[] = [];
    const measure = () => {
      for (const el of document.querySelectorAll(selector)) {
        if (!visible(el)) continue;
        const cs = getComputedStyle(el);
        let value = cs.color;
        let alpha = 1;
        if (part === "fill") {
          value = cs.fill;
          alpha = parseFloat(cs.fillOpacity);
        } else if (part === "stroke") {
          value = cs.stroke;
          alpha = parseFloat(cs.strokeOpacity);
        } else if (part === "border") {
          const side = ["top", "right", "bottom", "left"].find(
            (s) => parseFloat(cs.getPropertyValue(`border-${s}-width`)) > 0,
          );
          value = side
            ? cs.getPropertyValue(`border-${side}-color`)
            : "transparent";
        } else if (part === "background") value = cs.backgroundColor;
        const fg = parseColour(value);
        if (!fg) continue;
        // Ink sits on the element's own background; a background mark is
        // that background, over whatever its ancestors paint (see paint()).
        const own = part === "background";
        const drawn = own
          ? paint(el, null)
          : paint(el, {
              ...fg,
              a: fg.a * (Number.isFinite(alpha) ? alpha : 1),
            });
        const behind = paint(own ? el.parentElement : el, null);
        items.push({
          path: pathOf(el),
          ratio: Math.round(ratio(drawn, behind) * 100) / 100,
          fg: hex(drawn),
          bg: hex(behind),
        });
      }
    };
    if (part === "background") withoutMotion(lineage(selector), measure);
    else measure();
    return {
      min: items.length ? Math.min(...items.map((i) => i.ratio)) : NaN,
      items,
    };
  }

  const grow = (r: DOMRect | Rect, by: number): Rect => ({
    left: r.left - by,
    top: r.top - by,
    right: r.right + by,
    bottom: r.bottom + by,
  });
  const HIDDEN_TEXT = ".sr-only, .visually-hidden, [hidden]";

  function textBoxes(
    root: Element,
    texts: string,
    halo: number,
    ground: string,
  ) {
    const boxes: {
      container: Element;
      node: Node;
      text: string;
      rect: Rect;
    }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? "").trim();
      const parent = node.parentElement;
      if (!text || !parent || !visible(parent)) continue;
      if (parent.closest(HIDDEN_TEXT)) continue;
      if (parent.closest("style, script, title, desc")) continue;
      if (ground && parent.closest(ground)) continue;
      const container = texts ? parent.closest(texts) : parent;
      if (!container || !root.contains(container)) continue;
      let rects: (DOMRect | Rect)[];
      if (parent instanceof SVGElement)
        rects = [parent.getBoundingClientRect()];
      else {
        const range = document.createRange();
        range.selectNodeContents(node);
        rects = [...range.getClientRects()];
      }
      for (const r of rects)
        if (r.right - r.left > 0 && r.bottom - r.top > 0)
          boxes.push({
            container,
            node,
            text: text.slice(0, 60),
            rect: grow(r, halo),
          });
    }
    return boxes;
  }

  function overlaps(
    rootSelector: string,
    o: {
      marks?: string;
      texts?: string;
      halo?: number;
      markGrow?: number;
      sameControl?: string;
      ground?: string;
      tolerance?: number;
    },
  ) {
    const root = document.querySelector(rootSelector);
    if (!root) throw new Error(`overlaps: no element matches ${rootSelector}`);
    const tolerance = o.tolerance ?? 0.5;
    const ground = o.ground ?? "";
    const texts = textBoxes(root, o.texts ?? "", o.halo ?? 0, ground);
    const marks = o.marks
      ? [...root.querySelectorAll(o.marks)]
          .filter((el) => visible(el) && !(ground && el.closest(ground)))
          .map((el) => ({
            el,
            rect: grow(el.getBoundingClientRect(), o.markGrow ?? 1),
          }))
          .filter(
            (m) =>
              m.rect.right - m.rect.left > 0 && m.rect.bottom - m.rect.top > 0,
          )
      : [];
    const control = (el: Element) =>
      o.sameControl ? el.closest(o.sameControl) : null;
    const hit = (a: Rect, b: Rect) => {
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return x > tolerance && y > tolerance ? { x, y } : null;
    };
    const pairs: {
      a: { kind: string; path: string; text?: string; rect: Rect };
      b: { kind: string; path: string; text?: string; rect: Rect };
      x: number;
      y: number;
    }[] = [];
    for (const m of marks)
      for (const t of texts) {
        if (m.el.contains(t.node)) continue;
        const cm = control(m.el);
        if (cm && cm === control(t.container)) continue;
        const h = hit(m.rect, t.rect);
        if (h)
          pairs.push({
            a: { kind: "mark", path: pathOf(m.el), rect: m.rect },
            b: {
              kind: "text",
              path: pathOf(t.container),
              text: t.text,
              rect: t.rect,
            },
            ...h,
          });
      }
    for (let i = 0; i < texts.length; i++)
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i];
        const b = texts[j];
        if (a.container === b.container) continue;
        if (
          a.container.contains(b.container) ||
          b.container.contains(a.container)
        )
          continue;
        const ca = control(a.container);
        if (ca && ca === control(b.container)) continue;
        const h = hit(a.rect, b.rect);
        if (h)
          pairs.push({
            a: {
              kind: "text",
              path: pathOf(a.container),
              text: a.text,
              rect: a.rect,
            },
            b: {
              kind: "text",
              path: pathOf(b.container),
              text: b.text,
              rect: b.rect,
            },
            ...h,
          });
      }
    return pairs;
  }

  // offsetWidth is rounded to a whole pixel, so the rendered/layout ratio
  // reads a fraction below 1 for any untransformed box of fractional width
  // (12px text in a 21.6px chip measured 11.7px). Only a box that is
  // actually scaled, by itself or an ancestor, takes the ratio.
  function scaledBox(el: Element) {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.transform !== "none" || cs.scale !== "none") return true;
      const zoom = parseFloat(cs.getPropertyValue("zoom") || "1");
      if (Number.isFinite(zoom) && zoom !== 1) return true;
    }
    return false;
  }

  function textFloor(rootSelector: string, min = 12) {
    const root = document.querySelector(rootSelector);
    if (!root) throw new Error(`textFloor: no element matches ${rootSelector}`);
    const small: { path: string; text: string; size: number }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? "").trim();
      const parent = node.parentElement;
      if (!text || !parent || !visible(parent)) continue;
      if (
        parent.closest(HIDDEN_TEXT) ||
        parent.closest("style, script, title, desc")
      )
        continue;
      // Glyph art: 8px ramp characters, decoration only, hidden from
      // assistive technology (docs/COSMIC.md, type).
      if (parent.closest('[data-glyph-art][aria-hidden="true"]')) continue;
      const fontSize = parseFloat(getComputedStyle(parent).fontSize);
      let size = fontSize;
      if (parent instanceof SVGGraphicsElement) {
        const m = parent.getScreenCTM();
        if (m) size = fontSize * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
      } else if (
        parent instanceof HTMLElement &&
        parent.offsetWidth > 0 &&
        scaledBox(parent)
      ) {
        size =
          fontSize *
          (parent.getBoundingClientRect().width / parent.offsetWidth);
      }
      if (size < min - 0.01)
        small.push({
          path: pathOf(parent),
          text: text.slice(0, 60),
          size: Math.round(size * 100) / 100,
        });
    }
    return small;
  }

  const INTERACTIVE = [
    "a[href]",
    "button",
    "input:not([type='hidden'])",
    "select",
    "textarea",
    "summary",
    "[role='button']",
    "[role='link']",
    "[role='checkbox']",
    "[role='radio']",
    "[role='tab']",
    "[role='switch']",
    "[role='slider']",
    "[role='option']",
    "[role='menuitem']",
    "[tabindex]:not([tabindex='-1'])",
  ].join(", ");

  function targets(rootSelector: string, exempt = "", min = 24) {
    const root = document.querySelector(rootSelector);
    if (!root) throw new Error(`targets: no element matches ${rootSelector}`);
    const small: {
      path: string;
      name: string;
      width: number;
      height: number;
    }[] = [];
    for (const el of [root, ...root.querySelectorAll(INTERACTIVE)]) {
      if (!el.matches(INTERACTIVE) || !visible(el)) continue;
      if (exempt && el.matches(exempt)) continue;
      // WCAG 2.5.8's inline exception: a link inside a sentence.
      if (
        el.tagName === "A" &&
        getComputedStyle(el).display === "inline" &&
        el.parentElement &&
        [...el.parentElement.childNodes].some(
          (n) => n.nodeType === 3 && (n.textContent ?? "").trim(),
        )
      )
        continue;
      const r = el.getBoundingClientRect();
      if (r.width < min - 0.5 || r.height < min - 0.5)
        small.push({
          path: pathOf(el),
          name: (el.getAttribute("aria-label") ?? el.textContent ?? "")
            .trim()
            .slice(0, 60),
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10,
        });
    }
    return small;
  }

  function focusState() {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    let opacity = 1;
    for (let n: Element | null = el; n; n = n.parentElement)
      opacity *= parseFloat(getComputedStyle(n).opacity);
    const cs = getComputedStyle(el);
    const outline = {
      style: cs.outlineStyle,
      width: parseFloat(cs.outlineWidth) || 0,
      color: cs.outlineColor,
    };
    const r = el.getBoundingClientRect();
    const bar = document.querySelector(".topbar");
    const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
    return {
      path: pathOf(el),
      name: (el.getAttribute("aria-label") ?? el.textContent ?? "")
        .trim()
        .slice(0, 60),
      opacity: Math.round(opacity * 1000) / 1000,
      outline,
      boxShadow: cs.boxShadow,
      ring:
        (outline.style !== "none" && outline.width > 0) ||
        cs.boxShadow !== "none",
      rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      belowTopBar: r.top >= barBottom - 0.5,
    };
  }

  const frame = () =>
    new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  function probeValue(probe: {
    selector: string;
    kind?: string;
    attr?: string;
  }) {
    const els = [...document.querySelectorAll(probe.selector)];
    return els
      .map((el) => {
        if (probe.kind === "attr")
          return el.getAttribute(probe.attr ?? "data-frame");
        if (probe.kind === "canvas")
          return el instanceof HTMLCanvasElement ? el.toDataURL() : "";
        return el.textContent ?? "";
      })
      .join("␞");
  }

  /** What reduced motion must hold after a step (I-12). */
  async function reducedCheck(
    probes: { selector: string; kind?: string; attr?: string }[],
    closed: string,
  ) {
    const failures: string[] = [];
    await frame();
    await frame();
    const running = document
      .getAnimations()
      .filter((a) => a.playState === "running");
    for (const a of running) {
      const target = (a.effect as KeyframeEffect | null)?.target ?? null;
      const name = (a as CSSAnimation).animationName ?? a.id ?? "animation";
      failures.push(`running animation "${name}" on ${pathOf(target)}`);
    }
    for (const el of document.querySelectorAll(
      "[data-reveal], .reveal-in, .reveal-pending",
    ))
      if (getComputedStyle(el).opacity !== "1")
        failures.push(
          `revealed block at opacity ${getComputedStyle(el).opacity}: ${pathOf(el)}`,
        );
    const still = probes.filter((p) => p.kind !== "screenshot");
    const first = still.map(probeValue);
    await frame();
    const second = still.map(probeValue);
    await frame();
    const third = still.map(probeValue);
    still.forEach((p, i) => {
      if (first[i] !== second[i] || second[i] !== third[i])
        failures.push(
          `probe ${p.selector} (${p.kind ?? "text"}) changed over three frames`,
        );
    });
    if (closed)
      for (const el of document.querySelectorAll(closed)) {
        const open =
          el instanceof HTMLDialogElement
            ? el.open
            : el.isConnected && visible(el);
        if (open)
          failures.push(
            `still open a frame after it was closed: ${pathOf(el)}`,
          );
      }
    for (const el of document.querySelectorAll("dialog[open][data-leaving]"))
      failures.push(`dialog waiting to leave: ${pathOf(el)}`);
    return failures;
  }

  async function sample(
    src: string,
    every: number,
    duration: number,
    arg: unknown,
    triggerSrc: string,
  ) {
    const fn = new Function(`return (${src})`)() as (arg: unknown) => unknown;
    const trigger = triggerSrc
      ? (new Function(`return (${triggerSrc})`)() as (arg: unknown) => unknown)
      : null;
    // Finite ambient decoration (a title cursor's three blinks, the top
    // bar's two scan passes) is not what a stillness sample is about: while
    // it plays inside its arrival window (D-4: at rest, 14 s after an
    // arrival, every page is still) it is hidden for the sample and
    // restored after. Only a [data-ambient] element with a running, finite
    // animation that started less than 14 s ago is hidden: an endless one,
    // one still playing after the window, or a script that moves it frame
    // by frame is never masked, so the sample sees it and fails. A page
    // with nothing to mask is never restyled.
    const ARRIVAL_WINDOW = 14000;
    const now = Number(document.timeline.currentTime ?? performance.now());
    const hosts = new Set<Element>();
    for (const a of document.getAnimations()) {
      const effect = a.effect as KeyframeEffect | null;
      const host = effect?.target?.closest("[data-ambient]");
      if (!effect || !host || a.playState !== "running") continue;
      const end = Number(effect.getComputedTiming().endTime);
      const started = a.startTime == null ? now : Number(a.startTime);
      if (Number.isFinite(end) && now - started < ARRIVAL_WINDOW)
        hosts.add(host);
    }
    let mask: HTMLStyleElement | null = null;
    if (hosts.size) {
      for (const host of hosts) host.setAttribute("data-audit-ambient", "");
      mask = document.createElement("style");
      mask.dataset.auditAmbientMask = "";
      mask.textContent =
        "[data-audit-ambient], [data-audit-ambient]::before, [data-audit-ambient]::after { visibility: hidden !important; }";
      document.head.append(mask);
    }
    try {
      if (trigger) await trigger(arg);
      const start = performance.now();
      const samples: { t: number; value: unknown }[] = [];
      for (;;) {
        const t = performance.now() - start;
        samples.push({ t: Math.round(t), value: await fn(arg) });
        if (t >= duration) break;
        if (every <= 17) await frame();
        else await new Promise((resolve) => setTimeout(resolve, every));
      }
      return samples;
    } finally {
      mask?.remove();
      for (const host of hosts) host.removeAttribute("data-audit-ambient");
    }
  }

  return {
    parseColour,
    nearAmber: (c: Colour) => nearAmber(c, accents()),
    accents,
    amberScan,
    chromeOnDataScan,
    cursorShape,
    weightAudit,
    pngAmberPixels,
    settle,
    contrastOf,
    overlaps,
    textFloor,
    targets,
    focusState,
    reducedCheck,
    probeValue,
    frame,
    sample,
    pathOf,
  };
}

type AuditLib = ReturnType<typeof auditLib>;
type AuditWindow = Window & { __unibenchAudit?: AuditLib };

/** Installs the in-page library once per document. */
async function lib(page: Page) {
  await page.evaluate((src) => {
    const w = window as AuditWindow;
    if (!w.__unibenchAudit)
      w.__unibenchAudit = new Function(`return (${src})()`)();
  }, auditLib.toString());
}

/* ---- Exports ------------------------------------------------------------- */

/** Any CSS Color 4 string as the browser draws it: sRGB 0–255, alpha 0–1 (null if not a colour). */
export async function toSrgb(page: Page, css: string): Promise<RGBA | null> {
  await lib(page);
  return page.evaluate(
    (css) => (window as AuditWindow).__unibenchAudit!.parseColour(css),
    css,
  );
}

/**
 * The amber rule (I-10) over `rootSelector`: every element and its ::before
 * and ::after; colour, background colour and every gradient stop, each drawn
 * border, outline, decoration, SVG fill, stroke and stop colour, and box
 * shadow. A near-amber value passes only when the element carrying it (or the
 * element an inherited colour comes from) is a state: focus-visible, the
 * current place, a pressed or selected control, a selected row, the primary
 * action, a checked input, or a selector the unit declares in `allow`.
 */
export async function amberScan(
  page: Page,
  rootSelector: string,
  options: { allow?: string | string[] } = {},
): Promise<AmberOffender[]> {
  await lib(page);
  const allow = Array.isArray(options.allow)
    ? options.allow.join(", ")
    : (options.allow ?? "");
  return page.evaluate(
    ([root, allow]) =>
      (window as AuditWindow).__unibenchAudit!.amberScan(root, allow),
    [rootSelector, allow] as const,
  ) as Promise<AmberOffender[]>;
}

/**
 * Ember chrome on data (docs/COSMIC.md): every data mark ([data-series],
 * [data-ink], .ev-mark), state ([data-state]) and availability word
 * (.cs-availability, .cs-unavailable) under `rootSelector`, descendants
 * included, whose fill, stroke, background, border or text colour sits in
 * the ember family (the cursor scan's window around --ember, --flare,
 * --gold or --ember-text). Marks inside [data-single-series] (an ember LCD
 * count) are exempt; states and availability never are.
 */
export async function chromeOnDataScan(
  page: Page,
  rootSelector: string,
): Promise<
  { path: string; prop: string; value: string; deltaE: number; hue: number }[]
> {
  await lib(page);
  return page.evaluate(
    (root) => (window as AuditWindow).__unibenchAudit!.chromeOnDataScan(root),
    rootSelector,
  );
}

/**
 * State elements (the cursor scan's STATE list) under `rootSelector` that
 * show their state by colour alone. Each must carry a shape as well: an
 * outline or ring ≥ 2px, an edge or bar ≥ 2px (border side, inset shadow,
 * pseudo-element), bracket arms, an underline ≥ 2px, an inverted fill, or a
 * [data-cursor] reticle child.
 */
export async function cursorShape(
  page: Page,
  rootSelector: string,
): Promise<{ path: string; state: string }[]> {
  await lib(page);
  return page.evaluate(
    (root) => (window as AuditWindow).__unibenchAudit!.cursorShape(root),
    rootSelector,
  );
}

/** Text set in IBM Plex Mono at a computed weight other than 400 or 700. */
export async function weightAudit(
  page: Page,
  rootSelector: string,
): Promise<{ path: string; text: string; weight: string }[]> {
  await lib(page);
  return page.evaluate(
    (root) => (window as AuditWindow).__unibenchAudit!.weightAudit(root),
    rootSelector,
  );
}

/**
 * Near-amber pixels in an element screenshot (canvas, WebGL or any element),
 * or, given a token's name, the pixels of that ink alone.
 */
export async function amberPixels(
  page: Page,
  target: Locator | string,
  ink = "",
): Promise<number> {
  const locator = typeof target === "string" ? page.locator(target) : target;
  const png = await locator.screenshot();
  await lib(page);
  return page.evaluate(
    ([b64, name]) =>
      (window as AuditWindow).__unibenchAudit!.pngAmberPixels(b64, name),
    [png.toString("base64"), ink],
  );
}

/**
 * Contrast of each matching element's drawn colour (text, SVG fill or
 * stroke, or its first drawn border) against what is painted behind it:
 * ancestor backgrounds composited through their alpha and opacity.
 *
 * `part: "background"` is for marks drawn with background-color (legend
 * dots, distribution and count bars): the element's own background, through
 * its alpha and opacity, against what its ancestors paint behind it (a dot in
 * a tinted band is measured against the band). It reads the picture settled:
 * transitions and finite animations on the mark or its ancestors are waited
 * out, endless ones are set aside for the read (see the header). A mark with
 * no background colour of its own (a gradient) reads as 1:1, as a border
 * part with no drawn side does.
 */
export async function contrastOf(
  page: Page,
  selector: string,
  options: { part?: ContrastPart } = {},
): Promise<{ min: number; items: ContrastItem[] }> {
  await lib(page);
  return page.evaluate(
    async ([selector, part]) => {
      const audit = (window as AuditWindow).__unibenchAudit!;
      if (part === "background") await audit.settle(selector);
      return audit.contrastOf(selector, part);
    },
    [selector, options.part ?? "text"] as [string, ContrastPart],
  );
}

/**
 * I-8 rectangle intersections inside `rootSelector`. Marks are boxes of the
 * `marks` elements grown by `markGrow` (1px by default); texts are each text
 * node's line boxes grown by `halo`, grouped by their nearest `texts`
 * container (every element with text when omitted). Returns every mark ∩
 * text and text ∩ text pair, except text inside the mark itself, two boxes of
 * one container, and pairs sharing a `sameControl` ancestor (a label and its
 * own count). Anything inside `ground` (aria-hidden ground) is skipped.
 */
export async function overlaps(
  page: Page,
  rootSelector: string,
  options: {
    marks?: string;
    texts?: string;
    halo?: number;
    markGrow?: number;
    sameControl?: string;
    ground?: string;
    tolerance?: number;
  } = {},
): Promise<OverlapPair[]> {
  await lib(page);
  return page.evaluate(
    ([root, o]) => (window as AuditWindow).__unibenchAudit!.overlaps(root, o),
    [rootSelector, options] as const,
  ) as Promise<OverlapPair[]>;
}

/** Rendered text below `min` px (12 by default), aria-hidden SVG text included. */
export async function textFloor(
  page: Page,
  rootSelector: string,
  options: { min?: number } = {},
): Promise<{ path: string; text: string; size: number }[]> {
  await lib(page);
  return page.evaluate(
    ([root, min]) =>
      (window as AuditWindow).__unibenchAudit!.textFloor(root, min),
    [rootSelector, options.min ?? 12] as const,
  );
}

/** Interactive elements under 24×24 (inline links in a sentence are exempt, as in WCAG 2.5.8). */
export async function targets(
  page: Page,
  rootSelector: string,
  options: { exempt?: string; min?: number } = {},
): Promise<{ path: string; name: string; width: number; height: number }[]> {
  await lib(page);
  return page.evaluate(
    ([root, exempt, min]) =>
      (window as AuditWindow).__unibenchAudit!.targets(root, exempt, min),
    [rootSelector, options.exempt ?? "", options.min ?? 24] as const,
  );
}

/**
 * Presses Tab `tabs` times; after one frame per press, reports the focused
 * element's effective opacity (its own and every ancestor's), its ring, and
 * whether it sits below the sticky top bar.
 */
export async function focusAudit(
  page: Page,
  options: { tabs: number },
): Promise<(FocusStep | null)[]> {
  const steps: (FocusStep | null)[] = [];
  for (let i = 0; i < options.tabs; i++) {
    await page.keyboard.press("Tab");
    await lib(page);
    steps.push(
      await page.evaluate(async () => {
        const audit = (window as AuditWindow).__unibenchAudit!;
        await audit.frame();
        return audit.focusState();
      }),
    );
  }
  return steps;
}

async function setReduced(page: Page, mode: "os" | "switch" | "off") {
  await page.emulateMedia({
    reducedMotion:
      mode === "os" ? "reduce" : mode === "switch" ? "no-preference" : null,
  });
  await page.evaluate((on) => {
    const root = document.documentElement;
    try {
      if (on) localStorage.setItem("unibench-motion", "reduced");
      else localStorage.removeItem("unibench-motion");
    } catch {
      /* A page without storage (a fixture) keeps the attribute only. */
    }
    if (on) root.dataset.motion = "reduced";
    else delete root.dataset.motion;
    root.classList.toggle("motion-reduced", on);
    window.dispatchEvent(new Event("unibench:motion"));
  }, mode === "switch");
}

/**
 * Runs an interaction under both reduced-motion paths: the OS query
 * (emulated) and the dashboard's switch (<html data-motion="reduced"
 * class="motion-reduced">, also stored so a navigation inside `run` keeps
 * it). `run` receives a checkpoint to call after each step; after each step
 * and at the end it asserts that no animation is running, every revealed
 * block is at opacity 1, each probe is unchanged over three frames, and any
 * element passed as `closed` (a dialog the step closed) is closed a frame
 * later. Throws with every failure, per path.
 */
export async function reducedMotionPass(
  page: Page,
  run: (checkpoint: Checkpoint, mode: "os" | "switch") => Promise<void>,
  options: { probes?: MotionProbe[] } = {},
): Promise<void> {
  const probes = options.probes ?? [];
  for (const mode of ["os", "switch"] as const) {
    await setReduced(page, mode);
    const failures: string[] = [];
    const checkpoint: Checkpoint = async (label = "step", o = {}) => {
      await lib(page);
      const found = await page.evaluate(
        ([probes, closed]) =>
          (window as AuditWindow).__unibenchAudit!.reducedCheck(probes, closed),
        [probes, o.closed ?? ""] as const,
      );
      // Screenshot probes are compared here: three captures, a frame apart.
      // Nothing is masked: under reduced motion ambient decoration must be
      // still too, so an effect that ignores the preference shows up here.
      for (const probe of probes.filter((p) => p.kind === "screenshot")) {
        const shots: string[] = [];
        for (let i = 0; i < 3; i++) {
          shots.push(
            (await page.locator(probe.selector).first().screenshot()).toString(
              "base64",
            ),
          );
          await page.evaluate(() =>
            (window as AuditWindow).__unibenchAudit!.frame(),
          );
        }
        if (shots[0] !== shots[1] || shots[1] !== shots[2])
          found.push(
            `probe ${probe.selector} (screenshot) changed over three frames`,
          );
      }
      failures.push(...found.map((f) => `${label}: ${f}`));
    };
    try {
      await run(checkpoint, mode);
      await checkpoint("end");
    } finally {
      await setReduced(page, "off");
    }
    if (failures.length)
      throw new Error(
        `reducedMotionPass (${mode === "os" ? "system query" : "Reduce motion switch"}):\n  ${failures.join("\n  ")}`,
      );
  }
}

/**
 * Samples `fn` in the page every `every` ms (every frame at 16) for `for` ms,
 * starting right after the optional in-page `trigger`. `fn` and `trigger`
 * run in the page and receive `arg`; values must be serialisable.
 */
export async function sampleFrames<T, A = undefined>(
  page: Page,
  fn: (arg: A) => T | Promise<T>,
  options: {
    every?: number;
    for?: number;
    arg?: A;
    trigger?: (arg: A) => unknown;
  } = {},
): Promise<{ t: number; value: T }[]> {
  await lib(page);
  return page.evaluate(
    ([src, every, duration, arg, triggerSrc]) =>
      (window as AuditWindow).__unibenchAudit!.sample(
        src,
        every,
        duration,
        arg,
        triggerSrc,
      ),
    [
      fn.toString(),
      options.every ?? 16,
      options.for ?? 1000,
      options.arg as unknown,
      options.trigger ? options.trigger.toString() : "",
    ] as const,
  ) as Promise<{ t: number; value: T }[]>;
}
