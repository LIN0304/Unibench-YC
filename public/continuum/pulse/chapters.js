/* Frontier Pulse · the chapters under the scroll. Each chapter keeps its tool
   in place while the reader scrolls through it, and the scroll plays the
   tool's own data: the field turns, the reports are read column by column,
   the empty cells sort by kind, values run along their rows, gaps open to
   the best result, a number walks back to its page, the work goes from step
   to step. `t` is how far the reader is through the chapter, 0 to 1.
   Words stand still; only marks move. At t = 0 every chapter is as it rests,
   nothing here changes a link, a selection or a filter, and with motion off,
   in the article and in a low window none of it runs (pulse/scenes.js owns
   the clock and the canvas). */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__, scenes = globalThis.__PULSE_SCENES__;
  if (!kit || !scenes?.paint) return;
  const { app, $, $$, on, make } = kit;
  const { cell, dot, hive, hexed, label, clamp, mix, part, soft, out, count, RAMP, EMBER, HOT, LOCK, tint, slot, kind, nth, cells, sources, maps, totals, boxOf, steps, panels, isNumber, shown, ctx, ui } = scenes.paint;
  const N = cells.length;
  const at = new Map(cells.map((o, i) => [o.id, i]));

  /* ---- Boxes: where the tool's own parts stand, read once until they move -- */
  let stamp = 0, held = { key: "" };
  const stale = () => { stamp++; };
  const boxes = (k, read) => { const key = `${k}|${stamp}|${scenes.risen()}|${innerWidth}|${innerHeight}`; if (held.key !== key) held = { key, v: read() }; return held.v; };
  for (const id of ["#matrix", "#comparison-chart", "#lineage-graph", "#workflow-graph"]) { const node = $(id); if (node) new MutationObserver(stale).observe(node, { childList: true, subtree: true }); }
  // A chapter that has just opened is still settling into its place: read again until it has.
  for (const name of ["anchors", "arrive", "motion"]) on(name, () => { stale(); for (const ms of [150, 400, 950]) setTimeout(() => { stale(); scenes.kick(); }, ms); });
  addEventListener("resize", stale); document.addEventListener("scroll", (e) => { if (e.target !== document) stale(); }, { capture: true, passive: true });
  document.fonts?.ready.then(stale);
  const floor = () => { const bar = $(".transport"); return !bar.offsetHeight ? innerHeight : getComputedStyle(bar).position === "fixed" ? bar.offsetTop : bar.getBoundingClientRect().top; }; // nothing is drawn over the tools at the foot; from layout, so tools that are sliding in read at rest
  const ceiling = () => Math.max(0, ...$$(".masthead, .side-index").map((n) => n.getBoundingClientRect()).filter((r) => r.width > r.height).map((r) => r.bottom)); // on a phone the rail lies under the masthead
  // The part of a tool that its own frame and the window show: marks stay inside it.
  const pane = (node) => {
    const c = { l: 0, t: ceiling(), r: innerWidth, b: floor() };
    for (let n = node; n && !n.matches(".panel"); n = n.parentElement) { const s = getComputedStyle(n), x = s.overflowX !== "visible", y = s.overflowY !== "visible"; if (!x && !y) continue; const r = n.getBoundingClientRect(); if (x) { c.l = Math.max(c.l, r.left); c.r = Math.min(c.r, r.right); } if (y) { c.t = Math.max(c.t, r.top); c.b = Math.min(c.b, r.bottom); } }
    return c;
  };
  const inside = (c, draw) => { ctx.save(); ctx.beginPath(); ctx.rect(c.l, c.t, Math.max(0, c.r - c.l), Math.max(0, c.b - c.t)); ctx.clip(); draw(); ctx.restore(); };
  // What the reader is at is lit on the page itself; the light goes when they leave.
  const lit = new Set();
  const light = (nodes) => { for (const n of lit) if (!nodes.includes(n)) { lit.delete(n); n.removeAttribute("data-sc-lit"); } for (const n of nodes) if (n && !lit.has(n)) { lit.add(n); n.setAttribute("data-sc-lit", ""); } };

  /* ---- The field, chapters 01 and 02 (00 is pulse/galaxy.js) ---------------
     The marks themselves move or change their light. Their place in the
     chapter comes from the same scroll as everything else. ---------------- */
  const spot = () => { const p = globalThis.__PULSE_PLACE__?.(scrollY, app.getOffsets()); return p?.field ? { act: p.field.act, t: p.field.act === p.act ? p.read : 0 } : null; };
  let place = null;
  const lanes = globalThis.__PULSE_LANES__;
  globalThis.__PULSE_LANES__ = (layouts, landscape) => {
    place = spot(); const next = [...(lanes?.(layouts, landscape) || layouts)]; if (!document.body.classList.contains("read-mode")) { if (!landscape) next[1] = columns(next[1]); next[2] = fields(next[2]); } return next;
  };
  // 02: the cells with a number and the cells without one, each a honeycomb of cells of one size, so an area is a count.
  const numeric = cells.map((_, i) => i).filter((i) => !kind[i]), empties = cells.map((_, i) => i).filter((i) => kind[i]);
  const comb = { from: null, key: "", out: null, r: 0 };
  function fields(layout) {
    const key = `${innerWidth}x${innerHeight}`; if (comb.from === layout && comb.key === key) return comb.out;
    const sx = innerWidth, sy = innerHeight * (innerWidth < 760 ? 0.6 : 1), span = (ids, k) => { let a = Infinity, b = -Infinity; for (const i of ids) { a = Math.min(a, layout[i][k]); b = Math.max(b, layout[i][k]); } return [a, b]; };
    const boxes = [numeric, empties].map((ids) => ({ ids, x: span(ids, "x"), y: span(ids, "y") })), [n] = boxes, wide = (n.x[1] - n.x[0]) * sx, high = (n.y[1] - n.y[0]) * sy;
    const r = Math.sqrt((wide * high) / (numeric.length * 2.598)), dx = (1.5 * r) / sx, dy = (1.732 * r) / sy, out = layout.slice();
    for (const { ids, x, y } of boxes) { const cols = Math.max(1, Math.floor((x[1] - x[0]) / dx)); ids.forEach((i, n) => { const c = n % cols; out[i] = { ...layout[i], x: x[0] + c * dx, y: y[0] + (Math.floor(n / cols) + (c & 1 ? 0.5 : 0)) * dy }; }); }
    Object.assign(comb, { from: layout, key, out, r: r * 0.92 }); return out;
  }
  // 01: marks are as large as their grid lets them be, in the same ink as the cells of the scenes. Every other column stands half a cell higher: a honeycomb.
  const big = sources.map((_, s) => s).sort((a, b) => totals[b] - totals[a])[0], pair = [];
  cells.forEach((_, i) => { if (slot[i] === big && [0, 1, 8].includes(nth[i])) pair[nth[i]] = i; });
  // On a phone eight cells across are loose dots: there each column takes the room beside it and as many cells across as
  // stand closest, so it is the same tight honeycomb. Its foot, its middle and the tallest one's head stay where they were.
  const tight = { from: null, key: "", out: null, r: 0 };
  function columns(layout) {
    if (innerWidth >= 760 || pair[8] === undefined) { tight.r = 0; return layout; }
    // (The story draws a phone's columns lower and flatter by `flat`.)
    const flat = Math.min(0.6, Math.max(0.05, (innerHeight * 0.702 - (globalThis.__PULSE_ORIGINS_TOP__ || 396)) / (innerHeight * 0.368))), sx = innerWidth, sy = innerHeight * flat, key = `${innerWidth}x${innerHeight}x${flat}`;
    if (tight.from === layout && tight.key === key) return tight.out;
    const [a, b, c] = [layout[pair[0]], layout[pair[1]], layout[pair[8]]], dx = b.x - a.x, dy = a.y - c.y, middle = (i) => layout[i].x - ((nth[i] % 8) - 3.5) * dx, most = totals[big], high = (Math.ceil(most / 8) - 1) * dy * sy;
    const spots = sources.map((_, n) => cells.findIndex((_, i) => slot[i] === n)).filter((i) => i >= 0).map(middle).sort((p, q) => p - q), room = Math.min(...spots.slice(1).map((x, n) => x - spots[n])) * sx * 0.82;
    let best = { r: 0 };
    for (let across = 4; across <= 8; across++) { const rise = high / (Math.ceil(most / across) - 0.5), step = Math.min(room / across, rise / 1.155), size = Math.min(step / 1.5, rise / 1.732); if (size > best.r) best = { across, rise, step, r: size }; }
    const { across, rise, step } = best, out = layout.map((p, i) => { const n = nth[i] % across, off = n - (across - 1) / 2; return { ...p, x: middle(i) + (off * step) / sx, y: p.y + Math.floor(nth[i] / 8) * dy - ((Math.floor(nth[i] / across) + (n & 1 ? 0.5 : 0)) * rise) / sy, z: off * 0.017 }; });
    Object.assign(tight, { from: layout, key, out, r: best.r * 0.94 }); return out;
  }
  const marksDrawn = globalThis.__PULSE_MARKS_DRAWN__;
  globalThis.__PULSE_MARKS_DRAWN__ = (points, s) => {
    if (s.act === 2) for (const p of points) p.r = Math.max(p.r, comb.r);
    if (s.act === 1 && s.originView !== "landscape" && tight.r) for (const p of points) p.r = Math.max(p.r, tight.r);
    else if (s.act === 1 && s.originView !== "landscape" && pair[8] !== undefined) {
      const [a, b, c] = [points[pair[0]], points[pair[1]], points[pair[8]]], dy = c.y - a.y, r = Math.min(Math.abs(b.x - a.x) / 1.5, Math.abs(dy) / 1.732) * 0.92;
      if (r > 0) for (const p of points) { p.r = Math.max(p.r, Math.min(8, r)); p.y += (nth[p.index] & 1 ? -0.25 : 0.25) * dy; }
    }
    marksDrawn?.(points, s);
  };
  const INK = RAMP.map((v) => v.replace("rgb(", "").replace(")", "").split(" ").join(",")), was = globalThis.__PULSE_INK__?.() ?? {}, inkFor = was.markFor, emptyFor = was.missingFor;
  const FAINT = 1, FULL = (i) => Math.max(5, tint[i]);
  // 01: a column lights when it is read. 02: first the numbers, then each kind of empty cell.
  const step1 = (t) => part(t, 0.08, 0.94), kindAt = (t) => (t < 0.42 ? 0 : t < 0.6 ? 1 : t < 0.76 ? 2 : t < 0.9 ? 3 : -1);
  const order = cells.map(() => 0); numeric.forEach((i, n) => { order[i] = n / numeric.length; });
  kit.ink({
    markFor: (id) => {
      const act = place ? place.act : app.getState().act; if (act < 1 || act > 2) return inkFor?.(id);
      const i = at.get(id), t = place?.t ?? 0, dim = part(t, 0, 0.07); if (!t) return INK[FULL(i)];
      if (act === 1) { const k = step1(t) * sources.length - slot[i]; return INK[k >= 0 ? (k < 1 && t < 0.95 ? 15 : FULL(i)) : Math.round(mix(FULL(i), FAINT, dim))]; }
      const back = part(t, 0.9, 1), run = part(t, 0.06, 0.38);
      return INK[t < 0.42 ? (order[i] <= run ? (run < 1 && order[i] > run - 0.03 ? 15 : FULL(i)) : Math.round(mix(FULL(i), FAINT, dim))) : Math.round(mix(mix(FULL(i), 2, part(t, 0.42, 0.48)), FULL(i), back))];
    },
    missingFor: (id) => {
      if (place?.act !== 2 || !place.t) return emptyFor?.(id);
      const now = kindAt(place.t), k = kind[at.get(id)]; return now > 0 && k === now ? "255,246,232" : now >= 0 ? "92,74,60" : emptyFor?.(id);
    },
  });

  /* ---- 01: the reading head says what it is reading ---------------------- */
  function origins(t) {
    if (app.getState().originView === "landscape" || t < 0.02) return;
    const m = boxes(1, () => { // the open air above the shorter columns, where nothing is written
      const marks = scenes.marks(1); if (!marks) return null;
      const w = innerWidth, tops = sources.map(() => Infinity), xs = sources.map(() => [Infinity, -Infinity]); let foot = 0;
      marks.forEach((p, i) => { const s = slot[i]; tops[s] = Math.min(tops[s], p.y - p.r); xs[s] = [Math.min(xs[s][0], p.x - p.r), Math.max(xs[s][1], p.x + p.r)]; foot = Math.max(foot, p.y + p.r); });
      const roof = Math.max(...$$("h2, .section-heading p, .origin-modes, .pj-origins-caption", panels[1]).map((n) => boxOf(n)).filter(Boolean).map((b) => b.y + b.h / 2)) + 18;
      let best = null; const wide = Math.min(430, w * 0.42);
      for (let x = xs[0][0]; x + wide <= w - 24; x += 12) { const low = Math.min(foot, ...tops.filter((_, s) => xs[s][1] > x - 12 && xs[s][0] < x + wide)) - 16; if (!best || low - roof >= best.room) best = { x, room: low - roof, low }; }
      return { tops, xs, foot, roof, best };
    });
    if (!m) return;
    const head = step1(t) * sources.length, s = Math.min(sources.length - 1, Math.floor(head)), seen = part(t, 0.03, 0.08) * (1 - part(t, 0.94, 1)), read = totals.slice(0, s + 1).reduce((a, b) => a + b, 0);
    const [x0, x1] = m.xs[s];
    if (Number.isFinite(x0)) {
      const g = ctx.createLinearGradient(0, m.tops[s] - 90, 0, m.tops[s]); g.addColorStop(0, "rgb(255 138 34 / 0)"); g.addColorStop(1, "rgb(255 138 34 / .3)"); ctx.globalAlpha = seen; ctx.fillStyle = g; const top = Math.max(m.roof, m.tops[s] - 90);
      ctx.fillRect(x0 - 2, top, x1 - x0 + 4, Math.max(0, m.tops[s] - 3 - top)); ctx.fillStyle = HOT; ctx.fillRect(x0 - 2, m.tops[s] - 4, x1 - x0 + 4, 2);
    }
    if (!m.best || m.best.room < 96) return;
    const size = Math.min(76, m.best.room * 0.42), y = m.roof + size * 0.62, x = m.best.x, name = sources[s].name;
    label(count.format(read), x, y, { size, weight: 700, alpha: seen }); label(`of ${count.format(N)} cells read`, x, y + size * 0.5 + 16, { size: 14, color: "#a8a09a", alpha: seen });
    label(`[${String(s + 1).padStart(2, "0")}] ${name.length > 34 ? `${name.slice(0, 33)}…` : name}`, x, y + size * 0.5 + 38, { size: 14, weight: 700, color: "#a8a09a", alpha: seen });
  }

  /* ---- 02: each kind is named by the page's own line while it is lit ------ */
  function absence(t) {
    const now = t > 0.02 ? kindAt(t) : -1, names = $$(".pj-split-kinds .pj-kind", panels[2]), figures = $$(".coverage-big", panels[2]);
    light(now < 0 ? [] : now ? [figures[1], names[now - 1]] : [figures[0]]);
  }

  /* ---- 03: every value runs along its own row ----------------------------- */
  function context(t) {
    const m = boxes(3, () => {
      const rows = $$("#matrix tbody tr", panels[3]).map((tr) => ({ box: boxOf(tr), runs: $$(".pj-cx-track", tr).map((n) => { const b = boxOf(n), o = maps.observations.get(n.closest("[data-ob]")?.dataset.ob); return b && o && { b, range: n.dataset.kind === "range", o }; }).filter(Boolean) })).filter((r) => r.box);
      return { rows, clip: pane($("#matrix")) };
    });
    if (!m?.rows.length) return;
    const head = part(t, 0.06, 0.9) * m.rows.length, seen = part(t, 0.02, 0.08);
    inside(m.clip, () => m.rows.forEach((row, n) => {
      const k = clamp(head - n), here = head >= n && head < n + 1 && t < 0.92; if (k <= 0 && !here) return; const { box } = row;
      if (here) { ctx.globalAlpha = seen * 0.12; ctx.fillStyle = EMBER; ctx.fillRect(box.x - box.w / 2, box.y - box.h / 2 + 1, box.w, box.h - 2); ctx.globalAlpha = seen; ctx.fillStyle = LOCK; ctx.fillRect(Math.max(m.clip.l, box.x - box.w / 2), box.y - box.h / 2 + 1, 4, box.h - 2); }
      for (const { b, range, o } of row.runs) {
        const left = b.x - b.w / 2, y = b.y + b.h / 2 - 5, long = b.w * out(k); if (range) { dot(left + long, y, 4.5, HOT, seen); continue; }
        const cols = Math.max(1, Math.round(long / 6)); for (let c = 0; c < cols; c++) dot(left + c * 6 + 3, y, c >= cols - 1 ? 3 : 2, c >= cols - 1 ? HOT : RAMP[Math.round(mix(4, Math.max(6, tint[at.get(o.id)]), c / cols))], seen);
      }
    }));
  }

  /* ---- 04: how far each result is from the best one, in its own unit ------ */
  const places = (o) => (String(shown(o)).split(".")[1] ?? "").replace(/\D.*$/, "").length;
  function compare(t) {
    const { m, clip } = boxes(4, () => ({ clip: pane($("#comparison-chart")), m: $$("#comparison-chart .bar-row[data-ob]", panels[4]).map((row) => { const o = maps.observations.get(row.dataset.ob), bar = boxOf($(".bar-fill", row)), rail = boxOf($(".bar-rail", row)); return o && isNumber(o) && bar && rail && { o, bar, rail }; }).filter(Boolean) }));
    if (m.length < 2) return;
    const test = maps.benchmarks.get(m[0].o.benchmarkId), low = test.direction === "lower", best = m.reduce((a, b) => ((low ? b.o.value < a.o.value : b.o.value > a.o.value) ? b : a)), round = best.bar.w <= 14, end = (r) => (round ? r.bar.x : r.o.value < 0 ? r.bar.x - r.bar.w / 2 : r.bar.x + r.bar.w / 2), bx = end(best), top = m[0].bar.y - 16, foot = m.at(-1).bar.y + 16, head = part(t, 0.05, 0.85) * m.length, seen = part(t, 0.03, 0.1);
    inside(clip, () => {
    const reach = mix(top, foot, part(t, 0.05, 0.85)); for (let y = top; y < reach; y += 7) dot(bx, y, 1.3, HOT, seen * 0.9);
    m.forEach((r, n) => {
      const k = out(clamp(head - n)), x = end(r), gap = bx - x, d = r.o.value - best.o.value; if (k <= 0 || r === best || !d) return;
      const far = Math.abs(gap) - 14, dir = Math.sign(gap); // from the edge of its dot to the line of the best one
      for (let d = 4; d < far * k; d += 6) dot(x + dir * (10 + d), r.bar.y, 1.5, low ? "#050403" : "#c46a25", seen);
      const text = `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(Math.max(places(r.o), places(best.o)))}${test.unit === "%" ? " pts" : ""}`, size = innerWidth < 760 ? 13 : 15 * ui(), wide = text.length * size * 0.6;
      label(text, clamp(bx + 8, r.rail.x - r.rail.w / 2, r.rail.x + r.rail.w / 2 - wide), r.bar.y, { size, weight: 700, color: HOT, alpha: seen * part(k, 0.4, 0.9) });
    });
    });
  }

  /* ---- 05: the number walks back along the recorded links ------------------
     Where the cards stack, on a phone, the walk goes the way the page does:
     from the report on top down to the number. ------------------------------ */
  const TRACE = ["source", "model", "evaluation", "observation"];
  function lineage(t) {
    const m = boxes(5, () => {
      const cards = TRACE.map((n) => $(`[data-trace="${n}"]`, panels[5])), links = $$("#lineage-graph > svg:first-of-type path", panels[5]).map((path) => { const to = path.getScreenCTM(), long = path.getTotalLength(), n = Math.max(2, Math.ceil(long / 7)); return to && long > 0 && Array.from({ length: n + 1 }, (_, i) => { const q = path.getPointAtLength((long * i) / n).matrixTransform(to); return [q.x, q.y]; }); }).filter(Boolean);
      const spots = cards.map((n) => { const c = $(":scope > .pj-lw-count", n), b = boxOf(c ?? n, true); return b && { ...b, six: Boolean(c) }; }), down = spots.every(Boolean) && spots[1].y - spots[0].y > spots[0].h * 0.8 && Math.abs(spots[1].x - spots[0].x) < spots[0].w / 2;
      return { cards, spots, links, down, clip: pane(panels[5]) };
    });
    if (!m || t < 0.02) return light([]);
    const head = part(t, 0.04, 0.86) * 3, here = Math.min(3, Math.floor(head + 0.02));
    light(m.cards.filter((_, i) => (m.down ? i <= here : i >= 3 - here)));
    inside(m.clip, () => {
    for (let hop = 0; hop < 3; hop++) { // each link is walked from the card on its right to the card on its left
      const link = m.links[m.down ? hop : 2 - hop], k = clamp(head - hop); if (!link || k <= 0) continue; const n = link.length, reach = Math.ceil(n * clamp(k * 1.6));
      for (let i = 0; i < reach; i++) { const [x, y] = link[m.down ? i : n - 1 - i]; dot(x, y, 2.5, i > reach - 3 && k < 0.63 ? HOT : EMBER); }
    }
    // It goes once around each cell and around the number's plate.
    const b = m.spots[m.down ? here : 3 - here], turn = clamp((head - here) * 1.5 - 0.1); if (!b || turn <= 0 || turn >= 1) return;
    const w = b.w / 2 + 4, h = b.h / 2 + 4, rim = b.six ? [[w, 0], [w / 2, -h], [-w / 2, -h], [-w, 0], [-w / 2, h], [w / 2, h]] : [[w, -h], [-w, -h], [-w, h], [w, h]];
    const sides = rim.map(([x, y], i) => { const [u, v] = rim[(i + 1) % rim.length]; return { x, y, u, v, long: Math.hypot(u - x, v - y) }; }), edge = sides.reduce((sum, s) => sum + s.long, 0), n = Math.ceil((edge * 0.2) / 8);
    for (let i = 0; i < n; i++) { let d = edge * turn - i * 8; if (d < 0) break; const s = sides.find((s) => d < s.long || (d -= s.long, false)) ?? sides.at(-1), k = d / s.long; dot(b.x + mix(s.x, s.u, k), b.y + mix(s.y, s.v, k), 3 - (i * 2) / n, HOT, 1 - i / n); }
    });
  }

  /* ---- 06: the work goes from step to step, and the page says what each one is for.
     It follows the scroll until the reader picks a step or runs the simulation. ---- */
  let taken = false, stage = 0;
  const flow = $("#workflow-graph");
  panels[6].addEventListener("click", (e) => { if (e.isTrusted && e.target.closest(".workflow-node, .workflow-controls")) taken = true; }, true);
  on("arrive", () => { taken = false; });
  const idle = () => /idle/i.test($("#run-status")?.textContent ?? "");
  function show(step) { if (taken || !idle() || step === stage) return; const node = $(`.workflow-node[data-step="${step}"]`, flow); if (!node || flow.contains(document.activeElement)) return; stage = step; node.click(); scenes.kick(); } // its words may be longer: the page looks again
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), length = (points) => points.slice(1).reduce((a, p, n) => a + dist(points[n], p), 0);
  const along = (points, d) => { for (let n = 0; n < points.length - 1; n++) { const long = dist(points[n], points[n + 1]); if (d <= long || n === points.length - 2) { const q = clamp(d / Math.max(1, long)); return [mix(points[n][0], points[n + 1][0], q), mix(points[n][1], points[n + 1][1], q)]; } d -= long; } };
  function workflow(t) {
    if (!idle() || taken) return;
    const head = part(t, 0.05, 0.92) * 5, i = Math.min(4, Math.floor(head)), k = soft(clamp((head - i - 0.25) / 0.65)); show(Math.round(i + k));
    const m = boxes(6, () => {
      const s = steps(true), lane = boxOf($(".workflow-node[data-step='4']", flow), true); if (!lane || s.some((b) => !b)) return null; const tall = Math.abs(s[1].x - s[0].x) < 4, up = lane.x + lane.w / 2, spots = s.map((b) => [b.x, b.y]);
      // On a wide page Verify has its own lane: the work goes down into it, and back up to Commit.
      return { tall, clip: pane(flow), size: s[0].w, spots, legs: tall ? spots.slice(1).map((b, n) => [spots[n], [spots[n][0], b[1]], b]) : [...[1, 2, 3].map((n) => [spots[n - 1], spots[n]]), [spots[3], [s[4].x, s[3].y], spots[4]], [spots[4], [up, s[4].y], [up, s[5].y], spots[5]]] };
    });
    if (!m) return;
    // The way behind the work is lit, and so is every step it has been through; the work itself grows inside the step it is at.
    const seen = part(t, 0.02, 0.06), r = m.size / 2, small = r < 12, [x, y] = along(m.legs[i], length(m.legs[i]) * k), built = Math.min(19, 1 + (i + k) * 3.6), done = i + k > 4.5;
    inside(m.clip, () => {
      const near = ([px, py], q) => Math.abs(px - q[0]) < r * 0.9 && Math.abs(py - q[1]) < r * 0.9;
      for (let n = 0; n <= i; n++) { const long = length(m.legs[n]) * (n < i ? 1 : k); for (let d = 0; d < long; d += 8) { const at = along(m.legs[n], d); if (!near(at, m.spots[n]) && !near(at, m.spots[n + 1]) && !near(at, [x, y])) dot(at[0], at[1], 2, EMBER, seen); } }
      m.spots.forEach(([px, py], n) => { const lit = n <= i ? 1 : n === i + 1 ? k : 0; if (lit) { hexed(px, py, m.size, m.size * 0.866); ctx.globalAlpha = seen * lit * 0.2; ctx.fillStyle = EMBER; ctx.fill(); ctx.globalAlpha = seen * lit; ctx.strokeStyle = EMBER; ctx.lineWidth = 2; ctx.stroke(); } });
      const s = small ? 6 : r * 0.29; hive(x, y, s, (cx, cy, w, q) => cell(cx, cy, w, q < built ? (done ? HOT : RAMP[8 + (q % 4)]) : null, seen * (q < built ? clamp(built - q) : 0.35), 1));
    });
  }

  /* ---- 07: the plan, one cell a call ---------------------------------------
     A block is one work item: its calls side by side, its retries under them.
     The scroll runs the planned calls one after another, with the reader's own
     time and price per call: the page's, or where the plan lies under the fold,
     the scroll that brings it up. At rest every cell is there.  ------------ */
  const calls = kit.own(make("canvas", "pj-sc-calls")), pen = calls.getContext("2d"); calls.setAttribute("aria-hidden", "true");
  let read7 = 0;
  function played() {
    if (!scenes.state().live || document.body.classList.contains("read-mode") || app.getState().act !== 7) return -1;
    const up = panels[7].scrollTop, low = Math.max(0, calls.getBoundingClientRect().bottom + up - floor()), seen = clamp((up - low) / (innerHeight * 0.45));
    return !up && !read7 ? -1 : low ? seen : Math.max(read7, seen);
  }
  function plan() {
    const { r, money } = globalThis.__PULSE_PLAN__ ?? {}; calls.hidden = !r || r.blocked || !r.maxCalls; if (calls.hidden || !calls.isConnected) return; const t = played();
    const W = calls.clientWidth, H = calls.clientHeight - 18, { items, retries, seconds, usd } = r.policy, per = r.perItem, tall = retries + 1; if (!W || H < 8) return;
    let s = 24; for (; s > 1.5; s -= 0.5) { const line = Math.floor((W + s * 0.6) / ((per + 0.6) * s)); if (line && Math.ceil(items / line) * (tall + 0.6) * s - 0.6 * s <= H) break; }
    const line = Math.max(1, Math.floor((W + s * 0.6) / ((per + 0.6) * s))), d = Math.min(2, devicePixelRatio || 1), side = Math.max(1, s - (s > 5 ? 2 : 1)); calls.width = Math.round(W * d); calls.height = Math.round((H + 18) * d); pen.setTransform(d, 0, 0, d, 0, 0);
    const foot = Math.ceil(items / line) * (tall + 0.6) * s - 0.6 * s + 16;
    const now = t < 0 ? r.baseCalls : Math.ceil(part(t, 0.04, 0.92) * r.baseCalls); pen.lineWidth = 1;
    for (let i = 0; i < items; i++) for (let c = 0; c < per; c++) for (let q = 0; q < tall; q++) {
      const x = (i % line) * (per + 0.6) * s + c * s, y = Math.floor(i / line) * (tall + 0.6) * s + q * s, n = i * per + c, check = c >= r.fanout;
      hexed(x + side / 2, y + side / 2, side - (q ? 1 : 0), (side - (q ? 1 : 0)) * 0.866, 1, pen);
      if (q) { pen.strokeStyle = "#7a3c16"; pen.stroke(); } else { pen.fillStyle = n >= now ? RAMP[2] : check ? HOT : EMBER; pen.fill(); }
    }
    pen.textBaseline = "alphabetic"; pen.font = '500 12px "Inter Variable", Inter, system-ui, sans-serif'; pen.fillStyle = "#a8a09a";
    pen.fillText(t < 0 || !now ? (W > 560 ? `One cell = one call. Orange: a model. White: a check.${retries ? " Outline: only on a retry." : ""}` : `One cell = one call.${retries ? " Outline: a retry." : ""}`) : `Call ${count.format(now)} of ${count.format(r.baseCalls)} · ${count.format(Math.round(now * seconds * 10) / 10)} s · ${money(now * usd)}`, 0, foot);
  }
  const place7 = ({ note } = {}) => { if (note?.isConnected && note.nextElementSibling !== calls) note.after(calls); plan(); };
  on("plan", place7); if (globalThis.__PULSE_PLAN__) place7(globalThis.__PULSE_PLAN__); new ResizeObserver(() => plan()).observe(calls); document.fonts?.ready.then(plan); on("motion", () => plan());
  panels[7].addEventListener("scroll", () => requestAnimationFrame(() => plan()), { passive: true });

  scenes.chapters([null, { draw: origins }, { draw: absence, quiet: () => light([]) }, { draw: context }, { draw: compare }, { draw: lineage, quiet: () => light([]) }, { draw: workflow, quiet: () => show(0) }, { draw: (t) => { read7 = t; plan(); }, quiet: () => { read7 = 0; plan(); } }]);
})();
