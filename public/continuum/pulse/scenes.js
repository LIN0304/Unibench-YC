/* Frontier Pulse · scroll scenes. Between two chapters the page pins one
   picture and the scroll plays it: the 2,022 cells of the snapshot, the
   selected cell and its cohort, redrawn as one idea with a few words beside
   it, then the next chapter's tool. Everything is a function of the scroll
   position, so it plays backwards too, and rests when the reader rests.
   With motion off, in the article view, or in a window under 480px tall,
   there are no scenes and the page keeps its old length. Seams: __PULSE_PLACE__ (scroll to chapter),
   __PULSE_SPOT__ (chapter to scroll), used by the story and integration.js. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit || !kit.app.measure) return;
  const { app, $, $$, on, make, motionOff, fmtDate } = kit, scales = kit.cohort();
  const { data, maps, sourceOrder } = app.index;
  const { observations: cells, sources } = data;
  const N = cells.length, acts = $$(".act"), body = document.body, root = document.documentElement;

  /* ---- Numbers ---------------------------------------------------------- */
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, k) => a + (b - a) * k;
  const part = (p, from, to) => clamp((p - from) / (to - from));
  const soft = (k) => k * k * k * (k * (6 * k - 15) + 10); // leaves and lands at rest
  const out = (k) => 1 - (1 - k) ** 3;
  const inn = (k) => k ** 3;
  const hash = (i, s) => { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
  const count = new Intl.NumberFormat("en");
  const TAU = Math.PI * 2;

  /* ---- The snapshot, once ------------------------------------------------ */
  const isNumber = (o) => o.value !== null && Number.isFinite(o.value);
  const kindOf = (o) => isNumber(o) ? 0 : o.displayValue === "Not numerically labeled" ? 2 : String(o.displayValue).startsWith("N/A") ? 3 : 1;
  const kind = cells.map(kindOf), slot = cells.map((o) => sourceOrder.get(o.sourceId));
  const totals = sources.map(() => 0), numbers = sources.map(() => 0), kinds = [0, 0, 0, 0];
  const nth = cells.map((_, i) => { kinds[kind[i]]++; if (!kind[i]) numbers[slot[i]]++; return totals[slot[i]]++; });
  // The wall reads report by report. `lost` numbers the cells without a number within their kind.
  const order = cells.map((_, i) => i).sort((a, b) => slot[a] - slot[b] || nth[a] - nth[b]), place = [], lost = [];
  const seen = [0, 0, 0, 0];
  order.forEach((i, n) => { place[i] = n; lost[i] = seen[kind[i]]++; });
  // Brightness: where a value stands within its own evaluation, best brightest.
  const ranges = new Map();
  for (const o of cells) if (isNumber(o)) { const r = ranges.get(o.benchmarkId) ?? [Infinity, -Infinity]; ranges.set(o.benchmarkId, [Math.min(r[0], o.value), Math.max(r[1], o.value)]); }
  const RAMP = Array.from({ length: 16 }, (_, i) => {
    const k = i / 15, a = [92, 44, 18], b = [255, 122, 26], c = [255, 214, 160], [x, y, t] = k < 0.7 ? [a, b, k / 0.7] : [b, c, (k - 0.7) / 0.3];
    return `rgb(${x.map((v, n) => Math.round(mix(v, y[n], t))).join(" ")})`;
  });
  const tint = cells.map((o) => { if (!isNumber(o)) return -1; const [lo, hi] = ranges.get(o.benchmarkId), k = hi > lo ? (o.value - lo) / (hi - lo) : 0.6; return Math.round(15 * (maps.benchmarks.get(o.benchmarkId).direction === "lower" ? 1 - k : k)); });
  const EMBER = "#ff7a1a", HOT = "#fff6e8", LOCK = "#ffd08a", MISSING = "#a8998a", DIM = "#4a2811";
  // The one evaluation the last scene cuts: the most results from one report, then the most different ones.
  const cohorts = new Map();
  for (const o of cells) if (isNumber(o)) { const k = `${o.sourceId}|${o.benchmarkId}`; cohorts.set(k, [...(cohorts.get(k) ?? []), o]); }
  const rowsOf = (o) => [...(cohorts.get(`${o.sourceId}|${o.benchmarkId}`) ?? [])].sort((a, b) => (maps.benchmarks.get(o.benchmarkId).direction === "lower" ? a.value - b.value : b.value - a.value));
  const cut = [...cohorts.values()].filter(([o]) => { const b = maps.benchmarks.get(o.benchmarkId); return b.unit === "%" && b.direction === "higher"; })
    .sort((a, b) => b.length - a.length || new Set(b.map((o) => o.value)).size - new Set(a.map((o) => o.value)).size || maps.benchmarks.get(a[0].benchmarkId).name.localeCompare(maps.benchmarks.get(b[0].benchmarkId).name))[0];
  const cutRows = rowsOf(cut[0]);
  const name = (o) => maps.models.get(o.modelId)?.name ?? o.modelId, test = (o) => maps.benchmarks.get(o.benchmarkId), report = (o) => maps.sources.get(o.sourceId);
  const NONE = ["", "Not reported", "Plotted without a number", "Not applicable"];
  const named = (s) => (/report$/i.test(s.name) ? s.name : `${s.name} report`);
  const whole = (o) => (isNumber(o) ? String(o.displayValue ?? o.value) : NONE[kindOf(o)]); // with what the report printed beside it: "no tools", "± 0.71"
  const shown = (o) => (isNumber(o) ? String(o.displayValue ?? o.value).replace(/[^\d.,\-−–%].*$/, "") || String(o.value) : "—");
  const dated = (s) => (s.publishedAt ? fmtDate(s.publishedAt) : "no publication date recorded");
  const unitOf = (o) => { const u = test(o).unit; return u === "%" ? "Percent" : u ? u[0].toUpperCase() + u.slice(1) : "No unit recorded"; };
  // The cell the story is about: the selected one, with a number or without. A report with no cells has none; then another cell stands in, and a line says so.
  const selected = () => maps.observations.get(app.getState().cell), chosen = () => selected() ?? cells.find(isNumber);
  const standIn = () => (selected() ? [] : [line("note", 0.04, 0.96, "The selected report has no cells. This one is from another report.", "foot")]);
  // The results beside it, best first: up to eight, or the best seven and the selected one. `gap`: some are left out before the last row.
  const beside = (o) => {
    const all = rowsOf(o), at = all.indexOf(o), n = all.length, last = at < 0 || at > 7;
    if (n <= (at < 0 ? 7 : 8)) return { rows: at < 0 ? [...all, o] : all, gap: false, more: at < 0 && n ? " The selected cell has no number." : "" };
    return { rows: last ? [...all.slice(0, 7), o] : all.slice(0, 8), gap: last, more: last ? ` The best 7 of its ${n} results, then the selected ${at < 0 ? "cell, which has no number" : "one"}.` : ` The best 8 of its ${n} results.` };
  };
  const alike = (o) => { const n = rowsOf(o).length; return !n ? "This report gives no number for this test, so there is nothing to put beside it." : n > 8 ? `${n} results in this report answer the same question. Only results like that stand side by side.` : n > 1 || !isNumber(o) ? "Only these results answer the same question, so only these stand side by side." : "No other result in this report answers the same question, so this one stands alone."; };
  // The page's own scale for a test: percent from 0 to 100, others from zero, and Elo on the report's range, where a bar from zero would lie.
  const scaleOf = (o) => { const b = test(o), all = rowsOf(o).map((r) => r.value), s = scales.scaleFor(b.unit, b.direction, all); if (s.kind !== "none") return { ...s, bar: s.kind !== "range" }; return b.unit === "%" && all[0] >= 0 && all[0] <= 100 ? { min: 0, max: 100, bar: true } : { min: 0, max: 1, bar: false, bare: true }; };

  /* ---- Words -------------------------------------------------------------
     A line is on from one point of its scene to another. "title" rises word
     by word out of its own edge; "read" lights word by word as you scroll;
     "note" simply appears; "big" is a figure the scene counts. ------------- */
  const line = (type, from, to, text, spot = "") => ({ type, from, to, text, spot });
  const next = ["Origins", "Absence", "Context", "Compare", "Lineage", "Workflow", "Scenario"];
  const STEPS = [["Intent", "Say what a good result is, and what is off limits, before choosing a model."], ["Plan", "Break the job into small parts, each with its own test."], ["Route", "Choose a model for each part, from evidence. Unknown stays unknown."], ["Execute", "Do the work. In this simulation nothing is called."], ["Verify", "Check it against a contract the worker cannot change."], ["Commit", "Only work that passed the gate goes out."]];

  const SCENES = [
    { // 00 to 01: fly through every cell; they fall into the reports they came from.
      label: "Every result, and the report it came from",
      lines: () => [
        line("big", 0.05, 0.43, count.format(N), "mid"), line("read", 0.1, 0.43, "One square is one cell, copied from a published report.", "mid under"),
        line("title", 0.46, 0.68, `${sources.length} reports.`, "top"), line("read", 0.5, 0.68, "Every square falls back to the report it came from.", "top under"),
        line("title", 0.695, 0.97, "", "top live"), line("note", 0.695, 0.97, "", "top under live"),
      ],
      draw(p, w, h, say, area) {
        const cam = p * 2.3, col = columns(w, h, area), focus = largest[Math.min(2, Math.floor(part(p, 0.7, 0.955) * 3))], lit = part(p, 0.68, 0.71) * (1 - part(p, 0.955, 0.98));
        const cx = w / 2, cy = h * 0.5, far = Math.min(w, h * 1.4) * 0.3;
        for (let i = 0; i < N; i++) {
          const z = (((hash(i, 1) - cam) % 1) + 1) % 1, d = 0.05 + z * 1.1, a = hash(i, 2) * TAU, r = 0.35 + hash(i, 3) * 1.5;
          const sx = cx + Math.cos(a) * r * far / d, sy = cy + Math.sin(a) * r * far * 0.8 / d, ss = clamp(2.6 / d, 1.5, 26);
          const k = soft(part(p, 0.42 + slot[i] * 0.006 + hash(i, 4) * 0.05, 0.6 + slot[i] * 0.006 + hash(i, 4) * 0.05));
          const [x1, y1] = col.at(i), x = mix(sx, x1, k), y = mix(sy, y1, k), s = mix(ss, col.size * 0.82, k);
          if (x < -30 || x > w + 30 || y < -30 || y > h + 30) continue;
          const on = slot[i] === focus, alpha = mix(Math.min(1, (1 - z) * 1.8) * Math.min(1, z * 9), 1, k) * mix(1, on ? 1 : 0.28, lit);
          square(x, y, s, kind[i] ? null : lit && on ? RAMP[15] : RAMP[Math.max(tint[i], k < 1 ? 6 : 3)], alpha);
        }
        const names = part(p, 0.6, 0.68);
        if (names) for (let s = 0; s < sources.length; s++) { const [x, y] = col.top(s); if (w >= 760 || (s === focus && lit)) label(count.format(totals[s]), x, y - 12, { size: 13 * ui, align: "center", color: s === focus && lit ? LOCK : "#b8a690", alpha: names * mix(1, s === focus ? 1 : 0.35, lit) }); }
        const s = sources[focus]; say(4, s.name); say(5, `${count.format(totals[focus])} cells, ${count.format(numbers[focus])} with a number. ${s.publishedAt ? `Published ${dated(s)}.` : "No publication date recorded."}`);
      },
    },
    { // 01 to 02: the wall is read; the cells without a number drop out of it.
      label: "What is missing",
      lines: () => [
        line("title", 0.07, 0.5, "Read the whole wall.", "mid"), line("note", 0.2, 0.5, "", "mid under live"),
        line("title", 0.52, 0.78, `${kinds[1] + kinds[2] + kinds[3]} have no number.`, "top"), line("read", 0.56, 0.78, "They are not zeros. The report left them empty, drew them without a value, or marked them not applicable.", "top under"),
        line("title", 0.795, 0.985, "Unknown is not zero.", "top"), line("read", 0.815, 0.985, "So they stay empty here, and never count as a failure.", "top under"),
      ],
      draw(p, w, h, say, area) {
        const col = columns(w, h, area), wall = wallOf(w, h), scan = part(p, 0.22, 0.48), edge = mix(-0.02, 1.02, scan) * w, leave = soft(part(p, 0.5, 0.66)), pile = piles(w, h, area);
        let numeric = 0, empty = 0;
        for (let i = 0; i < N; i++) {
          const [x0, y0] = col.at(i), [x1, y1] = wall.at(i), h1 = hash(i, 5), k = soft(part(p, 0.02 + (place[i] / N) * 0.08 + h1 * 0.02, 0.12 + (place[i] / N) * 0.08 + h1 * 0.02)), arc = Math.sin(Math.PI * k);
          let x = mix(x0, x1, k) + arc * (h1 - 0.5) * 160, y = mix(y0, y1, k) - arc * h * 0.12 * h1, s = mix(col.size * 0.82, wall.size * 0.84, k);
          const read = x1 < edge, near = scan > 0 && scan < 1 ? Math.max(0, 1 - Math.abs(edge - x1) / (w * 0.035)) : 0;
          if (read) kind[i] ? empty++ : numeric++;
          if (!kind[i]) { square(x, y + leave * h * 0.06 * h1, s * (1 + near * 0.12) * (1 - leave * 0.35), near > 0.5 ? HOT : RAMP[Math.min(15, Math.max(2, tint[i]) + Math.round(near * 8))], mix(read ? 0.5 : 1, 0.09, leave)); continue; }
          const f = part(p, 0.5 + h1 * 0.1, 0.64 + h1 * 0.1), [x2, y2] = pile.at(i), go = soft(f);
          x = mix(x, x2, go); y = mix(y, y2, f * f * (3 - 2 * f)) - Math.sin(Math.PI * f) * h * 0.05; s = mix(s, pile.size * 0.8, go);
          square(x, y, s * (1 + near * 0.5), read ? null : RAMP[3], 1, read ? kind[i] : 1);
        }
        if (scan > 0 && scan < 1) { const g = ctx.createLinearGradient(edge - w * 0.09, 0, edge, 0); g.addColorStop(0, "rgb(255 138 34 / 0)"); g.addColorStop(1, "rgb(255 138 34 / .22)"); ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(edge - w * 0.09, 0, w * 0.09, h); ctx.fillStyle = HOT; ctx.fillRect(edge, 0, 2, h); }
        veil(w / 2, h * 0.47, w * 0.5, h * 0.32, part(p, 0.05, 0.1) * (1 - part(p, 0.48, 0.52)) * 0.92);
        say(1, `Read so far: ${count.format(numeric)} with a number, ${count.format(empty)} without`);
        const tag = part(p, 0.7, 0.76); if (tag) [["not reported", 1], ["plotted without a number", 2], ["not applicable", 3]].forEach(([text, n]) => { const [x, y] = pile.foot(n); label(count.format(kinds[n]), x, y + 30, { size: w < 760 ? 22 : 34 * ui, weight: 700, align: "center", alpha: tag, color: HOT }); text.split(" ").reduce((rows, word) => { if ((rows.at(-1) + " " + word).length > (w < 760 ? 12 : 26)) rows.push(word); else rows[rows.length - 1] += (rows.at(-1) ? " " : "") + word; return rows; }, [""]).forEach((row, r) => label(row, x, y + (w < 760 ? 52 : 60) * ui + r * 16, { size: w < 760 ? 12 : 14 * ui, align: "center", alpha: tag, color: "#b8a690" })); });
      },
    },
    { // 02 to 03: into one cell, then the cell comes apart.
      label: "Inside one cell",
      lines: (o) => [
        line("title", 0.04, 0.3, "Go into one square.", "mid"),
        ...[["The number", whole(o)], ["The test", test(o).name], ["The model", name(o)], ["The report", report(o).name], ["The conditions", o.conditions || "None recorded."]].map(([k, v], i) => ({ ...line("tag", 0.45 + i * 0.075, 0.88, v), key: k })),
        line("title", 0.33, 0.88, isNumber(o) ? "A number, taken apart." : "An empty cell, taken apart.", "top"), line("title", 0.895, 0.99, "Every square opens like this.", "top"), ...standIn(),
      ],
      draw(p, w, h, say, area, tags) {
        const wall = wallOf(w, h), me = cells.indexOf(chosen()), tall = w < 760, big = Math.min(w * (tall ? 0.42 : 0.24), h * 0.3), e = soft(part(p, 0.02, 0.36)), zoom = Math.exp(Math.log(big / (wall.size * 0.84)) * e), last = 4;
        // The five layers stand between the title and the button, whatever the window leaves them.
        const thin = big * (tall ? 0.52 : 0.78), deep = Math.min(h * (tall ? 0.81 : 0.816), area.foot - 52, h - thin * 0.56 - 8), high = Math.min(deep, Math.max(h * (tall ? 0.39 : 0.384), area.top + thin * 0.5));
        const aside = soft(part(p, 0.36, 0.46)), ox = mix(w / 2, tall ? w * 0.25 : w * 0.34, aside * (1 - soft(part(p, 0.88, 0.95)))), oy = mix(h / 2, (high + deep) / 2, aside), gone = part(p, 0.34, 0.4), closing = soft(part(p, 0.88, 0.94)), split = soft(part(p, 0.38, 0.5)) * (1 - closing);
        const fits = (s, text) => s * Math.min(0.27, 1.36 / text.length); // a long value is set smaller, never past its square
        if (gone < 1) { // the wall around the cell runs on in reading order, so it has no edge and no hole
          const s = wall.size * 0.84 * zoom, sx = wall.sx * zoom, sy = wall.sy * zoom, a = (1 - gone) * mix(1, 0.5, e), here = place[me];
          for (let c = Math.floor((-s - ox) / sx); c <= (w + s - ox) / sx; c++) for (let r = Math.floor((-s - oy) / sy); r <= (h + s - oy) / sy; r++) {
            if (!c && !r) continue; const i = order[(((here + c * wall.rows + r) % N) + N) % N], x = ox + c * sx, y = oy + r * sy; square(x, y, s, kind[i] ? null : RAMP[Math.max(2, tint[i])], a, kind[i]);
            if (s > 34 && !kind[i]) label(shown(cells[i]), x, y, { size: fits(s, shown(cells[i])), weight: 700, align: "center", color: tint[i] > 9 ? "#140b06" : HOT, alpha: a * part(s, 34, 60) });
          }
        }
        const flat = 1 - split, side = mix(big, thin, split), gap = (deep - high) / last * split;
        for (let n = last; n >= 0; n--) {
          if (n && split <= 0) continue; const on = n === 0 ? 1 : part(p, 0.43 + n * 0.075, 0.47 + n * 0.075), y = oy + (n - last / 2) * gap, bright = on * (part(p, 0.43 + (n + 1) * 0.075, 0.47 + (n + 1) * 0.075) < 1 || n === last ? 1 : n ? 0.45 : mix(0.45, 1, closing));
          slab(n ? ox : mix(ox, ox, split), y, n || e >= 1 ? side : wall.size * 0.84 * zoom, flat, n ? (n === 4 ? "#7a3c14" : ["", "#ff7a1a", "#d9661a", "#a84e17"][n]) : LOCK, n ? on * split : 1, bright);
          if (!n) label(shown(cells[me]), ox, y, { size: fits(e >= 1 ? side : wall.size * 0.84 * zoom, shown(cells[me])), weight: 700, align: "center", color: "#140b06", alpha: part(p, 0.12, 0.2), squash: flat });
        }
        veil(w / 2, h * 0.47, w * 0.46, h * 0.2, part(p, 0.03, 0.07) * (1 - part(p, 0.26, 0.31)) * 0.9);
        const at = tall ? w * 0.52 : w * 0.53; tags.forEach((tag, n) => { const y = oy + (n - last / 2) * gap, on = out(part(p, 0.44 + n * 0.075, 0.49 + n * 0.075)) * (1 - part(p, 0.86, 0.9)); tag.style.transform = `translate(${at.toFixed(1)}px, ${(y - 12).toFixed(1)}px)`; ctx.globalAlpha = on * 0.8; ctx.fillStyle = "#ff8f3a"; const x0 = ox + side * 0.72; ctx.fillRect(x0, y, Math.max(0, at - 14 - x0) * on, 1.5); });
      },
    },
    { // 03 to 04: the cell finds the others that took the same test, and they stretch.
      label: "Same test, side by side",
      lines: (o) => [
        line("title", 0.05, 0.42, "Same test. Same report.", "top"), line("read", 0.09, 0.42, alike(o), "top under"),
        line("title", 0.44, 0.985, test(o).name, "top"), line("note", 0.48, 0.985, `${unitOf(o)}, ${test(o).direction} is better. From the ${named(report(o))}, ${dated(report(o))}.${beside(o).more}`, "top under"), ...standIn(),
      ],
      draw(p, w, h, say, area) {
        const o = chosen(), { rows, gap } = beside(o), scale = scaleOf(o), tall = w < 760, x0 = tall ? w * 0.07 : w * 0.3, wide = Math.min(tall ? w * 0.68 : w * 0.52, w * 0.97 - x0 - Math.max(...rows.map((r) => whole(r).length)) * (tall ? 11 : 14.6) * ui - 16);
        const top = Math.max(h * 0.42, area.top + (tall ? 28 : 16)), step = Math.min((area.foot - 34 - top) / (rows.length + (gap ? 0.6 : 0)), tall ? 74 : 86 * ui), s = Math.min(step * (tall ? 0.36 : 0.46), 40), unit = s / 4, per = Math.max(3, unit);
        const X = (v) => clamp((v - scale.min) / (scale.max - scale.min)) * wide, zero = scale.bar ? X(0) : 0, foot = top + (rows.length + (gap ? 0.6 : 0)) * step + 8, seen = part(p, 0.44, 0.5);
        if (!scale.bare) { ctx.globalAlpha = seen * 0.6; ctx.fillStyle = "#7a5232"; for (const v of [scale.min, scale.max]) ctx.fillRect(x0 + X(v), top, 1, foot - top); const end = (v) => count.format(v) + (test(o).unit === "%" ? "%" : ""), ink = { size: tall ? 12 : 13 * ui, color: "#b8a690", alpha: seen }; label(end(scale.min), x0 + X(scale.min), foot + 12, { ...ink, align: tall ? "left" : "center" }); label(end(scale.max), x0 + wide, foot + 12, { ...ink, align: "center" }); if (!scale.bar) label("not from zero", x0 + wide / 2, foot + 12, { ...ink, align: "center" }); }
        if (gap) for (let i = 0; i < 3; i++) square(x0 + s / 2, top + 7 * step + (0.12 + i * 0.18) * step, 3, "#b8a690", part(p, 0.36, 0.4));
        rows.forEach((r, n) => {
          const mine = r === o, none = !isNumber(r), come = mine ? soft(part(p, 0.02, 0.16)) : soft(part(p, 0.12 + n * 0.025, 0.27 + n * 0.025)), y = top + (n + 0.5 + (gap && n === rows.length - 1 ? 0.6 : 0)) * step, start = mine ? [w / 2, h / 2] : [w * (0.2 + hash(n, 8) * 0.7), h + 80 + n * 30], grow = none ? 0 : out(part(p, 0.42 + n * 0.02, 0.6 + n * 0.02));
          if (come <= 0) return; const cy = mix(start[1], y, come), size = mix(mine ? Math.min(w * 0.42, h * 0.3) : s, s, come), at = mix(zero, X(r.value), grow);
          if (grow <= 0 || come < 1) { const x = mix(start[0], x0 + s / 2, come); square(x, cy, size, none ? null : mine ? LOCK : EMBER, 1, none ? kindOf(r) : 0); if (mine) label(shown(r), x, cy, { size: size * Math.min(0.27, 1.36 / shown(r).length), weight: 700, align: "center", color: "#140b06", alpha: 1 - part(come, 0.3, 0.8) }); }
          else if (!scale.bar) { ctx.globalAlpha = 0.5; ctx.fillStyle = "#7a5232"; if (!scale.bare) ctx.fillRect(x0, y, wide, 1); square(scale.bare ? x0 + s / 2 : mix(x0 + s / 2, x0 + X(r.value), grow), y, s, mine ? LOCK : EMBER); }
          else { const left = Math.min(zero, at), cols = Math.max(1, Math.round(Math.max(Math.abs(at - zero), s * (1 - grow)) / per)); ctx.globalAlpha = 1; for (let c = 0; c < cols; c++) for (let q = 0; q < 4; q++) { ctx.fillStyle = c >= cols - 1 ? HOT : mine ? LOCK : RAMP[Math.round(mix(5, 11, c / cols))]; ctx.fillRect(x0 + left + c * per, y - s / 2 + q * unit, per - 1, unit - 1); } }
          label(name(r), tall ? x0 : x0 - 22, tall ? y - s / 2 - 11 : y, { size: tall ? 13 : Math.min(17 * ui, step * 0.7), align: tall ? "left" : "right", alpha: part(p, 0.28 + n * 0.015, 0.34 + n * 0.015), color: mine ? LOCK : "#f3e9dc" });
          // The value is the printed one from the moment it shows: only the bar grows.
          const said = none ? part(p, 0.42, 0.46) : part(grow, 0.02, 0.3); label(whole(r), x0 + (none || scale.bare ? s : Math.max(zero, scale.bar ? at : mix(s / 2, X(r.value), grow)) + (scale.bar ? 0 : s / 2)) + 16, y, { size: none ? (tall ? 13 : Math.min(17 * ui, step * 0.7)) : tall ? 18 : Math.min(24 * ui, step * 0.8), weight: none ? 400 : 700, alpha: said, color: none ? "#b8a690" : HOT });
        });
      },
    },
    { // 04 to 05: sideways along the thread, from the number back to the page it came from.
      label: "One number, traced back",
      lines: () => [line("title", 0.02, 0.985, "Pull the thread.", "top small"), ...standIn()],
      stations: (o) => { const r = report(o), b = test(o); return [["The number", isNumber(o) ? whole(o) : "No number", ["As the report printed it.", "The report left it empty.", "The report drew it without a value.", "The report marked it not applicable."][kindOf(o)]], ["The test", b.name, `${unitOf(o)}, ${b.direction} is better.`], ["The model", name(o), `By ${maps.models.get(o.modelId)?.provider ?? "an unnamed provider"}.`], ["The report", r.name, `${r.publishedAt ? `Published ${dated(r)}.` : "No publication date recorded."} We saved the page on ${fmtDate(r.retrievedAt)}.`]]; },
      draw(p, w, h, say, area, tags, stops) {
        const n = stops.length, y = Math.min(h * 0.42, area.foot - 230), gap = w * (w < 760 ? 0.92 : 0.78), along = part(p, 0.08, 0.9) * (n - 1), hold = Math.floor(along) + soft(clamp((along % 1 - 0.18) / 0.64)), shift = hold * gap, x0 = w * (w < 760 ? 0.08 : 0.16), draw = out(part(p, 0, 0.1));
        ctx.globalAlpha = 1; for (let x = -40; x < w + 40; x += 12) { const world = x + shift - x0; if (world < 0 || world > (n - 1) * gap * draw + 6 || world > (hold + 0.02) * gap + 6 && world > 0 && x > w * 2) continue; const past = world <= shift + 1; ctx.fillStyle = past ? EMBER : DIM; ctx.fillRect(x, y - (past ? 2 : 1), 7, past ? 4 : 2); }
        stops.forEach((stop, i) => { const x = x0 + i * gap - shift, near = 1 - clamp(Math.abs(i - hold) * 1.35), s = mix(16, 34, near); square(x, y, s, i <= hold + 0.02 ? (near > 0.5 ? LOCK : EMBER) : null, 1, 1); const on = part(p, 0, 0.04) * (1 - part(p, 0.96, 0.99)) * mix(0.12, 1, soft(near)); stop.style.transform = `translate(${(x - 14 + (1 - near) * 40 * Math.sign(i - hold)).toFixed(1)}px, ${(y + 44).toFixed(1)}px)`; stop.style.opacity = on.toFixed(3); });
        for (let i = 0; i < 14; i++) { const k = hold - i * 0.012; if (k > 0) square(x0 + k * gap - shift + i * 0, y, 12 - i * 0.7, HOT, (1 - i / 14) * (hold % 1 ? 1 : 0.0)); }
      },
    },
    { // 05 to 06: a piece of work goes through six steps, and the gate sends it back once.
      label: "Work through six steps",
      lines: () => [
        ...STEPS.slice(0, 4).flatMap(([a, b], i) => [line("title", (i ? 0.05 : 0.03) + i * 0.12, 0.165 + i * 0.12, `${a}.`, "top"), line("read", 0.055 + i * 0.12, 0.165 + i * 0.12, b, "top under")]),
        line("title", 0.53, 0.645, "Verify.", "top"), line("read", 0.535, 0.645, STEPS[4][1], "top under"), line("title", 0.65, 0.745, "Not good enough.", "top"), line("read", 0.655, 0.745, "The gate sends it back. The work is done again, then checked again.", "top under"),
        line("title", 0.75, 0.835, "Passed.", "top"), line("title", 0.84, 0.985, "Commit.", "top"), line("read", 0.845, 0.985, STEPS[5][1], "top under"), line("note", 0.04, 0.985, "A local simulation. No model is called.", "foot"),
      ],
      draw(p, w, h, say, area) {
        const tall = w < 760, x0 = w * (tall ? 0.08 : 0.12), gap = (w - x0 * 2) / 5, box = Math.min(gap * 0.62, h * 0.15), y = Math.min(h * 0.62, area.foot - box / 2 - 42), keys = [[0.05, 0], [0.1, 0], [0.17, 1], [0.22, 1], [0.29, 2], [0.34, 2], [0.41, 3], [0.46, 3], [0.54, 4], [0.62, 4], [0.68, 3], [0.71, 3], [0.77, 4], [0.81, 4], [0.87, 5], [1, 5]];
        let at = 0; for (let i = 0; i < keys.length - 1; i++) if (p >= keys[i][0]) at = mix(keys[i][1], keys[i + 1][1], soft(part(p, keys[i][0], keys[i + 1][0])));
        const failed = p > 0.59 && p < 0.7, done = p < 0.62 ? at : p < 0.81 ? 4 - 0.01 : at, show = out(part(p, 0, 0.07));
        ctx.globalAlpha = 1; for (let i = 0; i < 5; i++) { const a = x0 + i * gap + box / 2, b = x0 + (i + 1) * gap - box / 2; for (let x = a + 3; x < b - 3; x += 8) { const k = (x - x0) / gap; if (k / 5 > show) continue; ctx.fillStyle = k <= done ? EMBER : DIM; ctx.fillRect(x, y - 1, 5, 2); } }
        STEPS.forEach(([word], i) => {
          const pop = out(part(p, i * 0.012, 0.05 + i * 0.012)), x = x0 + i * gap, here = 1 - clamp(Math.abs(at - i) * 2), gate = i === 4, s = box * pop * (1 + here * 0.08); ctx.globalAlpha = pop; ctx.lineWidth = here > 0.5 ? 2.5 : 1.5; ctx.strokeStyle = gate && failed ? HOT : here > 0.5 ? LOCK : i <= done ? EMBER : "#7a5232"; if (gate) ctx.setLineDash(p > 0.78 ? [] : [6, 4]); ctx.strokeRect(x - s / 2, y - s / 2, s, s); ctx.setLineDash([]);
          if (!tall || here > 0.5) label(word, x, y + box / 2 + 24, { size: tall ? 13 : 15 * ui, align: "center", color: here > 0.5 ? LOCK : "#b8a690", alpha: pop });
        });
        // The work itself: one pixel at first, one row more after each step.
        const size = box * 0.62 / 4, shake = failed ? Math.sin(p * 900) * 3 * (1 - part(p, 0.6, 0.63)) : 0, built = Math.min(16, 1 + at * 3.9), hop = Math.sin(Math.PI * (at % 1)) * box * 0.55, cx = x0 + at * gap + shake, cy = y - hop;
        for (let q = 0; q < 16; q++) { if (q > built) continue; const bad = p > 0.57 && p < 0.7 && (q === 6 || q === 11 || q === 13); const a = clamp(built - q); square(cx + (q % 4 - 1.5) * size, cy + (1.5 - Math.floor(q / 4)) * size, size * 0.84, bad ? null : p > 0.79 ? HOT : RAMP[8 + (q % 4)], a, 1); }
        if (p > 0.86) { const k = part(p, 0.88, 0.97); for (let i = 0; i < 46; i++) { const a = hash(i, 9) * TAU, r = out(k) * (60 + hash(i, 10) * 170); square(x0 + 5 * gap + Math.cos(a) * r, y + Math.sin(a) * r, 6 * (1 - k) + 1, i % 3 ? EMBER : HOT, 1 - k); } }
      },
    },
    { // 06 to 07: one line moves across real results, and the answer changes with it.
      label: "Move one number",
      lines: () => [line("title", 0.025, 0.985, "Move one number.", "top"), line("read", 0.07, 0.5, "As the line moves right, results stop passing, one by one.", "top under"), line("note", 0.53, 0.985, `${test(cutRows[0]).name}, ${cutRows.length} results from the ${named(report(cutRows[0]))}. A cutoff is your choice, not a prediction.`, "top under"), line("big", 0.1, 0.985, "", "corner live")],
      draw(p, w, h, say, area) {
        const tall = w < 760, rows = cutRows, lo = Math.floor(rows.at(-1).value - 5), hi = Math.ceil(rows[0].value + 1), x0 = tall ? w * 0.08 : w * 0.3, x1 = tall ? w * 0.92 : w * 0.72, X = (v) => mix(x0, x1, (v - lo) / (hi - lo)), top = Math.max(h * 0.42, area.top + 56), step = Math.min((area.foot - (tall ? 82 : 38) - top) / rows.length, 46 * ui), s = tall ? clamp(step - 17, 5, 18) : Math.min(22 * ui, step * 0.52);
        // The line says one decimal, and one decimal is what it decides by.
        const mid = (rows[4].value + rows[5].value) / 2, line0 = p < 0.62 ? mix(lo, hi - 0.4, soft(part(p, 0.2, 0.62))) : mix(hi - 0.4, mid, soft(part(p, 0.64, 0.84))), rule = Math.round(line0 * 10) / 10, pass = rows.filter((r) => r.value >= rule).length, foot = top + rows.length * step + 14, show = part(p, 0.09, 0.15), names = [];
        for (let v = Math.ceil(lo / 5) * 5; v <= hi; v += 5) { ctx.globalAlpha = show * 0.5; ctx.fillStyle = "#7a5232"; ctx.fillRect(X(v), top - 6, 1, foot - top + 8); label(`${v}%`, X(v), foot + 14, { size: 12 * ui, align: "center", color: "#b8a690", alpha: show }); }
        rows.forEach((r, n) => {
          const k = out(part(p, n * 0.008, 0.11 + n * 0.01)), y = top + (n + 0.5) * step + (tall ? 6 : 0), on = r.value >= rule, x = mix(w * hash(n, 11), X(r.value), k), late = clamp(1 - Math.abs(r.value - line0) / 0.9) * (p > 0.2 && p < 0.84), alpha = k * show, ink = on ? "#f3e9dc" : "#8d7a66";
          ctx.globalAlpha = k * 0.4; ctx.fillStyle = on ? "#a35a22" : "#3a2414"; if (k >= 1) for (let q = x0; q < X(r.value) - s; q += 8) ctx.fillRect(q, y, 4, 1);
          square(x, mix(h * 1.03, y, k), s * (1 + late * 0.6), on ? (late > 0.3 ? HOT : EMBER) : null, 1, 1);
          if (tall) { const text = `${name(r)}  ${shown(r)}`; label(text, x0, y - s / 2 - 8, { size: 12, color: ink, alpha }); names.push([y - s / 2 - 15, x0 + text.length * 7.2 + 5]); } // a phone has one line for both
          else { label(name(r), x0 - 22, y, { size: Math.min(15 * ui, step * 0.72), align: "right", color: ink, alpha }); label(shown(r), X(r.value) + (on ? s : -s), y, { align: on ? "left" : "right", size: Math.min(14 * ui, step * 0.72), weight: 700, color: on ? HOT : "#8d7a66", alpha }); }
        });
        const lx = X(line0); ctx.globalAlpha = show; const g = ctx.createLinearGradient(lx - 90, 0, lx, 0); g.addColorStop(0, "rgb(255 208 138 / 0)"); g.addColorStop(1, "rgb(255 208 138 / .14)"); ctx.fillStyle = g; ctx.fillRect(lx - 90, top - 20, 90, foot - top + 20); ctx.fillStyle = LOCK;
        let from = top - 20; for (const [y, end] of names) if (lx > x0 - 5 && lx < end) { ctx.fillRect(lx - 1, from, 3, y - from); from = y + 14; } // the line opens around a name, never runs through it
        ctx.fillRect(lx - 1, from, 3, foot + 4 - from); label(`${rule.toFixed(1)}%`, clamp(lx, 34, w - 34), top - 34, { size: tall ? 16 : 20 * ui, weight: 700, align: "center", color: LOCK, alpha: show });
        say(3, `${pass} of ${rows.length} pass`);
      },
    },
  ];

  /* ---- The canvas ------------------------------------------------------- */
  const canvas = make("canvas", "scene-canvas"), ctx = canvas.getContext("2d");
  let ui = 1; // labels grow with a window larger than a laptop's
  canvas.setAttribute("aria-hidden", "true");
  const square = (x, y, s, color, alpha = 1, mark = 0) => {
    if (alpha <= 0.004 || s <= 0) return;
    ctx.globalAlpha = alpha;
    if (color) { ctx.fillStyle = color; ctx.fillRect(x - s / 2, y - s / 2, s, s); return; }
    // Without a number: hollow; dashed when it was plotted without one; slashed when it does not apply.
    const b = Math.max(1, s * 0.12); ctx.strokeStyle = MISSING; ctx.lineWidth = b; if (mark === 2 && s > 5) ctx.setLineDash([s * 0.26, s * 0.18]);
    ctx.strokeRect(x - s / 2 + b / 2, y - s / 2 + b / 2, s - b, s - b); if (mark === 2) ctx.setLineDash([]);
    if (mark === 3) { ctx.beginPath(); ctx.moveTo(x - s / 2, y + s / 2); ctx.lineTo(x + s / 2, y - s / 2); ctx.stroke(); }
  };
  const label = (text, x, y, { size = 14, weight = 400, align = "left", color = HOT, alpha = 1, squash = 1 } = {}) => {
    if (alpha <= 0.01) return; ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.font = `${weight} ${size.toFixed(1)}px "IBM Plex Mono", monospace`; ctx.textAlign = align; ctx.textBaseline = "middle";
    if (squash < 1) { const k = 1 - squash; ctx.save(); ctx.translate(x, y); ctx.transform(mix(1, 0.866, k), 0.5 * k, -0.866 * k, mix(1, 0.5, k), 0, 0); ctx.fillText(text, 0, 0); ctx.restore(); } else ctx.fillText(text, x, y);
  };
  // A dark pool behind words that stand on a full wall.
  const veil = (x, y, rx, ry, alpha) => { if (alpha <= 0) return; ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, `rgb(14 8 4 / ${alpha})`); g.addColorStop(0.55, `rgb(14 8 4 / ${alpha * 0.86})`); g.addColorStop(1, "rgb(14 8 4 / 0)"); ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(-rx, -rx, rx * 2, rx * 2); ctx.restore(); };
  // A square seen from the front (flat = 1) or lying down, with an edge (flat = 0).
  const slab = (x, y, s, flat, color, alpha, bright) => {
    if (alpha <= 0) return; const k = 1 - flat, m = [mix(1, 0.866, k), 0.5 * k, -0.866 * k, mix(1, 0.5, k)], p = (a, b) => [x + (m[0] * a + m[2] * b) * s / 2, y + (m[1] * a + m[3] * b) * s / 2], c = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], t = s * 0.07 * k;
    const face = (points, shade) => { ctx.beginPath(); points.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath(); ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fill(); if (shade) { ctx.globalAlpha = alpha * shade; ctx.fillStyle = "#0e0804"; ctx.fill(); } };
    if (t > 0.5) { const low = ([a, b]) => [a, b + t]; face([c[1], c[2], low(c[2]), low(c[1])], 0.62); face([c[2], c[3], low(c[3]), low(c[2])], 0.42); }
    face(c, (1 - bright) * 0.62);
  };

  /* ---- Three arrangements of the same cells ----------------------------- */
  const memo = {};
  const once = (key, w, h, build, more = 0) => { const m = memo[key]; return m && m.w === w && m.h === h && m.more === more ? m.v : (memo[key] = { w, h, more, v: build() }).v; };
  const largest = sources.map((_, s) => s).sort((a, b) => totals[b] - totals[a]).slice(0, 3); // the reports the first scene names
  const columns = (w, h, area) => once("columns", w, h, () => {
    const foot = Math.min(h * 0.88, area.foot - 4), x0 = w * 0.06, pitch = (w * 0.88) / sources.length, most = Math.max(...totals), room = Math.max(80, Math.min(h * 0.46, foot - area.top - 24)), per = Math.max(3, Math.ceil(Math.sqrt((most * 0.8 * pitch) / room))), size = (pitch * 0.8) / per;
    return { size, at: (i) => [x0 + slot[i] * pitch + pitch * 0.1 + (nth[i] % per + 0.5) * size, foot - (Math.floor(nth[i] / per) + 0.5) * size], top: (s) => [x0 + (s + 0.5) * pitch, foot - Math.ceil(totals[s] / per) * size] };
  }, area.top + area.foot);
  const wallOf = (w, h) => once("wall", w, h, () => { const top = 66, size = Math.sqrt((w * (h - top)) / N), rows = Math.ceil((h - top) / size), c = Math.ceil(N / rows), sx = w / c, sy = (h - top) / rows; return { size: Math.min(sx, sy), rows, sx, sy, at: (i) => [(Math.floor(place[i] / rows) + 0.5) * sx, top + (place[i] % rows + 0.5) * sy] }; });
  const piles = (w, h, area) => once("piles", w, h, () => {
    const tall = w < 760, per = [0, tall ? 14 : 24, tall ? 7 : 10, 2], x = tall ? [0, 0.24, 0.6, 0.87] : [0, 0.28, 0.6, 0.8], foot = Math.min(h * 0.8, area.foot - (tall ? 92 : 72 * ui)), size = Math.min(tall ? 9 : Math.min(18 * ui, h * 0.02), (foot - area.top - 8) / Math.ceil(kinds[1] / per[1]));
    return { size, at: (i) => { const n = kind[i], c = per[n]; return [w * x[n] + (lost[i] % c - (c - 1) / 2) * size, foot - (Math.floor(lost[i] / c) + 0.5) * size]; }, foot: (n) => [w * x[n], foot] };
  }, area.top + area.foot);

  /* ---- The page --------------------------------------------------------- */
  const words = (node, text) => { node.replaceChildren(...text.split(" ").flatMap((word, i) => { const outer = make("span", "w"), inner = make("span", "", word); outer.append(inner); return i ? [" ", outer] : [outer]; })); node.words = $$(".w > span", node); };
  const sections = SCENES.map((scene, k) => {
    const section = make("section", "scene pj-surface"), stage = make("div", "scene-stage"), skip = make("button", "scene-skip", `Skip to ${next[k]}`);
    section.dataset.scene = k; stage.inert = true;
    skip.type = "button"; skip.addEventListener("click", () => { app.go(k + 1, 0); arrive(k + 1); });
    section.append(stage); acts[k].after(section); return Object.assign(section, { stage, skip });
  });
  $("#world").after(canvas);
  // After "Skip to …" the reader's place is the new chapter's headline, once it can be seen.
  function arrive(k, tries = 60) {
    const head = $("h1, h2", $$(".panel")[k]); if (!head || !tries) return;
    if (getComputedStyle(head).visibility !== "visible" || app.getState().act !== k) return void requestAnimationFrame(() => arrive(k, tries - 1));
    head.tabIndex = -1; head.focus({ preventScroll: true });
  }
  // The words of a scene follow the selected cell, so they are written when the scene opens.
  let written = "";
  function write(k) {
    const o = chosen(), key = `${k}|${o.id}|${!selected()}`; if (key === written) return; written = key;
    const { stage, skip } = sections[k], scene = SCENES[k], lines = scene.lines(o);
    stage.replaceChildren(...lines.map((l) => {
      const node = l.node = make(l.type === "title" ? "h2" : "p", `sc-${l.type} ${l.spot}`);
      if (l.key) node.append(make("b", "", l.key), make("span", "", l.text)); else if (l.type === "title" || l.type === "read") words(node, l.text); else node.textContent = l.text;
      if (l.type === "title") node.style.setProperty("--fit", fitting(l.text));
      return node;
    }), skip);
    scene.now = lines; scene.tags = lines.filter((l) => l.type === "tag").map((l) => l.node);
    scene.stops = scene.stations?.(o).map(([kicker, value, more]) => { const node = make("div", "sc-stop"), figure = make("strong", "", value); figure.style.setProperty("--n", Math.max(4, value.length)); node.append(make("b", "", kicker), figure, make("p", "", more)); stage.insertBefore(node, skip); return node; });
    stack(lines);
    // What the words and the button leave to the picture: from under the longest of them to above the button.
    const low = (keep, edge) => lines.filter((l) => keep.test(l.spot) && !/live/.test(l.spot)).map((l) => edge(l.node));
    scene.area = { top: Math.max(0, ...low(/top/, (n) => n.offsetTop + n.offsetHeight)) + 12, foot: Math.min(skip.offsetTop || h * 0.9, ...low(/foot/, (n) => (w < 760 && n.offsetTop) || h)) - 12 };
  }
  const fitting = (text) => Math.max(0.46, Math.min(1, 24 / text.length)).toFixed(3);
  function stack(lines) { let title = null; for (const l of lines) if (l.type === "title") title = l.node; else if (/top under/.test(l.spot) && title) l.node.style.top = `${title.offsetTop + title.offsetHeight + Math.max(10, h * 0.018)}px`; }
  const say = (scene) => (i, text) => { const l = scene.now[i]; if (l.said === text) return; l.said = text; if (l.type !== "title") { l.node.textContent = text; return; } words(l.node, text); l.node.style.setProperty("--fit", fitting(text)); stack(scene.now); };
  function speak(scene, p) {
    for (const l of scene.now) {
      const long = l.to - l.from, rise = Math.min(0.05, long * 0.3), a = part(p, l.from, l.from + rise), b = l.to >= 0.99 ? 0 : part(p, l.to - 0.022, l.to), on = p >= l.from && p <= l.to;
      const key = on ? `${a.toFixed(3)}|${b.toFixed(3)}|${l.type === "read" ? part(p, l.from, l.from + long * 0.6).toFixed(3) : ""}|${l.said ?? ""}` : "off"; if (key === l.key2) continue; l.key2 = key;
      const { style } = l.node; style.visibility = on ? "visible" : "hidden"; if (!on) continue;
      if (l.type === "title") { style.opacity = 1 - b; l.node.words.forEach((node, i, all) => { const e = out(part(a, (i / all.length) * 0.5, 0.5 + (i / all.length) * 0.5)); node.style.transform = `translateY(${((1 - e) * 110 - b * 40).toFixed(2)}%)`; }); }
      else if (l.type === "read") { style.opacity = 1 - b; const k = part(p, l.from, l.from + long * 0.6) * (l.node.words.length + 3); l.node.words.forEach((node, i) => { node.style.opacity = mix(0.16, 1, clamp(k - i)).toFixed(2); }); }
      else { style.opacity = (Math.min(1, a * 1.4) * (1 - b)).toFixed(3); if (l.type !== "tag") style.transform = `translateY(${((1 - out(a)) * 18 - b * 14).toFixed(1)}px)`; }
    }
  }

  /* ---- Scroll to place, and back ----------------------------------------
     A chapter keeps its tool for most of its own height (local 0 to .8) and
     fades it (to .898, quickly at first); the scene has the sliver up to
     .9, where neither panel shows; its end brings the next chapter in (to
     1, quickly at first too). Every step can be undone, so a resize or a restored session lands
     on the same picture. In screens: the chapter leaves over FADE, the
     scene opens LEAD into that, the next chapter comes over TAIL, and the
     scene's last picture dissolves into the first OVER of it. ------------ */
  const roomy = matchMedia("(min-height: 480px)"); // a phone held sideways has no room for words over a picture
  let live = false, stale = false, H = innerHeight, knots = [];
  const reading = () => body.classList.contains("read-mode"), playing = () => { if (!live || reading()) return false; if (stale) fit(); return true; };
  const FADE = 0.3, TAIL = 0.4, LEAD = 0.07, OVER = 0.36, LOCAL = [0, 0.8, 0.898, 0.8999, 1];
  function fit() {
    if (reading()) { stale = true; return; } // the article has its own heights
    stale = false;
    H = acts[0].offsetHeight / 1.25; // the sheet's unit: a phone's address bar comes and goes without moving it
    knots = acts.map((a, k) => { const act = a.offsetHeight, full = act + (sections[k]?.offsetHeight ?? 0); return k < acts.length - 1 ? [0, act - FADE * H, act, full - TAIL * H, full] : [0, act]; });
  }
  globalThis.__PULSE_PLACE__ = (y, offsets) => {
    if (!playing()) return null;
    let k = 0; while (k < offsets.length - 1 && y >= offsets[k + 1]) k++;
    const d = y - offsets[k], at = knots[k]; if (at.length === 2) return { act: k, local: clamp(d / Math.max(1, at[1])), progress: 1, scene: -1, p: 0, tail: 0 };
    let i = 0; while (i < 3 && d >= at[i + 1]) i++;
    const x = clamp((d - at[i]) / (at[i + 1] - at[i])), from = at[1] + LEAD * H;
    return { act: k, local: Math.min(mix(LOCAL[i], LOCAL[i + 1], i === 1 ? 1 - (1 - x) ** 3 : i === 3 ? 1 - (1 - x) ** 2 : x), 0.9999999), progress: (k + clamp(d / at[4])) / (acts.length - 1), scene: d > from && (i < 3 || x < OVER) ? k : -1, p: clamp((d - from) / (at[3] - from)), tail: i === 3 ? x : 0 };
  };
  // `even`: the scrubber counts a chapter by its length on the page, not by what it shows.
  globalThis.__PULSE_SPOT__ = (k, local, offsets, even = false) => {
    if (!playing()) return undefined; const at = knots[k], o = offsets[k] || 0; if (at.length === 2 || even) return o + at.at(-1) * local;
    let i = 0; while (i < 3 && local >= LOCAL[i + 1]) i++;
    const x = clamp((local - LOCAL[i]) / (LOCAL[i + 1] - LOCAL[i])); return o + mix(at[i], at[i + 1], i === 1 ? 1 - Math.cbrt(1 - x) : i === 3 ? 1 - Math.sqrt(1 - x) : x);
  };

  /* ---- The clock: the picture follows the scroll with a little weight. ---- */
  let raf = 0, was = 0, open = -1, p = 0, goal = 0, w = 0, h = 0;
  function size() { w = innerWidth; h = innerHeight; ui = w < 760 ? 1 : clamp(Math.min(w / 1440, h / 900), 1, 1.5); const d = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); ctx.setTransform(d, 0, 0, d, 0, 0); }
  function close() { sections[open].stage.inert = true; sections[open].removeAttribute("aria-label"); sections[open].classList.remove("on"); open = -1; ctx.clearRect(0, 0, w, h); body.classList.remove("in-scene"); }
  // How far the chapter's own picture has stepped back: 0 in a chapter, 1 in a scene.
  let gone = 0;
  const away = (v) => { if (v === gone) return; gone = v; v ? root.style.setProperty("--away", v.toFixed(3)) : root.style.removeProperty("--away"); };
  function frame(now) {
    raf = 0; const at = globalThis.__PULSE_PLACE__(scrollY, app.getOffsets()); goal = at ? at.p : 0;
    if (!at || at.scene < 0) { if (open >= 0) close(); away(at?.tail ? 1 - soft(clamp(at.tail * 1.6)) : 0); return; }
    if (at.scene !== open) { if (open >= 0) close(); open = at.scene; p = goal; written = ""; sections[open].classList.add("on"); sections[open].setAttribute("aria-label", SCENES[open].label); sections[open].stage.inert = false; }
    const dt = Math.min(64, now - was || 16); was = now; p = Math.abs(goal - p) > 0.45 ? goal : p + (goal - p) * (1 - Math.exp(-dt / 70)); if (Math.abs(goal - p) < 0.0004) p = goal;
    if (w !== innerWidth || h !== innerHeight) { size(); written = ""; }
    const scene = SCENES[open], left = 1 - soft(clamp(at.tail / OVER)), leaving = at.tail > 0; write(open); ctx.clearRect(0, 0, w, h); scene.draw(p, w, h, say(scene), scene.area, scene.tags, scene.stops); speak(scene, p);
    canvas.style.opacity = (soft(part(p, 0, 0.035)) * left).toFixed(3); sections[open].stage.style.opacity = leaving ? (1 - clamp(at.tail / 0.12)).toFixed(3) : ""; sections[open].stage.inert = leaving;
    body.classList.toggle("in-scene", p > 0.03 && !leaving); away(leaving ? 1 - soft(clamp(at.tail * 1.6)) : soft(part(p, 0, 0.08)));
    if (p !== goal) kick();
  }
  const kick = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };
  function set() {
    if (reading()) return kick(); // a scene under way closes; the choice waits for the story
    const want = !motionOff() && roomy.matches; if (want === live) return; const { act: k, local } = app.getTimeline(), at = app.getState().act; live = want;
    body.classList.toggle("has-scenes", live); app.measure(); fit(); app.go(at, k === at ? Math.min(local, 0.8) : 0, false); if (live) return kick(); if (open >= 0) close(); away(0);
  }
  addEventListener("scroll", kick, { passive: true });
  addEventListener("resize", () => { fit(); kick(); });
  document.addEventListener("visibilitychange", kick);
  roomy.addEventListener("change", set); on("motion", set); on("sync", () => { set(); if (open >= 0) kick(); });
  set();
  document.fonts?.load('700 20px "IBM Plex Mono"').then(kick, () => {});
  globalThis.__PULSE_SCENES__ = { state: () => ({ live, scene: open, p, goal }), cost: (k, at) => { if (!w) size(); write(k); const t = performance.now(); for (let i = 0; i < 20; i++) { ctx.clearRect(0, 0, w, h); SCENES[k].draw(at, w, h, say(SCENES[k]), SCENES[k].area, SCENES[k].tags, SCENES[k].stops); speak(SCENES[k], at + i * 1e-4); } return (performance.now() - t) / 20; }, at: (k, part) => { const o = app.getOffsets(); const from = knots[k][1] + LEAD * H; return o[k] + from + part * (knots[k][3] - from); } };
})();
