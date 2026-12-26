/* Frontier Pulse · chapter 00's picture. One arm is one report and one cell
   is one of its results, so a longer arm is a report with more of them. The
   story's canvas keeps the marks (it finds the one under the pointer, morphs
   them and hands them to the scroll scenes); this file says where they stand
   in the opening and paints them there: cells of a honeycomb lying in space,
   lit by where a value stands within its own test, hollow without a number.
   Where an arm points says nothing. Chapters 01 and 02 keep the same cells
   and the same light, upright. Seams: __PULSE_LANES__ (places),
   __PULSE_MARKS_DRAWN__ (sizes), __PULSE_PAINT__ (the painting). */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__, scenes = globalThis.__PULSE_SCENES__;
  if (!kit || !scenes?.paint) return;
  const { app, $, on, motionOff } = kit;
  const { clamp, mix, soft, RAMP, HOT, tint, slot, kind, nth, sources, totals, cells } = scenes.paint;
  const hero = $(".panel.hero"), note = $(".hero-note", hero);
  if (!note) return;
  const stage = kit.make("div", "pj-galaxy"); stage.setAttribute("aria-hidden", "true"); note.after(stage);
  const N = cells.length, TAU = Math.PI * 2, { view } = scenes, narrow = () => view.w < 760;

  /* ---- Three shapes, each around its own middle, one unit from it ---------
     x to the right, y up, z towards the reader; s: how large a cell is. --- */
  const orbit = (() => {
    const STEP = 0.0285, PITCH = 0.5, HEART = 0.19;
    // The long arms are spread evenly and the short ones stand between them.
    const bySize = sources.map((_, i) => i).filter((i) => totals[i]).sort((a, b) => totals[b] - totals[a]), long = 6, turn = [];
    bySize.forEach((s, n) => { turn[s] = n < long ? (n * TAU) / long : ((n - long) % long) * (TAU / long) + (TAU / long) * (Math.floor((n - long) / long) + 1) / (Math.ceil((bySize.length - long) / long) + 1); });
    const arms = sources.map((_, s) => {
      const rows = totals[s] > 150 ? 5 : totals[s] > 60 ? 4 : totals[s] > 20 ? 3 : 2, line = []; let r = HEART, a = turn[s] ?? 0;
      for (let c = 0; c <= Math.ceil(totals[s] / rows); c++) { const k = 0.5 + 0.72 * r; line.push([r, a, k]); r += STEP * k * Math.sin(PITCH); a += (STEP * k * Math.cos(PITCH)) / r; }
      return { rows, line };
    });
    return cells.map((_, i) => {
      const { rows, line } = arms[slot[i]], row = nth[i] % rows, [r, a, k] = line[Math.floor(nth[i] / rows)], off = (row - (rows - 1) / 2) * STEP * k * 0.94, half = row % 2 ? 0.5 * STEP * k : 0;
      // Across the arm, and half a cell along it on every other row.
      const ux = Math.cos(a), uy = Math.sin(a), out = Math.cos(PITCH), side = Math.sin(PITCH);
      return { x: ux * (r + off * out + half * side) - uy * (half * out - off * side), y: uy * (r + off * out + half * side) + ux * (half * out - off * side), z: 0, s: STEP * k };
    });
  })();
  const sphere = cells.map((_, i) => { const n = i + 0.5, y = 1 - (2 * n) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996323; return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, s: 0.062 }; });
  const helix = cells.map((_, i) => { const n = totals[slot[i]], f = (nth[i] + 0.5) / n, a = f * TAU * 1.5 + (slot[i] / sources.length) * TAU; return { x: Math.cos(a) * 0.62, y: 1.05 - f * 2.1, z: Math.sin(a) * 0.62, s: 0.04 }; });
  const SHAPES = { orbit: { at: orbit, tilt: 1.06, roll: -0.2, far: 2.5 }, sphere: { at: sphere, tilt: 0.24, roll: -0.2, far: 3.4 }, helix: { at: helix, tilt: 0.16, roll: -0.36, far: 3.2 } };

  const redraw = () => dispatchEvent(new Event("scroll")); // how the story hears that a new frame is wanted

  /* ---- Where it stands: the open ground the page keeps for it ------------- */
  let place = null;
  const measure = () => { place = null; lines = []; };
  const ground = () => {
    if (!place) { let x = 0, y = 0; for (let n = stage; n && n !== hero; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } place = { x: x + stage.offsetWidth / 2, y: y + stage.offsetHeight / 2, w: stage.offsetWidth, h: stage.offsetHeight }; }
    return place;
  };
  addEventListener("resize", measure);
  for (const name of ["anchors", "arrive", "modules", "motion"]) on(name, measure);
  new ResizeObserver(() => { measure(); redraw(); }).observe(stage);

  /* ---- How it opens: the heart lights, then every arm unwinds out of it ---
     Once, with the landing (pulse/motion.js). Its clock starts on the first
     frame drawn, so that frame is always its first, and it is complete by
     +950 ms however late that frame comes. ---------------------------------- */
  const UNFOLD_MS = 950, WIND = 2.4, shown = new Float32Array(N).fill(1);
  let opening = null, lit = 1;
  on("lift", ({ act, landing }) => { if (landing && act === 0) { opening = { from: 0, by: performance.now() + UNFOLD_MS }; redraw(); } });
  function opened() {
    if (!opening) return 1;
    const now = performance.now(); opening.from ||= now;
    const u = motionOff() ? 1 : clamp((now - opening.from) / Math.max(1, opening.by - opening.from), 0, 1);
    if (u < 1) queueMicrotask(redraw); else { opening = null; shown.fill(1); }
    return u;
  }

  // The picture as it stands `t` through the chapter: it turns and comes closer.
  const flat = Array.from({ length: N }, () => ({ x: 0, y: 0, k: 1, z: 0, s: 1 }));
  let squash = 1, core = null, scaleNow = 1;
  function project(lens, t) {
    // A phone is taller than wide: there the galaxy opens up towards the reader.
    const { at, tilt: lean, roll, far } = SHAPES[lens] ?? SHAPES.orbit, g = ground(), disc = at === orbit, tilt = disc && narrow() ? 0.88 : lean;
    const R = (disc ? Math.max(g.w * 0.62, g.h * 0.92) : Math.min(g.w, g.h) * 0.42) * (1 + 0.5 * t * t), a = t * 0.85 + (disc ? 0.5 : 0), ca = Math.cos(a), sa = Math.sin(a), ct = Math.cos(tilt), st = Math.sin(tilt), cr = Math.cos(roll), sr = Math.sin(roll);
    const cx = g.x, cy = g.y - hero.scrollTop; squash = disc ? ct : 1; core = { x: cx, y: cy, R }; scaleNow = R;
    const open = opened(); lit = 1 - (1 - open) ** 3;
    for (let i = 0; i < N; i++) {
      let p = at[i]; const o = flat[i]; let x, y, z;
      if (open < 1) {
        // The nearer a cell stands to the heart, the sooner it is out.
        const out = 1 - (1 - clamp(open * 1.5 - 0.5 * Math.min(1, Math.hypot(p.x, p.y, p.z)), 0, 1)) ** 4, w = (1 - out) * WIND, cw = Math.cos(w) * out, sw = Math.sin(w) * out;
        shown[i] = Math.min(1, out * 1.4); p = disc ? { x: p.x * cw - p.y * sw, y: p.x * sw + p.y * cw, z: 0, s: p.s * mix(0.4, 1, out) } : { x: p.x * cw - p.z * sw, y: p.y * out, z: p.x * sw + p.z * cw, s: p.s * mix(0.4, 1, out) };
      }
      if (disc) { const u = p.x * ca - p.y * sa, v = p.x * sa + p.y * ca; x = u; y = v * ct; z = -v * st; } // lying down, its near edge towards the reader
      else { const u = p.x * ca - p.z * sa, v = p.x * sa + p.z * ca; x = u; y = p.y * ct - v * st; z = p.y * st + v * ct; }
      const k = far / (far - z); o.x = cx + R * k * (x * cr - y * sr); o.y = cy - R * k * (x * sr + y * cr); o.k = k; o.z = z; o.s = p.s * R * k * 0.5 * 0.86;
    }
    return flat;
  }
  // The story keeps places as shares of the window and moves them on a phone; both are undone here.
  const shares = () => { const { w, h } = view; return w < 760 ? { x: (x) => (x - w * 0.56) / (w * 0.95) + 0.5, y: (y) => (y - h * 0.57) / (h * 0.55) + 0.6 } : { x: (x) => x / w, y: (y) => y / h }; };
  const lanes = globalThis.__PULSE_LANES__;
  globalThis.__PULSE_LANES__ = (layouts, landscape) => {
    const next = [...(lanes?.(layouts, landscape) || layouts)]; if (document.body.classList.contains("read-mode")) return next;
    // Past the first chapter nothing shows the galaxy, so nothing works it out.
    const at = scenes.placed(); if ((at?.field ?? at)?.act > 0) return next;
    const { x, y } = shares(); next[0] = project(app.getState().lens, at?.field && at.act === 0 ? at.read : 0).map((p, i) => ({ x: x(p.x), y: y(p.y), z: p.z * 0.3, alpha: shown[i] })); return next;
  };
  // The words own their side: a cell fades before it reaches the end of the line it would run into, and
  // under the picture's own ground, where the figures and the lists begin.
  const LINES = ".type-line, .hero-note p, .pj-hero-actions";
  let lines = [], foot = 0;
  function measureWords() {
    const range = document.createRange(), top = hero.getBoundingClientRect().top - hero.scrollTop;
    lines = [...hero.querySelectorAll(LINES)].map((el) => { range.selectNodeContents(el); const box = el.getBoundingClientRect(), ink = [...range.getClientRects()]; return { from: box.top - top, to: box.bottom - top, right: Math.max(0, ...ink.map((r) => r.right)) }; });
    lines.forEach((line, i) => { if (lines[i + 1]) line.to = Math.max(line.to, lines[i + 1].from); });
  }
  const ease = (t) => soft(clamp(t, 0, 1));
  const seen = (x, y) => {
    let a = 1 - ease((y - foot + 70) / 90);
    for (const line of lines) { const up = Math.max(line.from - y, y - line.to, 0); if (up < 34) a = Math.min(a, ease(Math.max((x - line.right - 10) / 70, up / 34))); }
    // An arm on its way out never shows under words it stands beside.
    const last = lines.at(-1); if (opening && last && y > last.to && place.y < last.to) a = Math.min(a, ease((x - last.right + 60) / 70));
    return a;
  };
  const marksDrawn = globalThis.__PULSE_MARKS_DRAWN__;
  globalThis.__PULSE_MARKS_DRAWN__ = (points, s) => {
    if (!s.act) {
      const top = hero.scrollTop, g = ground(); if (!lines.length) measureWords(); foot = g.y + g.h / 2;
      for (const p of points) { p.r = Math.max(0.8, flat[p.index].s); p.a = seen(p.x, p.y + top) * shown[p.index]; }
    }
    marksDrawn?.(points, s);
  };

  /* ---- Lit by hand: a cell under the pointer lights the whole report ------ */
  let asked = -1, glow = 0, goal = 0, was = 0, raf = 0;
  const ask = (arm) => { if (arm === (goal ? asked : -1)) return; if (arm >= 0) asked = arm; goal = arm >= 0 ? 1 : 0; if (motionOff()) glow = goal; else if (!raf) { was = performance.now(); raf = requestAnimationFrame(step); } };
  function step(now) { const d = (now - was) / 220; was = now; glow = goal > glow ? Math.min(goal, glow + d) : Math.max(goal, glow - d); raf = glow === goal ? 0 : requestAnimationFrame(step); redraw(); }

  /* ---- The painting -------------------------------------------------------- */
  const [near, wide] = [document.createElement("canvas"), document.createElement("canvas")].map((c) => c.getContext("2d"));
  function bloom(ctx, strong = 1) {
    const from = ctx.canvas, layer = (pen, src, n) => { const c = pen.canvas, w = Math.max(1, Math.round(from.width / n)), h = Math.max(1, Math.round(from.height / n)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else pen.clearRect(0, 0, w, h); pen.imageSmoothingQuality = "medium"; pen.drawImage(src, 0, 0, w, h); };
    layer(near, from, 6); near.globalCompositeOperation = "source-atop"; near.fillStyle = "rgb(230 60 0 / .55)"; near.fillRect(0, 0, near.canvas.width, near.canvas.height); near.globalCompositeOperation = "source-over"; layer(wide, near.canvas, 26);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingQuality = "high"; ctx.globalAlpha = 0.42 * strong; ctx.drawImage(near.canvas, 0, 0, from.width, from.height); ctx.globalAlpha = 0.7 * strong; ctx.drawImage(wide.canvas, 0, 0, from.width, from.height); ctx.restore();
  }
  // Its name stands at the foot of the ground, on the side the picture is.
  function name(ctx) {
    const g = ground(), end = g.x + g.w / 2 - (narrow() ? 20 : 32), y = g.y + g.h / 2 - hero.scrollTop - 34;
    ctx.save(); ctx.globalAlpha = glow; ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#fff6e8"; ctx.font = `600 ${narrow() ? 14 : 16}px ${FONT}`; ctx.fillText(sources[asked].name, end, y - 22, g.w * 0.8);
    ctx.fillStyle = "#c9b8a8"; ctx.font = `500 13px ${FONT}`; ctx.fillText(`${totals[asked]} results in this report`, end, y); ctx.restore();
  }
  const FONT = getComputedStyle(document.body).fontFamily;
  const six = [0, 1, 2, 3, 4, 5].map((n) => [Math.cos((n * TAU) / 6), Math.sin((n * TAU) / 6)]);
  // 01 and 02: the same cells, standing upright in their columns and fields, in the ink that chapter gives them.
  function upright(ctx, points) {
    const ink = globalThis.__PULSE_INK__?.() ?? {}; ctx.lineWidth = 1;
    for (const p of points) {
      if (p.a < 0.015) continue; const r = p.missing ? p.r - 0.5 : p.r;
      if (p.missing) ctx.lineWidth = Math.min(1, r / 4.5); ctx.beginPath(); for (let n = 0; n < 6; n++) { const px = p.x + six[n][0] * r, py = p.y + six[n][1] * r; n ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.closePath(); ctx.globalAlpha = Math.min(1, p.a * 1.15);
      if (p.missing) { ctx.strokeStyle = `rgb(${ink.missingFor?.(p.id) ?? ink.missing ?? "168,105,61"})`; ctx.stroke(); } else { ctx.fillStyle = `rgb(${ink.markFor?.(p.id) ?? "255,122,26"})`; ctx.fill(); }
    }
    ctx.globalAlpha = 1; bloom(ctx, 0.8); return true;
  }
  globalThis.__PULSE_PAINT__ = (ctx, points, s) => {
    if (s.act === 1 || s.act === 2) return document.body.classList.contains("read-mode") ? false : upright(ctx, points);
    if (s.act || !core) return false;
    const lens = s.lens, disc = lens !== "sphere" && lens !== "helix", heart = ctx.createRadialGradient(0, 0, 0, 0, 0, 1), { x, y, R } = core;
    // The light in the middle, lying in the same plane; it is brightest as the picture opens.
    if (disc) { heart.addColorStop(0, `rgb(255 150 60 / ${mix(0.95, 0.55, lit)})`); heart.addColorStop(0.35, "rgb(255 96 10 / .2)"); heart.addColorStop(1, "rgb(160 40 0 / 0)"); ctx.save(); ctx.translate(x, y); ctx.rotate(0.2); ctx.scale(R * 0.62 * mix(0.2, 1, lit), R * 0.62 * squash * mix(0.2, 1, lit)); ctx.fillStyle = heart; ctx.fillRect(-1, -1, 2, 2); ctx.restore(); }
    ctx.lineWidth = 1;
    const paint = (p) => {
      if (p.a < 0.015) return; const i = p.index, mine = glow && slot[i] === asked, o = flat[i], back = disc ? clamp(0.62 + o.z * 0.45, 0.3, 1) : clamp(0.42 + o.z * 0.62, 0.16, 1);
      const r = p.r * (mine ? 1 + 0.35 * glow : 1), a = p.a * (mine ? 1 : back * mix(1, 0.22, glow)), wideAt = r * 1.12, high = r * (disc ? squash * 1.12 : 1.12);
      ctx.beginPath(); for (let n = 0; n < 6; n++) { const px = p.x + six[n][0] * wideAt, py = p.y + six[n][1] * high; n ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.closePath(); ctx.globalAlpha = a;
      if (kind[i]) { ctx.strokeStyle = mine ? "#ffe0c4" : "#a8693d"; ctx.stroke(); } else { ctx.fillStyle = mine && glow > 0.5 ? HOT : RAMP[Math.max(6, tint[i])]; ctx.fill(); }
    };
    if (disc) points.forEach(paint); else { for (const p of points) if (flat[p.index].z < 0) paint(p); for (const p of points) if (flat[p.index].z >= 0) paint(p); }
    ctx.globalAlpha = 1; bloom(ctx);
    ask(points.reduce((arm, p) => (p.hover ? slot[p.index] : arm), -1)); if (glow) name(ctx);
    return true;
  };
})();
