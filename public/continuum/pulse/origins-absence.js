/* Frontier Pulse · chapters 01-02, origins and absence. Owner: U4 origins-absence. Spec: .cache/pulse-design/PULSE-SPEC.md §6.1-§6.2.

   Origins: the report columns stand on the evidence horizon. Their labels,
   the dateline, the report index and the selected report's plane are laid
   out from the field's own frame (one pass over app.getFrame()), so the DOM
   and the canvas stay in register at every size. Absence: the split bar is a
   dimension line whose missing share is drawn by kind, from cellState. Every
   number here is counted from the snapshot; nothing is typed in. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  const { app, index, $, $$, make, on, watch, motionOff } = kit;
  const origins = $(".panel.origins");
  const absence = $(".panel.absence");
  if (!origins || !absence) return;

  const data = index.data;
  const sources = data.sources;
  const N = sources.length;
  const format = new Intl.NumberFormat("en");
  const cohort = kit.cohort();
  // The dashboard's own classifier (src/lib/cohort.ts); the same words and
  // the same four kinds everywhere, so a missing cell never merges or reads
  // as zero.
  const cellState =
    cohort?.cellState ||
    ((o) =>
      o.value !== null && Number.isFinite(o.value)
        ? "numeric"
        : o.displayValue === "Not numerically labeled"
          ? "unlabeled-chart-point"
          : String(o.displayValue).startsWith("N/A")
            ? "not-applicable"
            : "not-reported");
  const KINDS = ["numeric", "not-reported", "unlabeled-chart-point", "not-applicable"];
  const WORDS = {
    numeric: "numeric",
    "not-reported": "not reported",
    "unlabeled-chart-point": "plotted without a number",
    "not-applicable": "not applicable",
  };

  // Dates print "1 Jun 2026", as the dashboard writes them (kit.fmtDate);
  // the dateline's shorter labels take their month names from it too.
  const parts = (iso) => {
    const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number);
    return y && m && d ? { y, m, d } : null;
  };
  const fullDate = (iso) => (parts(iso) ? kit.fmtDate(String(iso).slice(0, 10)) : "Undated");
  const MON = Array.from({ length: 12 }, (_, m) => kit.fmtDate(`2000-${String(m + 1).padStart(2, "0")}-01`).split(" ")[1]);
  const WORD_NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const inWords = (n) => WORD_NUMBERS[n] || format.format(n);
  const ordinal = (id) => kit.ordinal(id);
  const px = (n) => `${Math.round(n * 10) / 10}px`;
  // A place written for Origins lives on the element it places (the
  // caption, the links, the plane...), not on the chapter: a custom
  // property set on the chapter is inherited by its whole subtree, so each
  // write would restyle all of it, and trying a layout means many writes.
  const VAR_HOME = new Map();
  const setVar = (el, name, value) => {
    const at = (el === origins && VAR_HOME.get(name)) || el;
    if (at.style.getPropertyValue(name) !== value) at.style.setProperty(name, value);
  };
  const getVar = (name) => (VAR_HOME.get(name) || origins).style.getPropertyValue(name);
  const SVG = "http://www.w3.org/2000/svg";
  // The evidence mark of the dashboard's EvidenceMark (12 px): filled =
  // numeric, hollow = not reported, dashed = plotted without a number,
  // slashed = not applicable, dotted = nothing captured.
  function evMark(state, size = 12) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "ev-mark");
    svg.setAttribute("data-state", state);
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const stroke = 1.5, inset = stroke / 2, edge = size - stroke;
    const rect = document.createElementNS(SVG, "rect");
    for (const [k, v] of Object.entries({ x: inset, y: inset, width: edge, height: edge, rx: 1, "stroke-width": stroke })) rect.setAttribute(k, v);
    if (state === "unlabeled-chart-point") rect.setAttribute("stroke-dasharray", "3 2");
    if (state === "absent") {
      rect.setAttribute("stroke-dasharray", "0.01 3");
      rect.setAttribute("stroke-linecap", "round");
    }
    svg.append(rect);
    if (state === "not-applicable") {
      const corner = inset + 1 * (1 - Math.SQRT1_2);
      const line = document.createElementNS(SVG, "line");
      for (const [k, v] of Object.entries({ x1: corner, y1: size - corner, x2: size - corner, y2: corner, "stroke-width": stroke, "stroke-linecap": "round" })) line.setAttribute(k, v);
      svg.append(line);
    }
    return svg;
  }

  /* ---- The snapshot, counted once. ---------------------------------------- */
  // Every observation's report slot (capture order), and each report's cells
  // by kind, configurations and evaluations.
  const slotOf = new Int16Array(data.observations.length);
  const stats = new Map(sources.map((s) => [s.id, { total: 0, models: new Set(), evals: new Set(), kinds: Object.fromEntries(KINDS.map((k) => [k, 0])) }]));
  const totals = Object.fromEntries(KINDS.map((k) => [k, 0]));
  data.observations.forEach((o, i) => {
    slotOf[i] = index.sourceOrder.get(o.sourceId) ?? -1;
    const s = stats.get(o.sourceId);
    const kind = cellState(o);
    totals[kind]++;
    if (!s) return;
    s.total++;
    s.kinds[kind]++;
    s.models.add(o.modelId);
    s.evals.add(o.benchmarkId);
  });
  const missingTotal = totals["not-reported"] + totals["unlabeled-chart-point"] + totals["not-applicable"];
  const undatedCount = sources.filter((s) => !parts(s.publishedAt)).length;
  const maxEvals = Math.max(1, ...[...stats.values()].map((s) => s.evals.size));
  const maxModels = Math.max(1, ...[...stats.values()].map((s) => s.models.size));
  const kindName = (s) => String(s.kind || "report").replace(/-/g, " ");

  /* ---- Motion helpers. ----------------------------------------------------- */
  // Every scripted motion here is finite and is finished at once when motion
  // turns off, from any of the four sources.
  const running = new Set();
  const animate = (el, frames, options) => {
    if (motionOff() || !el.animate) return null;
    const run = el.animate(frames, { fill: "backwards", ...options });
    running.add(run);
    run.finished.then(() => running.delete(run), () => running.delete(run));
    return run;
  };
  on("motion", ({ off }) => {
    if (!off) return;
    for (const run of [...running]) run.finish();
  });
  const EASE = () => kit.token("--ease-standard") || "cubic-bezier(0.2, 0, 0, 1)";
  const ms = (name, fallback) => parseFloat(kit.token(name)) || fallback;

  /* =========================================================================
     01 Origins
     ========================================================================= */
  const guides = $("#source-guides", origins);
  const deck = $("#source-deck", origins);
  const modes = $(".origin-modes", origins);
  const baseline = $(".section-baseline", origins);
  const landscape = $("#coverage-landscape", origins);
  const heading = $(".section-heading", origins);
  const phone = () => innerWidth <= 760;
  // A phone held sideways: phone width, and wider than tall.
  const sideways = () => phone() && innerWidth > innerHeight;
  // The canvas maps act 1's columns to a shorter band below 760 px wide.
  const canvasPhone = () => innerWidth < 760;
  // Where the story draws a frame y on phones before a drawn mark can be
  // read back: the columns keep their baseline at 70.2% of the height and
  // scale alike so the tallest stays under the deck (the session hook H18,
  // from the deck's foot the integration layer measures).
  const phoneY = (y) => {
    const H = innerHeight, top = globalThis.__PULSE_ORIGINS_TOP__ || 396;
    const fit = Math.min(0.6, Math.max(0.05, (H * 0.702 - top) / (H * 0.368)));
    return H * 0.702 + (y - H * 0.73) * fit;
  };
  // Frame y to drawn y, per chapter. From 760 px the story draws acts 1 and
  // 2 straight from the frame; below it, act 1's columns sit lower and
  // shorter (phoneY) and act 2's fields lower and flatter. Both maps are
  // exact at rest, and the frame is current the moment the window resizes.
  const drawnMap = (act) => {
    const H = innerHeight;
    if (!canvasPhone()) return (y) => y;
    return act === 1 ? phoneY : (y) => (y - H * 0.5) * 0.6 + H * 0.49;
  };
  // Whether to follow the world's own drawn marks instead of the map. The
  // world's projection (app.project) only catches up on its next draw after
  // a resize (its own resize waits 80 ms, and well over a second on a loaded
  // machine), so a label placed from it could come to rest on the old
  // size's dots. It agrees with the map at rest, so it is followed only
  // where it has drawn this size and kept disagreeing for a while (a story
  // that draws the chapter its own way). "wait": not settled, use the map
  // and look again shortly.
  const drift = { act: 0, since: 0 };
  function drawnFollow(act, frame, a, b) {
    const W = innerWidth, H = innerHeight, map = drawnMap(act), obs = data.observations;
    const pa = app.project?.(obs[a].id), pb = app.project?.(obs[b].id);
    if (!pa || !pb || !Number.isFinite(pa.y) || !Number.isFinite(pb.y)) return "map";
    // Pointer parallax moves a drawn mark at most about 1 px.
    const off = (p, i) => Math.max(Math.abs(p.x - frame[i].x * W), Math.abs(p.y - map(frame[i].y * H)));
    if (off(pa, a) <= 2.5 && off(pb, b) <= 2.5) {
      drift.since = 0;
      return "map";
    }
    const size = app.stats?.();
    const drawnHere = size && size.w === W && size.h === H &&
      Math.abs(pa.x - frame[a].x * W) <= 2.5 && Math.abs(pb.x - frame[b].x * W) <= 2.5;
    if (!drawnHere || drift.act !== act) {
      drift.act = act;
      drift.since = 0;
      return "wait";
    }
    drift.since ||= performance.now();
    return performance.now() - drift.since > 600 ? "world" : "wait";
  }
  const read = () => document.body.classList.contains("read-mode");
  // An inactive chapter's subtree is skipped by the renderer
  // (content-visibility: hidden, §4.10); nothing in it is measured until it
  // is shown (active, or live during the handoff crossfade).
  const rendered = (panel) => getComputedStyle(panel).contentVisibility !== "hidden";
  const view = () => app.getState().originView || "columns";

  // The dateline, the caption and the plane are this module's own nodes.
  const dateline = kit.own(make("div", "pj-dateline"));
  dateline.setAttribute("aria-hidden", "true");
  // Quiet zones (§3.5): the canvas's own small labels never print behind
  // this chapter's labels, rows, links or toolbar.
  dateline.setAttribute("data-pj-quiet", "");
  for (const el of [deck, baseline, modes]) el?.setAttribute("data-pj-quiet", "");
  // The toggle keeps its words; only the "↗" goes (it opens nothing).
  const landscapeButton = modes?.querySelector('[data-origin-view="landscape"]');
  if (landscapeButton && /↗/.test(landscapeButton.textContent)) landscapeButton.textContent = landscapeButton.textContent.replace(/\s*↗\s*$/, "");
  guides?.after(dateline);
  const caption = kit.own(make("p", "pj-origins-caption"));
  caption.setAttribute("data-pj-quiet", "");
  const plane = kit.surface(kit.own(make("section", "pj-report-plane")));
  plane.setAttribute("aria-label", "Selected report");
  plane.setAttribute("aria-live", "polite");
  plane.setAttribute("data-pj-quiet", "");
  deck?.before(plane);
  // Everything that hangs below the dateline (the caption when it is not at
  // the top, the links, the plane, the index, and the toggle on phones) lives
  // in one stack. Where the room between the horizon and the transport runs
  // short, only this stack scrolls, inside a region clipped from the dateline
  // down to the transport: the columns, their labels and the dateline never
  // move, so no text ever slides over a mark. The sheet inside it has the
  // panel's own coordinates (its top is the region's top, negated), so every
  // place measured for the panel holds in the stack too.
  // The two wrappers are plain structure, not kit.own: the story's own
  // nodes live inside them (the index, the links, the toggle), and a node
  // inside an owned one is invisible to the shared watchers, so the index's
  // redraws would never be decorated or marked steady.
  const stack = make("div", "pj-o-stack");
  const sheet = make("div", "pj-o-sheet");
  stack.append(sheet);
  dateline.after(stack);
  // Reading order is the visual order under the horizon: caption, the two
  // links, the plane, the index.
  sheet.append(...[caption, baseline, plane, deck].filter(Boolean));
  // The text edges (--pj-edge, --pj-edge-end), read from a probe.
  const edgeProbe = kit.own(make("i", "pj-o-edge"));
  edgeProbe.setAttribute("aria-hidden", "true");
  origins.append(edgeProbe);
  for (const [el, names] of [
    [caption, ["--pj-o-cap", "--pj-o-cap-x", "--pj-o-cap-w"]],
    [baseline, ["--pj-o-links", "--pj-o-links-x", "--pj-o-land-links", "--pj-o-land-lx", "--pj-o-land-ly"]],
    [deck, ["--pj-o-row", "--pj-o-deck-x", "--pj-o-land-deck"]],
    [plane, ["--pj-o-plane", "--pj-o-plane-x", "--pj-o-plane-w", "--pj-o-plane-h"]],
    [modes, ["--pj-o-modes-x", "--pj-o-modes-y", "--pj-o-toggle"]],
    [dateline, ["--pj-o-dl"]],
    [stack, ["--pj-o-st", "--pj-o-sb", "--pj-o-sh", "--pj-o-end", "--pj-o-fade", "--pj-o-mtop"]],
  ]) if (el) for (const name of names) VAR_HOME.set(name, el);
  const emptySlots = kit.own(make("i", "pj-empty-slots"));
  emptySlots.setAttribute("aria-hidden", "true");
  guides?.before(emptySlots);
  // The columns' own ground is a quiet zone too (§3.5, law 2): the story's
  // small canvas labels (its coverage lattice's title, row numbers and
  // caption) are never printed among the report columns, between them or
  // just above a short one. One block spans the drawn columns, from the
  // first one's left edge to the last one's right, and from the tallest
  // one's top down to the labels under the horizon.
  const columnsQuiet = kit.own(make("i", "pj-o-quiet"));
  columnsQuiet.setAttribute("aria-hidden", "true");
  columnsQuiet.setAttribute("data-pj-quiet", "");
  guides?.before(columnsQuiet);

  // Caption: what a tile is, which order the numbers follow and how many
  // reports carry no date. Counted, never typed in.
  caption.innerHTML =
    `<span class="pj-cap-long">One tile = one original cell. Report numbers follow the story's capture order. ` +
    `Dates are publication dates; ${inWords(undatedCount)} reports are undated.</span>` +
    `<span class="pj-cap-short"><span>One tile = one original cell</span><i> · </i><span>numbered in capture order</span><i> · </i>` +
    `<span>${inWords(undatedCount)} undated</span></span>` +
    // One line: with the Pulse word for a cell where it fits (375 px
    // phones), and without it on the shortest phones.
    `<span class="pj-cap-full">One tile = one original cell<i> · </i>capture order<i> · </i>${inWords(undatedCount)} undated</span>` +
    `<span class="pj-cap-line">One tile = one cell<i> · </i>capture order<i> · </i>${inWords(undatedCount)} undated</span>`;

  /* ---- Layout boxes. ------------------------------------------------------ */
  // An element's box in its panel's own coordinates (the viewport, with the
  // panel at rest and unscrolled), read from the offset chain. Arrivals move
  // elements with translate and transform, which offsets ignore, so a layout
  // read in the middle of an arrival is the layout at rest: motion on or off,
  // the same picture.
  function box(el, panel) {
    if (!el) return null;
    let x = 0, y = 0, n = el;
    while (n && n !== panel) {
      x += n.offsetLeft;
      y += n.offsetTop;
      n = n.offsetParent;
    }
    if (n !== panel) {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }
    const w = el.offsetWidth, h = el.offsetHeight;
    return { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
  }
  // The same for an element set off by its own translate (the coverage
  // plot's ticks hang -100% / -50% off their anchors): a translate is not in
  // the offsets, so a tick's box was read a tick's width off its glyphs.
  function restBox(el, panel) {
    const q = box(el, panel);
    const t = q && getComputedStyle(el).translate;
    if (!t || t === "none") return q;
    const [tx = "0px", ty = "0px"] = t.split(" ");
    const at = (v, size) => (v.endsWith("%") ? (parseFloat(v) / 100) * size : parseFloat(v) || 0);
    const dx = at(tx, q.width), dy = at(ty, q.height);
    return { ...q, left: q.left + dx, right: q.right + dx, top: q.top + dy, bottom: q.bottom + dy };
  }
  const grow = (r, by) => ({ left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by });
  const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  // The transport's top (fixed chrome, measured at rest the same way).
  function transportTop() {
    const t = $(".transport");
    if (!t || !t.offsetHeight) return innerHeight;
    return getComputedStyle(t).position === "fixed" ? t.offsetTop : t.getBoundingClientRect().top;
  }
  function edges(panel) {
    const e = box(edgeProbe, panel);
    const P = phone();
    return { edge: e && e.width ? e.left : P ? 16 : 126, end: e && e.width ? e.right : innerWidth - (P ? 16 : 86) };
  }

  /* ---- Geometry: one pass over the field's frame. ------------------------- */
  // At rest on act 1 (timeline local ≤ .6) the frame is exactly act 1's
  // layout; pointer parallax (≤ 2 px) is not in the frame. A morph in flight
  // (the view switch, the landing gather) is not rest: the last rest geometry
  // stands until the frame settles.
  let geo = null;
  let morphUntil = 0;
  // What gives way in the columns view at this size (see deckAmongColumns
  // and phoneLead): the chapter's deck, its title, or the deck's plate.
  let columnsOff = { kicker: false, deck: false, bare: false };
  // The field rests on this chapter's arrangement: early in its hold, and all
  // the while the scroll story's squares land on it (`field`), so a chapter
  // is placed before it can be read.
  const resting = (act) => {
    const t = app.getTimeline?.(), f = t?.field || t;
    return Boolean(f) && f.act === act && f.local <= 0.6;
  };
  function measureFrame() {
    const frame = app.getFrame?.();
    if (!Array.isArray(frame) || frame.length !== slotOf.length || !resting(1)) return null;
    if (performance.now() < morphUntil || view() !== "columns") return null;
    const W = innerWidth, H = innerHeight;
    const minX = new Float64Array(N).fill(Infinity), maxX = new Float64Array(N).fill(-Infinity);
    const minY = new Float64Array(N).fill(Infinity);
    let maxY = -Infinity, low = Infinity, lowest = -1, highest = -1;
    for (let i = 0; i < frame.length; i++) {
      const p = frame[i], s = slotOf[i];
      if (!(p.alpha > 0.05) || s < 0) continue;
      const x = p.x * W, y = p.y * H;
      if (x < minX[s]) minX[s] = x;
      if (x > maxX[s]) maxX[s] = x;
      if (y < minY[s]) minY[s] = y;
      if (y > maxY) (maxY = y), (lowest = i);
      if (y < low) (low = y), (highest = i);
    }
    if (!Number.isFinite(maxY)) return null;
    const centre = Array.from({ length: N }, (_, s) => (Number.isFinite(minX[s]) ? (minX[s] + maxX[s]) / 2 : null));
    // A report with no cells has no column; its slot sits between its
    // neighbours' centres (the columns are evenly spaced).
    const known = centre.map((c, s) => (c === null ? null : s)).filter((s) => s !== null);
    if (known.length < 2) return null;
    for (let s = 0; s < N; s++) {
      if (centre[s] !== null) continue;
      const a = [...known].reverse().find((k) => k < s) ?? known[0];
      const b = known.find((k) => k > s) ?? known[known.length - 1];
      const [k0, k1] = a === b ? [known[0], known[known.length - 1]] : [a, b];
      centre[s] = centre[k0] + ((centre[k1] - centre[k0]) * (s - k0)) / (k1 - k0);
    }
    const pitch = (centre[N - 1] - centre[0]) / Math.max(1, N - 1);
    const widths = Array.from({ length: N }, (_, s) => (Number.isFinite(minX[s]) ? maxX[s] - minX[s] : 0));
    const colWidth = Math.max(...widths) + 3;
    // Below 760 px the canvas draws the columns lower and shorter (the
    // drawn map). Only a story that keeps drawing them elsewhere is followed
    // by its two drawn extremes (the lowest and the highest mark).
    let drawnY = drawnMap(1);
    if (canvasPhone() && maxY - low > 20 && drawnFollow(1, frame, lowest, highest) === "world") {
      const a = app.project(data.observations[lowest].id), b = app.project(data.observations[highest].id);
      if (Math.abs(a.y - b.y) > 10) {
        const k = (a.y - b.y) / (maxY - low);
        drawnY = (y) => a.y + (y - maxY) * k;
      }
    }
    // Each column's extent, marks included (a mark is about 3 px across):
    // its top in the frame, and where it is drawn (lower on phones).
    const cols = Array.from({ length: N }, (_, s) => (Number.isFinite(minX[s]) ? { l: minX[s] - 2, r: maxX[s] + 2, top: minY[s] - 2, dtop: drawnY(minY[s]) - 2 } : null));
    return { key: `${W}x${H}`, base: maxY + 3, drawnBase: drawnY(maxY) + 3, centre, pitch, colWidth, cols };
  }
  const same = (a, b) =>
    a && b && a.key === b.key && Math.abs(a.base - b.base) < 0.5 && a.centre.every((c, s) => Math.abs(c - b.centre[s]) < 0.5);

  /* ---- The horizon anchor (act 1). ---------------------------------------- */
  // Columns: the columns' baseline (max frame y + 3 px). Landscape: the
  // plot's x axis, the zero-evaluations line, so the horizon is that axis
  // and never cuts through the plot as if it were a threshold.
  function landscapeAxis() {
    const grid = $(".landscape-grid", landscape);
    if (!grid || landscape.hidden) return null;
    const g = box(grid, origins);
    return g && g.height ? g.bottom : null;
  }
  kit.anchor(1, () => {
    if (read() || phone() || !rendered(origins)) return null;
    if (view() === "landscape") return landscapeAxis();
    // The frame at rest when it can be read, else the last rest geometry.
    const now = measureFrame();
    return now ? now.base : geo ? geo.base : null;
  });

  /* ---- Guides: [nn] with the count below, on their columns. -------------- */
  let shownReport = null;
  function decorateGuides() {
    if (!guides) return;
    const report = app.getState().report;
    for (const button of $$(":scope > button[data-source]", guides)) {
      const id = button.dataset.source;
      const s = stats.get(id);
      if (!button.querySelector(":scope > .pj-guide-n")) {
        const n = kit.own(make("span", "pj-guide-n", `[${ordinal(id)}]`));
        n.setAttribute("data-pj-meta", "");
        n.setAttribute("aria-hidden", "true");
        button.prepend(n);
        if (s && s.total === 0) {
          button.setAttribute("data-pj-empty", "");
          const none = kit.own(make("span", "pj-guide-none", "none imported"));
          none.setAttribute("data-pj-meta", "");
          none.setAttribute("aria-hidden", "true");
          button.append(none);
        }
      }
      // Each label is heard as it is seen, its visible words first (label in
      // name: "[01] 40", then the report it stands for), so a voice command
      // that reads the screen reaches it. A report with no cells is heard
      // "none imported", never a lone "0".
      if (s) {
        const name = index.maps.sources.get(id)?.name || id;
        const count = s.total ? `${format.format(s.total)} original cell${s.total === 1 ? "" : "s"}` : "none imported";
        const label = `[${ordinal(id)}] ${count}, ${name}`;
        if (button.getAttribute("aria-label") !== label) button.setAttribute("aria-label", label);
      }
      // The count is metadata (12 px tier), like the [nn] above it.
      const count = button.querySelector(":scope > b");
      if (count && !count.hasAttribute("data-pj-meta")) count.setAttribute("data-pj-meta", "");
      // Canvas labels stay out from under the labels (quiet zone, §3.5).
      if (!button.hasAttribute("data-pj-quiet")) button.setAttribute("data-pj-quiet", "");
      // The current report is heard as it is seen, as on the index rows.
      const pressed = button.classList.contains("selected") ? "true" : "false";
      if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
      const slot = index.sourceOrder.get(id);
      if (geo && slot !== undefined) setVar(button, "--pj-cx", px(geo.centre[slot]));
    }
    // The label rule retires and arrives only when the reader's report
    // changes; a redraw of the same selection stays still.
    const selected = $(":scope > button.selected", guides);
    if (selected && shownReport !== null && shownReport !== report) selected.setAttribute("data-pj-fresh", "");
    shownReport = report;
  }

  /* ---- The dateline: each dated report's date under its label. ---------- */
  // Positions are the columns' own centres. Labels closer than 56 px merge,
  // and so do neighbours with the same date ("2 Sep" is shared by 09 and 10).
  // A run of undated reports is a break ("≈") labelled with its count from
  // the break. The year prints on the first label of each dated run, where it
  // is new.
  function buildDateline() {
    if (!geo) return;
    const phoneStrip = phone();
    dateline.replaceChildren();
    dateline.toggleAttribute("data-phone", phoneStrip);
    dateline.removeAttribute("data-two-rows");
    const slots = sources.map((s, i) => ({ i, id: s.id, date: parts(s.publishedAt), iso: s.publishedAt, x: geo.centre[i] }));
    if (phoneStrip) {
      // Phones: a static rule under the columns, with [nn] on every other
      // column; the index below lists all eighteen with their dates.
      const rule = make("i", "pj-dl-rule");
      rule.style.left = px(geo.centre[0] - geo.pitch / 2);
      rule.style.width = px(geo.centre[N - 1] - geo.centre[0] + geo.pitch);
      dateline.append(rule);
      for (const s of slots) {
        if (s.i % 2) continue;
        const n = make("span", "pj-dl-n", `[${ordinal(s.id)}]`);
        n.style.setProperty("--pj-cx", px(s.x));
        dateline.append(n);
      }
      return;
    }
    // Runs of dated and undated slots, in capture order.
    const runs = [];
    for (const s of slots) {
      const dated = Boolean(s.date);
      const last = runs[runs.length - 1];
      if (last && last.dated === dated) last.slots.push(s);
      else runs.push({ dated, slots: [s] });
    }
    const half = geo.pitch / 2;
    let lastYear = null;
    // Each label with its candidate boxes, placed in order: dates first
    // (under their columns), then the undated runs' counts (from their
    // break), then any "none imported" note (beside its own slot).
    const labels = [];
    for (const run of runs) {
      const from = run.slots[0].x - half, to = run.slots[run.slots.length - 1].x + half;
      if (!run.dated) {
        // The rule runs dotted across the run; its label reads
        // "≈ Undated · 6" from the break (the "≈" is drawn, the words are
        // the label's text).
        const brk = make("span", "pj-dl-break");
        brk.style.left = px(from);
        brk.style.width = px(to - from);
        dateline.append(brk);
        const label = make("span", "pj-dl-date pj-dl-undated", `Undated · ${run.slots.length}`);
        label.style.setProperty("--pj-cx", px(from + 4));
        dateline.append(label);
        labels.push({ label, cx: from + 4, aligns: ["start", "center"], centreAt: (from + to) / 2 });
        lastYear = null;
        continue;
      }
      const rule = make("i", "pj-dl-rule");
      rule.style.left = px(from);
      rule.style.width = px(to - from);
      dateline.append(rule);
      // Groups: same date, or centres closer than 56 px; then neighbours
      // whose labels would still touch on one row (12 px mono is about
      // 7.25 px a character).
      const groups = [];
      for (const s of run.slots) {
        const g = groups[groups.length - 1];
        const sameDate = g && g.slots[g.slots.length - 1].iso === s.iso;
        if (g && (sameDate || s.x - g.slots[0].x < 56)) g.slots.push(s);
        else groups.push({ slots: [s] });
      }
      const texts = (list, year) => {
        let y0 = year;
        return list.map((g) => {
          const first = g.slots[0], last = g.slots[g.slots.length - 1];
          const a = first.date, b = last.date;
          const needYear = y0 !== b.y || y0 !== a.y;
          let text;
          if (first.iso === last.iso) text = `${a.d} ${MON[a.m - 1]}`;
          else if (a.y === b.y && a.m === b.m) text = `${a.d}–${b.d} ${MON[a.m - 1]}`;
          else text = `${a.d} ${MON[a.m - 1]}–${b.d} ${MON[b.m - 1]}`;
          const full = `${text} ${b.y}`;
          if (needYear) text += ` ${b.y}`;
          y0 = b.y;
          return { text, full, cx: (first.x + last.x) / 2 };
        });
      };
      for (let merged = true; merged && groups.length > 1; ) {
        merged = false;
        const t = texts(groups, lastYear);
        for (let i = 1; i < groups.length; i++) {
          // Only two neighbouring reports merge this way; longer ranges
          // would hide dates, so their labels step down a row instead.
          if (groups[i - 1].slots.length + groups[i].slots.length > 2) continue;
          if (t[i - 1].cx + (t[i - 1].text.length * 7.25) / 2 + 8 > t[i].cx - (t[i].text.length * 7.25) / 2) {
            groups[i - 1].slots.push(...groups[i].slots);
            groups.splice(i, 1);
            merged = true;
            break;
          }
        }
      }
      const labelled = texts(groups, lastYear);
      groups.forEach((g, gi) => {
        const first = g.slots[0], last = g.slots[g.slots.length - 1];
        const { text, full } = labelled[gi];
        lastYear = last.date.y;
        const label = make("time", "pj-dl-date", text);
        label.dataset.full = full;
        label.dateTime = first.iso === last.iso ? String(first.iso).slice(0, 10) : `${String(first.iso).slice(0, 10)}/${String(last.iso).slice(0, 10)}`;
        label.title = g.slots.map((s) => `[${ordinal(s.id)}] ${fullDate(s.iso)}`).join(" · ");
        const cx = (first.x + last.x) / 2;
        label.style.setProperty("--pj-cx", px(cx));
        dateline.append(label);
        for (const s of g.slots) {
          const tick = make("i", "pj-dl-tick");
          tick.style.left = px(s.x);
          dateline.append(tick);
        }
        if (g.slots.length > 1) {
          const span = make("i", "pj-dl-span");
          span.style.left = px(first.x);
          span.style.width = px(last.x - first.x);
          dateline.append(span);
        }
        labels.push({ label, cx, aligns: ["center"] });
      });
    }
    // Where columns are close, a report with no cells prints its note here,
    // named with its number so it can never be read as a neighbour's: it
    // sits just left of its own slot, or right of it, or on a second row.
    if (origins.hasAttribute("data-pj-o-narrow")) {
      for (const s of slots) {
        if (stats.get(s.id)?.total) continue;
        const label = make("span", "pj-dl-date pj-dl-none", `[${ordinal(s.id)}] none imported`);
        label.style.setProperty("--pj-cx", px(s.x));
        dateline.append(label);
        labels.push({ label, cx: s.x, aligns: ["end", "start", "center"] });
      }
    }
    // Where every date fits with its year on one row (wide screens), each
    // label prints its full date; otherwise the year prints where a run
    // starts, as on any dateline.
    // Every label's width is read in one batch after its text is set (a
    // read between writes would lay the page out once per label).
    const widthsOf = () => labels.map((l) => l.label.getBoundingClientRect().width || l.label.textContent.length * 7.2);
    const dated = labels.filter((l) => l.label.dataset.full);
    const boxesOf = (item, w) => ({
      center: [(item.centreAt ?? item.cx) - w / 2, (item.centreAt ?? item.cx) + w / 2],
      end: [item.cx + 2 - w, item.cx + 2],
      start: [item.cx - 2, item.cx - 2 + w],
    });
    let widths = null;
    if (dated.length) {
      const shortText = dated.map((l) => l.label.textContent);
      dated.forEach((l) => (l.label.textContent = l.label.dataset.full));
      widths = widthsOf();
      const boxes = labels.map((l, i) => boxesOf(l, widths[i])[l.aligns[0]]).sort((p, q) => p[0] - q[0]);
      const fits = boxes.every((b, i) => i === 0 || b[0] > boxes[i - 1][1] + 8) && boxes[0][0] >= 4 && boxes[boxes.length - 1][1] <= innerWidth - 4;
      if (!fits) {
        dated.forEach((l, i) => (l.label.textContent = shortText[i]));
        widths = null;
      }
    }
    widths ??= widthsOf();
    // Labels that would still touch step down to a second row, so no label
    // ever covers another.
    const rows = [[], []];
    for (const [i, item] of labels.entries()) {
      const boxes = boxesOf(item, widths[i]);
      const free = (row, b) => rows[row].every(([l, rgt]) => b[0] > rgt + 8 || b[1] < l - 8) && b[0] >= 4 && b[1] <= innerWidth - 4;
      let placed = null;
      for (const row of [0, 1]) {
        for (const align of item.aligns) {
          if (free(row, boxes[align])) {
            placed = { row, align };
            break;
          }
        }
        if (placed) break;
      }
      placed ??= { row: 1, align: item.aligns[0] };
      rows[placed.row].push(boxes[placed.align]);
      if (placed.row) item.label.setAttribute("data-row", String(placed.row));
      item.label.dataset.align = placed.align;
      if (placed.align === "center" && item.centreAt !== undefined) item.label.style.setProperty("--pj-cx", px(item.centreAt));
    }
    dateline.toggleAttribute("data-two-rows", rows[1].length > 0);
  }

  /* ---- Empty report slots: a hollow footprint standing on the horizon. --- */
  function placeEmptySlots() {
    if (!geo) return;
    emptySlots.replaceChildren();
    for (const s of sources) {
      if (stats.get(s.id)?.total) continue;
      const i = make("i", "pj-empty-slot");
      i.style.left = px(geo.centre[index.sourceOrder.get(s.id)] - geo.colWidth / 2);
      i.style.width = px(geo.colWidth);
      emptySlots.append(i);
    }
  }
  // The quiet block over the columns (placed from the same rest geometry, in
  // the panel's own coordinates, which are the viewport's at rest).
  function placeColumnsQuiet() {
    if (!geo) return;
    const boxes = columnBoxes(8, 12);
    if (!boxes.length) return;
    const left = Math.max(0, Math.min(...boxes.map((b) => b.left)));
    const right = Math.min(innerWidth, Math.max(...boxes.map((b) => b.right)));
    const top = Math.max(0, Math.min(...boxes.map((b) => b.top)));
    const bottom = (canvasPhone() ? geo.drawnBase : geo.base) + 8;
    const s = columnsQuiet.style;
    s.left = px(left);
    s.top = px(top);
    s.width = px(Math.max(0, right - left));
    s.height = px(Math.max(0, bottom - top));
  }

  /* ---- The report index: flat rows, [nn] name, date and count. ----------- */
  const indicator = kit.own(make("i", "pj-index-mark"));
  indicator.setAttribute("aria-hidden", "true");
  let indicatorAt = null;
  // The story redraws the whole index on every refresh (a new report, a
  // filter, a metric). Its raw rows are narrower than decorated ones, and the
  // story reads layout before this module decorates them, so the browser
  // clamps the index's scroll to the raw width: a choice near the end threw
  // the index back by a thousand pixels. The index keeps the reader's own
  // scroll through a redraw, brings the current report's row into view when
  // the report changes (from a column label, a landscape point or the URL),
  // and a row that held focus hands it to its redrawn self.
  let deckScroll = 0, deckReport = null, deckPress = false, deckFocus = null;
  const rowOf = (id) => (id ? $(`:scope > .source-card[data-source="${CSS.escape(id)}"]`, deck) : null);
  if (deck) {
    deck.addEventListener("scroll", () => {
      if (!deck.querySelector(":scope > .source-card:not([data-pj-row])")) deckScroll = deck.scrollLeft;
    }, { passive: true });
    // A press starts on a decorated index: its scroll is the reader's.
    const pressStart = (event) => {
      if (!event.target?.closest?.(".source-card")) return;
      deckScroll = deck.scrollLeft;
      deckPress = true;
    };
    deck.addEventListener("pointerdown", pressStart, true);
    deck.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") pressStart(event);
    }, true);
    deck.addEventListener("focusin", (event) => {
      deckFocus = event.target?.closest?.(".source-card")?.dataset.source || null;
    });
    deck.addEventListener("focusout", (event) => {
      if (event.relatedTarget && !deck.contains(event.relatedTarget)) deckFocus = null;
    });
  }
  function keepDeck() {
    // (A chapter off screen is not laid out, so its index is never clamped;
    // it is measured again when the chapter returns.)
    if (rendered(origins) && Math.abs(deck.scrollLeft - deckScroll) > 0.5) deck.scrollLeft = deckScroll;
    const active = document.activeElement;
    if (deckFocus && (!active || active === document.body)) rowOf(deckFocus)?.focus({ preventScroll: true });
  }
  // The current report's row, brought into the index's view by scrolling the
  // index alone (never the chapter or its stack), instantly: the indicator's
  // glide is the motion. A row the reader pressed is already under the
  // pointer, so it moves only where the index's edge cuts it; any other
  // choice rests clear of the edge fades.
  function revealRow() {
    if (!deck || read() || !rendered(origins)) return;
    const report = app.getState().report;
    const press = deckPress;
    deckPress = false;
    if (report === deckReport) return;
    const card = rowOf(report);
    if (!card || !card.offsetWidth || !deck.clientWidth) return;
    deckReport = report;
    const pad = press ? 0 : Math.min(parseFloat(getComputedStyle(deck).scrollPaddingInlineStart) || 0, (deck.clientWidth - card.offsetWidth) / 2);
    const s = deck.scrollLeft, w = deck.clientWidth, l = card.offsetLeft, r = l + card.offsetWidth;
    let to = s;
    if (l < s + pad) to = l - pad;
    else if (r > s + w - pad) to = r - w + pad;
    to = Math.max(0, Math.min(to, deck.scrollWidth - w));
    if (Math.abs(to - s) < 1) return;
    deck.scrollLeft = to;
    deckScroll = deck.scrollLeft;
  }
  function decorateDeck(reveal = true) {
    if (!deck) return;
    let redrawn = false;
    for (const card of $$(":scope > .source-card[data-source]", deck)) {
      if (card.querySelector(":scope > .pj-row-n")) continue;
      redrawn = true;
      const id = card.dataset.source;
      const src = index.maps.sources.get(id);
      const s = stats.get(id);
      const n = kit.own(make("span", "pj-row-n", `[${ordinal(id)}]`));
      n.setAttribute("data-pj-meta", "");
      card.prepend(n);
      const meta = kit.own(make("span", "pj-row-meta"));
      meta.setAttribute("data-pj-meta", "");
      const when = make("time", "", fullDate(src?.publishedAt));
      if (parts(src?.publishedAt)) when.dateTime = String(src.publishedAt).slice(0, 10);
      meta.append(when, ` · ${s?.total ? `${format.format(s.total)} cells` : "none imported"}`);
      card.querySelector(":scope > b")?.after(meta);
      card.setAttribute("data-pj-row", "");
      if (!s?.total) card.setAttribute("data-pj-empty", "");
    }
    if (redrawn) keepDeck();
    // (Within a layout pass the index is revealed once it has its place.)
    if (reveal) revealRow();
    placeIndicator();
  }
  // One indicator for the list, a 2 px rule on the pressed row's top edge:
  // it glides from where it is to the new row (--motion-continuity,
  // --ease-standard, no overshoot); a second choice mid-glide continues from
  // the rule's place on screen, never from its last target. The first
  // placement never travels. The rule is 100 px wide and scaled to the row,
  // so only translate and scale move (never width).
  function placeIndicator() {
    if (!deck) return;
    const card = $(':scope > .source-card[aria-pressed="true"]', deck);
    if (!card || !card.offsetWidth) return indicator.remove();
    if (indicator.parentNode !== deck) deck.append(indicator);
    const to = { x: card.offsetLeft, y: card.offsetTop, s: card.offsetWidth / 100 };
    const near = (a, b) => a && b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.s - b.s) < 0.005;
    // Already there, or already gliding there: a second call for the same
    // row (the deck redraws after a choice) leaves the glide alone.
    if (near(indicatorAt, to)) return;
    let from = indicatorAt;
    const gliding = indicator.getAnimations().filter((a) => a.playState === "running" || a.playState === "paused");
    if (gliding.length) {
      const cs = getComputedStyle(indicator);
      const [tx, ty] = cs.translate.split(" ").map(parseFloat);
      const sx = parseFloat(cs.scale);
      if (Number.isFinite(tx) && Number.isFinite(sx)) from = { x: tx, y: Number.isFinite(ty) ? ty : 0, s: sx };
      for (const run of gliding) run.cancel();
    }
    indicator.style.translate = `${to.x}px ${to.y}px`;
    indicator.style.scale = `${to.s} 1`;
    indicatorAt = to;
    if (!from || near(from, to) || !to.s) return;
    animate(indicator, [
      { translate: `${from.x}px ${from.y}px`, scale: `${from.s} 1` },
      { translate: `${to.x}px ${to.y}px`, scale: `${to.s} 1` },
    ], { duration: ms("--motion-continuity", 340), easing: EASE() });
  }

  /* ---- The report plane: the selected report, counted by kind. ----------- */
  // The plane's three lines for a report: its head (number, name and
  // total), its date and kind with the ledger link, and its four kinds,
  // which always sum to the total. Every report fits the same three lines
  // wherever the plane is wide, so a report change never moves them. A copy
  // made to be measured carries its link as plain text.
  function planeContent(id, copy = false) {
    const src = index.maps.sources.get(id);
    const s = stats.get(id);
    const head = make("p", "pj-plane-head");
    const n = make("span", "pj-plane-n", `[${ordinal(id)}]`);
    n.setAttribute("data-pj-meta", "");
    const name = make("b", "", src.name);
    const total = make("span", "pj-plane-total", ` · ${s.total ? `${format.format(s.total)} cells` : "none imported"}`);
    const text = make("span", "pj-plane-text");
    text.append(n, " ", name, total);
    head.append(text);
    const sub = make("p", "pj-plane-sub");
    const meta = make("span", "pj-plane-meta");
    meta.setAttribute("data-pj-meta", "");
    const when = make("time", "", fullDate(src.publishedAt));
    if (parts(src.publishedAt)) when.dateTime = String(src.publishedAt).slice(0, 10);
    meta.append(when, ` · ${kindName(src)}`);
    const open = make(copy ? "span" : "a", "pj-plane-open");
    if (!copy) {
      open.href = kit.route ? kit.route("models", { scoreSource: id, scoreTab: "ledger" }) : `/dashboard?view=models&scoreSource=${encodeURIComponent(id)}&scoreTab=ledger`;
      open.target = "_top";
    }
    open.textContent = "Open in Model scores ↗";
    sub.append(meta, open);
    const kinds = make("p", "pj-plane-kinds");
    for (const kind of KINDS) {
      const item = make("span", "pj-kind");
      item.dataset.state = kind;
      item.append(evMark(kind), `${format.format(s.kinds[kind])} ${WORDS[kind]}`);
      kinds.append(item);
    }
    return [head, sub, kinds];
  }
  let planeFor = null;
  function renderPlane(force = false) {
    const id = app.getState().report;
    if (!force && id === planeFor) return;
    if (!index.maps.sources.get(id) || !stats.get(id)) return;
    const had = planeFor !== null;
    planeFor = id;
    plane.replaceChildren(...planeContent(id));
    plane.dataset.pjReport = id;
    // A new report crossfades in (--motion-disclose); the first is still.
    if (had) animate(plane, [{ opacity: 0.2 }, { opacity: 1 }], { duration: ms("--motion-disclose", 200), easing: EASE() });
  }
  // The plane keeps one height whichever report it shows: the tallest
  // report's at its width, read from hidden copies (one per report, laid
  // over each other, measured in one pass and cached per width and form).
  let planeCopies = null;
  const planeTall = new Map();
  function planeHeight(w) {
    const key = `${Math.round(w)}|${origins.hasAttribute("data-pj-o-planelink")}|${origins.hasAttribute("data-pj-o-planemeta")}`;
    if (!planeTall.has(key)) {
      if (!planeCopies) {
        planeCopies = kit.own(make("div", "pj-plane-copies"));
        planeCopies.setAttribute("aria-hidden", "true");
        for (const src of sources) {
          const copy = make("div", "pj-plane-copy");
          copy.append(...planeContent(src.id, true));
          planeCopies.append(copy);
        }
      }
      if (planeCopies.parentNode !== sheet) sheet.append(planeCopies);
      const copies = [...planeCopies.children];
      for (const copy of copies) copy.style.width = px(w);
      planeTall.set(key, Math.max(0, ...copies.map((c) => c.offsetHeight)));
    }
    return planeTall.get(key);
  }
  // The copies' heights hold until the type changes size (a resize can move
  // the type scale; the fonts arriving change every width).
  function clearPlaneCache() {
    planeTall.clear();
    planeWide = 0;
  }
  // The plane's natural width: its head and its four kinds each on one line,
  // for the widest report (so a two-line plane holds every report).
  let planeWide = 0;
  function planeNatural() {
    if (planeWide) return planeWide;
    planeHeight(400);
    planeCopies.setAttribute("data-pj-measure", "");
    let w = 0;
    for (const copy of planeCopies.children) {
      for (const line of copy.querySelectorAll(".pj-plane-text, .pj-plane-kinds")) w = Math.max(w, line.offsetWidth);
    }
    planeCopies.removeAttribute("data-pj-measure");
    // Padding (12 px each side) and the 1 px frame, with a pixel to spare.
    planeWide = w ? Math.ceil(w + 2 * 12 + 2 + 1) : 0;
    return planeWide;
  }

  /* ---- The coverage landscape: sentence-case axes with nice ticks. ------- */
  const niceTicks = cohort?.niceTicks || ((a, b) => [a, b]);
  function decorateLandscape() {
    if (!landscape || landscape.querySelector(":scope > .pj-land-axes")) return decorateLandscapePoints();
    const axes = kit.own(make("div", "pj-land-axes"));
    axes.setAttribute("aria-hidden", "true");
    const y = make("span", "pj-land-head pj-land-head-y", `evaluations captured · 0–${maxEvals}`);
    const x = make("span", "pj-land-head pj-land-head-x", `configurations captured · 0–${maxModels}`);
    y.setAttribute("data-pj-meta", "");
    x.setAttribute("data-pj-meta", "");
    axes.append(y, x);
    for (const t of niceTicks(0, maxEvals)) {
      const tick = make("span", "pj-land-tick pj-land-tick-y", format.format(t));
      tick.style.setProperty("--at", `${(t / maxEvals) * 100}%`);
      if (t === 0) tick.setAttribute("data-zero", "");
      axes.append(tick);
    }
    for (const t of niceTicks(0, maxModels)) {
      const tick = make("span", "pj-land-tick pj-land-tick-x", format.format(t));
      tick.style.setProperty("--at", `${(t / maxModels) * 100}%`);
      if (t === 0) tick.setAttribute("data-zero", "");
      axes.append(tick);
    }
    axes.append(make("span", "pj-land-origin", "0"));
    // The plot, its heads and its ticks are one quiet zone: canvas labels
    // never print behind them.
    const quiet = make("i", "pj-land-quiet");
    quiet.setAttribute("data-pj-quiet", "");
    axes.append(quiet);
    landscape.prepend(axes);
    decorateLandscapePoints();
  }
  function decorateLandscapePoints() {
    for (const point of $$(".landscape-point[data-source]", landscape)) {
      const b = point.querySelector(":scope > b");
      const id = point.dataset.source;
      const n = `[${ordinal(id)}]`;
      if (b && b.textContent !== n) b.textContent = n;
      // The number is the point's metadata label (12 px tier).
      if (b && !b.hasAttribute("data-pj-meta")) b.setAttribute("data-pj-meta", "");
      if (!stats.get(id)?.total) point.setAttribute("data-pj-empty", "");
      // Heard as it is seen: the number first (label in name), and a report
      // with no cells is "none imported", never "0 original cells".
      const label = point.getAttribute("aria-label") || "";
      if (label && !label.startsWith(n)) point.setAttribute("aria-label", `${n} ${label.replace(/; 0 original cells$/, "; none imported")}`);
    }
  }

  /* ---- Report numbers travel with their dots (the view switch). ---------- */
  // The field morphs the same cells to the new arrangement (U1's one verb);
  // the eighteen report numbers FLIP from their column labels to their
  // landscape points, or back, over --motion-continuity. Motion off: they
  // are simply there.
  let flipFrom = null, switchTimer = 0;
  function numberRects() {
    const out = new Map();
    const list = view() === "landscape"
      ? $$(".landscape-point[data-source] > b", landscape)
      : $$(":scope > button[data-source] > .pj-guide-n", guides);
    for (const el of list) {
      const r = el.getBoundingClientRect();
      if (r.width) out.set(el.parentElement.dataset.source, r);
    }
    return out;
  }
  modes?.addEventListener("click", (event) => {
    const button = event.target?.closest?.("[data-origin-view]");
    if (!button || button.dataset.originView === view()) return;
    flipFrom = motionOff() ? null : numberRects();
    // The frame is in flight until the morph lands (600 ms, or the
    // reference's 850 ms), with margin.
    morphUntil = performance.now() + 900;
    // The heading's parts that give way to one view cross-fade with the
    // switch alone (the CSS keys on it).
    origins.setAttribute("data-pj-o-switch", "");
    clearTimeout(switchTimer);
    switchTimer = setTimeout(() => origins.removeAttribute("data-pj-o-switch"), 900);
    setTimeout(() => layout(true), 920);
  }, true);
  function playFlip() {
    if (!flipFrom) return;
    const from = flipFrom;
    flipFrom = null;
    const to = numberRects();
    const duration = ms("--motion-continuity", 340), easing = EASE();
    for (const [id, last] of to) {
      const first = from.get(id);
      if (!first) continue;
      const el = view() === "landscape"
        ? $(`.landscape-point[data-source="${CSS.escape(id)}"] > b`, landscape)
        : $(`:scope > button[data-source="${CSS.escape(id)}"] > .pj-guide-n`, guides);
      if (!el) continue;
      const dx = first.left + first.width / 2 - (last.left + last.width / 2);
      const dy = first.top + first.height / 2 - (last.top + last.height / 2);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      animate(el, [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration, easing });
    }
  }

  /* ---- The chart's toolbar: the view toggle and the caption. ------------- */
  // From 761 px the toggle sits under the kicker at the text edge, and the
  // caption beside it (or under it): the chart's own head, read before the
  // chart. Both are placed clear of every mark of either view (the report
  // columns and the coverage landscape's points and head), so the toggle
  // never moves when it is pressed and never covers evidence. Where the
  // kicker's band is taken the toggle steps right along the column gaps, then
  // tries the band under the deck; the caption that finds no free place at
  // the top joins the stack under the dateline. Nothing here is dropped.
  function landscapeGeometry() {
    const grid = landscape && $(".landscape-grid", landscape);
    let g = grid && !landscape.hidden && grid.offsetWidth ? box(grid, origins) : null;
    if (!g) {
      // Hidden: where the reference will draw it (its own fractions).
      const W = innerWidth, H = innerHeight, mobile = W < 760, short = H <= 500 && !mobile;
      const left = (mobile ? 0.14 : 0.105) * W, width = (mobile ? 0.73 : 0.8) * W;
      const top = (mobile ? 0.5 : short ? 0.53 : 0.45) * H, height = (mobile ? 0.21 : short ? 0.21 : 0.31) * H;
      g = { left, top, width, height, right: left + width, bottom: top + height };
    }
    const points = sources.map((src) => {
      const s = stats.get(src.id);
      return { id: src.id, x: g.left + (s.models.size / maxModels) * g.width, y: g.bottom - (s.evals.size / maxEvals) * g.height };
    });
    return { g, points };
  }
  // The columns' marks (each column from its drawn top down to the horizon).
  function columnBoxes(margin = 4, rise = 10) {
    const P = canvasPhone();
    const floor = P ? geo.drawnBase : geo.base;
    return geo.cols.filter(Boolean).map((c) => ({ left: c.l - margin, top: (P ? c.dtop : c.top) - rise, right: c.r + margin, bottom: floor }));
  }
  // The coverage landscape's marks: each point's ring (its chip finds its
  // own place clear of the toolbar) and the y head over the plot (on phones
  // it runs up the axis, left of the plot).
  function landscapeBoxes() {
    const list = [];
    const { g, points } = landscapeGeometry();
    const rx = 0.013 * innerWidth + 8, ry = 0.013 * innerHeight + 8;
    for (const p of points) list.push({ left: p.x - rx, top: p.y - ry, right: p.x + rx, bottom: p.y + ry });
    if (phone() && !sideways()) list.push({ left: g.left - 64, top: g.bottom - 260, right: g.left - 20, bottom: g.bottom });
    else list.push({ left: g.left - 8, top: g.top - 36, right: g.left + 250, bottom: g.top + 4 });
    return list;
  }
  const evidenceBoxes = () => [...columnBoxes(), ...landscapeBoxes()];
  // From 761 px: where the chapter's deck reaches down among the report
  // columns (a short screen at a desktop width: 844 × 390, 900 × 500), its
  // words would print over a column's marks, and its plate (the legacy
  // knockout behind every chapter's lead, opaque from 14% of its width)
  // would hide a column's top, so a report would look as if it had fewer
  // cells than it has. There the deck gives way in the columns view (a
  // screen reader still reads it) and the chart's sky is laid out without
  // it; where only its plate reaches a column, the plate alone goes.
  function deckAmongColumns() {
    const Dp = heading?.querySelector(":scope > p");
    const D = box(Dp, origins);
    const cols = geo ? columnBoxes(2, 2) : [];
    const plate = Boolean(D && D.width) && cols.some((c) => hits(D, c));
    const words = plate && lineBoxes(Dp, origins).some((l) => cols.some((c) => hits(l, c)));
    return { kicker: false, deck: words, bare: plate && !words };
  }
  // The deck as the columns view shows it: no words and no box where it
  // gives way there (desktop widths; phones decide with their stack).
  const deckShown = () => !columnsOff.deck;
  const deckLines = (panel) => (deckShown() ? lineBoxes(heading?.querySelector(":scope > p"), panel) : []);
  const deckBox = (panel) => (deckShown() ? box(heading?.querySelector(":scope > p"), panel) : null);
  let toolbar = null;
  function placeToolbar(P) {
    const panel = origins;
    toolbar = null;
    if (!modes || !heading || !geo) {
      panel.removeAttribute("data-pj-o-modes");
      return null;
    }
    panel.removeAttribute("data-pj-o-compact");
    delete modes.dataset.pjOForm;
    if (P) return placeToolbarPhone();
    panel.setAttribute("data-pj-o-modes", "");
    const { edge, end } = edges(panel);
    const K = box(heading.querySelector("h2"), panel);
    const D = deckBox(panel);
    let w = modes.offsetWidth, h = modes.offsetHeight;
    const band = (K ? K.bottom : edge) + 14;
    // What the toggle keeps clear of: the kicker, the deck's words (its box
    // has an inset) with a 24 px margin, or 16 px for the tighter forms
    // below, and the chapter rail.
    const text = [], tight = [];
    if (K) text.push(grow(K, 6)), tight.push(grow(K, 6));
    for (const l of deckLines(panel)) {
      text.push({ left: l.left - 24, top: l.top - 8, right: l.right + 8, bottom: l.bottom + 12 });
      tight.push({ left: l.left - 16, top: l.top - 8, right: l.right + 8, bottom: l.bottom + 12 });
    }
    const rail = document.querySelector(".side-index");
    if (rail && rail.offsetWidth && getComputedStyle(rail).display !== "none") {
      const r = grow(rail.getBoundingClientRect(), 8);
      text.push(r), tight.push(r);
    }
    const rect = (x, y) => ({ left: x, top: y, right: x + w, bottom: y + h });
    const gaps = geo.cols.filter(Boolean).map((c) => c.r + 16);
    const bandXs = [edge, ...gaps.filter((x) => x > edge).sort((a, b) => a - b)];
    const find = (avoid) => {
      const free = (r) => r.left >= edge - 0.5 && r.right <= end + 0.5 && r.bottom <= geo.base - 24 && !avoid.some((o) => hits(r, o));
      for (const x of bandXs) if (free(rect(x, band))) return { x, y: band, band: "kicker" };
      if (D) {
        const y = D.bottom + 14;
        const lefts = [end - w, ...geo.cols.filter(Boolean).map((c) => c.l - 16 - w)].filter((x) => x <= end - w).sort((a, b) => b - a);
        for (const x of lefts) if (free(rect(x, y))) return { x, y, band: "deck" };
      }
      return null;
    };
    // Short screens at a desktop width (844 × 390, 780 × 360): the columns
    // fill the kicker's band and the deck has given way. The toggle then
    // rests beside the title, under the folio row, on ground no column
    // reaches, so the coverage landscape is found without scrolling (its
    // full words, never on the folio's own controls or the title's). It
    // keeps 6 px from the folio row's rule and 10 px from a column's top,
    // or, where only that is short (780 × 360), 2 px and 8 px. `marks` are
    // the views it must clear.
    const besideTitle = (marks) => {
      panel.removeAttribute("data-pj-o-compact");
      delete modes.dataset.pjOForm;
      (w = modes.offsetWidth), (h = modes.offsetHeight);
      const folio = $(":scope > .eyebrow", panel);
      const F = folio ? box(folio, panel) : null;
      const near = [...lineBoxes(heading.querySelector("h2"), panel).map((l) => grow(l, 12)),
        ...(folio ? [...folio.children].map((el) => box(el, panel)).filter((q) => q && q.width).map((q) => grow(q, 8)) : [])];
      for (const [gap, rise] of [[6, 10], [2, 8]]) {
        const avoid = [...columnBoxes(4, rise), ...marks, ...text, ...near];
        const top = (F && F.height ? F.bottom : band - 14) + gap;
        for (let y = top; y + h <= geo.base - 24; y += 2) {
          for (let x = edge; x + w <= end + 0.5; x += 4) {
            if (!avoid.some((o) => hits(rect(x, y), o))) return { x, y, band: "title" };
          }
        }
      }
      return null;
    };
    // A place clear of both views' marks, so the toggle never moves when it
    // is pressed; where the chart's sky has none (short screens such as
    // 800 x 600), a place clear of the columns, from which the landscape
    // moves it clear of that view's rings and heads (landToolbar). Only
    // where neither exists does the toggle join the stack under the
    // dateline rather than cover a mark.
    let at = find([...evidenceBoxes(), ...text]);
    // (Beside the title, clear of both views, before a place that holds in
    // the columns view alone: at 926 × 428 the toggle moved when pressed.)
    if (!at && !deckShown()) at = besideTitle(landscapeBoxes());
    if (!at) {
      at = find([...columnBoxes(), ...text]);
      if (at) at.columnsOnly = true;
    }
    if (!at) {
      // The same words with tighter sides, as the Absence filter does at
      // this size (900 x 640).
      panel.setAttribute("data-pj-o-compact", "");
      (w = modes.offsetWidth), (h = modes.offsetHeight);
      at = find([...columnBoxes(), ...tight]);
      if (at) at.columnsOnly = true;
      else panel.removeAttribute("data-pj-o-compact");
    }
    if (!at) {
      // The two choices one above the other, the same words: where the
      // columns, standing clear of the chapter rail, leave no band wide
      // enough for both side by side (800 x 600).
      modes.dataset.pjOForm = "rows";
      (w = modes.offsetWidth), (h = modes.offsetHeight);
      at = find([...columnBoxes(), ...tight]);
      if (at) at.columnsOnly = true;
      else delete modes.dataset.pjOForm;
    }
    // Beside the title, clear of the columns alone (the landscape then
    // lifts it clear of its own marks).
    if (!at && !deckShown()) {
      at = besideTitle([]);
      if (at) at.columnsOnly = true;
    }
    if (!at) {
      panel.setAttribute("data-pj-o-modes", "stack");
      return null;
    }
    setVar(panel, "--pj-o-modes-x", px(at.x));
    setVar(panel, "--pj-o-modes-y", px(at.y));
    toolbar = { ...rect(at.x, at.y), band: at.band, columnsOnly: Boolean(at.columnsOnly), K, D, edge, end, kickerBand: band };
    return toolbar;
  }
  // Phones: the toggle rests in the chart's sky where the columns leave it
  // room (under the deck, beside the tallest columns), so the coverage
  // landscape can be found without scrolling; elsewhere it joins the stack
  // after the index. The landscape view places it after its own plot.
  function placeToolbarPhone() {
    const panel = origins;
    panel.removeAttribute("data-pj-o-modes");
    const { edge, end } = edges(panel);
    const w = modes.offsetWidth, h = modes.offsetHeight;
    if (!w || !h) return null;
    const rest = (x, y) => {
      panel.setAttribute("data-pj-o-modes", "sky");
      setVar(panel, "--pj-o-modes-x", px(x));
      setVar(panel, "--pj-o-modes-y", px(y));
      toolbar = { left: x, top: y, right: x + w, bottom: y + h, band: "sky", columnsOnly: true };
      return toolbar;
    };
    // (The deck and the title as this view shows them: on a phone held
    // sideways either may have given way, phoneLead.)
    const D = deckBox(panel);
    const K = columnsOff.kicker ? null : box(heading.querySelector("h2"), panel);
    const avoid = [...columnBoxes(6, 10), ...deckLines(panel).map((l) => grow(l, 10))];
    if (K) avoid.push(grow(K, 10));
    if (D && D.height) {
      const top = D.bottom + 10;
      // The sky ends above the columns' rule: under it are the dateline and
      // the stack.
      const floor = geo.drawnBase - 12;
      for (let y = top; y <= top + 24 && y + h <= floor; y += 4) {
        for (let x = edge; x + w <= end + 0.5; x += 4) {
          const r = { left: x, top: y, right: x + w, bottom: y + h };
          if (!avoid.some((o) => hits(r, o))) return rest(x, y);
        }
      }
    }
    // A phone held sideways (740 × 360, 568 × 320) has no sky under its
    // deck: the toggle then rests in the folio row's free start, where the
    // coverage landscape lifts it too (clear of that view's y head as well),
    // so it is found without scrolling and stays put when it is pressed.
    const r = sideways() ? folioToggle(w, h, [...avoid, landHeadEstimate()], 0) : null;
    return r ? rest(r.left, r.top) : null;
  }
  // The rows a toggle may take in the folio row's free start, in order:
  // centred on the row, at its top, or just over it under the chapter strip
  // (568 × 320, where the plot's y head stands right under the row); and
  // the folio's own controls, with their margin.
  function folioRows(h) {
    const folio = $(":scope > .eyebrow", origins);
    const F = folio ? box(folio, origins) : null;
    if (!F || !F.height) return { rows: [], near: [] };
    const near = [...folio.children].map((el) => box(el, origins)).filter((q) => q && q.width).map((q) => grow(q, 8));
    // (The masthead, and on phones the chapter strip under it.)
    const roof = Math.max(0, ...[".masthead", ".side-index"].map((sel) => document.querySelector(sel)?.getBoundingClientRect())
      .filter((q) => q && q.width > q.height && q.bottom <= F.top + 0.5).map((q) => q.bottom));
    return { rows: [F.top + (F.height - h) / 2, F.top - 2, roof + 4], near };
  }
  // The first of those rows where a toggle of w × h rests, from the text
  // edge rightward, clear of the folio's controls, of `avoid` (with a margin
  // of m) and of the transport.
  function folioToggle(w, h, avoid, m) {
    const { edge, end } = edges(origins);
    const { rows, near } = folioRows(h);
    const grown = avoid.map((o) => grow(o, m));
    for (const y of rows) {
      for (let x = edge; x + w <= end + 0.5; x += 4) {
        const r = { left: x, top: y, right: x + w, bottom: y + h };
        if (r.bottom <= transportTop() - 8 && ![...grown, ...near].some((o) => hits(r, o))) return r;
      }
    }
    return null;
  }
  // The coverage plot's y head where the landscape view prints it (one
  // 12 px line hanging 10 px over the plot, about 200 px long), for a place
  // chosen in the columns view that must hold in both views.
  function landHeadEstimate() {
    // (Rounded as an element's offsets are, which the landscape measures.)
    const { g } = landscapeGeometry();
    return { left: Math.round(g.left) - 2, top: Math.round(g.top - 10 - 14.4), right: Math.round(g.left) + 200, bottom: Math.round(g.top - 10) };
  }
  function placeCaptionTop(underToggle = false) {
    const panel = origins;
    const T = toolbar;
    if (!T || !T.K) return false;
    const { K, D, edge, end } = T;
    const spots = T.band === "kicker"
      ? [{ x: T.right + 24, y: T.top, centre: T.bottom - T.top }, { x: edge, y: T.bottom + 10 }]
      : [{ x: edge, y: T.kickerBand }];
    // (The last resort before the stack: under the toggle, from its own
    // edge, where the toggle stepped right along the columns.)
    if (underToggle) spots.push({ x: T.left, y: T.bottom + 10 });
    const avoid = geo.cols.filter(Boolean).map((c) => ({ left: c.l - 4, top: c.top - 10, right: c.r + 4, bottom: geo.base }));
    if (K) avoid.push(grow(K, 4));
    avoid.push(grow(T, 10));
    // The deck's words (its box carries an inset): the caption keeps 28 px
    // from their left edge beside them, 12 px from any of them.
    const deckWords = deckLines(panel);
    const deckLeft = deckWords.length ? Math.min(...deckWords.map((l) => l.left)) : D?.left;
    const deckBottom = deckWords.length ? Math.max(...deckWords.map((l) => l.bottom)) : D?.bottom;
    caption.dataset.pjOCapAt = "top";
    // The long caption, the short one, then the short one's three parts on
    // three lines (a key beside the toggle where the column is narrow).
    const FORMS = [["long", 240], ["short", 240], ["stack", 150]];
    for (const spot of spots) {
      const beside = deckLeft !== undefined && deckLeft > spot.x + 120 && deckBottom + 12 > spot.y;
      const width = Math.min(beside ? deckLeft - 28 : end, end) - spot.x;
      for (const [form, least] of FORMS) {
        if (width < least) continue;
        caption.dataset.pjOCap = form;
        setVar(panel, "--pj-o-cap-x", px(spot.x));
        setVar(panel, "--pj-o-cap-w", px(width));
        const c = box(caption, panel);
        if (!c || !c.height) continue;
        const y = spot.centre && c.height < spot.centre ? spot.y + (spot.centre - c.height) / 2 : spot.y;
        const r = { left: spot.x, top: y, right: spot.x + c.width, bottom: y + c.height };
        // Its words, line by line, keep clear (a three-line key's short
        // last lines may stand above a column its first line would meet).
        const words = lineBoxes(caption, panel).map((q) => ({ left: q.left - c.left + spot.x, top: q.top - c.top + y, right: q.right - c.left + spot.x, bottom: q.bottom - c.top + y }));
        const parts = words.length ? words : [r];
        if (r.bottom <= geo.base - 24 && !parts.some((q) => avoid.some((o) => hits(q, o)) || deckWords.some((l) => hits(q, grow(l, 12))))) {
          setVar(panel, "--pj-o-cap", px(y));
          return true;
        }
      }
    }
    caption.dataset.pjOCapAt = "bottom";
    return false;
  }

  /* ---- Vertical layout under the horizon. --------------------------------- */
  // The stack hangs from the horizon: labels at +8 px, the dateline, the
  // caption when it is not at the top, then one row with the chapter's two
  // links, the selected report's plane and the report index, left to right
  // in their DOM order. The index runs out to the viewport's right edge, so
  // rows scrolled past it are off screen, never under another element. Every
  // top is measured, so nothing overlaps at any size. The room between the
  // horizon and the transport is fixed by the field (the columns stand at
  // 73% of the height), so where it runs short the plan gives way one step
  // at a time: the plane's link (the folio's "Open reports in Model scores"
  // opens the same ledger), the long caption, the plane's date and kind, the
  // plane, then the links stand side by side. The dateline and the caption
  // are never dropped. Where even that is too tall, the stack under the
  // dateline scrolls inside its own clipped region (as on phones), and the
  // chart, its labels and its dateline stay exactly in register.
  let laidOut = false;
  const D_WIDE = [{ d: "side", link: 1, meta: 1 }, { d: "side", link: 0, meta: 1 }, { d: "side", link: 0, meta: 0 }, { d: "index" }, { d: "inline" }];
  // Under 1101 px the plane shares a row with the links, and the index
  // takes the next row.
  const D_NARROW = [{ d: "row", link: 1, meta: 1 }, { d: "row", link: 0, meta: 1 }, { d: "row", link: 0, meta: 0 }, { d: "index" }, { d: "inline" }];
  function plansFor(P, wide, capTop) {
    // Phones keep everything and scroll the stack where the room runs out.
    // The caption (what a tile is, the capture order, the undated count)
    // leads the stack, under the dateline it explains; the chapter's two
    // links and the index (the phone's way to choose a report) follow, then
    // the plane. The long caption gives way to the short one, then to one
    // line (with "original" where that still fits on one line). Where the
    // index's first row cannot rest whole under any caption (320 x 640,
    // 375 x 667), the view toggle may lead it instead (tf), so the coverage
    // landscape is found without scrolling, and the index waits whole a
    // scroll away.
    if (P) return [false, true].flatMap((tf) => ["long", "short", "full", "line"].map((cap) => ({ cap, d: "phone", link: 0, meta: 1, tf })));
    const ds = wide ? D_WIDE : D_NARROW;
    if (capTop) return ds.map((d) => ({ cap: null, ...d }));
    return [
      { cap: "long", ...ds[0] }, { cap: "long", ...ds[1] }, { cap: "short", ...ds[1] },
      { cap: "short", ...ds[2] }, { cap: "short", ...ds[3] }, { cap: "short", ...ds[4] },
      // Short desktops (1024 x 640): where the index cannot rest above the
      // transport, the caption and the two links share one line, so both
      // stay in sight; the column labels choose a report there, and the
      // index follows in the stack.
      { cap: "short", d: "capline" }, { cap: "full", d: "capline" }, { cap: "line", d: "capline" },
    ];
  }
  const GAP = 16;
  // The index scroller's own inset, so the rows' focus rings are never cut.
  const DECK_INSET = 4;
  // The least room the scrolling stack may have: one index row with its
  // inset and focus ring. Where the room under the dateline is less, the
  // dateline joins the stack (it then clips under the fixed column labels
  // as the stack scrolls, and never crosses a column).
  const STACK_MIN = 58;
  // One layout pass measures once what every plan needs: the edges, the
  // labels' and the dateline's heights, the caption at the foot in each of
  // its forms, the links stacked and side by side, the index and the toggle.
  // The plans are then laid out by arithmetic alone, so trying all of them
  // (short screens such as 800 x 600 do) costs no reflow per plan; a reflow
  // of this chapter costs tens of milliseconds.
  let M = null;
  // The column labels' drop under the horizon (8 px; 3 px where they stand
  // compact, see compactGuides; above it where they stand thin).
  let guideTop = 8;
  // A short screen held sideways at a desktop width (844 × 390, 812 × 375):
  // under the horizon there is less room than a column label with its
  // count, so at rest the labels waited under the transport, out of sight.
  // There they stand compact: [nn] alone on a 24 px target, 3 px under the
  // horizon, with an inset focus ring, whole in sight (the count stays in
  // each label's accessible name, in the index and in the plane).
  // Shorter still (844 × 340, 812 × 330, the studio's 844 × 328, and phones
  // held sideways at a desktop width, 780-860 × 360-370) the room under the
  // horizon holds the [nn] line but not a 24 px target. There the labels
  // stand thin: each [nn] rests whole in that room and leads the stack (see
  // layout), and its 24 px target reaches up over the foot of its own column
  // (it chooses the same report as a press on the column would); its rule
  // and its focus ring stay on the words, under the horizon, so nothing is
  // drawn on a mark. Where the room is too short for a ring inside it round
  // the words (under 16 px: 812 × 330, 844 × 328), a focused label is filled
  // in amber instead, so the ring never cuts its brackets.
  function compactGuides(P, base) {
    guideTop = 8;
    delete origins.dataset.pjOGuides;
    origins.removeAttribute("data-pj-o-gfill");
    origins.style.removeProperty("--pj-o-gtop");
    origins.style.removeProperty("--pj-o-groom");
    if (P || !guides) return;
    const edge = transportTop();
    const full = Math.max(24, ...$$(":scope > button", guides).map((b) => b.offsetHeight));
    if (base + 8 + full <= edge + 0.5) return;
    if (base + 2 + 24 <= edge + 0.5) {
      origins.dataset.pjOGuides = "compact";
      // (2 px, the region's own top, where 3 would leave the target a pixel
      // short of the transport: 812 × 375.)
      guideTop = base + 3 + 24 <= edge + 0.5 ? 3 : 2;
      setVar(origins, "--pj-o-gtop", px(guideTop));
      return;
    }
    // The words' line (12 px type, set solid) and a pixel either side.
    const room = edge - 1 - (base + 1);
    if (room < 11) return;
    origins.dataset.pjOGuides = "thin";
    origins.toggleAttribute("data-pj-o-gfill", room < 16);
    guideTop = edge - 1 - 24 - base;
    setVar(origins, "--pj-o-gtop", px(guideTop));
    setVar(origins, "--pj-o-groom", px(room));
  }
  function measurePass(P) {
    const panel = origins;
    const shown = (el) => Boolean(el) && getComputedStyle(el).display !== "none";
    const m = { edges: edges(panel), links: {}, cap: {} };
    m.guideH = P ? 0 : Math.max(24, ...$$(":scope > button", guides).map((b) => b.offsetHeight));
    m.dlH = dateline.offsetHeight || 18;
    m.deckH = shown(deck) ? Math.max(0, deck.offsetHeight - 2 * DECK_INSET) : 0;
    m.modesH = shown(modes) ? modes.offsetHeight : 0;
    // The links stacked or side by side, and the caption at the foot in
    // each form, are read when a plan first asks for them (most passes need
    // one of each). The caption at the foot spans the text column whatever
    // its top, so its lines keep their places relative to its own box.
    m.linksOf = (mode) => {
      if (!m.links[mode]) {
        if (baseline) baseline.dataset.pjOLinks = mode;
        m.links[mode] = shown(baseline) ? { w: baseline.offsetWidth, h: baseline.offsetHeight } : { w: 0, h: 0 };
      }
      return m.links[mode];
    };
    m.capOf = (form) => {
      if (!m.cap[form]) {
        caption.dataset.pjOCapAt = "bottom";
        caption.dataset.pjOCap = form;
        const c = box(caption, panel);
        m.cap[form] = shown(caption) && c
          ? { h: caption.offsetHeight, lines: lineBoxes(caption, panel).map((q) => ({ left: q.left - c.left, top: q.top - c.top, right: q.right - c.left, bottom: q.bottom - c.top })), left: c.left }
          : { h: 0, lines: [], left: m.edges.edge };
      }
      return m.cap[form];
    };
    return m;
  }
  // The plane's height at a width, written for the plane itself (the hidden
  // copies are measured once per width and form, then remembered).
  function usePlane(w) {
    const h = planeHeight(w);
    setVar(origins, "--pj-o-plane-h", px(h));
    return view() === "landscape" ? 0 : h;
  }
  // Returns where the stack ends and where the part that must show at rest
  // ends (the links and, on phones, the index).
  function applyPlan(plan, base, P) {
    const panel = origins;
    const m = M || (M = measurePass(P));
    const linksMode = plan.d === "inline" || plan.d === "capline" ? "inline" : "stack";
    const links = m.linksOf(linksMode);
    const capM = plan.cap ? m.capOf(plan.cap) : null;
    // The one-line form with "original" is used only where it is one line.
    if (plan.cap === "full" && capM && new Set(capM.lines.map((q) => Math.round(q.top))).size > 1) return { end: Infinity, must: Infinity, dlTop: base, stackTop: base };
    if (plan.cap) {
      caption.dataset.pjOCap = plan.cap;
      caption.dataset.pjOCapAt = "bottom";
    }
    const planeAt = plan.d === "side" || plan.d === "row" || plan.d === "phone" ? plan.d : plan.below ? "below" : "none";
    panel.dataset.pjOPlane = planeAt;
    if (baseline) baseline.dataset.pjOLinks = linksMode;
    panel.toggleAttribute("data-pj-o-planelink", Boolean(plan.link));
    panel.toggleAttribute("data-pj-o-planemeta", Boolean(plan.meta));
    const { edge, end } = m.edges;
    const capH = capM ? capM.h : 0;
    let y = P ? base + 1 : base + guideTop;
    if (!P) y += m.guideH + 2;
    const dlTop = y;
    setVar(panel, "--pj-o-dl", px(y));
    y += m.dlH + 4;
    // The stack's region starts just under the dateline.
    const stackTop = y - 2;
    const capY = y;
    if (plan.cap) {
      setVar(panel, "--pj-o-cap", px(y));
      y += capH + (P ? 6 : 8);
    }
    const stacked = !P && panel.getAttribute("data-pj-o-modes") === "stack" && modes;
    if (stacked && plan.d !== "capline") {
      setVar(panel, "--pj-o-modes-x", px(edge));
      setVar(panel, "--pj-o-modes-y", px(y));
      y += m.modesH + 8;
    }
    setVar(panel, "--pj-o-links-x", px(edge));
    if (P) {
      // Phones: under the caption, the links, then the index (the phone's
      // way to choose a report), then the selected report's plane and, where
      // the chart's sky has no room for it, the view toggle, one per row.
      // Where the index's first row cannot rest whole above the transport
      // but the toggle can (320 x 640, 375 x 667), the toggle comes first,
      // so the coverage landscape is found without scrolling; the index
      // follows, whole, a scroll away (a part is never sliced at rest).
      setVar(panel, "--pj-o-links", px(y));
      y += links.h + 2;
      const inSky = panel.getAttribute("data-pj-o-modes") === "sky";
      const edgeY = transportTop();
      const toggleFirst = Boolean(plan.tf && modes) && !inSky && view() === "columns" && m.modesH > 0 &&
        y + DECK_INSET + m.deckH > edgeY && y + 6 + m.modesH <= edgeY;
      panel.toggleAttribute("data-pj-o-toggle-first", toggleFirst);
      if (toggleFirst) {
        y += 6;
        setVar(panel, "--pj-o-toggle", px(y));
        y += m.modesH + 8;
      }
      // What must rest in sight: the toggle where it leads, else the index.
      const toggleEnd = y - 8;
      y += DECK_INSET;
      setVar(panel, "--pj-o-deck-x", px(edge));
      setVar(panel, "--pj-o-row", px(y));
      y += m.deckH;
      const must = toggleFirst ? toggleEnd : y;
      y += 8;
      setVar(panel, "--pj-o-plane-x", px(edge));
      setVar(panel, "--pj-o-plane-w", px(end - edge));
      setVar(panel, "--pj-o-plane", px(y));
      y += usePlane(end - edge);
      if (!inSky && !toggleFirst) {
        y += 8;
        setVar(panel, "--pj-o-toggle", px(y));
        y += m.modesH;
      }
      setVar(panel, "--pj-o-end", px(y));
      return { end: y, must, dlTop, stackTop };
    }
    // The links stack at the row's start (or stand side by side); the plane
    // follows; the index takes the rest of the row, out to the viewport's edge.
    let x = edge + links.w + GAP;
    let must = 0;
    if (plan.d === "capline") {
      // The links stand at the caption line's end, centred on its first
      // line, clear of its words by 24 px; the index takes the next row.
      const c = capM;
      const lines = c.lines.map((q) => ({ left: q.left + c.left, top: q.top + capY, right: q.right + c.left, bottom: q.bottom + capY }));
      const first = lines.length ? Math.min(...lines.map((q) => q.top)) : capY;
      const lineH = lines.length ? Math.max(...lines.filter((q) => q.top - first < 4).map((q) => q.bottom)) - first : capH;
      const ly = first + lineH / 2 - links.h / 2;
      const at = { left: end - links.w, top: ly, right: end, bottom: ly + links.h };
      if (!links.w || lines.some((q) => hits(at, { left: q.left - 24, top: q.top, right: q.right + 24, bottom: q.bottom }))) {
        setVar(panel, "--pj-o-end", px(y));
        return { end: Infinity, must: Infinity, dlTop, stackTop };
      }
      setVar(panel, "--pj-o-links-x", px(at.left));
      setVar(panel, "--pj-o-links", px(ly));
      must = Math.max(capY + capH, at.bottom);
      y = must + 8;
      if (stacked) {
        setVar(panel, "--pj-o-modes-x", px(edge));
        setVar(panel, "--pj-o-modes-y", px(y));
        y += m.modesH + 8;
      }
      y += DECK_INSET;
      setVar(panel, "--pj-o-deck-x", px(edge));
      setVar(panel, "--pj-o-row", px(y));
      y += m.deckH;
    } else if (planeAt === "side") {
      // Wide enough that its head and its kinds each keep one line (two
      // lines in all where its date and link give way), while the index
      // beside it keeps room for two rows.
      const base = Math.min(580, Math.max(330, innerWidth * 0.38));
      const natural = planeNatural();
      const w = natural > base && innerWidth - (x + natural + GAP) >= 400 ? natural : base;
      setVar(panel, "--pj-o-plane-x", px(x));
      setVar(panel, "--pj-o-plane-w", px(w));
      setVar(panel, "--pj-o-plane", px(y));
      setVar(panel, "--pj-o-links", px(y));
      const ph = usePlane(w);
      x += w + GAP;
      setVar(panel, "--pj-o-deck-x", px(x));
      setVar(panel, "--pj-o-row", px(y));
      y += Math.max(links.h, ph, m.deckH);
    } else if (planeAt === "row") {
      setVar(panel, "--pj-o-plane-x", px(x));
      setVar(panel, "--pj-o-plane-w", px(end - x));
      setVar(panel, "--pj-o-plane", px(y));
      setVar(panel, "--pj-o-links", px(y));
      y += Math.max(links.h, usePlane(end - x)) + 8;
      setVar(panel, "--pj-o-deck-x", px(edge));
      setVar(panel, "--pj-o-row", px(y));
      y += m.deckH;
    } else {
      const rowH = Math.max(links.h, m.deckH);
      // Side by side, the links sit on the row's middle.
      setVar(panel, "--pj-o-links", px(y + (rowH - links.h) / 2));
      setVar(panel, "--pj-o-deck-x", px(x));
      setVar(panel, "--pj-o-row", px(y));
      y += rowH;
    }
    must ||= y;
    // The last resort (the shortest desktops, where neither the stack nor
    // the chart's sky has room): the plane follows the index in the stack,
    // reached by scrolling it with the rest.
    if (planeAt === "below") {
      const w = Math.max(280, Math.min(planeNatural(), end - edge));
      y += 8;
      setVar(panel, "--pj-o-plane-x", px(edge));
      setVar(panel, "--pj-o-plane-w", px(w));
      setVar(panel, "--pj-o-plane", px(y));
      y += usePlane(w);
    }
    setVar(panel, "--pj-o-end", px(y));
    return { end: y, must, dlTop, stackTop };
  }
  // Where the stack under the horizon has no room for the plane (short or
  // narrow screens), the plane rests in the chart's sky: on free ground above
  // the columns, under the chapter's deck where it can ("Choose a source.
  // Follow the original cells."), else wherever its box clears every column,
  // the kicker, the deck's lines, the toolbar, the caption and the chapter
  // rail. Its place is measured for the tallest report at that width, so a
  // report change never moves it or runs it into a column. The richest form
  // that fits is used: date, kind and ledger link, then the date and kind,
  // then the head and the four kinds alone.
  function placePlaneSky() {
    const panel = origins;
    if (!heading || !geo) return false;
    const { edge, end } = edges(panel);
    const K = box(heading.querySelector("h2"), panel);
    const D = deckBox(panel);
    // Every box the plane keeps clear of, with its margin: the columns (and
    // the empty slot) down to the horizon, the kicker, the deck's lines,
    // the toolbar, a caption at the top and the chapter rail.
    const avoid = [];
    for (const c of geo.cols) if (c) avoid.push({ left: c.l - 12, top: c.top - 12, right: c.r + 12, bottom: geo.base + 2 });
    if (K) avoid.push(grow(K, 10));
    for (const l of deckLines(panel)) avoid.push(grow(l, 14));
    if (toolbar) avoid.push(grow(toolbar, 8));
    const C = caption.dataset.pjOCapAt === "top" ? box(caption, panel) : null;
    if (C && C.height) avoid.push(grow(C, 8));
    const rail = document.querySelector(".side-index");
    if (rail && rail.offsetWidth && getComputedStyle(rail).display !== "none") avoid.push(grow(rail.getBoundingClientRect(), 12));
    const floor = geo.base - 12;
    const top = (K ? K.bottom : 0) + 8;
    const natural = planeNatural();
    const widths = [...new Set([Math.min(natural, end - edge), D ? end - D.left : 0, 480, 420, 360, 300, 280].map(Math.round))]
      .filter((w) => w >= 280 && w <= end - edge + 0.5)
      .sort((a, b) => b - a);
    // Its preferred place: under the deck, starting at the deck's edge.
    const want = { x: D && D.height ? D.left : edge, y: D && D.height ? D.bottom + 14 : top };
    const gaps = geo.cols.filter(Boolean).map((c) => Math.round(c.r + 12));
    const FORMS = [[1, 1], [0, 1], [0, 0]];
    let best = null;
    FORMS.forEach(([link, meta], fi) => {
      panel.toggleAttribute("data-pj-o-planelink", Boolean(link));
      panel.toggleAttribute("data-pj-o-planemeta", Boolean(meta));
      for (const w of widths) {
        const h = planeHeight(w);
        if (!h) continue;
        const xs = [...new Set([want.x, end - w, edge, ...gaps])];
        for (const x of xs) {
          if (x < edge - 0.5 || x + w > end + 0.5) continue;
          for (let y = top; y + h <= floor; y += 2) {
            // Richer forms first, then the nearest place to the deck, then
            // fewer lines.
            const cost = fi * 400 + Math.abs(y - want.y) * 1.2 + Math.abs(x - want.x) * 0.4 + h * 0.5;
            if (best && cost >= best.cost) continue;
            const r = { left: x, top: y, right: x + w, bottom: y + h };
            if (avoid.some((o) => hits(r, o))) continue;
            best = { ...r, w, h, link, meta, cost };
          }
        }
      }
    });
    if (!best) {
      panel.removeAttribute("data-pj-o-planelink");
      panel.removeAttribute("data-pj-o-planemeta");
      return false;
    }
    panel.toggleAttribute("data-pj-o-planelink", Boolean(best.link));
    panel.toggleAttribute("data-pj-o-planemeta", Boolean(best.meta));
    usePlane(best.w);
    panel.dataset.pjOPlane = "sky";
    setVar(panel, "--pj-o-plane-x", px(best.left));
    setVar(panel, "--pj-o-plane-w", px(best.w));
    setVar(panel, "--pj-o-plane", px(best.top));
    return true;
  }
  // Provisional geometry before act 1 has ever been drawn at rest (the page
  // opened on another chapter): the reference's own column formula, replaced
  // by the measured frame as soon as act 1 arrives.
  function provisional() {
    const W = innerWidth, H = innerHeight;
    const drawnY = (y) => (canvasPhone() ? phoneY(y) : y);
    // A column is up to 8 marks wide (0.0043 apart); an empty report's slot
    // sits where a full column's centre would.
    const centre = sources.map((s, i) => (0.045 + (i * 0.88) / Math.max(1, N - 1) + (Math.min(8, stats.get(s.id).total || 8) - 1) * 0.00215) * W);
    const colWidth = 7 * 0.0043 * W + 3;
    const cols = sources.map((s, i) => {
      const total = stats.get(s.id).total;
      if (!total) return null;
      const top = (0.73 - (Math.ceil(total / 8) - 1) * 0.008) * H - 2;
      return { l: centre[i] - colWidth / 2, r: centre[i] + colWidth / 2, top, dtop: drawnY(top + 2) - 2 };
    });
    return { key: `${W}x${H}`, base: 0.73 * H + 3, drawnBase: drawnY(0.73 * H) + 3, centre, pitch: (0.88 / Math.max(1, N - 1)) * W, colWidth, cols, provisional: true };
  }
  // Landscape view: the plot's foot (its caption line), then the links (and
  // the toggle on phones); each point's number chip beside its ring.
  // The columns view's stack region, kept for a switch back from the
  // landscape (the full layout follows once the morph has landed).
  let columnsStack = null, lastArrange = null, columnsModes = null;
  function layoutLandscape() {
    origins.dataset.pjOView = view();
    if (read() || !rendered(origins)) return;
    if (view() !== "landscape") {
      columnsGiveWay();
      origins.removeAttribute("data-pj-o-land-links-off");
      // A toggle lifted to the kicker's band for the landscape goes back to
      // its place in the columns' stack at once (the band is the columns').
      if (origins.hasAttribute("data-pj-o-land-top")) {
        origins.removeAttribute("data-pj-o-land-top");
        if (columnsModes) {
          if (columnsModes.x) setVar(origins, "--pj-o-modes-x", columnsModes.x);
          if (columnsModes.y) setVar(origins, "--pj-o-modes-y", columnsModes.y);
          toolbar = columnsModes.toolbar;
        }
        if (lastArrange) arrangeStack(...lastArrange);
      } else if (columnsModes && toolbar !== columnsModes.toolbar) toolbar = columnsModes.toolbar;
      if (columnsStack) setStack(columnsStack.top, columnsStack.end, columnsStack.strip);
      // The index was hidden in the landscape (its scroll lost with it): it
      // returns where the reader left it.
      if (deck && deck.offsetWidth && Math.abs(deck.scrollLeft - deckScroll) > 0.5) deck.scrollLeft = deckScroll;
      revealFocus();
      return;
    }
    const sel = $(".landscape-selected", landscape);
    if (!sel) return;
    deckGivesWay();
    fitLandParts();
    // The plot's foot: the lowest of its own parts under it.
    const foot = Math.max(...[sel, $(".pj-land-head-x", landscape), ...$$(".pj-land-tick-x", landscape)]
      .filter(Boolean).map((el) => box(el, origins)).filter((q) => q && q.height && q.top >= box(landscape, origins).bottom - 1).map((q) => q.bottom),
      box(landscape, origins).bottom) + 14;
    setVar(origins, "--pj-o-land-foot", px(foot));
    let stacked = origins.getAttribute("data-pj-o-modes") === "stack";
    // A toggle that joins the stack (phones, very short screens) follows the
    // plot's foot where it rests in sight there; where the foot runs under
    // the transport it takes the kicker's band in this view, if the plot
    // leaves that clear. Either way the reader can switch back.
    let lifted = false;
    origins.removeAttribute("data-pj-o-land-top");
    if (stacked || phone()) {
      const toggleEnd = foot + (modes?.offsetHeight || 40);
      if (toggleEnd > transportTop() - 8) {
        lifted = landToolbar();
        // The toggle comes first (it is the way back to the columns): where
        // the selected report's line took its only place over the plot, the
        // line yields, and takes another place clear of the toggle if any.
        if (!lifted && landscape.hasAttribute("data-pj-land-selup")) {
          landscape.removeAttribute("data-pj-land-selup");
          lifted = landToolbar();
          fitLandParts(lifted && toolbar ? [grow(toolbar, 6)] : []);
          if (lifted && landscape.hasAttribute("data-pj-land-selup")) placeChips();
        }
      }
      if (lifted) stacked = false;
      else if (stacked) setVar(origins, "--pj-o-modes-y", px(foot));
      // (A phone's toggle follows the plot's foot here, wherever it rests
      // in the columns view.)
      if (!lifted && phone()) toolbar = null;
    } else if (toolbar?.columnsOnly && landAvoid().some((o) => hits(toolbar, o))) {
      // A toggle placed clear of the columns only (short screens) moves
      // clear of this view's rings and heads; it returns with the columns.
      lifted = landToolbar();
    }
    // Beside a lifted toggle, the chapter's two links take the rest of the
    // band where it is clear, or the band under it, so they stay in sight
    // too. On the shortest screens at a desktop width (844 × 340, 812 × 330,
    // the studio's 844 × 328) a toggle centred on the folio row leaves the
    // links no room beside it (they would print on "Model scores") and none
    // under it (the plot's heads stand there): the toggle then takes the
    // row's top, under the masthead, and the links the band under it, above
    // the plot's heads, so both are pressed without scrolling.
    let linksUp = null;
    if (lifted && !phone() && baseline && toolbar) {
      linksUp = linksNear(toolbar, true);
      if (!linksUp && origins.hasAttribute("data-pj-o-kicker-off")) {
        const was = { x: getVar("--pj-o-modes-x"), y: getVar("--pj-o-modes-y"), toolbar };
        if (landToolbar(true)) linksUp = linksNear(toolbar, true);
        // (No room under it either: the toggle keeps the row's middle.)
        if (!linksUp) {
          setVar(origins, "--pj-o-modes-x", was.x);
          setVar(origins, "--pj-o-modes-y", was.y);
          toolbar = was.toolbar;
          origins.setAttribute("data-pj-o-land-top", "");
        }
      }
    }
    // Short desktops: where the links would rest under the transport, they
    // share the plot's caption line at the text edge, if the line has room
    // and they clear the x axis's head; else they take free ground in the
    // plot's sky (780 × 360, where the title has given way to the plot), so
    // they are pressed without scrolling. Settled before the chips are, so
    // every number keeps clear of them.
    let capLine = null;
    if (!phone() && !stacked && baseline) {
      const lh = baseline.offsetHeight || 24, lw = baseline.offsetWidth || 0;
      if (!linksUp && foot - 6 + lh > transportTop() - 8 && lw) {
        const S = box(sel, origins);
        const { end } = edges(origins);
        const lines = lineBoxes(sel, origins);
        const textRight = Math.max(S.left, ...lines.map((q) => q.right));
        // Centred on the caption's last line of text (its box runs taller).
        const line = lines.length ? lines[lines.length - 1] : S;
        // (Never into the transport: a link's box keeps 4 px above it.)
        const ly = Math.min((line.top + line.bottom) / 2 - lh / 2, transportTop() - 4 - lh);
        const at = { left: end - lw, top: ly, right: end, bottom: ly + lh };
        const heads = $$(".pj-land-head, .pj-land-tick", landscape).map((el) => box(el, origins)).filter((q) => q && q.width);
        if (textRight + 32 <= at.left && !heads.some((q) => hits(at, grow(q, 6)))) capLine = { ...at, foot: Math.max(at.bottom, S.bottom) };
        else if (toolbar) linksUp = linksNear(toolbar, true);
      }
    }
    placeChips(linksUp ? [linksUp] : []);
    let y, top = foot - 10;
    origins.removeAttribute("data-pj-o-land-beside");
    origins.removeAttribute("data-pj-o-land-links-off");
    if (phone() || stacked) {
      // Phones (and a stacked toolbar): the toggle and the links follow the
      // plot's foot. On phones the plot is the picture and the index below
      // it chooses (the points are too close to tap one by one). Links that
      // would touch the transport close up on the plot's caption line.
      y = lifted ? foot : foot + modes.offsetHeight + 8;
      const lh = baseline?.offsetHeight || 24;
      // (Not where the line stands over the plot instead: there the links
      // would meet the x axis's ticks, so they wait in the stack.)
      if (lifted && y + lh > transportTop() - 6 && !landscape.hasAttribute("data-pj-land-selup")) y = Math.max(box(sel, origins).bottom + 4, transportTop() - 6 - lh);
      setVar(origins, "--pj-o-land-links", px(y));
      y += (baseline?.offsetHeight || 24) + 8;
      setVar(origins, "--pj-o-land-deck", px(y));
      if (phone()) y += Math.max(0, (deck?.offsetHeight || 0) - 2 * DECK_INSET);
    } else {
      const lh = baseline?.offsetHeight || 24;
      y = foot - 6 + lh;
      if (linksUp) {
        origins.setAttribute("data-pj-o-land-beside", "");
        setVar(origins, "--pj-o-land-lx", px(linksUp.left));
        setVar(origins, "--pj-o-land-ly", px(linksUp.top));
        top = Math.min(top, linksUp.top - 6);
        y = linksUp.bottom;
      } else if (capLine) {
        origins.setAttribute("data-pj-o-land-beside", "");
        setVar(origins, "--pj-o-land-lx", px(capLine.left));
        setVar(origins, "--pj-o-land-ly", px(capLine.top));
        top = Math.min(top, capLine.top - 6);
        y = capLine.foot;
      } else if (y > transportTop() - 8 && top > transportTop() - 8) {
        // Nowhere at all (860 × 370, 812 × 375: the title, the toggle and
        // the selected report's line fill the plot's sky, and its foot
        // meets the transport): the links give way in this view rather than
        // take keyboard focus out of sight under the transport. They wait
        // in the columns view, one press of the toggle away.
        origins.setAttribute("data-pj-o-land-links-off", "");
        y = top;
      }
    }
    // As in the columns view, what runs past the transport is reached by
    // scrolling the stack, from the plot's foot down.
    setVar(origins, "--pj-o-end", px(y));
    setStack(top, y);
    // Where the selected report's line finds no place above the transport
    // (a phone held sideways: 568 × 320, 640 × 360, 812 × 375), it gives way
    // rather than print under the transport's controls; the report's name
    // and counts stay in its point's accessible name and in the index.
    landscape.removeAttribute("data-pj-land-seloff");
    if (lineBoxes(sel, origins).some((l) => l.bottom > transportTop() - 2)) landscape.setAttribute("data-pj-land-seloff", "");
  }
  // A plot drawn close to the transport (844 x 390): its x head and the
  // selected report's line would rest under the transport, out of sight.
  // The x head then stands inside the plot over the end of its own axis,
  // and the line takes the band over the plot beside the y head; each only
  // where it clears every ring and head, else it stays where it was.
  function fitLandParts(avoidMore = []) {
    landscape.removeAttribute("data-pj-land-xin");
    landscape.removeAttribute("data-pj-land-selup");
    landscape.removeAttribute("data-pj-land-xtight");
    const floor = transportTop() - 4;
    // The x axis's numbers hang 8 px under it. On the shortest screens at a
    // desktop width (844 × 340, the studio's 844 × 328) that runs under the
    // transport, so they hang tight under the axis instead: set solid, 1 px
    // below it, their tick marks folded away (each number is centred on its
    // value). They never print inside the plot, where the rings stand.
    const xUnder = $$(".pj-land-tick-x:not([data-zero]), .pj-land-origin", landscape).some((el) => {
      const q = box(el, origins);
      return q && q.height && q.bottom > transportTop() - 1;
    });
    if (xUnder) landscape.setAttribute("data-pj-land-xtight", "");
    const hx = $(".pj-land-head-x", landscape), hy = $(".pj-land-head-y", landscape), sel = $(".landscape-selected", landscape);
    const { g, points } = landscapeGeometry();
    const { RX, RY } = ringSize();
    const rings = points.map((p) => ({ left: p.x - RX - 2, top: p.y - RY - 2, right: p.x + RX + 2, bottom: p.y + RY + 2 }));
    const textOf = (el) => {
      const lines = lineBoxes(el, origins);
      return lines.length ? { left: Math.min(...lines.map((q) => q.left)), top: Math.min(...lines.map((q) => q.top)), right: Math.max(...lines.map((q) => q.right)), bottom: Math.max(...lines.map((q) => q.bottom)) } : null;
    };
    if (hx && box(hx, origins).bottom > floor) {
      landscape.setAttribute("data-pj-land-xin", "");
      const b = textOf(hx);
      if (!b || rings.some((o) => hits(b, o))) landscape.removeAttribute("data-pj-land-xin");
    }
    // (Phones held sideways too, 740 × 360: there the folio row's controls
    // stand just over that band, and the line is set as tight as the head.)
    if (sel && hy && box(sel, origins).bottom > floor && (!phone() || sideways())) {
      const H = textOf(hy);
      if (!H) return;
      const folio = $(":scope > .eyebrow", origins);
      const text = [
        ...(origins.hasAttribute("data-pj-o-kicker-off") ? [] : lineBoxes(heading?.querySelector("h2"), origins)),
        ...(origins.hasAttribute("data-pj-o-deck-off") ? [] : lineBoxes(heading?.querySelector(":scope > p"), origins)),
      ].map((l) => grow(l, 6));
      // (The folio row's pill keeps its own padding round its words.)
      if (folio) for (const el of folio.children) {
        const q = box(el, origins);
        if (q && q.width) text.push(grow(q, 3));
      }
      landscape.setAttribute("data-pj-land-selup", "");
      // Its place: the first clear one rightward along the band, at the y
      // head's line or a little higher (the top rings stand close under it).
      let placed = false;
      const { end } = edges(origins);
      // (A phone's band is tighter: it tries the steps between as well.)
      for (const gap of phone() ? [9, 11, 13, 15, 17] : [9, 13, 17]) {
        setVar(landscape, "--pj-land-sel-gap", px(gap));
        for (let x = H.right + 24; !placed; x += 8) {
          setVar(landscape, "--pj-land-sel-x", px(x - g.left));
          const b = textOf(sel);
          if (!b || b.right > end + 0.5) break;
          placed = ![...rings, ...text, ...avoidMore].some((o) => hits(b, o));
        }
        if (placed) break;
      }
      if (!placed) landscape.removeAttribute("data-pj-land-selup");
    }
  }
  // What a control lifted into the kicker's band keeps clear of: every
  // ring, the plot's heads and ticks, and the deck unless it has given way.
  function landAvoid(m = 6) {
    const { points } = landscapeGeometry();
    const { RX, RY } = ringSize();
    const avoid = points.map((p) => ({ left: p.x - RX - m, top: p.y - RY - m, right: p.x + RX + m, bottom: p.y + RY + m }));
    for (const el of $$(".pj-land-head, .pj-land-tick, .pj-land-origin", landscape)) {
      const b = restBox(el, origins);
      if (b && b.width) avoid.push(grow(b, m));
    }
    const D = box(heading?.querySelector(":scope > p"), origins);
    if (D && !origins.hasAttribute("data-pj-o-deck-off")) avoid.push(grow(D, 12));
    // The selected report's line, where it stands over the plot.
    if (landscape.hasAttribute("data-pj-land-selup")) for (const l of lineBoxes($(".landscape-selected", landscape), origins)) avoid.push(grow(l, m));
    return avoid;
  }
  // The chapter's two links (side by side, as the landscape sets them) beside
  // a toggle lifted over the plot, centred on its row, or else in the band
  // under it from the text edge rightward: clear of every ring, the plot's
  // heads and ticks, the selected report's line where it stands over the
  // plot, the chapter's title and the folio row's own controls, and above
  // the transport; with `sky`, else on any free ground over the plot. Null
  // where none is clear.
  function linksNear(T, sky = false) {
    const lw = baseline.offsetWidth, lh = baseline.offsetHeight;
    if (!lw || !lh) return null;
    const { edge, end } = edges(origins);
    const folio = $(":scope > .eyebrow", origins);
    const heads = [
      ...(origins.hasAttribute("data-pj-o-kicker-off") ? [] : lineBoxes(heading?.querySelector("h2"), origins)),
      ...(folio ? [...folio.children].map((el) => box(el, origins)).filter((q) => q && q.width) : []),
    ].map((q) => grow(q, 8));
    const avoid = [...landAvoid(), ...heads, grow(T, 6)];
    const ok = (r) => r.left >= edge - 0.5 && r.right <= end + 0.5 && r.bottom <= transportTop() - 4 && !avoid.some((o) => hits(r, o));
    const ly = (T.top + T.bottom) / 2 - lh / 2;
    const beside = { left: T.right + 24, top: ly, right: T.right + 24 + lw, bottom: ly + lh };
    if (ok(beside)) return beside;
    const y = T.bottom + 6;
    for (let x = edge; x + lw <= end + 0.5; x += 4) {
      const under = { left: x, top: y, right: x + lw, bottom: y + lh };
      if (ok(under)) return under;
    }
    // `sky`: any free ground over the plot, from under the folio row down to
    // the plot's top, from the text edge rightward.
    if (sky) {
      const F = folio ? box(folio, origins) : null;
      const { g } = landscapeGeometry();
      for (let sy = (F && F.height ? F.bottom : T.top) + 2; sy + lh <= g.top; sy += 2) {
        for (let x = edge; x + lw <= end + 0.5; x += 4) {
          const free = { left: x, top: sy, right: x + lw, bottom: sy + lh };
          if (ok(free)) return free;
        }
      }
    }
    return null;
  }
  // The stacked toggle's place in the landscape (a toggle that would
  // otherwise follow the plot's foot, where short screens push it under the
  // transport): the kicker's band, from the text edge rightward, clear of
  // landAvoid(). The chips then keep clear of it. `roof`: the folio row's
  // top only, under the masthead (where the title has given way to the plot
  // and the links need the band under the toggle, 844 × 340).
  function landToolbar(roof = false) {
    origins.removeAttribute("data-pj-o-land-top");
    const K = box(heading?.querySelector("h2"), origins);
    if (!K || !modes) return false;
    const { edge, end } = edges(origins);
    const w = modes.offsetWidth, h = modes.offsetHeight;
    const y = K.bottom + 12;
    const avoid = landAvoid();
    // (The band ends above the transport: under it the toggle would be out
    // of reach at 568 × 320, where the title's foot meets the transport.)
    const clear = (c) => c.left >= edge - 0.5 && c.right <= end + 0.5 && !avoid.some((o) => hits(c, o)) && c.bottom <= transportTop() - 8;
    // Where it rests in the columns view if that is clear here too (it then
    // never moves under the pointer), or a step up to the band's top at the
    // same x; else the band from the text edge rightward.
    const was = columnsModes?.toolbar;
    const tries = roof ? [] : was && !phone() ? [{ x: was.left, y: was.top }, { x: was.left, y }] : was && sideways() ? [{ x: was.left, y: was.top }] : [];
    let r = null;
    for (const t of tries) {
      const c = { left: t.x, top: t.y, right: t.x + w, bottom: t.y + h };
      if (clear(c)) {
        r = c;
        break;
      }
    }
    for (let x = edge; !roof && !r && x + w <= end + 0.5; x += 4) {
      const c = { left: x, top: y, right: x + w, bottom: y + h };
      if (clear(c)) r = c;
    }
    // A phone held sideways leaves no band under the title: the toggle then
    // stands beside the title's lines, under the folio row, or (where the
    // title has given way to the plot) in the folio row's free start. It
    // stays in sight, so the reader can always switch back.
    if (!r) {
      const kickerOff = origins.hasAttribute("data-pj-o-kicker-off");
      const folio = $(":scope > .eyebrow", origins);
      const F = folio ? box(folio, origins) : null;
      const near = [...(kickerOff ? [] : lineBoxes(heading?.querySelector("h2"), origins).map((l) => grow(l, 12))),
        ...(folio ? [...folio.children].map((el) => box(el, origins)).filter((q) => q && q.width).map((q) => grow(q, 8)) : [])];
      // The margin to the plot's heads is tighter here: the folio row ends
      // 2 px over the y head at 667 x 375, and at 740 x 360 only the row's
      // own top leaves the y head its line.
      const ok = (c, m) => {
        const avoid2 = landAvoid(m);
        return c.left >= edge - 0.5 && c.right <= end + 0.5 && !avoid2.some((o) => hits(c, o)) && !near.some((o) => hits(c, o)) && c.bottom <= transportTop() - 8;
      };
      const rows = [];
      if (F && !roof) rows.push([Math.max(K.top, F.bottom + 6), 2]);
      if (F && kickerOff && !roof) rows.push([F.top + (F.height - h) / 2, 2], [F.top - 2, 0]);
      // (Over the folio row, under the chapter strip: 568 × 320, where the
      // y head stands right under the row; and under the masthead where the
      // links need the band under the toggle.)
      if (F && kickerOff && (phone() || roof)) rows.push([folioRows(h).rows[2], 0]);
      for (const [ry, m] of rows) {
        for (let x = edge; !r && x + w <= end + 0.5; x += 4) {
          const c = { left: x, top: ry, right: x + w, bottom: ry + h };
          if (ok(c, m)) r = c;
        }
        if (r) break;
      }
    }
    if (!r) return false;
    origins.setAttribute("data-pj-o-land-top", "");
    setVar(origins, "--pj-o-modes-x", px(r.left));
    setVar(origins, "--pj-o-modes-y", px(r.top));
    if (heading && modes.previousElementSibling !== heading) {
      const focused = document.activeElement;
      heading.after(modes);
      if (focused && focused !== document.activeElement && modes.contains(focused)) focused.focus({ preventScroll: true });
    }
    toolbar = { ...r, band: "kicker" };
    return true;
  }
  // Each point's number is its button: a 26 px chip beside its ring, clear
  // of every other chip, ring, tick, head and the toolbar. Where the spot
  // above the ring is taken (two reports can share a point: [01] and [05]
  // both have 4 configurations and 10 evaluations), the chip stands off with
  // a leader to its ring. The rings stay exactly on their points.
  // The ring hugs its report's cluster. The field spreads a report's cells
  // over an ellipse .013 of the viewport's width across and .013 of its
  // height tall (the reference's landscape layout), so the ring is that
  // ellipse with a mark's width to spare: every cell inside, none cut. The
  // marks are drawn larger on large screens, so the spare grows with them.
  function ringSize() {
    const spare = 4 + Math.max(0, (Math.max(innerWidth, innerHeight) - 1440) * 0.004);
    return { RX: 0.013 * innerWidth + spare, RY: 0.013 * innerHeight + spare };
  }
  // Where the plot reaches the chapter's deck (short screens: the plot's top
  // starts at a fixed share of the height), the deck gives way to the plot
  // in this view, so no line of it prints over a ring, a dot or the axis
  // head; it returns with the columns.
  // On a phone held sideways (667 x 375) the story draws the plot across
  // the chapter's title as well: the title gives way too, in this view only
  // (the folio row above still names the chapter).
  function deckGivesWay() {
    // From 761 px a deck that gave way to the columns stays away in this
    // view too: the chart's sky (the toggle's place) was laid out without it.
    origins.toggleAttribute("data-pj-o-deck-off", columnsOff.deck && !phone());
    origins.removeAttribute("data-pj-o-kicker-off");
    origins.removeAttribute("data-pj-o-deck-bare");
    landscape.style.removeProperty("--pj-land-hy-dy");
    landscape.removeAttribute("data-pj-land-hy-tight");
    const { points } = landscapeGeometry();
    const { RX, RY } = ringSize();
    const marks = points.map((p) => ({ left: p.x - RX, top: p.y - RY, right: p.x + RX, bottom: p.y + RY }));
    // Where the title's last line comes down onto the y head by a few px
    // (812 × 375), the head steps down just clear of it, if the rings under
    // it leave the room; where they do not, its line is set tight (its words
    // keep their place over the plot, its box no longer reaches up into the
    // title's), and it steps down what room is left. The title keeps its place.
    const hy = $(".pj-land-head-y", landscape);
    const title = lineBoxes(heading?.querySelector("h2"), origins);
    const fit = () => {
      const H = hy && lineBoxes(hy, origins)[0];
      if (!H) return true;
      const under = title.filter((l) => l.left < H.right && l.right > H.left && l.bottom > H.top && l.top < H.top);
      const by = under.length ? Math.max(...under.map((l) => l.bottom)) - H.top + 1 : 0;
      if (by <= 1) return true;
      if (by > 8 || marks.some((q) => hits({ ...H, top: H.top + by, bottom: H.bottom + by }, grow(q, 2)))) return false;
      setVar(landscape, "--pj-land-hy-dy", px(by));
      return true;
    };
    if (!fit()) {
      landscape.setAttribute("data-pj-land-hy-tight", "");
      fit();
    }
    for (const el of $$(".pj-land-head, .pj-land-tick, .pj-land-origin", landscape)) {
      const b = box(el, origins);
      if (b && b.width) marks.push(b);
    }
    // The deck keeps 3 px clear; the title only gives way where the plot
    // reaches into its letters (a line's text box runs a few px past them).
    for (const [el, attr, m] of [[heading?.querySelector(":scope > p"), "data-pj-o-deck-off", 3], [heading?.querySelector("h2"), "data-pj-o-kicker-off", -4]]) {
      const lines = lineBoxes(el, origins);
      if (lines.some((l) => marks.some((q) => hits(l, grow(q, m))))) origins.setAttribute(attr, "");
    }
    // The deck's plate hides what lies under it: where it reaches a ring
    // its words clear, the plate alone goes (as in the columns view).
    const D = box(heading?.querySelector(":scope > p"), origins);
    if (D && D.width && !origins.hasAttribute("data-pj-o-deck-off") && marks.some((q) => hits(D, q))) origins.setAttribute("data-pj-o-deck-bare", "");
    // A phone held sideways: the deck runs on under the transport (from
    // 282 px against a transport at 299 at 740 × 360), into the row the
    // plot's foot needs. It gives way in this view as in the columns view.
    if (phone() && lineBoxes(heading?.querySelector(":scope > p"), origins).some((l) => l.bottom > transportTop() - 2)) {
      origins.setAttribute("data-pj-o-deck-off", "");
    }
  }
  // Phones: a point reached with the keyboard shows its number in a clear
  // place while it holds focus (its name is in its accessible name, and in
  // the index under the plot), never its name over the neighbouring rings.
  // (Keyboard focus only: a press focuses its point on the way down, and
  // moving that point's chip then took the target from under the pointer,
  // so the click landed on the chapter and the empty report, whose only
  // target is its dashed ring, could not be chosen. The press selects the
  // report, and the chip follows the selection.)
  for (const type of ["focusin", "focusout"]) {
    landscape?.addEventListener(type, (event) => {
      if (!(phone() || sparse) || read() || !event.target?.matches?.(".landscape-point")) return;
      if (type === "focusin") {
        if (event.target.matches(":focus-visible")) placeChips();
      } else requestAnimationFrame(() => placeChips());
    });
  }
  // Where the plot is too short for every report's number to find a clear
  // place (a phone held sideways at a desktop width, 844 x 390), it is
  // drawn as on phones: the current report's number, and the number of a
  // point reached with the keyboard, each in its own clear place; the other
  // points are their rings alone and take no touch (they stand too close
  // to tap one by one; each is still a button named by its report). Numbers
  // never print on numbers.
  let sparse = false, sparseKey = "";
  // Shared rings' numbers that found no clear place at this size (a phone
  // held sideways, 740 × 360): their ring then shows the chosen number only.
  // (`again`: the second pass of one placement, after such a decision.)
  let matesOff = false;
  let chipExtra = [];
  function placeChips(extra = chipExtra, again = false) {
    chipExtra = extra;
    const grid = $(".landscape-grid", landscape);
    if (!grid || landscape.hidden || !grid.offsetWidth) return;
    const panel = origins;
    const P = phone();
    const G = box(grid, panel);
    const { RX, RY } = ringSize();
    setVar(landscape, "--pj-o-ring-w", px(2 * RX));
    setVar(landscape, "--pj-o-ring-h", px(2 * RY));
    // The ring's reach from its centre along a direction.
    const reachAt = (ux, uy) => 1 / Math.sqrt((ux / RX) ** 2 + (uy / RY) ** 2);
    const points = $$(".landscape-point[data-source]", landscape).map((el) => ({
      el,
      sel: el.classList.contains("selected"),
      x: G.left + (parseFloat(el.style.getPropertyValue("--px")) || 0) * G.width,
      y: G.bottom - (parseFloat(el.style.getPropertyValue("--py")) || 0) * G.height,
      w: el.offsetWidth,
      h: el.offsetHeight,
    }));
    // Phones: only the current report's number shows (the plot is the
    // picture here), and a point reached with the keyboard shows its own
    // while it holds focus; each takes the same clear place as any chip,
    // and the other points are their rings alone.
    // (Decided afresh for each size and set of blocks; phones keep their own.)
    const key = `${innerWidth}x${innerHeight}:${extra.map((b) => Math.round(b.left)).join(",")}`;
    if (P || key !== sparseKey) sparse = false;
    // (Phones decide the shared numbers afresh for each placement: whether
    // they find a clear place depends on which report is chosen.)
    if (key !== sparseKey || (P && !again)) matesOff = false;
    sparseKey = key;
    origins.toggleAttribute("data-pj-o-sparse", !P && sparse);
    const few = P || sparse;
    // Reports that share a point (the same counts: [01] and [05] at 4
    // configurations and 10 evaluations) share one ring. Where the rings
    // take no touch (sparse) one ring would read as one report, and a press
    // on it could land on either report's cells (a press on [01]'s ring
    // chose [05]). There the reports sharing a ring always show their
    // numbers, side by side on one leader, each its own target, so the
    // ring reads as two reports and either is chosen by its number.
    // (Phones too, for the numbers, but only where they find a clear place,
    // below: their points take no touch, and the index under the plot
    // chooses.)
    for (const p of points) p.el.removeAttribute("data-pj-share");
    const mates = new Set();
    if (few && !matesOff) {
      for (const p of points) {
        if (points.some((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) <= 1)) mates.add(p.el);
      }
      for (const el of mates) el.setAttribute("data-pj-share", "");
    }
    const active = document.activeElement;
    const focused = few && active?.matches?.(":focus-visible") ? active : null;
    const lit = (p) => p.sel || p.el === focused || mates.has(p.el);
    const chips = few ? points.filter(lit) : points;
    if (few) {
      for (const p of points) {
        if (lit(p)) continue;
        setVar(p.el, "--pj-lx", "0px");
        setVar(p.el, "--pj-ly", "0px");
        p.el.removeAttribute("data-pj-lead");
      }
    }
    // Rings are ellipses: a chip or a leader keeps 2 px clear of each
    // (measured in the ring's own scale, where it is a unit circle).
    const EX = RX + 2, EY = RY + 2;
    const chipOnRing = (r, q) => Math.hypot((Math.max(r.left, Math.min(q.x, r.right)) - q.x) / EX, (Math.max(r.top, Math.min(q.y, r.bottom)) - q.y) / EY) < 1;
    const leadOnRing = (l, q) => {
      const x1 = (l.x1 - q.x) / EX, y1 = (l.y1 - q.y) / EY, dx = (l.x2 - l.x1) / EX, dy = (l.y2 - l.y1) / EY, len = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / len));
      return Math.hypot(x1 + t * dx, y1 + t * dy) < 1;
    };
    // Text and controls a chip keeps clear of (with a margin), and that a
    // leader never crosses (the boxes themselves).
    const blocks = [];
    for (const el of $$(".pj-land-tick, .pj-land-head, .pj-land-origin", landscape)) {
      const b = restBox(el, panel);
      if (b && b.width) blocks.push([b, 3]);
    }
    if (toolbar) blocks.push([toolbar, 8]);
    for (const b of extra) blocks.push([b, 8]);
    const lifted = landscape.hasAttribute("data-pj-land-selup") && $(".landscape-selected", landscape);
    if (lifted) for (const l of lineBoxes(lifted, panel)) blocks.push([l, 4]);
    const kickerOff = origins.hasAttribute("data-pj-o-kicker-off");
    const K = box(heading?.querySelector("h2"), panel), D = box(heading?.querySelector(":scope > p"), panel);
    if (K && !kickerOff) blocks.push([K, 6]);
    if (D && !origins.hasAttribute("data-pj-o-deck-off")) blocks.push([D, 8]);
    const avoid = blocks.map(([b, m]) => grow(b, m));
    const walls = blocks.map(([b]) => b);
    const { edge, end } = edges(panel);
    const bounds = { left: Math.max(4, edge - 40), right: Math.min(innerWidth - 4, end + 40), top: (K ? (kickerOff ? K.top : K.bottom) : 0) + 8, bottom: Math.min(G.bottom + 30, transportTop() - 4) };
    // Does the segment l cross the box r? (Liang-Barsky.)
    const crosses = (l, r) => {
      let t0 = 0, t1 = 1;
      const dx = l.x2 - l.x1, dy = l.y2 - l.y1;
      for (const [q, d] of [[l.x1 - r.left, -dx], [r.right - l.x1, dx], [l.y1 - r.top, -dy], [r.bottom - l.y1, dy]]) {
        if (d === 0) {
          if (q < 0) return false;
          continue;
        }
        const t = q / d;
        if (d < 0) {
          if (t > t1) return false;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return false;
          if (t < t1) t1 = t;
        }
      }
      return true;
    };
    const side = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    const meet = (a, b) =>
      side(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1) * side(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2) < 0 &&
      side(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1) * side(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2) < 0;
    // Every place a chip may take around its ring, cheapest first: right
    // above it, then beside or below it, then further out on a leader. A
    // chip never covers another ring, a tick, a head or the toolbar; a
    // leader that crosses another ring is a last resort.
    const PREF = [0, 1, 2, 3, 3, 4, 6, 6, 5];
    // Reports that share a point (the same counts, as [01] and [05] at 4
    // configurations and 10 evaluations) share one chip place: their
    // numbers side by side in report order on one leader, so neither has
    // to part across a neighbour's ring to find room.
    const SHARE = 4;
    const units = [];
    for (const p of chips) {
      const u = units.find((g) => Math.hypot(g.x - p.x, g.y - p.y) <= 1);
      if (u) u.members.push(p);
      else units.push({ x: p.x, y: p.y, members: [p] });
    }
    for (const u of units) {
      u.sel = u.members.some((m) => m.sel);
      u.w = u.members.reduce((sum, m) => sum + m.w, 0) + SHARE * (u.members.length - 1);
      u.h = Math.max(...u.members.map((m) => m.h));
    }
    const cands = units.map((p) => {
      const hw = p.w / 2, hh = p.h / 2;
      const others = points.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) > 1);
      // A point already lying under a block of text (on short screens the
      // deck reaches the plot's top) may lead out of that block.
      const ownWalls = walls.filter((o) => !(p.x >= o.left && p.x <= o.right && p.y >= o.top - RY && p.y <= o.bottom + RY));
      const list = [];
      // Twenty-four directions (every 15°), so a chip in a crowded cluster
      // finds the gap between its neighbours' chips and leaders.
      for (let k = 0; k < 24; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 12;
        const ux = Math.cos(a), uy = Math.sin(a);
        const edgeAt = Math.min(Math.abs(ux) > 1e-6 ? hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? hh / Math.abs(uy) : Infinity);
        const ring = reachAt(ux, uy);
        // (The longest leaders serve the crowded corner by the origin, where
        // the empty report's slot and its near neighbours meet.)
        for (const extra of [0, 6, 14, 24, 36, 50, 66, 84, 104]) {
          const reach = ring + 3 + edgeAt + extra;
          const cx = p.x + ux * reach, cy = p.y + uy * reach;
          const r = { left: cx - hw, top: cy - hh, right: cx + hw, bottom: cy + hh };
          if (r.left < bounds.left || r.right > bounds.right || r.top < bounds.top || r.bottom > bounds.bottom) continue;
          if (others.some((q) => chipOnRing(r, q)) || avoid.some((o) => hits(r, o))) continue;
          const lead = extra > 0 ? { x1: p.x + ux * (ring + 1), y1: p.y + uy * (ring + 1), x2: p.x + ux * (reach - edgeAt - 2), y2: p.y + uy * (reach - edgeAt - 2) } : null;
          if (lead && ownWalls.some((o) => crosses(lead, o))) continue;
          const over = lead ? others.filter((q) => leadOnRing(lead, q)).length : 0;
          list.push({ cx, cy, r, ux, uy, lead, cost: PREF[Math.round((Math.min(k, 24 - k) * 2) / 3)] + extra * 1.2 + (lead ? 4 : 0) + over * 300 });
        }
      }
      return list.sort((a, b) => a.cost - b.cost);
    });
    // Chips never overlap each other, and no leader runs under a chip.
    const at = cands.map(() => null);
    const clash = (c, i) => {
      let pen = 0;
      for (let j = 0; j < at.length; j++) {
        const d = at[j];
        if (j === i || !d) continue;
        if (hits(c.r, grow(d.r, 3))) pen += 1e4;
        if (d.lead && crosses(d.lead, grow(c.r, 2))) pen += 1e4;
        if (c.lead && crosses(c.lead, grow(d.r, 2))) pen += 1e4;
        if (c.lead && d.lead && meet(c.lead, d.lead)) pen += 200;
      }
      return pen;
    };
    // The chips with the fewest clean places settle first (the current
    // report's before any other), each in its cheapest free place; then
    // every chip in turn moves to its cheapest place given the others,
    // until nothing moves.
    const clean = cands.map((list) => list.filter((c) => c.cost < 300).length);
    const order = units.map((_, i) => i).sort((a, b) => units[b].sel - units[a].sel || clean[a] - clean[b]);
    for (const i of order) at[i] = cands[i].find((c) => clash(c, i) === 0) || cands[i][0] || null;
    for (let pass = 0; pass < 16; pass++) {
      let moved = false;
      for (const i of order) {
        let best = at[i], bestCost = best ? best.cost + clash(best, i) : Infinity;
        for (const c of cands[i]) {
          if (c.cost >= bestCost) break;
          const cost = c.cost + clash(c, i);
          if (cost < bestCost) (best = c), (bestCost = cost);
        }
        if (best !== at[i]) (at[i] = best), (moved = true);
      }
      if (!moved) break;
    }
    // Two chips still meeting in a crowded cluster (each one's every other
    // place is taken given the rest) are placed again together: the
    // cheapest pair of places that clears every chip and each other.
    for (let i = 0; i < at.length; i++) {
      if (!at[i] || clash(at[i], i) === 0) continue;
      const j = at.findIndex((d, k) => k !== i && d && (hits(at[i].r, grow(d.r, 3)) || (d.lead && crosses(d.lead, grow(at[i].r, 2))) || (at[i].lead && crosses(at[i].lead, grow(d.r, 2)))));
      if (j < 0) continue;
      const was = [at[i], at[j]];
      let pair = null, pairCost = Infinity;
      for (const a of cands[i]) {
        if (a.cost >= pairCost) break;
        at[i] = a;
        at[j] = null;
        if (clash(a, i)) continue;
        for (const c of cands[j]) {
          if (a.cost + c.cost >= pairCost) break;
          at[j] = c;
          if (!clash(c, j) && !clash(a, i)) {
            (pair = [a, c]), (pairCost = a.cost + c.cost);
            break;
          }
        }
      }
      [at[i], at[j]] = pair || was;
    }
    // A number with no clear place left: the plot is drawn sparse instead.
    if (!few && at.some((c, i) => !c || clash(c, i) > 0)) {
      sparse = true;
      return placeChips(extra, true);
    }
    // On phones the shared numbers are labels only (the points take no
    // touch; the index chooses), so they show only where they read true:
    // on a leader that crosses no other report's ring or dot, each number
    // resting nearer its own ring than any other. In the cluster by the
    // origin (390 × 844, 320 × 640) every way out of [01] and [05]'s ring
    // crosses a neighbour, and a pair resting beside [13]'s ring reads as
    // [13]'s; there the ring keeps the chosen number alone.
    const misread = (c, u) => {
      let left = c.cx - u.w / 2;
      return u.members.some((m) => {
        const mx = left + m.w / 2;
        left += m.w + SHARE;
        const d = (q) => Math.hypot((mx - q.x) / RX, (c.cy - q.y) / RY);
        const own = d(u);
        return points.some((q) => Math.hypot(q.x - u.x, q.y - u.y) > 1 && d(q) < own);
      });
    };
    // Shared numbers with no clear place: the chosen number stands alone.
    if (mates.size && units.some((u, i) => u.members.some((m) => mates.has(m.el)) && (!at[i] || clash(at[i], i) > 0 || (P && (at[i].cost >= 300 || misread(at[i], u)))))) {
      matesOff = true;
      return placeChips(extra, true);
    }
    units.forEach((u, i) => {
      // Nowhere free: above the ring, as the reference drew it.
      const c = at[i] || { cx: u.x, cy: u.y - (RY + 3 + u.h / 2), ux: 0, uy: -1, lead: null };
      // Each number's centre in the unit's place; the leader is carried by
      // the number it reaches.
      let left = c.cx - u.w / 2;
      const at2 = u.members.map((p) => {
        const mx = left + p.w / 2;
        left += p.w + SHARE;
        return mx;
      });
      const l = c.lead;
      const carrier = l ? at2.reduce((k, mx, m) => (Math.abs(mx - l.x2) < Math.abs(at2[k] - l.x2) ? m : k), 0) : -1;
      u.members.forEach((p, m) => {
        setVar(p.el, "--pj-lx", px(at2[m] - p.x));
        setVar(p.el, "--pj-ly", px(c.cy - p.y));
        if (m === carrier) {
          setVar(p.el, "--pj-ex", px(l.x1 - at2[m]));
          setVar(p.el, "--pj-ey", px(l.y1 - c.cy));
          setVar(p.el, "--pj-ll", px(Math.hypot(l.x2 - l.x1, l.y2 - l.y1)));
          setVar(p.el, "--pj-la", `${Math.round((Math.atan2(c.uy, c.ux) * 180) / Math.PI)}deg`);
          p.el.setAttribute("data-pj-lead", "");
        } else p.el.removeAttribute("data-pj-lead");
      });
    });
  }
  // Phones held sideways (640-740 × 360-375): the story stands the columns'
  // foot at 70% of the height, which there falls inside the title's last
  // line, and the deck runs on under the transport. The dateline and the
  // stack under it then start under the title's words instead of at the
  // foot (each label still on its column's centre, a few px lower), so no
  // label is cut by the region's edge or prints on a letter; and the deck
  // gives way in this view wherever it would print into that region or
  // under the transport (as it does in the landscape; a screen reader still
  // reads it). Where not even the dateline's row fits between the title and
  // the transport (568 × 320) the title gives way as well, and the dateline
  // returns to the columns' foot; the folio row above still names the
  // chapter. Portrait phones never meet either: their deck rests above the
  // columns (H18). Returns where the stack's region starts.
  function phoneLead(base) {
    columnsOff = { kicker: false, deck: false, bare: false };
    const panel = origins;
    let top = base;
    // The title's box at rest (its letters rise in one by one on arrival, so
    // their own boxes are not read here); its last line's words end a few
    // px past it, so the stack keeps 4 px more.
    const K = box(heading?.querySelector("h2"), panel);
    const kicker = K && K.height ? K.bottom + 4 : -Infinity;
    if (kicker > base) {
      // The dateline's row, whole, 2 px clear of the transport.
      const row = (dateline.offsetHeight || 18) + 1;
      if (kicker + row <= transportTop() - 2) top = kicker;
      else columnsOff.kicker = true;
    }
    if (lineBoxes(heading?.querySelector(":scope > p"), panel).some((l) => l.bottom > top + 0.5)) columnsOff.deck = true;
    return top;
  }
  function columnsGiveWay() {
    origins.toggleAttribute("data-pj-o-deck-off", columnsOff.deck);
    origins.toggleAttribute("data-pj-o-kicker-off", columnsOff.kicker);
    origins.toggleAttribute("data-pj-o-deck-bare", Boolean(columnsOff.bare));
  }
  function layout(force = false) {
    if (read()) return clearLayout();
    if (!rendered(origins)) {
      laidOut = false;
      return;
    }
    const now = measureFrame();
    if (now && (force || !same(now, geo))) geo = now;
    // No frame to read (another chapter, or the landscape view) and the
    // size has changed since the last rest geometry: the reference's own
    // column formula stands in until the columns are drawn again.
    else if (!now && (!geo || geo.key !== `${innerWidth}x${innerHeight}`)) geo = provisional();
    else if (!force) return;
    if (!geo) return;
    // (Measured afresh in each pass.)
    M = null;
    const panel = origins;
    const P = phone();
    const base = P ? geo.drawnBase : geo.base;
    panel.toggleAttribute("data-pj-o-phone", P);
    panel.toggleAttribute("data-pj-o-sideways", sideways());
    panel.dataset.pjOView = view();
    setVar(panel, "--pj-o-base", px(base));
    setVar(panel, "--pj-o-pitch", px(geo.pitch));
    setVar(panel, "--pj-o-col", px(geo.colWidth));
    // Where columns are close, "none imported" cannot sit beside its
    // neighbours' counts on one line; it moves to the dateline's row, beside
    // its own slot (that report has no date to print there).
    panel.toggleAttribute("data-pj-o-narrow", geo.pitch < 60);
    decorateGuides();
    buildDateline();
    placeEmptySlots();
    placeColumnsQuiet();
    decorateDeck(false);
    // What gives way in this view is settled first (from 761 px the deck,
    // where it meets a column; on phones held sideways the deck and the
    // title, with the stack's start), so the chart's sky is laid out with
    // or without them.
    if (!P) columnsOff = deckAmongColumns();
    const stackBase = P ? phoneLead(base) : base;
    placeToolbar(P);
    compactGuides(P, base);
    let capTop = !P && placeCaptionTop();
    const floor = transportTop() - 8;
    // The first plan whose must-see part rests above the transport; the
    // last plan otherwise (its stack then scrolls). Where the stack scrolls,
    // its edge at rest falls in the ground under the last whole part
    // (setRegion), so the must-see part has only to end above the
    // transport, whole.
    const whole = transportTop() - 2;
    const choose = (plans) => {
      let used = -1, got = null;
      for (let i = 0; i < plans.length; i++) {
        got = applyPlan(plans[i], stackBase, P);
        if (got.must <= (got.end <= floor + 0.5 ? floor : whole)) {
          used = i;
          break;
        }
      }
      // None rests in sight: the last plan that can be laid out at all (a
      // caption line too long to share with the links falls back to the
      // links beside the index).
      if (used < 0) {
        used = plans.length - 1;
        while (used > 0 && !Number.isFinite(got.must)) got = applyPlan(plans[--used], stackBase, P);
      }
      return { used, got };
    };
    let plans = plansFor(P, innerWidth > 1100, capTop);
    let { used, got } = choose(plans);
    // Where even the caption would rest under the transport (800 x 600),
    // it looks for a place under the toggle in the chart's sky, as a key
    // beside the columns, before it is left to the scrolling stack.
    if (!P && !capTop && box(caption, panel).bottom > floor + 0.5) {
      if (placeCaptionTop(true)) {
        capTop = true;
        plans = plansFor(P, innerWidth > 1100, true);
        ({ used, got } = choose(plans));
      } else got = applyPlan(plans[used], base, P);
    }
    panel.dataset.pjOFit = String(used);
    // The stack gave the plane no room: it rests in the chart's sky, or,
    // where the sky has none either, after the index.
    if (!P && panel.dataset.pjOPlane === "none" && !placePlaneSky()) got = applyPlan({ ...plans[used], below: true, link: 1, meta: 1 }, base, P);
    const columns = view() === "columns";
    // Where the room under the dateline is less than one index row, the
    // dateline scrolls with the stack (clipped under the fixed labels);
    // where even the column labels reach the transport (phone landscape),
    // they join it too, clipped at the horizon. Nothing in the stack ever
    // crosses the columns, and everything stays reachable.
    const over = got.end > floor + 0.5;
    // (The landscape hides both, so the level holds for either view.)
    // Thin labels fill the room under the horizon, so they always lead the
    // stack: its region is then that whole room, down to the transport. At
    // rest the labels show whole in it; the dateline, the caption, the
    // links, the index and the plane wait whole below, a scroll of the
    // region away, and the labels scroll up out of it, clipped at the
    // horizon, never over a mark. Kept outside it, they left the region no
    // height at all (844 × 340). Its box starts at the labels' 24 px
    // targets, so they stay whole and pressable over their columns' feet;
    // once it scrolls, the strip above the horizon (--pj-o-mtop) neither
    // paints nor takes a press (22-origins-absence.css).
    const thin = origins.dataset.pjOGuides === "thin";
    const level = !over || floor - got.stackTop >= STACK_MIN ? 0 : !P && got.dlTop - 2 > floor - 4 ? 2 : 1;
    lastArrange = [P, capTop, level];
    columnsModes = { x: getVar("--pj-o-modes-x"), y: getVar("--pj-o-modes-y"), toolbar };
    arrangeStack(P, capTop, level);
    const lead = level === 2 ? (thin ? Math.min(base, base + guideTop) : base + 2) : 0;
    columnsStack = { top: level === 2 ? lead : level ? got.dlTop - 1 : got.stackTop, end: got.end, strip: level === 2 && thin ? base - lead : 0 };
    if (columns) setStack(columnsStack.top, columnsStack.end, columnsStack.strip);
    revealFocus();
    revealRow();
    placeIndicator();
    layoutLandscape();
    // The chosen forms, mirrored on the chapter once the pass is done, for
    // anyone reading the layout (the CSS keys on the elements themselves).
    const mirror = { pjOCap: caption.dataset.pjOCap, pjOCapAt: caption.dataset.pjOCapAt, pjOLinks: baseline?.dataset.pjOLinks };
    for (const [name, value] of Object.entries(mirror)) {
      if (value === undefined) delete panel.dataset[name];
      else if (panel.dataset[name] !== value) panel.dataset[name] = value;
    }
    laidOut = true;
    kit.emit("anchors", { act: 1 });
  }
  // The stack's children in reading order, which is their visual order: the
  // caption (unless it heads the chart), the toggle where it joins the stack,
  // the links, the plane and the index; on phones the index comes before the
  // plane, and in the landscape the toggle leads. Nodes move only when their
  // place changes (never during the view switch's own motion: this runs
  // with the full layout after it lands), and focus survives a move.
  function arrangeStack(P, capTop, level) {
    const focused = document.activeElement;
    const land = view() === "landscape";
    // Level 1: the dateline leads the stack; level 2: the column labels,
    // then the dateline.
    const lead = [level === 2 ? guides : null, level ? dateline : null].filter(Boolean);
    if (guides && level !== 2 && guides.parentNode === sheet) emptySlots.after(guides);
    if (!level && dateline.parentNode === sheet) stack.before(dateline);
    if (capTop && modes && caption.previousElementSibling !== modes) modes.after(caption);
    const lifted = land && origins.hasAttribute("data-pj-o-land-top");
    const placed = origins.getAttribute("data-pj-o-modes");
    // A phone's toggle rests in the chart's sky in the columns view where
    // there is room; elsewhere on phones it is the stack's last row.
    const inStack = modes && !lifted && (P ? land || placed !== "sky" : placed === "stack");
    if (modes && !inStack && heading && modes.previousElementSibling !== heading) heading.after(modes);
    const cap = capTop ? null : caption;
    // A plane in the chart's sky reads after the chart's head, before the
    // column labels (its place on screen).
    const sky = !P && origins.dataset.pjOPlane === "sky";
    if (sky && plane.nextElementSibling !== emptySlots) emptySlots.before(plane);
    const first = origins.hasAttribute("data-pj-o-toggle-first");
    const list = P
      ? land
        ? [inStack ? modes : null, baseline, deck, cap, plane]
        : first
          ? [cap, baseline, inStack ? modes : null, deck, plane]
          : [cap, baseline, deck, plane, inStack ? modes : null]
      : origins.dataset.pjOPlane === "below"
        ? [cap, inStack ? modes : null, baseline, deck, plane]
        : [cap, inStack ? modes : null, baseline, sky ? null : plane, deck];
    let prev = null;
    for (const node of [...lead, ...list]) {
      if (!node) continue;
      const want = prev ? prev.nextElementSibling : sheet.firstElementChild;
      if (node !== want) prev ? prev.after(node) : sheet.prepend(node);
      prev = node;
    }
    if (focused && focused !== document.activeElement && focused.isConnected && origins.contains(focused)) {
      focused.focus({ preventScroll: true });
    }
  }
  // On a short screen the index can wait under the transport, a scroll away
  // (800 x 600, 1024 x 640). A report the reader chooses in the chart (a
  // column label, a landscape point) then brings its row into the stack's
  // view, so the choice shows its name, date and count in sight. The stack
  // scrolls alone and instantly (the label's rule and the index's indicator
  // are the motion); a row already in sight stays put, and where the column
  // labels themselves lead the stack (phone landscape) it stays, so the
  // label just pressed never scrolls away.
  function revealChosenRow() {
    if (read() || !rendered(origins) || !origins.hasAttribute("data-pj-o-scroll")) return;
    if (guides?.parentNode === sheet || (view() === "landscape" && origins.hasAttribute("data-pj-o-deck-off"))) return;
    const card = rowOf(app.getState().report);
    if (!card || !card.offsetHeight || !sheet.contains(card)) return;
    const sr = stack.getBoundingClientRect(), r = card.getBoundingClientRect();
    const top = sr.top, bottom = Math.min(sr.bottom, transportTop()), room = bottom - top;
    if (room < 8 || (r.top >= top && r.bottom <= bottom)) return;
    // Clear of the region's edge fades where the row fits with room to
    // spare; 2 px inside the region where it barely fits (its inset ring
    // whole), as a keyboard focus rests.
    const pad = r.height + 4 > room ? 2 : Math.min(12, (room - r.height) / 2);
    const by = r.bottom > bottom && r.height + 4 <= room ? r.bottom - (bottom - pad) : r.top - (top + pad);
    if (Math.abs(by) >= 1) stack.scrollTop += by;
  }
  // A keyboard reader's focus in the stack stays in sight after a layout
  // (the toggle returning from the kicker's band, a row after a resize):
  // the stack scrolls to it, instantly, as the browser's own focus does.
  function revealFocus() {
    const el = document.activeElement;
    if (el && sheet.contains(el) && el.matches(":focus-visible")) el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }
  // A stack's region runs from `top` to just above the transport. Where the
  // stack ends below that, the region scrolls (clipped, so nothing in it
  // ever reaches the chart above), fading at the edge with more to show
  // (`fade`: only over the ground under the last part resting whole).
  // Both chapters use it: Origins under its dateline, Absence (phones)
  // under its fields.
  function setRegion(el, panel, attr, prefix, top, end, fade = 12) {
    // The stack fits when it ends 8 px above the transport; a scrolling
    // region runs to the transport's own edge, where it fades out.
    const edge = transportTop();
    const scroll = end > edge - 8 + 0.5;
    setVar(panel, `${prefix}-st`, px(top));
    setVar(panel, `${prefix}-sb`, px(Math.max(top, edge)));
    setVar(panel, `${prefix}-sh`, px(end + 12));
    setVar(panel, `${prefix}-fade`, px(scroll ? fade : 12));
    panel.toggleAttribute(attr, scroll);
    if (!scroll && el.scrollTop) el.scrollTop = 0;
    // The chapter itself never scrolls: its chart stays in register.
    if (panel.scrollTop) panel.scrollTop = 0;
    markRegion(el, panel, attr);
  }
  // A part's box at rest; a wrapper with no height of its own (the column
  // labels) is the union of its children.
  function partBox(el, panel) {
    if (!el || !el.isConnected) return null;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility !== "visible") return null;
    const q = box(el, panel);
    if (q && q.height) {
      // Its words too: a numeral set tighter than its type reaches a few px
      // above its own box (1,664 at 760 × 400), and a part waiting whole
      // below the transport keeps every glyph there.
      const words = lineBoxes(el, panel);
      if (!words.length) return q;
      const top = Math.min(q.top, ...words.map((w) => w.top)), bottom = Math.max(q.bottom, ...words.map((w) => w.bottom));
      return { ...q, top, bottom, height: bottom - top };
    }
    const kids = [...el.children].map((c) => box(c, panel)).filter((c) => c && c.height);
    if (!kids.length) return null;
    const u = { left: Math.min(...kids.map((c) => c.left)), top: Math.min(...kids.map((c) => c.top)), right: Math.max(...kids.map((c) => c.right)), bottom: Math.max(...kids.map((c) => c.bottom)) };
    return { ...u, width: u.right - u.left, height: u.bottom - u.top };
  }
  // At rest (unscrolled) a scrolling region's edge never slices a part (law
  // 1: crop only ground). Where parts would run past the transport, the
  // first of them and every part from its top down move just under it
  // (`delta`), so they wait whole below for a scroll and nothing is cut
  // while nothing moves; once scrolled, the region reads on as before, with
  // a little more air at that step. `last` is the foot of the last part
  // resting whole, and `fade` the ground between it and the edge.
  function restPush(parts, panel, top, edge) {
    const boxes = parts.map((el) => ({ el, q: partBox(el, panel) })).filter((p) => p.q && p.q.bottom > top + 0.5);
    const cut = boxes.filter(({ q }) => q.top < edge - 0.5 && q.bottom > edge + 0.5);
    const at = cut.length ? Math.min(...cut.map(({ q }) => q.top)) : Infinity;
    const pushed = boxes.filter(({ q }) => q.top >= at - 0.5);
    const last = Math.max(top, ...boxes.filter(({ q }) => q.top < at - 0.5 && q.bottom <= edge + 0.5).map(({ q }) => q.bottom));
    return { at, pushed, delta: cut.length ? edge - at + 2 : 0, fade: Math.max(0, Math.min(12, edge - last)) };
  }
  function markRegion(el, panel, attr) {
    const room = el.scrollHeight - el.clientHeight, at = el.scrollTop;
    // (Scrolled at all: the strip a thin label's target reaches over the
    // columns' feet is clipped from the first pixel, 22-origins-absence.css.)
    if (el.hasAttribute("data-pj-scrolled") !== at > 0.5) el.toggleAttribute("data-pj-scrolled", at > 0.5);
    const more = !panel.hasAttribute(attr) || room <= 2 ? "" : at <= 2 ? "end" : at >= room - 2 ? "start" : "both";
    if ((el.dataset.pjMoreY || "") !== more) {
      if (more) el.dataset.pjMoreY = more;
      else delete el.dataset.pjMoreY;
    }
  }
  // Origins' stack: its parts are each placed on their own, so a part that
  // would be sliced at rest moves down with a margin (the CSS keys on
  // data-pj-push), and the parts under it with it. `strip`: the region's
  // own top band that lies over the columns' feet (thin labels' targets).
  function setStack(top, end, strip = 0) {
    setVar(stack, "--pj-o-mtop", px(strip));
    for (const el of sheet.children) {
      if (!el.hasAttribute("data-pj-push")) continue;
      el.removeAttribute("data-pj-push");
      el.style.removeProperty("--pj-push");
    }
    const edge = transportTop();
    let delta = 0, fade = 12;
    if (end > edge - 8 + 0.5) {
      const r = restPush([...sheet.children], origins, top, edge);
      for (const { el } of r.pushed) {
        el.style.setProperty("--pj-push", px(r.delta));
        el.setAttribute("data-pj-push", "");
      }
      (delta = r.delta), (fade = r.fade);
    }
    setRegion(stack, origins, "data-pj-o-scroll", "--pj-o", top, end + delta, fade);
    // A scrolling region with no control in it (the landscape where its
    // links give way: 844 × 390, 812 × 375, 860 × 370) is still a scroller,
    // and the browser makes an empty scroller a Tab stop of its own: a stop
    // 0-3 px tall under the transport, with nothing to show. Where nothing
    // in it can take focus and nothing runs past its edge to be read, it
    // stops scrolling (22-origins-absence.css), so the keyboard goes
    // straight on. Wherever a control or more text waits below, it scrolls
    // as before.
    const reach = $$("button, a[href], input, select, textarea, [tabindex]", sheet).some((el) => el.tabIndex >= 0 && el.getClientRects().length && getComputedStyle(el).visibility === "visible");
    const more = !reach && [...sheet.children].some((el) => {
      const q = partBox(el, origins);
      return q && q.bottom > edge + 0.5;
    });
    const bare = origins.hasAttribute("data-pj-o-scroll") && !reach && !more;
    if (stack.hasAttribute("data-pj-bare") !== bare) stack.toggleAttribute("data-pj-bare", bare);
    if (bare && stack.scrollTop) stack.scrollTop = 0;
  }
  stack.addEventListener("scroll", () => markRegion(stack, origins, "data-pj-o-scroll"), { passive: true });
  // A scroll into view (a link, a find in page) never moves a chapter out
  // of register with its chart; its stack scrolls instead.
  for (const panel of [origins, absence]) {
    panel.addEventListener("scroll", () => {
      if (!read() && panel.scrollTop) panel.scrollTop = 0;
    }, { passive: true });
  }
  // A control reached with the keyboard comes wholly into view: an index
  // row clear of the index's edge fade, anything in a scrolling stack clear
  // of its fades (the browser's own focus scroll can leave it half outside
  // its scroller). Keyboard focus only: a press focuses on the way down, and
  // moving the row then could hand the release to its neighbour. Instant,
  // as the browser's own is: nothing glides.
  stack.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!target?.matches?.(":focus-visible") || read()) return;
    // A thin column label leading the stack rests whole only with the
    // region at its top (its target reaches over its column's foot).
    if (guides?.contains(target) && origins.dataset.pjOGuides === "thin") {
      stack.scrollTop = 0;
      return;
    }
    // (A control taller than the region, the shortest screens at a desktop
    // width, rests on the region's middle: the nearest edge could leave its
    // middle, and its name, under the transport.)
    const region = Math.min(stack.getBoundingClientRect().bottom, transportTop()) - stack.getBoundingClientRect().top;
    const tall = origins.hasAttribute("data-pj-o-scroll") && target.getBoundingClientRect().height + 4 > region;
    target.scrollIntoView({ block: tall ? "center" : "nearest", inline: "nearest", behavior: "instant" });
    // Near the stack's end it goes all the way: the foot fade then lifts,
    // so the ring of a row resting at the foot is whole.
    const room = stack.scrollHeight - stack.clientHeight;
    if (!tall && room > 0 && room - stack.scrollTop < 24) stack.scrollTop = room;
    // A short region (800 x 600 leaves 47 px) has no room for the scroll
    // padding around a row: the row then rests 2 px inside the region, its
    // inset ring whole.
    if (!origins.hasAttribute("data-pj-o-scroll")) return;
    const r = target.getBoundingClientRect(), sr = stack.getBoundingClientRect();
    const bottom = Math.min(sr.bottom, transportTop());
    if (r.height + 4 > bottom - sr.top) return;
    if (r.top < sr.top + 2) stack.scrollTop += r.top - (sr.top + 2);
    else if (r.bottom > bottom - 2) stack.scrollTop += r.bottom - (bottom - 2);
  });
  function clearLayout() {
    for (const el of new Set([origins, ...VAR_HOME.values()])) {
      for (const name of [...el.style].filter((n) => n.startsWith("--pj-o-"))) el.style.removeProperty(name);
    }
    for (const name of ["pjOFit", "pjOCap", "pjOCapAt", "pjOLinks", "pjOPlane"]) delete origins.dataset[name];
    for (const name of ["pjOCap", "pjOCapAt"]) delete caption.dataset[name];
    if (modes) delete modes.dataset.pjOForm;
    if (baseline) delete baseline.dataset.pjOLinks;
    for (const name of ["data-pj-o-planelink", "data-pj-o-planemeta", "data-pj-o-modes", "data-pj-o-compact", "data-pj-o-scroll", "data-pj-o-land-beside", "data-pj-o-deck-off", "data-pj-o-kicker-off", "data-pj-o-land-top", "data-pj-o-toggle-first", "data-pj-o-sparse", "data-pj-o-sideways", "data-pj-o-guides", "data-pj-o-gfill", "data-pj-o-deck-bare", "data-pj-o-land-links-off"]) origins.removeAttribute(name);
    columnsOff = { kicker: false, deck: false, bare: false };
    stack.removeAttribute("data-pj-bare");
    stack.scrollTop = 0;
    // (The y head's step clear of the title belongs to the story's layout.)
    if (landscape) {
      landscape.style.removeProperty("--pj-land-hy-dy");
      landscape.removeAttribute("data-pj-land-hy-tight");
    }
    // Reading order in the document flow: the dateline, the caption, the
    // links, the plane and the index; the toggle under the heading from
    // 761 px, after the index on phones.
    if (guides && guides.parentNode === sheet) emptySlots.after(guides);
    if (dateline.nextElementSibling !== stack) stack.before(dateline);
    if (modes && heading && !phone() && modes.previousElementSibling !== heading) heading.after(modes);
    let prev = null;
    for (const node of [caption, baseline, plane, deck, phone() ? modes : null]) {
      if (!node) continue;
      const want = prev ? prev.nextElementSibling : sheet.firstElementChild;
      if (node !== want) prev ? prev.after(node) : sheet.prepend(node);
      prev = node;
    }
  }

  /* =========================================================================
     02 Absence
     ========================================================================= */
  const labels = $(".coverage-labels", absence);
  const split = $(".pj-split", absence);
  const bar = $(".pj-split-bar", split || absence);
  const missingSeg = $(".pj-split-missing", bar || absence);
  const numericSeg = $(".pj-split-numeric", bar || absence);
  const footer = $(".gap-footer", absence);
  const claim = footer?.querySelector(":scope > p");

  // The missing share, drawn by kind in exact proportion: hollow = not
  // reported, dashed = plotted without a number, slashed = not applicable.
  // Kind spans are <span>, never <i>: the bar's two direct <i> children stay
  // exactly the two shares (pinned).
  const kindSpans = [];
  if (missingSeg) {
    const inner = kit.own(make("span", "pj-split-kinds-bar"));
    inner.setAttribute("aria-hidden", "true");
    for (const kind of KINDS.slice(1)) {
      const span = make("span", "pj-split-kind");
      span.dataset.state = kind;
      span.dataset.count = String(totals[kind]);
      inner.append(span);
      kindSpans.push(span);
    }
    missingSeg.append(inner);
  }
  // A leader label for a kind too small to read in the bar.
  const leader = kit.own(make("span", "pj-split-leader"));
  leader.setAttribute("aria-hidden", "true");
  bar?.append(leader);
  // Ticks on the horizon: 0 · 1,664 · 2,022.
  const ticks = kit.own(make("span", "pj-split-ticks"));
  ticks.setAttribute("aria-hidden", "true");
  const total = totals.numeric + missingTotal;
  for (const [value, at, edge] of [[0, 0, "start"], [totals.numeric, totals.numeric / total, "split"], [total, 1, "end"]]) {
    const tick = make("span", "pj-split-tick", format.format(value));
    tick.dataset.edge = edge;
    tick.style.setProperty("--at", `${at * 100}%`);
    ticks.append(tick);
  }
  bar?.after(ticks);
  // The kinds line: every missing kind in its own words and mark, counted
  // with cellState. It sits outside the aria-hidden split, so it is read.
  const kindsLine = kit.own(make("p", "pj-split-kinds"));
  kindsLine.setAttribute("data-pj-quiet", "");
  KINDS.slice(1).forEach((kind, i) => {
    const item = make("span", "pj-kind");
    item.dataset.state = kind;
    item.append(evMark(kind), `${format.format(totals[kind])} ${WORDS[kind]}`);
    if (i) kindsLine.append(make("span", "pj-kind-sep", " · "));
    kindsLine.append(item);
  });
  labels?.append(kindsLine);
  // Field labels at each canvas field's top-left.
  const fieldNumeric = kit.surface(kit.own(make("p", "pj-field-label", `${format.format(totals.numeric)} cells with a number`)));
  const fieldMissing = kit.surface(kit.own(make("p", "pj-field-label", `${format.format(missingTotal)} without one`)));
  // data-pj-kind, never data-kind: the story's click handler reserves that.
  fieldNumeric.dataset.pjKind = "numeric";
  fieldMissing.dataset.pjKind = "missing";
  for (const p of [fieldNumeric, fieldMissing]) p.setAttribute("data-pj-quiet", "");
  labels?.after(fieldNumeric, fieldMissing);
  // The first mark of each field (its top-left in the field's own order).
  const firstOf = { numeric: null, missing: null };
  for (const o of data.observations) {
    const k = index.kindOrder.get(o.id);
    if (k !== 0) continue;
    if (o.value === null) firstOf.missing ??= o.id;
    else firstOf.numeric ??= o.id;
  }
  if (claim) claim.setAttribute("data-pj-quiet", "");
  // The numerals, the split and the filter are quiet zones too (§3.5).
  for (const el of [labels, $(".filter-row", absence)]) el?.setAttribute("data-pj-quiet", "");
  // A trailing arrow never wraps onto a line of its own.
  for (const span of $$(".coverage-big > span", absence)) {
    for (const node of span.childNodes) {
      if (node.nodeType === 3 && / ↗/.test(node.textContent)) node.textContent = node.textContent.replace(/ ↗/g, "\u00a0↗");
    }
  }
  // Phones: under the fields hang the kinds line, the claim and its note,
  // in one region clipped from the fields (or the numerals under them) down
  // to the transport; where they run past it, only that region scrolls, so
  // the numerals and the fields never move against each other. The filter
  // rests above the fields, under the title, always in sight. Elsewhere the
  // wrappers step aside (display: contents) and the footer is laid out as
  // the panel's own.
  // Plain structure, as in Origins: the footer's own nodes stay visible to
  // the shared watchers.
  const aStack = make("div", "pj-a-stack");
  const aSheet = make("div", "pj-a-sheet");
  aStack.append(aSheet);
  const footGroup = footer?.querySelector(":scope > div");
  const filterRow = footGroup?.querySelector(".filter-row");
  if (footer) {
    footer.before(aStack);
    aSheet.append(footer);
  }
  aStack.addEventListener("scroll", () => markRegion(aStack, absence, "data-pj-a-scroll"), { passive: true });
  // Quiet zones (§3.5): the story's own small field legends ("[+] Value
  // recorded", "[?] Original label only") repeat the field labels and the
  // kinds line, and land beside the filter or under the phone claim. The
  // fields' ground, with a band under them, and the phone's region under the
  // fields print no canvas label. (Off phones the region steps aside and
  // has no box, so it adds nothing.)
  aStack.setAttribute("data-pj-quiet", "");
  const fieldsQuiet = kit.own(make("i", "pj-a-quiet"));
  fieldsQuiet.setAttribute("aria-hidden", "true");
  fieldsQuiet.setAttribute("data-pj-quiet", "");
  absence.append(fieldsQuiet);
  function placeFieldsQuiet(f) {
    const x0 = Math.max(0, Math.min(f.numeric.x0, f.missing.x0) - 24);
    const x1 = Math.min(innerWidth, Math.max(f.numeric.x1, f.missing.x1) + 24);
    const y0 = Math.max(0, Math.min(f.numeric.y0, f.missing.y0) - 12);
    const y1 = Math.max(f.numeric.y1, f.missing.y1) + 40;
    setVar(fieldsQuiet, "--pj-qx", px(x0));
    setVar(fieldsQuiet, "--pj-qy", px(y0));
    setVar(fieldsQuiet, "--pj-qw", px(Math.max(0, x1 - x0)));
    setVar(fieldsQuiet, "--pj-qh", px(Math.max(0, y1 - y0)));
  }
  // The kinds line and the filter take their phone places (or return),
  // moving only when their place changes.
  // A filter lifted beside the title (liftFilter) stays there until a
  // layout that places it again asks for it back (`home`): a resize that
  // leaves the story between chapters lays nothing out, and must not leave
  // the filter at the foot in the document while it shows by the title.
  function placePhoneParts(P, home = false) {
    const title = absence.querySelector(".absence-title");
    // Focus survives a move (a resize while the filter holds it).
    const focused = absence.contains(document.activeElement) ? document.activeElement : null;
    movePhoneParts(P, title, home || absence.dataset.pjAFilter !== "top");
    if (focused && focused !== document.activeElement && focused.isConnected) focused.focus({ preventScroll: true });
  }
  function movePhoneParts(P, title, home) {
    if (P) {
      if (kindsLine.parentNode !== aSheet) aSheet.prepend(kindsLine);
      if (filterRow && title && filterRow.previousElementSibling !== title) title.after(filterRow);
    } else {
      // The phone arrangements' moves come back: the numerals to their
      // place, the footer into the (stepped-aside) region.
      delete absence.dataset.pjAMode;
      delete absence.dataset.pjAClaim;
      if (labels && labels.parentNode === aSheet) numeralsHome();
      if (footer && footer.parentNode !== aSheet) aSheet.append(footer);
      if (labels && kindsLine.parentNode !== labels) (probe.parentNode === labels ? probe.before(kindsLine) : labels.append(kindsLine));
      if (home && filterRow && footGroup && filterRow.parentNode !== footGroup) footGroup.prepend(filterRow);
    }
  }

  function drawKinds() {
    if (!missingSeg) return;
    // The segment's width at rest: its arrival grows it with scale, which
    // the measure divides out (or waits for, from the first frame).
    const k = parseFloat(getComputedStyle(missingSeg).scale);
    const scale = Number.isFinite(k) ? k : 1;
    if (scale < 0.05) {
      // A hidden segment (the phone hides the split) runs no animation: its
      // backwards fill only holds the first frame, so there is nothing to
      // wait for and nothing to draw until the layout pass shows it again.
      // Waiting on an empty list would call back at once, forever.
      if (!missingSeg.getClientRects().length) return;
      const running = missingSeg.getAnimations();
      if (running.length) Promise.all(running.map((a) => a.finished.catch(() => {}))).then(drawKinds);
      else requestAnimationFrame(drawKinds);
      return;
    }
    const W = missingSeg.getBoundingClientRect().width / scale;
    if (!W) return;
    // Exact shares; a kind below 2 px is drawn at 2 px from its exact end,
    // over its neighbour, so no other share is shortened to make room.
    let at = 0;
    let small = null;
    for (const span of kindSpans) {
      const count = Number(span.dataset.count);
      const exact = (count / missingTotal) * W;
      const width = Math.max(2, exact);
      const left = exact < 2 ? Math.min(W - 2, at + exact / 2 - 1) : at;
      span.style.left = px(left);
      span.style.width = `${Math.round(width * 100) / 100}px`;
      span.toggleAttribute("data-min", exact < 2);
      if (exact < 6) small = { span, count, kind: span.dataset.state, left: left + width / 2 };
      at += exact;
    }
    if (small) {
      leader.hidden = false;
      leader.textContent = `${format.format(small.count)} ${WORDS[small.kind]}`;
      const segLeft = missingSeg.offsetLeft;
      leader.style.setProperty("--at", px(segLeft + small.left));
      placeLeader();
    } else leader.hidden = true;
  }
  // The leader stands 12 px over the bar. On a short screen the title's
  // second line can end just above the bar (844 x 390): the leader then
  // stands closer, down to 3 px, and where even that would print on the
  // title it gives way; the kinds line under the bar names that kind in
  // its own words and mark either way.
  function placeLeader() {
    leader.style.removeProperty("--pj-lead-gap");
    leader.removeAttribute("data-pj-off");
    if (leader.hidden || read() || !document.body.classList.contains("cinematic")) return;
    const title = absence.querySelector(".absence-title");
    const lines = lineBoxes(title, absence);
    const b = box(leader, absence);
    if (!lines.length || !b || !b.height) return;
    // (Its box is drawn one width to the left: a translate offsets ignore.)
    const q = { left: b.left - b.width, right: b.left, top: b.top, bottom: b.bottom };
    const over = lines.filter((l) => hits(q, grow(l, 2)));
    if (!over.length) return;
    const gap = 12 - (Math.max(...over.map((l) => l.bottom)) + 2 - q.top);
    if (gap >= 3) leader.style.setProperty("--pj-lead-gap", px(gap));
    else leader.setAttribute("data-pj-off", "");
  }
  // The numerals stand on the horizon: the bar's bottom edge is their
  // baseline, measured with a zero-height probe in the numeral's own font.
  const probe = kit.own(make("span", "pj-numeral-probe"));
  probe.setAttribute("aria-hidden", "true");
  probe.innerHTML = `<span>1,664</span><i></i>`;
  labels?.append(probe);
  function alignNumerals() {
    const strong = labels?.querySelector(".coverage-big strong");
    if (!strong || !probe.isConnected) return;
    const cs = getComputedStyle(strong);
    for (const name of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontVariantNumeric", "letterSpacing", "lineHeight"]) probe.style[name] = cs[name];
    const i = probe.querySelector("i");
    const offset = i.getBoundingClientRect().top - probe.getBoundingClientRect().top;
    if (offset > 0) setVar(absence, "--pj-a-baseline", px(offset));
  }
  // On the shortest screens at a desktop width (844 × 340, 812 × 330, the
  // studio's 844 × 328) the title's second line ends where the split's bar
  // stands (both are set from the top: the title in px, the split at 45% of
  // the height), and the fields start right under the bar, so it has no
  // room to step down. The bar would print on the title's letters. There
  // the split gives way, as it does on phones: the two numerals and the
  // kinds line carry the same counts in words and marks, and the fields
  // their areas. The bar keeps 4 px under the title's box (its letters end
  // at the box's foot; the studio's 844 × 328 leaves 3). (The title's rest
  // box: its letters rise in on arrival.)
  function splitClear() {
    absence.removeAttribute("data-pj-a-split-off");
    if (!bar || phone() || read()) return;
    const title = absence.querySelector(".absence-title");
    const t = box(title, absence), b = box(bar, absence);
    if (t && t.height && b && b.height && hits(grow(t, 4), b)) absence.setAttribute("data-pj-a-split-off", "");
  }
  // The two canvas fields, read once per rest frame of act 2: each field's
  // bounds in the frame (one pass), mapped to where the field is drawn by
  // two projected marks, so the labels and the claim follow the field
  // however it is laid out (the reference's fields, or one pitch for both).
  function fieldBounds() {
    const frame = app.getFrame?.();
    if (!resting(2) || !Array.isArray(frame) || frame.length !== slotOf.length) return null;
    const W = innerWidth, H = innerHeight;
    const box = () => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, top: -1, bottom: -1 });
    const f = { numeric: box(), missing: box() };
    const obs = data.observations;
    for (let i = 0; i < frame.length; i++) {
      const p = frame[i];
      if (!(p.alpha > 0.05)) continue;
      const b = obs[i].value === null ? f.missing : f.numeric;
      const x = p.x * W, y = p.y * H;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) (b.y0 = y), (b.top = i);
      if (y > b.y1) (b.y1 = y), (b.bottom = i);
    }
    if (f.numeric.top < 0 || f.missing.top < 0) return null;
    // Frame y to drawn y: the story draws act 2 lower and flatter on phones
    // (the drawn map, current at once after a resize).
    const follow = drawnFollow(2, frame, f.numeric.top, f.numeric.bottom);
    const mapY = drawnMap(2);
    for (const b of Object.values(f)) {
      // A story that keeps drawing the fields elsewhere is followed by each
      // field's own top and bottom marks, where it draws them.
      const p0 = follow === "world" && app.project(obs[b.top].id), p1 = follow === "world" && app.project(obs[b.bottom].id);
      if (p0 && p1 && Number.isFinite(p0.y) && Number.isFinite(p1.y) && p1.y - p0.y > 4) {
        b.y0 = p0.y;
        b.y1 = p1.y;
      } else {
        b.y0 = mapY(b.y0);
        b.y1 = mapY(b.y1);
      }
    }
    f.settled = follow !== "wait";
    return f;
  }
  // While the world has not drawn the current size, the labels stand on the
  // drawn map and are looked at again shortly (for about 4 s at most).
  let fieldRetry = 0, fieldTries = 0;
  function placeFieldLabels() {
    clearTimeout(fieldRetry);
    if (read()) return false;
    const f = fieldBounds();
    if (!f) return false;
    if (f.settled) fieldTries = 0;
    else if (fieldTries++ < 20) fieldRetry = setTimeout(() => app.getState().act === 2 && placeFieldLabels(), 200);
    // The frame is the field at rest, in the panel's own (rest) coordinates.
    const r = 1.4;
    // The chapter rail can sit over a field's first column on tablets; the
    // label then starts just clear of it.
    const rail = document.querySelector(".side-index")?.getBoundingClientRect();
    const clearRail = (x, y) =>
      rail && rail.width && rail.right < innerWidth / 3 && x < rail.right + 8 && y > rail.top - 24 && y < rail.bottom + 24 ? rail.right + 8 : x;
    f.numeric.lx = clearRail(f.numeric.x0 - r, f.numeric.y0);
    setVar(fieldNumeric, "--pj-fx", px(f.numeric.lx));
    setVar(fieldNumeric, "--pj-fy", px(f.numeric.y0 - r));
    setVar(fieldMissing, "--pj-fx", px(f.missing.x0 - r));
    setVar(fieldMissing, "--pj-fy", px(f.missing.y0 - r));
    absence.toggleAttribute("data-pj-fields", true);
    placeFieldsQuiet(f);
    if (!phone()) labelsClear();
    // The arrangements below move the filter, the numerals and the footer
    // between their places; a control that held focus keeps it.
    const focused = absence.contains(document.activeElement) ? document.activeElement : null;
    if (phone()) stackAbsencePhone(f);
    else placeClaim(f);
    if (focused && focused !== document.activeElement && focused.isConnected) focused.focus({ preventScroll: true });
    return true;
  }
  // A field label steps aside where the field starts so high that the label
  // would print on the numerals, the split or the kinds line (phone
  // landscape): each numeral already names its field's count there.
  function labelsClear() {
    const text = [...$$(".coverage-big", absence), split, kindsLine].filter(Boolean).map((el) => box(el, absence)).filter((q) => q && q.width);
    for (const label of [fieldNumeric, fieldMissing]) {
      label.removeAttribute("data-pj-off");
      label.style.removeProperty("--pj-fgap");
      const x = parseFloat(label.style.getPropertyValue("--pj-fx")) || 0;
      const y = parseFloat(label.style.getPropertyValue("--pj-fy")) || 0;
      const h = label.getBoundingClientRect().height || label.offsetHeight;
      // The label hangs 8 px above its field's first mark (a CSS translate,
      // which the offset chain does not see); where the text above leaves
      // less room (800 x 600, under the kinds line), it hangs closer, down
      // to 4 px, before it steps aside.
      const at = (gap) => ({ left: x, top: y - gap - h, right: x + label.offsetWidth, bottom: y - gap });
      const above = text.map((q) => grow(q, 2)).filter((q) => hits(at(8), q));
      if (!above.length) continue;
      const gap = Math.min(8, y - h - Math.max(...above.map((q) => q.bottom)));
      if (gap >= 4 && !text.some((q) => hits(at(gap), grow(q, 2)))) setVar(label, "--pj-fgap", px(gap));
      else label.setAttribute("data-pj-off", "");
    }
  }
  // A text block's line boxes (its words, not its block boxes) in its
  // panel's rest coordinates.
  function lineBoxes(el, panel) {
    if (!el) return [];
    const at = box(el, panel), live = el.getBoundingClientRect();
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const q of range.getClientRects()) {
        if (q.width > 1 && q.height > 1) out.push({ left: q.left - live.left + at.left, top: q.top - live.top + at.top, right: q.right - live.left + at.left, bottom: q.bottom - live.top + at.top });
      }
    }
    return out;
  }
  // From 761 px the claim sits beside its evidence: under the field of cells
  // without a number, at its left edge (or, where that column is narrow,
  // from the gutter between the two fields). The filter and its note rest
  // just above the transport at the right; where the claim needs that room,
  // they stand side by side under the numeric field, or, on short screens,
  // the filter rises into the heading band beside the title and its note
  // stays at the foot. The claim never lies over a mark; the claim at the
  // foot of the chapter is used only where it clears the fields.
  function placeClaim(f) {
    if (!claim || !footer) return;
    placeClaimIn(f);
    liftFilter();
  }
  // Tab order is the visual order (§1.7): a filter lifted into the heading
  // band beside the title reads before the numerals under it, so it moves
  // there in the document too, right after the title (where phones keep
  // it), at the place measured for it at the foot. Every layout starts
  // with it back at the foot (placePhoneParts), so it moves only here.
  function liftFilter() {
    const title = absence.querySelector(".absence-title");
    if (!filterRow || !title || absence.dataset.pjAFilter !== "top" || filterRow.parentNode === absence) return;
    const q = box(filterRow, absence);
    setVar(filterRow, "--pj-a-lift-x", px(q.left));
    setVar(filterRow, "--pj-a-lift-y", px(q.top));
    title.after(filterRow);
  }
  function placeClaimIn(f) {
    placePhoneParts(false, true);
    absence.removeAttribute("data-pj-a-tight");
    absence.removeAttribute("data-pj-a-scroll");
    const floor = transportTop();
    setVar(absence, "--pj-a-foot-b", px(innerHeight - floor + 10));
    const group = footer.querySelector(":scope > div");
    const filter = group?.querySelector(".filter-row");
    const note = group?.querySelector("small");
    const marks = [f.numeric, f.missing].map((b) => ({ left: b.x0 - 3, top: b.y0 - 3, right: b.x1 + 3, bottom: b.y1 + 3 }));
    const { edge, end } = edges(absence);
    const title = absence.querySelector(".absence-title") || absence.querySelector("h2");
    const folio = absence.querySelector(":scope > .eyebrow");
    const heads = [...lineBoxes(title, absence), ...lineBoxes(folio, absence)];
    const labelsBox = labels ? box(labels, absence) : null;
    const spots = [{ x: f.missing.x0 - 1.4, y: f.missing.y1 + 20 }, { x: f.numeric.x1 + 28, y: f.missing.y1 + 20 }];
    // The filter's place in the heading band is set against the footer as
    // the footer stands.
    const bandTop = (folio ? box(folio, absence).bottom : 0) + 14;
    const lift = () => {
      if (!filter) return;
      const fb0 = box(footer, absence);
      setVar(absence, "--pj-a-group-x", px(end - filter.offsetWidth - fb0.left));
      setVar(absence, "--pj-a-group-y", px(bandTop - fb0.top));
    };
    for (const where of ["right", "left", "top"]) {
      absence.dataset.pjAFilter = where;
      absence.setAttribute("data-pj-claim", "beside");
      if (where === "top") lift();
      const parts = [filter, note].filter(Boolean).map((el) => box(el, absence));
      // Where the filter may rest: clear of the fields, the title and the numerals.
      if (parts.some((q) => marks.some((m) => hits(q, grow(m, 9))) || q.bottom > floor - 4)) continue;
      if (where === "top" && filter) {
        const q = box(filter, absence);
        if (heads.some((h) => hits(q, grow(h, 14))) || (labelsBox && hits(q, grow(labelsBox, 8))) || q.left < edge - 1) continue;
      }
      const fb = box(footer, absence);
      for (const spot of spots) {
        setVar(absence, "--pj-claim-x", px(spot.x - fb.left));
        setVar(absence, "--pj-claim-y", px(spot.y - fb.top));
        setVar(absence, "--pj-claim-w", px(end - spot.x));
        const cr = box(claim, absence);
        const clear = cr.width >= 220 && cr.right <= end + 1 && cr.left >= f.numeric.x1 + 12 && cr.bottom <= floor - 8 &&
          !parts.some((q) => hits(cr, grow(q, 10))) && !marks.some((m) => hits(cr, m));
        if (clear) return;
      }
      // At the foot of the chapter, where that clears the fields.
      absence.removeAttribute("data-pj-claim");
      if (where === "top") lift();
      const cr = box(claim, absence);
      const now = [filter, note].filter(Boolean).map((el) => box(el, absence));
      if (cr.height && !marks.some((m) => hits(cr, grow(m, 6))) && !now.some((q) => hits(cr, grow(q, 10))) && cr.bottom <= floor - 4) return;
    }
    // Short screens where the numeric field runs almost to the transport
    // (800 × 600): the claim and a compact filter stand in one column right
    // of the numeric field, under the field of cells without a number, and
    // the note takes the strip under the numeric field (or follows the
    // filter). Every place is measured; none lies over a mark.
    if (filter && placeColumn(f, marks, floor, edge, end)) return;
    if (filter && note && placeLow(marks)) return;
    // Nowhere clear: the reference's arrangement.
    absence.dataset.pjAFilter = "right";
    absence.removeAttribute("data-pj-claim");
  }
  // A phone held sideways at a desktop width (844 x 390): the story's two
  // fields fill the whole band from the numerals to the transport, so no
  // place above clears them (the field band is the story's own, asked of
  // core-motion). Even so no text lies on other text here: under the kinds
  // line one region holds the claim at the left and the filter over its
  // note at the right. A part that cannot rest whole in sight, or that would
  // rest on the fields' marks, waits whole just below the transport, and the
  // region scrolls (as on phones); the numerals, the split and all three
  // kinds never move.
  function placeLow(marks = []) {
    const filter = filterRow, note = footGroup?.querySelector(":scope > small");
    if (!filter || !note || !claim || filter.parentNode !== footGroup) return false;
    absence.dataset.pjAFilter = "low";
    absence.removeAttribute("data-pj-claim");
    absence.removeAttribute("data-pj-a-tight");
    const { edge, end } = edges(absence);
    const above = [...$$(".coverage-big", absence), split, kindsLine, leader].filter((el) => el && !el.hidden).map((el) => box(el, absence)).filter((q) => q && q.height);
    if (!above.length) return false;
    // The footer's origin is the region's top; the filter keeps room for
    // its focus ring (2 px at a 2 px offset) inside it.
    const regionTop = Math.max(...above.map((q) => q.bottom)) + 2;
    const top = regionTop;
    const floor = transportTop();
    // (The note is measured at its natural width, one line.)
    absence.style.removeProperty("--pj-a-low-nw");
    const fw = filter.offsetWidth, fh = filter.offsetHeight;
    const nw = Math.min(note.offsetWidth, end - edge);
    const right = Math.max(fw, nw);
    const claimW = Math.min(460, end - edge - right - 24);
    if (claimW < 200) return false;
    setVar(absence, "--pj-a-low-cw", px(claimW));
    setVar(absence, "--pj-a-low-nw", px(right));
    setVar(absence, "--pj-a-low-top", px(top));
    const ch = claim.offsetHeight, nh = note.offsetHeight;
    // Each part's top in the footer's own coordinates: the claim and the
    // filter level, the note under the filter. A part cut by the transport
    // moves whole to just under it.
    const wait = floor - top + 2;
    // A part that would rest on the fields' marks (law 2) waits whole below
    // the transport too, as one the transport would cut.
    const onMarks = (t, h) => marks.some((m) => top + t < m.bottom && top + t + h > m.top);
    const cut = (t, h) => top + t + h > floor + 0.5 || onMarks(t, h);
    const claimT = cut(0, ch) ? wait : 0;
    const filT = cut(4, fh) ? wait : 4;
    let noteT = filT + fh + 6;
    if (noteT < wait && cut(noteT, nh)) noteT = wait;
    setVar(absence, "--pj-a-low-c", px(claimT));
    setVar(absence, "--pj-a-low-f", px(filT));
    setVar(absence, "--pj-a-low-n", px(noteT));
    const restBottoms = [[claimT, ch], [filT, fh], [noteT, nh]].filter(([t]) => t < wait).map(([t, h]) => top + t + h);
    const last = Math.max(regionTop, ...restBottoms);
    const endY = top + Math.max(claimT + ch, noteT + nh);
    setRegion(aStack, absence, "data-pj-a-scroll", "--pj-a", regionTop, endY, Math.max(0, Math.min(12, floor - last)));
    return true;
  }
  function placeColumn(f, marks, floor, edge, end) {
    const filter = footer.querySelector(".filter-row");
    const note = footer.querySelector(":scope > div small");
    absence.dataset.pjAFilter = "column";
    absence.setAttribute("data-pj-claim", "beside");
    absence.removeAttribute("data-pj-a-tight");
    const x0 = Math.max(edge, f.numeric.x1 + 10);
    const width = end - x0;
    if (width < 200) return false;
    const fb = box(footer, absence);
    setVar(absence, "--pj-claim-x", px(x0 - fb.left));
    setVar(absence, "--pj-claim-y", px(f.missing.y1 + 16 - fb.top));
    setVar(absence, "--pj-claim-w", px(width));
    const cr = box(claim, absence);
    if (!cr.height || cr.right > end + 1 || marks.some((m) => hits(cr, grow(m, 6)))) return false;
    let fw = filter.offsetWidth, fh = filter.offsetHeight;
    if (end - fw < x0 - 2.5) {
      // Tighter sides still, the same 14 px words (800 x 600, where the
      // fields stand clear of the chapter rail and the column is narrower).
      absence.setAttribute("data-pj-a-tight", "");
      (fw = filter.offsetWidth), (fh = filter.offsetHeight);
    }
    const fr = { left: end - fw, top: cr.bottom + 10, right: end, bottom: cr.bottom + 10 + fh };
    if (fr.left < x0 - 2.5 || fr.bottom > floor - 4 || marks.some((m) => hits(fr, grow(m, 7)))) return false;
    setVar(absence, "--pj-a-group-x", px(fr.left - fb.left));
    setVar(absence, "--pj-a-group-y", px(fr.top - fb.top));
    if (!note) return true;
    const spots = [{ x: edge, y: f.numeric.y1 + 12, w: f.numeric.x1 - edge }, { x: x0, y: fr.bottom + 6, w: width }];
    for (const spot of spots) {
      setVar(absence, "--pj-a-note-x", px(spot.x - fb.left));
      setVar(absence, "--pj-a-note-y", px(spot.y - fb.top));
      setVar(absence, "--pj-a-note-w", px(spot.w));
      const nr = box(note, absence);
      if (nr.height && nr.bottom <= floor - 4 && nr.right <= end + 1 && !marks.some((m) => hits(nr, grow(m, 6))) && !hits(nr, grow(cr, 6)) && !hits(nr, grow(fr, 6))) return true;
    }
    return false;
  }
  // Phones: the filter under the title, always in sight; the numerals label
  // their fields from above where they fit (under them otherwise); then the
  // kinds line, the claim and its note. Three arrangements, the first that
  // rests wholly in sight:
  //   stack: everything under the fields (tall phones);
  //   split: the claim above the fields, under the filter, and the kinds
  //          line and the note under them (360 x 740);
  //   scroll: the shortest phones. Under the fields one region holds the
  //          numerals, the kinds line, the claim and the note; the
  //          numerals and all three kinds rest in sight, and the
  //          region scrolls for the rest, clipped at the fields so no text
  //          ever slides over a mark.
  function numeralsHome() {
    fieldNumeric.before(labels);
  }
  function stackAbsencePhone(f) {
    if (!labels || !footer) return;
    delete absence.dataset.pjAFilter;
    placePhoneParts(true);
    const floor = transportTop() - 8;
    const title = absence.querySelector(".absence-title");
    const titleBottom = title ? box(title, absence).bottom : 0;
    const fieldTop = Math.min(f.numeric.y0, f.missing.y0);
    const filterH = filterRow ? filterRow.offsetHeight : 0;
    setVar(absence, "--pj-a-filter", px(titleBottom + 12));
    const bandStart = titleBottom + 12 + filterH;
    // What hangs under the fields hangs under the filter too: a phone held
    // sideways (667 x 375) draws the fields higher than the title's foot.
    const fieldBottom = Math.max(f.numeric.y1, f.missing.y1, bandStart);
    const numeralsH = () => Math.max(...$$(".coverage-big", labels).map((b) => b.offsetHeight));
    const setMode = (mode) => {
      absence.dataset.pjAMode = mode;
      delete absence.dataset.pjAClaim;
      absence.style.removeProperty("--pj-a-note-push");
      if (mode === "split") {
        if (footer.parentNode === aSheet) labels.before(footer);
      } else if (footer.parentNode !== aSheet) aSheet.append(footer);
      if (mode !== "scroll" && labels.parentNode === aSheet) numeralsHome();
    };
    // Stack.
    setMode("stack");
    let numerals = numeralsH();
    const above = fieldTop - 14 - numerals >= bandStart + 14;
    let top = above ? fieldTop - 14 - numerals : fieldBottom + 12;
    let regionTop = above ? fieldBottom + 12 : top + numerals + 10;
    let y = regionTop + 4;
    const kindsH = kindsLine.offsetHeight;
    y += kindsH + 14 + footer.offsetHeight;
    if (y <= floor) {
      setVar(absence, "--pj-a-top", px(top));
      setVar(absence, "--pj-a-kinds", px(regionTop + 4));
      setVar(absence, "--pj-a-foot", px(regionTop + 4 + kindsH + 14));
      setRegion(aStack, absence, "data-pj-a-scroll", "--pj-a", regionTop, y);
      return;
    }
    // Split: the claim above the fields (or above the numerals over them).
    if (claim && footGroup) {
      setMode("split");
      const claimTop = bandStart + 10;
      const claimEnd = claimTop + claim.offsetHeight;
      const roof = above ? fieldTop - 14 - numerals - 10 : fieldTop - 10;
      let b = fieldBottom + 10;
      if (!above) b += numerals + 8;
      const kindsAt = b;
      b += kindsH + 10;
      const noteAt = b;
      b += footGroup.offsetHeight;
      if (claimEnd <= roof && b <= floor) {
        setVar(absence, "--pj-a-top", px(above ? fieldTop - 14 - numerals : fieldBottom + 10));
        setVar(absence, "--pj-a-foot", px(claimTop));
        setVar(absence, "--pj-a-kinds", px(kindsAt));
        setVar(absence, "--pj-a-note-dy", px(noteAt - claimTop));
        setRegion(aStack, absence, "data-pj-a-scroll", "--pj-a", kindsAt - 4, b);
        return;
      }
    }
    // Scroll: the region starts just under the fields' last row, with room
    // inside it for a numeral's focus ring (2 px at a 2 px offset), and its
    // parts sit a little tighter in this mode (the CSS keys on it), so the
    // numerals and all three kinds rest in sight on the shortest phones.
    setMode("scroll");
    // Where even the filter under the title would run into the transport
    // (a phone held sideways), it leads the region instead, right under
    // the title, and every other part follows it there.
    const filterIn = Boolean(filterRow && title) && !above && bandStart > transportTop() - 2;
    // A phone held sideways at 736 × 414: neither under the filter nor under
    // the fields is there room for the numerals, so at rest the region would
    // show nothing. Where they rest whole right under the title (and the
    // fields' foot), the numerals lead the region instead and the filter
    // follows them, a scroll away: the chapter's two counts come first.
    let numFirst = false;
    if (!above && filterRow && title) {
      if (labels.parentNode !== aSheet) aSheet.prepend(labels);
      const n = numeralsH(), floor2 = transportTop() - 2;
      const leadTop = Math.max(titleBottom, f.numeric.y1, f.missing.y1) + 2;
      const usual = (filterIn ? titleBottom + 5 + filterH + 10 : fieldBottom + 6) + n;
      numFirst = usual > floor2 && leadTop + 3 + n <= floor2;
      if (numFirst) regionTop = leadTop;
    }
    // (Under the title the region starts close, so the filter, the one
    // control here, rests in sight where 40 px are left: 667 x 375.)
    if (!numFirst) regionTop = filterIn ? titleBottom + 2 : fieldBottom + 2;
    y = regionTop + (filterIn || numFirst ? 3 : 4);
    if (!above) {
      if (labels.parentNode !== aSheet) aSheet.prepend(labels);
      if (filterIn && !numFirst) {
        aSheet.prepend(filterRow);
        setVar(absence, "--pj-a-filter", px(y));
        y += filterH + 10;
      }
      numerals = numeralsH();
      top = y;
      y += numerals + 4;
      if (numFirst) {
        if (labels.nextElementSibling !== filterRow) labels.after(filterRow);
        y += 6;
        setVar(absence, "--pj-a-filter", px(y));
        y += filterH + 10;
      }
    } else top = fieldTop - 14 - numerals;
    setVar(absence, "--pj-a-top", px(top));
    // Measured again: this mode sets the kinds tighter.
    const tightH = kindsLine.offsetHeight;
    const row = claimBeside(y, tightH);
    if (row) y = row.top;
    setVar(absence, "--pj-a-kinds", px(y));
    y = (row ? row.bottom : y + tightH) + 14;
    setVar(absence, "--pj-a-foot", px(y));
    y += footer.offsetHeight;
    // At rest no part is sliced by the region's edge (restPush): the
    // numerals, the three kinds (one part, so a reader never sees two of
    // them and takes them for all), the claim and its note. The first part
    // that would be cut, and the parts after it, wait whole below.
    const edge = transportTop();
    const inSheet = labels.parentNode === aSheet ? labels : null;
    const filterAt = filterIn || numFirst ? filterRow : null;
    const parts = numFirst ? [inSheet, filterAt, kindsLine, claim, footGroup] : [filterAt, inSheet, kindsLine, claim, footGroup];
    const r = restPush(parts, absence, regionTop, edge);
    const first = r.pushed[0]?.el;
    if (first && r.delta) {
      const add = (name) => setVar(absence, name, px((parseFloat(absence.style.getPropertyValue(name)) || 0) + r.delta));
      // The first part cut and every part after it move down together.
      const vars = new Map([[filterAt, "--pj-a-filter"], [inSheet, "--pj-a-top"], [kindsLine, "--pj-a-kinds"]]);
      parts.slice(parts.indexOf(first)).forEach((el) => {
        if (el && vars.has(el)) add(vars.get(el));
      });
      if (first === footGroup) setVar(absence, "--pj-a-note-push", px(r.delta));
      else add("--pj-a-foot");
      y += r.delta;
    }
    setRegion(aStack, absence, "data-pj-a-scroll", "--pj-a", regionTop, y, r.fade);
  }
  // Where the three kinds leave a column beside them (375 x 667, not 320),
  // the claim stands there, level with the kinds: beside its evidence, and
  // in sight at rest. Its note follows under both. Returns the row (the
  // kinds and the claim), or null where the claim keeps its place under
  // the kinds.
  function claimBeside(top, kindsH) {
    if (!claim) return null;
    const { edge, end } = edges(absence);
    const widest = Math.max(0, ...$$(".pj-kind", kindsLine).map((k) => k.offsetWidth));
    const x = edge + widest + 16;
    if (end - x < 140) return null;
    absence.dataset.pjAClaim = "beside";
    setVar(absence, "--pj-a-claim-w", px(end - x));
    const h = Math.max(kindsH, claim.offsetHeight);
    const floor = transportTop();
    if (top + h > floor) {
      delete absence.dataset.pjAClaim;
      return null;
    }
    // With room to spare, the row stands a little clearer of the numerals'
    // captions above it.
    const at = top + Math.min(6, Math.max(0, floor - 8 - (top + h)));
    // In the footer's own coordinates: it starts at the text edge, 14 px
    // under the row.
    setVar(absence, "--pj-a-claim-x", px(x - edge));
    setVar(absence, "--pj-a-claim-y", px(-(h + 14)));
    return { top: at, bottom: at + h };
  }
  let absenceLaidOut = false;
  function layoutAbsence() {
    if (!rendered(absence)) {
      absenceLaidOut = false;
      return;
    }
    if (read()) {
      // Reading mode: document flow, no field; the split still stands on
      // the numerals' baseline and is drawn by kind.
      // (The story's placements go with it: nothing reads them here.)
      absence.removeAttribute("data-pj-fields");
      absence.removeAttribute("data-pj-claim");
      absence.removeAttribute("data-pj-a-scroll");
      absence.removeAttribute("data-pj-a-split-off");
      absence.removeAttribute("data-pj-a-tight");
      delete absence.dataset.pjAFilter;
      placePhoneParts(false, true);
      aStack.scrollTop = 0;
      alignNumerals();
      drawKinds();
      absenceLaidOut = true;
      return;
    }
    absenceLaidOut = true;
    absence.toggleAttribute("data-pj-a-phone", phone());
    if (!phone()) placePhoneParts(false);
    alignNumerals();
    splitClear();
    drawKinds();
    // Wait for a drawn frame of act 2 before reading the marks.
    fieldTries = 0;
    requestAnimationFrame(() => {
      placeFieldLabels();
      kit.emit("anchors", { act: 2 });
    });
  }
  kit.anchor(2, () => {
    if (read() || phone() || !bar || !rendered(absence)) return null;
    const r = box(bar, absence);
    return r && r.height ? r.bottom : null;
  });
  on("sync", ({ act }) => {
    // A chapter shown by the handoff crossfade is laid out the moment it
    // renders, before it is fully visible.
    if (!laidOut && rendered(origins)) layout(true);
    if (!absenceLaidOut && rendered(absence)) layoutAbsence();
    if (act === 2 && !absence.hasAttribute("data-pj-fields")) placeFieldLabels();
  });

  /* ---- Wiring (both chapters). -------------------------------------------- */
  watch("#source-guides", () => {
    decorateGuides();
  });
  watch("#source-deck", () => decorateDeck());
  watch("#coverage-landscape", () => {
    decorateLandscape();
    layoutLandscape();
    if (flipFrom) requestAnimationFrame(playFlip);
  });
  let lastAct = -1, lastView = view(), lastRead = read(), lastReport = app.getState().report;
  on("sync", ({ state, act }) => {
    // A report chosen while Origins is the chapter (not the story's own
    // default, not on arrival) is shown in the index where it waits.
    if (state.report !== lastReport && act === 1 && lastAct === 1) requestAnimationFrame(revealChosenRow);
    lastReport = state.report;
    if (state.report !== planeFor) renderPlane();
    const r = read();
    if (r !== lastRead) {
      lastRead = r;
      layout(true);
      absenceLaidOut = false;
      layoutAbsence();
    }
    if (state.originView !== lastView) {
      lastView = state.originView;
      // Each view's stack starts at its top: a scroll made in one view (a
      // row scrolled into view) would otherwise hide the other view's links
      // and toggle above its region.
      if (stack.scrollTop) stack.scrollTop = 0;
      layoutLandscape();
      revealFocus();
      if (flipFrom) requestAnimationFrame(playFlip);
      kit.emit("anchors", { act: 1 });
    }
    if (act === 1 && act === lastAct) layout(false);
    lastAct = act;
  });
  // One arrival: data-pj-arrive scopes the chapter's arrival CSS for 800 ms
  // (the arrival budget), then lets go, so later redraws stay still. A quick
  // (scrubbed) arrival and motion off get none. Each chapter is measured
  // again once the field has settled on it.
  const arriveTimers = new Map();
  function arriveMark(panel, detail) {
    clearTimeout(arriveTimers.get(panel));
    panel.removeAttribute("data-pj-arrive");
    if (motionOff() || detail.pace === "quick" || detail.panel !== panel) return;
    panel.setAttribute("data-pj-arrive", "");
    arriveTimers.set(panel, setTimeout(() => panel.removeAttribute("data-pj-arrive"), 800));
  }
  on("arrive", (detail) => {
    const { act } = detail;
    // A chapter arrives at its top: Origins' stack and a short phone's
    // Absence rest unscrolled, with the chart in register.
    for (const panel of [origins, absence]) if (panel === detail.panel && panel.scrollTop) panel.scrollTop = 0;
    if (detail.panel === origins && stack.scrollTop) stack.scrollTop = 0;
    if (detail.panel === absence && aStack.scrollTop) aStack.scrollTop = 0;
    if (act === 1) {
      layout(true);
      arriveMark(origins, detail);
      setTimeout(() => layout(false), 720);
    }
    if (act === 2) {
      layoutAbsence();
      arriveMark(absence, detail);
      setTimeout(() => app.getState().act === 2 && layoutAbsence(), 720);
    }
  }, { replay: true });
  on("motion", ({ off }) => {
    if (!off) return;
    for (const panel of [origins, absence]) {
      clearTimeout(arriveTimers.get(panel));
      panel.removeAttribute("data-pj-arrive");
    }
  });
  on("lift", () => {
    morphUntil = Math.max(morphUntil, performance.now() + 700);
    setTimeout(() => { layout(true); layoutAbsence(true); }, 720);
  });
  // A resize lays both chapters out on the next frame, and once more when
  // the resizing has settled (the field may still be settling its own
  // layout on that first frame).
  let resizeRaf = 0, resizeSettle = 0;
  const relayout = () => {
    indicatorAt = null;
    clearPlaneCache();
    layout(true);
    layoutAbsence(true);
  };
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    clearTimeout(resizeSettle);
    resizeRaf = requestAnimationFrame(relayout);
    resizeSettle = setTimeout(relayout, 400);
  }, { passive: true });
  document.fonts?.ready.then(() => { clearPlaneCache(); layout(true); layoutAbsence(true); });

  // First paint: the page is complete before anything is shown (§2.7), so
  // lay both chapters out now.
  renderPlane(true);
  decorateGuides();
  decorateDeck();
  decorateLandscape();
  layout(true);
  layoutAbsence();
})();
