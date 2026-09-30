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
  const setVar = (el, name, value) => {
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
  };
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
  // The canvas maps act 1's columns to a shorter band below 760 px wide
  // (reference: if(w<760) y = lerp(h * .66, y, .6)).
  const canvasPhone = () => innerWidth < 760;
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
  dateline.after(caption);
  const plane = kit.surface(kit.own(make("section", "pj-report-plane")));
  plane.setAttribute("aria-label", "Selected report");
  plane.setAttribute("aria-live", "polite");
  plane.setAttribute("data-pj-quiet", "");
  deck?.before(plane);
  // Reading order is the visual order under the horizon: caption, the two
  // links, the plane, the index.
  if (baseline && plane.isConnected) plane.before(baseline);
  // The text edges (--pj-edge, --pj-edge-end), read from a probe.
  const edgeProbe = kit.own(make("i", "pj-o-edge"));
  edgeProbe.setAttribute("aria-hidden", "true");
  origins.append(edgeProbe);
  const spacer = kit.own(make("i", "pj-o-spacer"));
  spacer.setAttribute("aria-hidden", "true");
  origins.append(spacer);
  const emptySlots = kit.own(make("i", "pj-empty-slots"));
  emptySlots.setAttribute("aria-hidden", "true");
  guides?.before(emptySlots);

  // Caption: what a tile is, which order the numbers follow and how many
  // reports carry no date. Counted, never typed in.
  caption.innerHTML =
    `<span class="pj-cap-long">One tile = one original cell. Report numbers follow the story's capture order. ` +
    `Dates are publication dates; ${inWords(undatedCount)} reports are undated.</span>` +
    `<span class="pj-cap-short"><span>One tile = one original cell</span><i> · </i><span>numbered in capture order</span><i> · </i>` +
    `<span>${inWords(undatedCount)} undated</span></span>`;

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
  function measureFrame() {
    const frame = app.getFrame?.();
    const t = app.getTimeline?.();
    if (!Array.isArray(frame) || frame.length !== slotOf.length || !t || t.act !== 1 || t.local > 0.6) return null;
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
    // Each column's extent, marks included (a mark is about 3 px across).
    const cols = Array.from({ length: N }, (_, s) => (Number.isFinite(minX[s]) ? { l: minX[s] - 2, r: maxX[s] + 2, top: minY[s] - 2 } : null));
    // Below 760 px the canvas draws the columns lower and shorter. The map
    // from frame to drawn y is read back from two drawn marks (the lowest and
    // the highest), so the phone rule follows the field however it is drawn;
    // before the field has drawn this chapter, the reference's own mapping.
    let drawnY = (y) => (canvasPhone() ? H * 0.66 + (y - H * 0.66) * 0.6 : y);
    if (canvasPhone() && app.project && maxY - low > 20) {
      const a = app.project(data.observations[lowest].id), b = app.project(data.observations[highest].id);
      if (a && b && Number.isFinite(a.y) && Number.isFinite(b.y) && Math.abs(a.y - b.y) > 10) {
        const k = (a.y - b.y) / (maxY - low);
        drawnY = (y) => a.y + (y - maxY) * k;
      }
    }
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
      // A report with no cells is heard as it is seen: "none imported",
      // never a lone "0".
      if (s && s.total === 0) {
        const name = index.maps.sources.get(id)?.name || id;
        const label = `${name}: none imported`;
        if (button.getAttribute("aria-label") !== label) button.setAttribute("aria-label", label);
      }
      // The count is metadata (12 px tier), like the [nn] above it.
      const count = button.querySelector(":scope > b");
      if (count && !count.hasAttribute("data-pj-meta")) count.setAttribute("data-pj-meta", "");
      // Canvas labels stay out from under the labels (quiet zone, §3.5).
      if (!button.hasAttribute("data-pj-quiet")) button.setAttribute("data-pj-quiet", "");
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
    const widthOf = (el) => el.getBoundingClientRect().width || el.textContent.length * 7.2;
    const dated = labels.filter((l) => l.label.dataset.full);
    const boxesOf = (item, w) => ({
      center: [(item.centreAt ?? item.cx) - w / 2, (item.centreAt ?? item.cx) + w / 2],
      end: [item.cx + 2 - w, item.cx + 2],
      start: [item.cx - 2, item.cx - 2 + w],
    });
    if (dated.length) {
      const shortText = dated.map((l) => l.label.textContent);
      dated.forEach((l) => (l.label.textContent = l.label.dataset.full));
      const boxes = labels.map((l) => boxesOf(l, widthOf(l.label))[l.aligns[0]]).sort((p, q) => p[0] - q[0]);
      const fits = boxes.every((b, i) => i === 0 || b[0] > boxes[i - 1][1] + 8) && boxes[0][0] >= 4 && boxes[boxes.length - 1][1] <= innerWidth - 4;
      if (!fits) dated.forEach((l, i) => (l.label.textContent = shortText[i]));
    }
    // Labels that would still touch step down to a second row, so no label
    // ever covers another.
    const rows = [[], []];
    for (const item of labels) {
      const boxes = boxesOf(item, widthOf(item.label));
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

  /* ---- The report index: flat rows, [nn] name, date and count. ----------- */
  const indicator = kit.own(make("i", "pj-index-mark"));
  indicator.setAttribute("aria-hidden", "true");
  let indicatorAt = null;
  function decorateDeck() {
    if (!deck) return;
    for (const card of $$(":scope > .source-card[data-source]", deck)) {
      if (card.querySelector(":scope > .pj-row-n")) continue;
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
    if (!from || (Math.abs(from.x - to.x) < 0.5 && Math.abs(from.y - to.y) < 0.5 && Math.abs(from.s - to.s) < 0.005) || !to.s) return;
    animate(indicator, [
      { translate: `${from.x}px ${from.y}px`, scale: `${from.s} 1` },
      { translate: `${to.x}px ${to.y}px`, scale: `${to.s} 1` },
    ], { duration: ms("--motion-continuity", 340), easing: EASE() });
  }

  /* ---- The report plane: the selected report, counted by kind. ----------- */
  let planeFor = null;
  function renderPlane(force = false) {
    const id = app.getState().report;
    if (!force && id === planeFor) return;
    const src = index.maps.sources.get(id);
    const s = stats.get(id);
    if (!src || !s) return;
    const had = planeFor !== null;
    planeFor = id;
    const head = make("p", "pj-plane-head");
    const n = make("span", "pj-plane-n", `[${ordinal(id)}]`);
    n.setAttribute("data-pj-meta", "");
    const name = make("b", "", src.name);
    const meta = make("span", "pj-plane-meta");
    meta.setAttribute("data-pj-meta", "");
    const when = make("time", "", fullDate(src.publishedAt));
    if (parts(src.publishedAt)) when.dateTime = String(src.publishedAt).slice(0, 10);
    meta.append(" · ", when, ` · ${kindName(src)}`);
    // The total, then its four kinds, which always sum to it.
    const total = make("span", "pj-plane-total", ` · ${s.total ? `${format.format(s.total)} cells` : "none imported"}`);
    const text = make("span", "pj-plane-text");
    text.append(n, " ", name, total, meta);
    // The ledger link shares the head's line where the plane is wide enough.
    const open = make("a", "pj-plane-open");
    open.href = kit.route ? kit.route("models", { scoreSource: id, scoreTab: "ledger" }) : `/dashboard?view=models&scoreSource=${encodeURIComponent(id)}&scoreTab=ledger`;
    open.target = "_top";
    open.textContent = "Open in Model scores ↗";
    head.append(text, open);
    const kinds = make("p", "pj-plane-kinds");
    for (const kind of KINDS) {
      const item = make("span", "pj-kind");
      item.dataset.state = kind;
      item.append(evMark(kind), `${format.format(s.kinds[kind])} ${WORDS[kind]}`);
      kinds.append(item);
    }
    plane.replaceChildren(head, kinds);
    plane.dataset.pjReport = id;
    // A new report crossfades in (--motion-disclose); the first is still.
    if (had) animate(plane, [{ opacity: 0.2 }, { opacity: 1 }], { duration: ms("--motion-disclose", 200), easing: EASE() });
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
      if (b && b.textContent !== `[${ordinal(id)}]`) b.textContent = `[${ordinal(id)}]`;
      // The number is the point's metadata label (12 px tier).
      if (b && !b.hasAttribute("data-pj-meta")) b.setAttribute("data-pj-meta", "");
      if (!stats.get(id)?.total) point.setAttribute("data-pj-empty", "");
    }
  }

  /* ---- Report numbers travel with their dots (the view switch). ---------- */
  // The field morphs the same cells to the new arrangement (U1's one verb);
  // the eighteen report numbers FLIP from their column labels to their
  // landscape points, or back, over --motion-continuity. Motion off: they
  // are simply there.
  let flipFrom = null;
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
  function evidenceBoxes() {
    const list = [];
    for (const c of geo.cols) if (c) list.push({ left: c.l - 4, top: c.top - 10, right: c.r + 4, bottom: geo.base });
    const { g, points } = landscapeGeometry();
    // A point's ring (its chip finds its own place clear of the toolbar);
    // the y head over the plot.
    for (const p of points) list.push({ left: p.x - 21, top: p.y - 21, right: p.x + 21, bottom: p.y + 21 });
    list.push({ left: g.left - 8, top: g.top - 36, right: g.left + 250, bottom: g.top + 4 });
    return list;
  }
  let toolbar = null;
  function placeToolbar(P) {
    const panel = origins;
    toolbar = null;
    if (P || !modes || !heading || !geo) {
      panel.removeAttribute("data-pj-o-modes");
      return null;
    }
    panel.setAttribute("data-pj-o-modes", "");
    const { edge, end } = edges(panel);
    const K = box(heading.querySelector("h2"), panel);
    const D = box(heading.querySelector(":scope > p"), panel);
    const w = modes.offsetWidth, h = modes.offsetHeight;
    const band = (K ? K.bottom : edge) + 14;
    const avoid = evidenceBoxes();
    if (K) avoid.push(grow(K, 6));
    if (D) avoid.push({ left: D.left - 24, top: D.top - 8, right: D.right + 8, bottom: D.bottom + 12 });
    const rail = document.querySelector(".side-index");
    if (rail && rail.offsetWidth && getComputedStyle(rail).display !== "none") avoid.push(grow(rail.getBoundingClientRect(), 8));
    const rect = (x, y) => ({ left: x, top: y, right: x + w, bottom: y + h });
    const free = (r) => r.left >= edge - 0.5 && r.right <= end + 0.5 && r.bottom <= geo.base - 24 && !avoid.some((o) => hits(r, o));
    const gaps = geo.cols.filter(Boolean).map((c) => c.r + 16);
    let at = null;
    for (const x of [edge, ...gaps.filter((x) => x > edge).sort((a, b) => a - b)]) {
      if (free(rect(x, band))) {
        at = { x, y: band, band: "kicker" };
        break;
      }
    }
    if (!at && D) {
      const y = D.bottom + 14;
      const lefts = [end - w, ...geo.cols.filter(Boolean).map((c) => c.l - 16 - w)].filter((x) => x <= end - w).sort((a, b) => b - a);
      for (const x of lefts) {
        if (free(rect(x, y))) {
          at = { x, y, band: "deck" };
          break;
        }
      }
    }
    if (!at) {
      // Nowhere clear above the chart (very short screens): the toggle joins
      // the stack under the dateline rather than cover a mark.
      panel.setAttribute("data-pj-o-modes", "stack");
      return null;
    }
    setVar(panel, "--pj-o-modes-x", px(at.x));
    setVar(panel, "--pj-o-modes-y", px(at.y));
    toolbar = { ...rect(at.x, at.y), band: at.band, K, D, edge, end, kickerBand: band };
    return toolbar;
  }
  function placeCaptionTop() {
    const panel = origins;
    const T = toolbar;
    if (!T) return false;
    const { K, D, edge, end } = T;
    const spots = T.band === "kicker"
      ? [{ x: T.right + 24, y: T.top, centre: T.bottom - T.top }, { x: edge, y: T.bottom + 10 }]
      : [{ x: edge, y: T.kickerBand }];
    const avoid = geo.cols.filter(Boolean).map((c) => ({ left: c.l - 4, top: c.top - 10, right: c.r + 4, bottom: geo.base }));
    if (K) avoid.push(grow(K, 4));
    avoid.push(grow(T, 10));
    panel.dataset.pjOCapAt = "top";
    // The long caption, the short one, then the short one's three parts on
    // three lines (a key beside the toggle where the column is narrow).
    const FORMS = [["long", 240], ["short", 240], ["stack", 150]];
    for (const spot of spots) {
      const beside = D && D.left > spot.x + 120 && D.bottom + 12 > spot.y;
      const width = Math.min(beside ? D.left - 32 : end, end) - spot.x;
      for (const [form, least] of FORMS) {
        if (width < least) continue;
        panel.dataset.pjOCap = form;
        setVar(panel, "--pj-o-cap-x", px(spot.x));
        setVar(panel, "--pj-o-cap-w", px(width));
        const c = box(caption, panel);
        if (!c || !c.height) continue;
        const y = spot.centre && c.height < spot.centre ? spot.y + (spot.centre - c.height) / 2 : spot.y;
        const r = { left: spot.x, top: y, right: spot.x + c.width, bottom: y + c.height };
        if (r.bottom <= geo.base - 24 && !avoid.some((o) => hits(r, o)) && !(D && hits(r, grow(D, 12)))) {
          setVar(panel, "--pj-o-cap", px(y));
          return true;
        }
      }
    }
    panel.dataset.pjOCapAt = "bottom";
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
  // are never dropped. Where even that is too tall, the chapter scrolls
  // inside itself (as short phones do); the chart stays in register at rest.
  let laidOut = false;
  const D_WIDE = [{ d: "side", link: 1, meta: 1 }, { d: "side", link: 0, meta: 1 }, { d: "side", link: 0, meta: 0 }, { d: "index" }, { d: "inline" }];
  // Under 1101 px the plane shares a row with the links, and the index
  // takes the next row.
  const D_NARROW = [{ d: "row", link: 1, meta: 1 }, { d: "row", link: 0, meta: 1 }, { d: "row", link: 0, meta: 0 }, { d: "index" }, { d: "inline" }];
  function plansFor(P, wide, capTop) {
    // Phones keep everything: where the room runs out the chapter scrolls.
    if (P) return [{ cap: "long", d: "phone", link: 0, meta: 1 }];
    const ds = wide ? D_WIDE : D_NARROW;
    if (capTop) return ds.map((d) => ({ cap: null, ...d }));
    return [
      { cap: "long", ...ds[0] }, { cap: "long", ...ds[1] }, { cap: "short", ...ds[1] },
      { cap: "short", ...ds[2] }, { cap: "short", ...ds[3] }, { cap: "short", ...ds[4] },
    ];
  }
  const GAP = 16;
  // The index scroller's own inset, so the rows' focus rings are never cut.
  const DECK_INSET = 4;
  function applyPlan(plan, base, P) {
    const panel = origins;
    if (plan.cap) {
      panel.dataset.pjOCap = plan.cap;
      panel.dataset.pjOCapAt = "bottom";
    }
    const planeAt = plan.d === "side" || plan.d === "row" || plan.d === "phone" ? plan.d : "none";
    panel.dataset.pjOPlane = planeAt;
    panel.dataset.pjOLinks = plan.d === "inline" ? "inline" : "stack";
    panel.toggleAttribute("data-pj-o-planelink", Boolean(plan.link));
    panel.toggleAttribute("data-pj-o-planemeta", Boolean(plan.meta));
    const { edge, end } = edges(panel);
    const shown = (el) => el && getComputedStyle(el).display !== "none";
    const hOf = (el) => (shown(el) ? el.offsetHeight : 0);
    const deckH = () => (shown(deck) ? Math.max(0, deck.offsetHeight - 2 * DECK_INSET) : 0);
    let y = P ? base + 1 : base + 8;
    if (!P) y += Math.max(24, ...$$(":scope > button", guides).map((b) => b.offsetHeight)) + 2;
    setVar(panel, "--pj-o-dl", px(y));
    y += (dateline.offsetHeight || 18) + 4;
    if (plan.cap) {
      setVar(panel, "--pj-o-cap", px(y));
      y += caption.offsetHeight + (P ? 6 : 8);
    }
    if (!P && panel.getAttribute("data-pj-o-modes") === "stack" && modes) {
      setVar(panel, "--pj-o-modes-x", px(edge));
      setVar(panel, "--pj-o-modes-y", px(y));
      y += modes.offsetHeight + 8;
    }
    const linksW = baseline ? baseline.offsetWidth : 0;
    setVar(panel, "--pj-o-links-x", px(edge));
    if (P) {
      // Phones: links, plane, index, then the view toggle, one per row.
      setVar(panel, "--pj-o-links", px(y));
      y += hOf(baseline) + 6;
      setVar(panel, "--pj-o-plane-x", px(edge));
      setVar(panel, "--pj-o-plane-w", px(end - edge));
      setVar(panel, "--pj-o-plane", px(y));
      y += hOf(plane) + 6;
      setVar(panel, "--pj-o-deck-x", px(edge));
      setVar(panel, "--pj-o-row", px(y));
      y += deckH() + 8;
      setVar(panel, "--pj-o-toggle", px(y));
      y += hOf(modes);
      setVar(panel, "--pj-o-end", px(y));
      return y;
    }
    // The links stack at the row's start (or stand side by side); the plane
    // follows; the index takes the rest of the row, out to the viewport's edge.
    let x = edge + linksW + GAP;
    if (planeAt === "side") {
      const w = Math.min(580, Math.max(330, innerWidth * 0.38));
      setVar(panel, "--pj-o-plane-x", px(x));
      setVar(panel, "--pj-o-plane-w", px(w));
      setVar(panel, "--pj-o-plane", px(y));
      setVar(panel, "--pj-o-links", px(y));
      x += w + GAP;
      setVar(panel, "--pj-o-deck-x", px(x));
      setVar(panel, "--pj-o-row", px(y));
      y += Math.max(hOf(baseline), hOf(plane), deckH());
    } else if (planeAt === "row") {
      setVar(panel, "--pj-o-plane-x", px(x));
      setVar(panel, "--pj-o-plane-w", px(end - x));
      setVar(panel, "--pj-o-plane", px(y));
      setVar(panel, "--pj-o-links", px(y));
      y += Math.max(hOf(baseline), hOf(plane)) + 8;
      setVar(panel, "--pj-o-deck-x", px(edge));
      setVar(panel, "--pj-o-row", px(y));
      y += deckH();
    } else {
      const rowH = Math.max(hOf(baseline), deckH());
      // Side by side, the links sit on the row's middle.
      setVar(panel, "--pj-o-links", px(y + (rowH - hOf(baseline)) / 2));
      setVar(panel, "--pj-o-deck-x", px(x));
      setVar(panel, "--pj-o-row", px(y));
      y += rowH;
    }
    setVar(panel, "--pj-o-end", px(y));
    return y;
  }
  // Provisional geometry before act 1 has ever been drawn at rest (the page
  // opened on another chapter): the reference's own column formula, replaced
  // by the measured frame as soon as act 1 arrives.
  function provisional() {
    const W = innerWidth, H = innerHeight;
    const drawnY = (y) => (canvasPhone() ? H * 0.66 + (y - H * 0.66) * 0.6 : y);
    // A column is up to 8 marks wide (0.0043 apart); an empty report's slot
    // sits where a full column's centre would.
    const centre = sources.map((s, i) => (0.045 + (i * 0.88) / Math.max(1, N - 1) + (Math.min(8, stats.get(s.id).total || 8) - 1) * 0.00215) * W);
    const colWidth = 7 * 0.0043 * W + 3;
    const cols = sources.map((s, i) => {
      const total = stats.get(s.id).total;
      if (!total) return null;
      return { l: centre[i] - colWidth / 2, r: centre[i] + colWidth / 2, top: (0.73 - (Math.ceil(total / 8) - 1) * 0.008) * H - 2 };
    });
    return { key: `${W}x${H}`, base: 0.73 * H + 3, drawnBase: drawnY(0.73 * H) + 3, centre, pitch: (0.88 / Math.max(1, N - 1)) * W, colWidth, cols, provisional: true };
  }
  // Landscape view: the plot's foot (its caption line), then the links (and
  // the toggle on phones); each point's number chip beside its ring.
  function layoutLandscape() {
    origins.dataset.pjOView = view();
    if (view() !== "landscape" || read() || !rendered(origins)) return;
    const sel = $(".landscape-selected", landscape);
    if (!sel) return;
    const foot = box(sel, origins).bottom + 14;
    setVar(origins, "--pj-o-land-foot", px(foot));
    const stacked = origins.getAttribute("data-pj-o-modes") === "stack";
    if (stacked) setVar(origins, "--pj-o-modes-y", px(foot));
    placeChips();
    let y;
    if (phone() || stacked) {
      // Phones (and a stacked toolbar): the toggle and the links follow the
      // plot's foot. On phones the plot is the picture and the index below
      // it chooses (the points are too close to tap one by one).
      y = foot + modes.offsetHeight + 8;
      setVar(origins, "--pj-o-land-links", px(y));
      y += (baseline?.offsetHeight || 24) + 8;
      setVar(origins, "--pj-o-land-deck", px(y));
      if (phone()) y += Math.max(0, (deck?.offsetHeight || 0) - 2 * DECK_INSET);
    } else y = foot - 6 + (baseline?.offsetHeight || 24);
    // As in the columns view, what runs past the transport is reached by
    // scrolling the chapter.
    const floor = transportTop() - 8;
    origins.toggleAttribute("data-pj-o-scroll", y > floor);
    setVar(origins, "--pj-o-end", px(y));
    setVar(origins, "--pj-o-clear", px(innerHeight - transportTop() + 16));
    setVar(origins, "--pj-o-fade", px(transportTop()));
  }
  // Each point's number is its button: a 26 px chip beside its ring, clear
  // of every other chip, ring, tick, head and the toolbar. Where the spot
  // above the ring is taken (two reports can share a point: [01] and [05]
  // both have 4 configurations and 10 evaluations), the chip stands off with
  // a leader to its ring. The rings stay exactly on their points.
  function placeChips() {
    const grid = $(".landscape-grid", landscape);
    if (!grid || landscape.hidden || !grid.offsetWidth) return;
    const panel = origins;
    const P = phone();
    const G = box(grid, panel);
    // The ring hugs its report's cluster, which the field draws at a size
    // in proportion to the plot (the reference's .013 of the width).
    const R = P ? 12 : Math.round(Math.max(10, Math.min(15, G.width * 0.0125)));
    setVar(landscape, "--pj-o-ring-d", px(2 * R));
    const points = $$(".landscape-point[data-source]", landscape).map((el) => ({
      el,
      sel: el.classList.contains("selected"),
      x: G.left + (parseFloat(el.style.getPropertyValue("--px")) || 0) * G.width,
      y: G.bottom - (parseFloat(el.style.getPropertyValue("--py")) || 0) * G.height,
      w: el.offsetWidth,
      h: el.offsetHeight,
    }));
    if (P) {
      // Phones: only the current report's number shows, above its ring; the
      // other chips are their rings (the plot is the picture here).
      for (const p of points) {
        setVar(p.el, "--pj-lx", "0px");
        setVar(p.el, "--pj-ly", p.sel ? px(-(R + 3 + p.h / 2)) : "0px");
        p.el.removeAttribute("data-pj-lead");
      }
      return;
    }
    // Rings are circles: a chip or a leader keeps 2 px clear of each.
    const chipOnRing = (r, q) => Math.hypot(Math.max(r.left, Math.min(q.x, r.right)) - q.x, Math.max(r.top, Math.min(q.y, r.bottom)) - q.y) < R + 2;
    const leadOnRing = (l, q) => {
      const dx = l.x2 - l.x1, dy = l.y2 - l.y1, len = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((q.x - l.x1) * dx + (q.y - l.y1) * dy) / len));
      return Math.hypot(l.x1 + t * dx - q.x, l.y1 + t * dy - q.y) < R + 2;
    };
    // Text and controls a chip keeps clear of (with a margin), and that a
    // leader never crosses (the boxes themselves).
    const blocks = [];
    for (const el of $$(".pj-land-tick, .pj-land-head, .pj-land-origin", landscape)) {
      const b = box(el, panel);
      if (b && b.width) blocks.push([b, 3]);
    }
    if (toolbar) blocks.push([toolbar, 8]);
    const K = box(heading?.querySelector("h2"), panel), D = box(heading?.querySelector(":scope > p"), panel);
    if (K) blocks.push([K, 6]);
    if (D) blocks.push([D, 8]);
    const avoid = blocks.map(([b, m]) => grow(b, m));
    const walls = blocks.map(([b]) => b);
    const { edge, end } = edges(panel);
    const bounds = { left: Math.max(4, edge - 40), right: Math.min(innerWidth - 4, end + 40), top: (K ? K.bottom : 0) + 8, bottom: G.bottom + 30 };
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
    const cands = points.map((p) => {
      const hw = p.w / 2, hh = p.h / 2;
      const others = points.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) > 1);
      // A point already lying under a block of text (on short screens the
      // deck reaches the plot's top) may lead out of that block.
      const ownWalls = walls.filter((o) => !(p.x >= o.left && p.x <= o.right && p.y >= o.top - R && p.y <= o.bottom + R));
      const list = [];
      for (let k = 0; k < 16; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 8;
        const ux = Math.cos(a), uy = Math.sin(a);
        const edgeAt = Math.min(Math.abs(ux) > 1e-6 ? hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? hh / Math.abs(uy) : Infinity);
        for (const extra of [0, 6, 14, 24, 36, 50, 66]) {
          const reach = R + 3 + edgeAt + extra;
          const cx = p.x + ux * reach, cy = p.y + uy * reach;
          const r = { left: cx - hw, top: cy - hh, right: cx + hw, bottom: cy + hh };
          if (r.left < bounds.left || r.right > bounds.right || r.top < bounds.top || r.bottom > bounds.bottom) continue;
          if (others.some((q) => chipOnRing(r, q)) || avoid.some((o) => hits(r, o))) continue;
          const lead = extra > 0 ? { x1: p.x + ux * (R + 1), y1: p.y + uy * (R + 1), x2: p.x + ux * (reach - edgeAt - 2), y2: p.y + uy * (reach - edgeAt - 2) } : null;
          if (lead && ownWalls.some((o) => crosses(lead, o))) continue;
          const over = lead ? others.filter((q) => leadOnRing(lead, q)).length : 0;
          list.push({ cx, cy, r, ux, uy, lead, cost: PREF[Math.min(k, 16 - k)] + extra * 1.2 + (lead ? 4 : 0) + over * 300 });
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
    const order = points.map((_, i) => i).sort((a, b) => points[b].sel - points[a].sel || clean[a] - clean[b]);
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
    points.forEach((p, i) => {
      // Nowhere free: above the ring, as the reference drew it.
      const c = at[i] || { cx: p.x, cy: p.y - (R + 3 + p.h / 2), ux: 0, uy: -1, lead: null };
      setVar(p.el, "--pj-lx", px(c.cx - p.x));
      setVar(p.el, "--pj-ly", px(c.cy - p.y));
      if (c.lead) {
        const l = c.lead;
        setVar(p.el, "--pj-ex", px(l.x1 - c.cx));
        setVar(p.el, "--pj-ey", px(l.y1 - c.cy));
        setVar(p.el, "--pj-ll", px(Math.hypot(l.x2 - l.x1, l.y2 - l.y1)));
        setVar(p.el, "--pj-la", `${Math.round((Math.atan2(c.uy, c.ux) * 180) / Math.PI)}deg`);
        p.el.setAttribute("data-pj-lead", "");
      } else p.el.removeAttribute("data-pj-lead");
    });
  }
  function layout(force = false) {
    if (read()) return clearLayout();
    if (!rendered(origins)) {
      laidOut = false;
      return;
    }
    const now = measureFrame();
    if (now && (force || !same(now, geo))) geo = now;
    else if (!now && (!geo || (geo.provisional && geo.key !== `${innerWidth}x${innerHeight}`))) geo = provisional();
    else if (!force) return;
    if (!geo) return;
    const panel = origins;
    const P = phone();
    const base = P ? geo.drawnBase : geo.base;
    panel.toggleAttribute("data-pj-o-phone", P);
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
    decorateDeck();
    // The toggle's DOM place follows its visual place, so the reading and
    // tab order stay the visual order: under the heading from 761 px, with
    // the links under the chart on phones.
    if (modes && heading && deck) {
      if (P && modes.previousElementSibling !== deck) deck.after(modes);
      if (!P && modes.previousElementSibling !== heading) heading.after(modes);
    }
    placeToolbar(P);
    const capTop = !P && placeCaptionTop();
    // The caption reads where it is seen: after the toolbar at the top,
    // after the dateline under the chart.
    const capAfter = capTop ? modes : dateline;
    if (capAfter && caption.previousElementSibling !== capAfter) capAfter.after(caption);
    const floor = transportTop() - 8;
    const plans = plansFor(P, innerWidth > 1100, capTop);
    let used = plans.length - 1;
    for (let i = 0; i < plans.length; i++) {
      if (applyPlan(plans[i], base, P) <= floor) {
        used = i;
        break;
      }
    }
    if (used === plans.length - 1) applyPlan(plans[used], base, P);
    panel.dataset.pjOFit = String(used);
    // What does not fit above the transport is reached by scrolling the
    // chapter; the spacer lets the last row clear it, and the rows fade out
    // just above the transport instead of showing through it.
    const scroll = parseFloat(panel.style.getPropertyValue("--pj-o-end")) > floor;
    panel.toggleAttribute("data-pj-o-scroll", scroll);
    setVar(panel, "--pj-o-clear", px(innerHeight - transportTop() + 16));
    setVar(panel, "--pj-o-fade", px(transportTop()));
    if (!scroll && panel.scrollTop) panel.scrollTop = 0;
    placeIndicator();
    layoutLandscape();
    laidOut = true;
    kit.emit("anchors", { act: 1 });
  }
  function clearLayout() {
    for (const name of [...origins.style].filter((n) => n.startsWith("--pj-o-"))) origins.style.removeProperty(name);
    for (const name of ["pjOFit", "pjOCap", "pjOCapAt", "pjOLinks", "pjOPlane"]) delete origins.dataset[name];
    for (const name of ["data-pj-o-planelink", "data-pj-o-planemeta", "data-pj-o-modes", "data-pj-o-scroll"]) origins.removeAttribute(name);
    // Reading order in the document flow: the caption follows the dateline.
    if (caption.previousElementSibling !== dateline) dateline.after(caption);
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
  const absenceSpacer = kit.own(make("i", "pj-a-spacer"));
  absenceSpacer.setAttribute("aria-hidden", "true");
  absence.append(absenceSpacer);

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
    } else leader.hidden = true;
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
  // The two canvas fields, read once per rest frame of act 2: each field's
  // bounds in the frame (one pass), mapped to where the field is drawn by
  // two projected marks, so the labels and the claim follow the field
  // however it is laid out (the reference's fields, or one pitch for both).
  function fieldBounds() {
    const t = app.getTimeline?.();
    const frame = app.getFrame?.();
    if (!t || t.act !== 2 || t.local > 0.6 || !Array.isArray(frame) || frame.length !== slotOf.length) return null;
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
    // Frame y to drawn y: the story draws act 2 lower and flatter on phones.
    let mapY = (y) => y;
    const a = app.project?.(obs[f.numeric.top].id), c = app.project?.(obs[f.numeric.bottom].id);
    if (a && c && Number.isFinite(a.y) && Number.isFinite(c.y) && f.numeric.y1 - f.numeric.y0 > 10) {
      const k = (c.y - a.y) / (f.numeric.y1 - f.numeric.y0);
      mapY = (y) => a.y + (y - f.numeric.y0) * k;
    }
    for (const b of Object.values(f)) {
      b.y0 = mapY(b.y0);
      b.y1 = mapY(b.y1);
    }
    return f;
  }
  function placeFieldLabels() {
    if (read()) return false;
    const f = fieldBounds();
    if (!f) return false;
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
    if (phone()) stackAbsencePhone(f);
    else placeClaim(f);
    return true;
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
    // Nowhere clear: the reference's arrangement.
    absence.dataset.pjAFilter = "right";
    absence.removeAttribute("data-pj-claim");
  }
  // Phones: the numerals label their fields from above; under the fields
  // come the kinds line, the claim and the filter. What does not fit above
  // the transport is reached by scrolling the chapter.
  function stackAbsencePhone(f) {
    if (!labels || !footer) return;
    delete absence.dataset.pjAFilter;
    const title = absence.querySelector(".absence-title");
    const titleBottom = title ? box(title, absence).bottom : 0;
    const fieldTop = Math.min(f.numeric.y0, f.missing.y0);
    const fieldBottom = Math.max(f.numeric.y1, f.missing.y1);
    const numerals = Math.max(...$$(".coverage-big", labels).map((b) => b.offsetHeight));
    // Above the fields when there is room under the title; on short phones
    // the numerals total their fields from below instead.
    const above = fieldTop - 14 - numerals >= titleBottom + 12;
    const top = above ? fieldTop - 14 - numerals : fieldBottom + 14;
    setVar(absence, "--pj-a-top", px(top));
    let y = above ? fieldBottom + 16 : top + numerals + 14;
    setVar(absence, "--pj-a-kinds", px(y - top));
    y += kindsLine.offsetHeight + 16;
    setVar(absence, "--pj-a-foot", px(y));
    y += footer.offsetHeight;
    const floor = transportTop() - 8;
    absence.toggleAttribute("data-pj-a-scroll", y > floor);
    setVar(absence, "--pj-a-end", px(y + (innerHeight - floor) + 16));
    setVar(absence, "--pj-a-fade", px(transportTop()));
    setVar(absence, "--pj-a-clear", px(innerHeight - transportTop() + 16));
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
      absence.removeAttribute("data-pj-fields");
      absence.removeAttribute("data-pj-claim");
      absence.removeAttribute("data-pj-a-scroll");
      alignNumerals();
      drawKinds();
      absenceLaidOut = true;
      return;
    }
    absenceLaidOut = true;
    absence.toggleAttribute("data-pj-a-phone", phone());
    alignNumerals();
    drawKinds();
    // Wait for a drawn frame of act 2 before reading the marks.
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
  let lastAct = -1, lastView = view(), lastRead = read();
  on("sync", ({ state, act }) => {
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
      layoutLandscape();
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
    // A chapter that scrolls inside itself (short phones) arrives at its
    // top, with its chart in register.
    for (const panel of [origins, absence]) if (panel === detail.panel && panel.scrollTop) panel.scrollTop = 0;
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
  on("theme", () => { layout(true); layoutAbsence(true); });
  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      indicatorAt = null;
      layout(true);
      layoutAbsence(true);
    });
  }, { passive: true });
  document.fonts?.ready.then(() => { layout(true); layoutAbsence(true); });

  // First paint: the page is complete before anything is shown (§2.7), so
  // lay both chapters out now.
  renderPlane(true);
  decorateGuides();
  decorateDeck();
  decorateLandscape();
  layout(true);
  layoutAbsence();
})();
