/* Site design: the journal shares the dashboard's cosmic system (docs/COSMIC.md;
   dark only), and its canvases draw with the same tokens through the checked __PULSE_INK__ seam. */
(() => {
  "use strict";
  const root = document.documentElement;
  const FONT = '"Inter Variable", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  // "r,g,b" ink mirroring the tokens in pulse/95-cosmic.css: lit ember marks,
  // the text's cream, the missing ink for evidence that was not recorded.
  // Modules add ink through the kit: per-cell ink (markFor), hollow missing
  // cells and their ink (missingFor), a mark's alpha (alphaFor), the
  // selection's cursor and quiet zones for canvas labels (seams S2-S4).
  const quiet = (x, y) => Boolean(globalThis.__PULSE_KIT__?.quietAt(x, y));
  let ink = Object.freeze({ mark: "255,138,34", fg: "243,233,220", missing: "168,153,138", line: "163,90,34", font: FONT, quiet });
  globalThis.__PULSE_INK__ = () => ink;
  globalThis.__PULSE_INK_SET__ = (next = {}) => {
    ink = Object.freeze({ ...ink, ...next });
    window.dispatchEvent(new Event("scroll")); // the story redraws on its next frame
  };

  // Motion: two sources ask for reduced motion, as in the dashboard — the
  // system setting and the dashboard's own Motion switch (stored as
  // "unibench-motion" and mirrored on the host page's <html data-motion>).
  // The switch is mirrored on this document's <html data-motion="reduced">,
  // where integration.css repeats the story's own reduced-motion rules, and
  // the story's scripts see it as a system request: its motion menu can only
  // reduce motion further, never override it. Every change, from either
  // source, is announced here as "unibench:motion".
  const MOTION_KEY = "unibench-motion";
  const REDUCE = /prefers-reduced-motion:\s*reduce/;
  const systemQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const nativeMatches = Object.getOwnPropertyDescriptor(MediaQueryList.prototype, "matches")?.get;
  const systemReduces = () => Boolean(nativeMatches ? nativeMatches.call(systemQuery) : systemQuery.matches);
  const switched = () => root.dataset.motion === "reduced";
  const hostRoot = () => {
    try { return window.parent !== window ? window.parent.document.documentElement : null; } catch { return null; }
  };
  function readSwitch() {
    // Inside the dashboard the host page's own mirror is the truth; it also
    // holds the switch when this browser cannot store it.
    const host = hostRoot();
    if (host) return host.dataset.motion === "reduced";
    try { return localStorage.getItem(MOTION_KEY) === "reduced"; } catch { return false; }
  }
  const announceMotion = () => window.dispatchEvent(new Event("unibench:motion"));
  function mirrorSwitch() {
    const next = readSwitch();
    if (next === switched()) return;
    if (next) root.dataset.motion = "reduced";
    else delete root.dataset.motion;
    announceMotion();
  }
  if (readSwitch()) root.dataset.motion = "reduced";
  if (nativeMatches) {
    // The story asked the system once, at start-up; its question now counts
    // the switch too. Every other media query answers as before.
    Object.defineProperty(MediaQueryList.prototype, "matches", {
      configurable: true,
      enumerable: true,
      get() {
        return nativeMatches.call(this) || (switched() && REDUCE.test(this.media));
      },
    });
  }
  globalThis.__PULSE_MOTION__ = {
    reduced: () => systemReduces() || switched(),
    system: systemReduces,
    switched,
  };
  systemQuery.addEventListener("change", announceMotion);
  // Another tab, or this page when it is opened on its own.
  window.addEventListener("storage", (event) => {
    if (event.key === MOTION_KEY || event.key === null) mirrorSwitch();
  });
  // The host page's switch, live. The host announces its own changes; its
  // attribute also follows other tabs. Both are released with this page.
  let watchedHost = null;
  function watchHost() {
    const host = hostRoot();
    if (!host || watchedHost) return;
    const hostWindow = window.parent;
    const observer = new MutationObserver(mirrorSwitch);
    observer.observe(host, { attributes: true, attributeFilter: ["data-motion"] });
    hostWindow.addEventListener("unibench:motion", mirrorSwitch);
    watchedHost = () => {
      observer.disconnect();
      try { hostWindow.removeEventListener("unibench:motion", mirrorSwitch); } catch { /* The host is gone. */ }
      watchedHost = null;
    };
  }
  watchHost();
  window.addEventListener("pagehide", () => watchedHost?.());
  window.addEventListener("pageshow", () => { watchHost(); mirrorSwitch(); });

  // Inter arrives after the journal sized its kinetic letters; measure again.
  document.fonts?.ready.then(() => window.dispatchEvent(new Event("resize")));
})();

/* Pulse kit: the one seam between this core and the per-area modules in
   /continuum/pulse/ (loaded in order at the end of this file). Modules read
   the story through it and subscribe to it; they never add body-wide
   observers or scroll schedulers of their own. Frozen before modules run. */
(() => {
  "use strict";
  const app = window.__CONTINUUM__;
  // pjInit: the reference's init succeeded (hook S8); data-ready now waits for load (§2.7).
  if (!app || document.body.dataset.pjInit !== "true") return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  // Events: sync (every scheduled frame), arrive (a chapter's arrival
  // starts), lift (the landing is shown), modules (the page is complete),
  // motion (data-pj-motion changed, from any of the four sources),
  // chosen (the reader made a selection of a kind), anchors. A late
  // subscriber may ask for the last detail of an event again.
  const listeners = new Map(), last = new Map();
  const on = (type, fn, { replay = false } = {}) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    if (replay && last.has(type)) fn(last.get(type));
    return () => listeners.get(type)?.delete(fn);
  };
  const emit = (type, detail = {}) => {
    last.set(type, detail);
    for (const fn of [...(listeners.get(type) || [])]) {
      try { fn(detail); } catch (error) { console.error(`Frontier Pulse module (${type}):`, error); }
    }
  };
  // Motion: IIFE 4's sync writes body[data-pj-motion] from all four sources
  // (system, dashboard switch, story menu, read mode), and every one of them
  // schedules a sync (unibench:motion, click, input, change). The kit
  // announces each change of the attribute once.
  let motionWas = null;
  on("sync", () => {
    const now = document.body.dataset.pjMotion || "on";
    if (now === motionWas) return;
    const first = motionWas === null;
    motionWas = now;
    if (!first) emit("motion", { off: now === "off" });
  });
  // One mutation observer for every module. watch(selector, fn) calls
  // fn(region) once per mutated region per batch, before the next paint.
  // Nodes a module owns ([data-pj-own]) never re-trigger it.
  const watchers = [];
  const owned = (node) => node?.nodeType === 1 && Boolean(node.closest("[data-pj-own]"));
  new MutationObserver((records) => {
    if (!watchers.length) return;
    const any = watchers.map((w) => w.selector).join(",");
    const hits = new Map();
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!target || owned(target) || !target.closest(any)) continue;
      if (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].every(owned)) continue;
      for (const w of watchers) {
        const region = target.closest(w.selector);
        if (region) (hits.get(w) || hits.set(w, new Set()).get(w)).add(region);
      }
    }
    for (const [w, regions] of hits)
      for (const region of regions) {
        try { w.fn(region); } catch (error) { console.error(`Frontier Pulse module (watch ${w.selector}):`, error); }
      }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  const watch = (selector, fn, { now = true } = {}) => {
    const w = { selector, fn };
    watchers.push(w);
    if (now) for (const region of $$(selector)) fn(region);
    return () => watchers.splice(watchers.indexOf(w), 1);
  };
  const reduced = () => globalThis.__PULSE_MOTION__.reduced();
  const motionOff = () =>
    reduced() || app.getState().motion === false || document.body.classList.contains("read-mode");
  const index = app.index;
  const pad = (n) => String(n).padStart(2, "0");
  const ordinal = (sourceId) =>
    pad((index.sourceOrder?.get(sourceId) ?? index.data.sources.findIndex((s) => s.id === sourceId)) + 1);
  // "1 Jun 2026", as the dashboard writes dates (en-GB, UTC). The months are
  // spelled out here because Chromium's en-GB short month for September is
  // "Sept", which no other date on the site uses.
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmtDate = (iso) => {
    if (!iso) return "Undated";
    const day = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(day.getTime())) return String(iso);
    return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
  };
  const current = () => {
    const state = app.getState(), act = Number(state.act) || 0;
    return { state, act, panel: $$(".panel")[act] || null };
  };
  // The evidence horizon: one resolver per chapter, returning a viewport y or null.
  // A chapter passed through settles by a few px (90-motion.css, pj-pace): an
  // anchor read off the screen meanwhile takes that back.
  const paceY = (panel) => parseFloat(getComputedStyle(panel).translate.split(" ")[1]) || 0;
  const anchors = new Map();
  const anchor = (act, resolve) => {
    anchors.set(act, resolve);
    emit("anchors", { act });
    return () => { anchors.delete(act); emit("anchors", { act }); };
  };
  // Quiet zones: canvas labels are not drawn under [data-pj-quiet] blocks of
  // the active chapter (the Semantic seam asks __PULSE_INK__().quiet).
  // They are measured where they rest. A chapter announces its arrival
  // while it is still rising into place, so a block measured then stood up
  // to 16 px low, and a label just above it (Absence's "[?] Original label
  // only" over its filter) printed across its top edge. The handoff's
  // travel (the panel's own translation, none at rest) is taken off, and
  // the zones are measured again once the arrival has ended (in case a
  // module laid its blocks out again meanwhile). A block's own transform
  // at rest is part of its layout and is kept.
  // A chapter at rest draws no more frames, so labels printed before a
  // zone moved would stay: a change asks the story for one frame.
  // A block still rising into place in its own arrival (or inside an
  // element that is) is read where that rise ends too. Every arrival ends
  // on no translation (spec §4.4), so the translation of an element with a
  // move under way is taken off; one at rest is not an arrival's and is
  // kept. The zones read at the arrival are then those read once it has
  // ended, and no canvas label appears or vanishes when it ends, after the
  // chapter has arrived.
  let quiet = [], quietKey = "";
  const rising = (el) => el.getAnimations().some((run) => run.playState === "running" &&
    (run instanceof CSSTransition
      ? /^(transform|translate|all)$/.test(run.transitionProperty)
      : Boolean(run.effect?.getKeyframes?.().some((k) => "transform" in k || "translate" in k))));
  const measureQuiet = () => {
    const panel = $(".panel.active");
    const dy = panel ? risen(getComputedStyle(panel)) : 0;
    quiet = !panel ? [] : $$("[data-pj-quiet]", panel)
      .map((el) => {
        let rise = dy;
        for (let node = el; node && node !== panel; node = node.parentElement)
          if (rising(node)) rise += risen(getComputedStyle(node));
        const r = el.getBoundingClientRect();
        return rise ? new DOMRect(r.left, r.top - rise, r.width, r.height) : r;
      })
      .filter((r) => r.width && r.height);
    // On a phone the first chapter's words and its field share one column: a
    // name printed there is struck through by the arcs around it, so none is.
    if (panel?.matches(".hero") && innerWidth <= 760) quiet.push(new DOMRect(0, 0, innerWidth, innerHeight));
    measureWords(panel, dy);
    const key = [...quiet, ...words].map((r) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`).join(" ");
    if (key === quietKey) return;
    quietKey = key;
    window.dispatchEvent(new Event("scroll")); // the story redraws on its next frame
  };
  // Words come before marks. Where the field is ground and not the chapter's
  // chart (every act but 1 and 2), a mark on its way under a word sinks out of
  // sight, over a soft edge, so no dot runs through a letter and no word
  // needs a halo: marks overlap in a ring, and a glimmer each still drew a line. Only its ink sinks: `lit` keeps the alpha it had, by which
  // the pointer still finds the cell and a chosen one keeps its crosshair.
  // When the chapter's words change, the marks rise and sink over HANDOVER ms.
  const WORDS = {
    0: ".eyebrow > *, .type-line, .hero-note p, .pj-hero-actions > *, .lens-switch, .pj-lens-caption, .hero-stats > *, .provider-orbit, .pj-legend-pager, .frontier-rail, .reactor-node.selected span",
    rest: ".eyebrow > *, h2, p, button, a, select, label, .pj-cmp-frame, .matrix-shell, .workflow-node, .pj-lw-lane > span, .trace-node, .workflow-details, .event-console, .scenario-output, .policy-panel",
  };
  const SINK = 0.015, SHORE = 14, HANDOVER = 240;
  let words = [], wordsWere = [], wordsAct = null, wordsAt = -HANDOVER;
  function measureWords(panel, dy) {
    const act = $$(".panel").indexOf(panel);
    if (act !== wordsAct) {
      if (wordsAct !== null && !motionOff()) [wordsWere, wordsAt] = [words, performance.now()];
      wordsAct = act;
    }
    words = act === 1 || act === 2 || !panel ? [] : [...$$(WORDS[act] || WORDS.rest, panel), ...(act ? [] : $$(".side-index"))]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width && r.height && r.bottom > 0 && r.top < innerHeight)
      .map((r) => ({ left: r.left - 6, right: r.right + 6, top: r.top - dy - 3, bottom: r.bottom - dy + 3 }));
  }
  const keepsUnder = (rects, p) => {
    let keep = 1;
    for (const r of rects) {
      const away = Math.max(r.left - p.x, p.x - r.right, r.top - p.y, p.y - r.bottom);
      if (away < SHORE) keep = Math.min(keep, away <= 0 ? SINK : SINK + (1 - SINK) * (away / SHORE));
      if (keep === SINK) break;
    }
    return keep;
  };
  const sinkWords = (points) => {
    const t = Math.min(1, (performance.now() - wordsAt) / HANDOVER);
    if (t === 1 && !words.length) return;
    for (const p of points) {
      const keep = keepsUnder(words, p);
      p.lit = p.a;
      p.a *= t < 1 ? keep + (keepsUnder(wordsWere, p) - keep) * (1 - t) : keep;
    }
    if (t < 1) requestAnimationFrame(() => window.dispatchEvent(new Event("scroll")));
  };
  let quietTimer = 0;
  const quietAt = (x, y) => quiet.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  // The field's marks are evidence too (law 2: a label never prints across
  // a mark). Where they stand as the chapter's chart, Origins' report
  // columns (or its landscape) and Absence's two fields, the story hands
  // over each frame it draws (hook H22) and the box each chart fills is
  // kept here, 4 px wide of its outermost marks: the story's canvas labels
  // (S4) are not drawn inside it, and the act-1 coverage lattice, a second
  // chart, is not drawn across it. This is not a quiet zone the reader can
  // lift (Layers' "Quiet labels" brings back labels behind text, not over
  // marks), and it is not the cursor's: a selected cell keeps its
  // crosshair on its own mark. A mark too faint to read (alpha .04 or
  // less: filtered out, or isolated away) does not widen it.
  // __PULSE_ON_MARKS__(x, y) asks about a point, (x0, y0, x1, y1) a box.
  let markBoxes = [];
  // Absence's scrolling region over its fields. On a short screen at a
  // desktop width (844 x 390, 926 x 428, 844 x 340, the studio) the field
  // band (measureBands, below) fills the room from the kinds line down to
  // the transport, or the part of it beside the claim, and what Absence
  // cannot rest in sight (the filter and its note; the claim too, until
  // Absence publishes where it rests it) waits whole below the transport,
  // in Absence's own scrolling region over that band.
  // Scrolled, by the reader or by Tab to the filter (focus scrolls it into
  // view), the region brought that text up onto the fields' marks (law 2).
  // While it is scrolled the fields give way: the act-2 marks, and the
  // frame around them (H23), fade out with the disclosure token (at once
  // where motion is off) and come back once the region is at its top
  // again, as a page scrolled back up shows its chart again. Only what is
  // drawn changes: the frame the modules read (getFrame) stays, so nothing
  // placed from it moves, and a mark that is not drawn is never picked. A
  // region that lies clear of the fields (a phone held sideways, where
  // they stand beside the title) changes nothing.
  let give = 0, giveTo = 0, giveRaf = 0, region = null, fieldKeep = 1;
  let noGround = () => false; // set once the bands below are defined
  const disclose = () => parseFloat(getComputedStyle(document.body).getPropertyValue("--motion-disclose")) || 200;
  const giveWay = () => {
    const stack = $(".panel.absence .pj-a-stack");
    const reading = document.body.classList.contains("read-mode");
    const scrolled = Boolean(stack?.hasAttribute("data-pj-scrolled")) && !reading;
    // Where act 2 has no ground for its fields (bandMap's none, a story
    // about 295 px tall), they give way over the whole chapter while it is
    // the current one, and come back as the reader leaves it (the morph
    // out starts from the fields).
    const none = !reading && Number(app.getState().act) === 2 && noGround();
    const box = none ? new DOMRect(0, 0, innerWidth, innerHeight) : scrolled ? stack.getBoundingClientRect() : null;
    const was = region;
    // (The last region is kept while the fields come back, so they fade in
    // over the place they left.)
    const to = box?.height > 0 ? 1 : 0;
    if (to) region = box;
    if (to === giveTo) {
      if (to && (region.top !== was?.top || region.bottom !== was?.bottom)) window.dispatchEvent(new Event("scroll"));
      return;
    }
    giveTo = to;
    cancelAnimationFrame(giveRaf);
    giveRaf = 0;
    if (motionOff()) {
      give = to;
      window.dispatchEvent(new Event("scroll")); // the story redraws on its next frame
      return;
    }
    const from = give, start = performance.now(), span = disclose();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, now - start) / span);
      give = from + (to - from) * (1 - (1 - t) ** 3);
      window.dispatchEvent(new Event("scroll"));
      giveRaf = t < 1 ? requestAnimationFrame(step) : 0;
    };
    giveRaf = requestAnimationFrame(step);
  };
  {
    const absence = $(".panel.absence");
    if (absence) new MutationObserver(giveWay).observe(absence, { attributes: true, subtree: true, attributeFilter: ["data-pj-scrolled"] });
  }
  window.addEventListener("resize", giveWay, { passive: true });
  on("sync", giveWay);
  globalThis.__PULSE_MARKS_DRAWN__ = (points, s) => {
    const charts = s.act === 1 ? 1 : s.act === 2 ? 2 : 0;
    fieldKeep = 1;
    if (!charts) {
      if (markBoxes.length) markBoxes = [];
      if (!document.body.classList.contains("read-mode")) sinkWords(points);
      return;
    }
    const measure = () => {
      const boxes = Array.from({ length: charts }, () => ({ left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }));
      for (const p of points) {
        if (!(p.a > 0.04)) continue;
        const b = boxes[charts === 2 && p.missing ? 1 : 0];
        if (p.x - p.r < b.left) b.left = p.x - p.r;
        if (p.x + p.r > b.right) b.right = p.x + p.r;
        if (p.y - p.r < b.top) b.top = p.y - p.r;
        if (p.y + p.r > b.bottom) b.bottom = p.y + p.r;
      }
      return boxes
        .filter((b) => b.right >= b.left)
        .map((b) => ({ left: b.left - 4, right: b.right + 4, top: b.top - 4, bottom: b.bottom + 4 }));
    };
    // (A chapter with no ground for its fields starts giving way on its
    // first frame, not at the next sync: under reduced motion they had stood
    // across the words for about 0.4 s.)
    if (charts === 2 && !giveTo && noGround()) giveWay();
    markBoxes = measure();
    const r = charts === 2 && give > 0 ? region : null;
    if (r && markBoxes.some((b) => b.left <= r.right && b.right >= r.left && b.top <= r.bottom && b.bottom >= r.top)) {
      fieldKeep = 1 - give;
      for (const p of points) p.a *= fieldKeep;
      markBoxes = measure();
    }
  };
  globalThis.__PULSE_ON_MARKS__ = (x0, y0, x1 = x0, y1 = y0) =>
    markBoxes.length > 0 && !document.body.classList.contains("read-mode") &&
    markBoxes.some((r) => x0 <= r.right && x1 >= r.left && y0 <= r.bottom && y1 >= r.top);
  on("arrive", () => {
    measureQuiet();
    clearTimeout(quietTimer);
    quietTimer = setTimeout(measureQuiet, 900); // the arrival's designed end (800 ms), and a frame
  });
  on("anchors", measureQuiet);
  window.addEventListener("resize", measureQuiet, { passive: true });
  // Origins on phones (hook H18): the report columns stand below the
  // chapter's heading, however many lines it takes at this size: below the
  // deck paragraph, or, where Origins has let the deck give way (a phone
  // held sideways: data-pj-o-deck-off), below the title, or, where the title
  // has given way too (568 x 320: data-pj-o-kicker-off), below the folio
  // row. A part that has given way is not shown, and the columns fitted
  // under it stood about 8 px tall in an empty chapter. Those attributes
  // follow where Origins' stack starts, never the columns' heights, so this
  // reading cannot feed back into them.
  // Its foot is measured where it rests: every translation between it and
  // the panel is taken off (the handoff's travel, the deck's own rise), so
  // a reading taken mid-arrival equals one taken at rest, and the columns
  // stand where reduced motion puts them. It is read before the chapter is
  // ever drawn (once the modules have set their type, and again on a
  // resize or when the fonts arrive; the panel is laid out for that one
  // reading if it is skipping rendering), again whenever the chapter
  // arrives or lays out, and when Origins changes what gives way. The story
  // reads it (px, with an 8 px gap) on every frame it draws; a change is
  // drawn at once.
  const risen = (style) => {
    let dy = style.transform === "none" ? 0 : new DOMMatrixReadOnly(style.transform).m42;
    const [, ty] = style.translate === "none" ? [] : style.translate.split(" ");
    if (ty?.endsWith("px")) dy += parseFloat(ty);
    return dy;
  };
  // Runs read(panel) with the panel laid out, even while it skips rendering.
  const laidOut = (panel, read) => {
    const skipped = !panel.classList.contains("active") && !panel.hasAttribute("data-pj-live");
    const was = panel.style.contentVisibility;
    if (skipped) panel.style.contentVisibility = "visible";
    try { return read(); } finally { if (skipped) panel.style.contentVisibility = was; }
  };
  // The part of Origins' heading shown last above its columns on phones.
  const originsHead = (panel) => panel.hasAttribute("data-pj-o-kicker-off") ? $(":scope > .eyebrow", panel)
    : panel.hasAttribute("data-pj-o-deck-off") ? $(".section-heading h2", panel)
    : $(".section-heading > p", panel);
  const measureOrigins = () => {
    const panel = $(".panel.origins");
    if (!panel || innerWidth > 760 || document.body.classList.contains("read-mode")) return;
    const part = originsHead(panel);
    if (!part) return;
    const bottom = laidOut(panel, () => {
      const box = part.getBoundingClientRect();
      if (!box.height) return null;
      let y = box.bottom;
      for (let node = part; node; node = node === panel ? null : node.parentElement) y -= risen(getComputedStyle(node));
      return y;
    });
    if (bottom === null) return;
    const top = Math.round(bottom) + 8;
    if (top === globalThis.__PULSE_ORIGINS_TOP__) return;
    globalThis.__PULSE_ORIGINS_TOP__ = top;
    window.dispatchEvent(new Event("scroll")); // the story redraws on its next frame
  };
  on("modules", () => queueMicrotask(measureOrigins)); // once every module has answered
  on("arrive", ({ act }) => { if (act === 1) measureOrigins(); });
  on("anchors", ({ act }) => { if (act === 1) measureOrigins(); });
  window.addEventListener("resize", measureOrigins, { passive: true });
  document.fonts?.ready.then(measureOrigins);
  // The chapter rail's lane (hook H21). From 761 px the rail is a column of
  // controls fixed at the left edge, and the story laid Origins' report
  // columns from 4.5% of the width and Absence's fields from 5.5%: column
  // [01] stood under the rail up to 1440 px, the numeric field up to about
  // 1280. A control is never drawn over (law 2), so while the rail shows,
  // each of those two layouts is drawn in a narrower lane: one linear map
  // that keeps its right end and moves its first mark 13 px clear of the
  // rail (8 px of air, plus a selected mark's 5 px radius; a plain mark's
  // 2 px parallax fits inside that). Every pitch keeps its proportion, so
  // the two Absence fields keep one pitch and their areas their counts
  // (H11), and the frame the modules read (getFrame) is the lane's, so
  // their labels follow it. Where the layout already clears the rail
  // (wide screens), and in Origins' landscape, which starts well clear of
  // it and is matched by its own buttons, nothing changes.
  let lane = 0;
  const measureLane = () => {
    const rail = $(".side-index");
    const box = rail?.getBoundingClientRect();
    // A column at the left edge; in the studio the rail is a row of tabs
    // above the story, clear of every field.
    const shows = innerWidth > 760 && box?.width > 0 && box.height > box.width && box.right < innerWidth / 3;
    const next = shows ? Math.ceil(box.right) + 13 : 0;
    if (next === lane) return;
    lane = next;
    window.dispatchEvent(new Event("scroll")); // the story redraws on its next frame
  };
  // The same seam fits the two charts into the height they have (law 2:
  // no mark under a letter; §1.7: a whole focus ring), where the story's
  // own layout does not. The story stands act 1's columns on a baseline at
  // 73% of the height and starts act 2's fields at 54%, whatever the
  // height. On a short screen at a desktop width (844 x 340, the studio's
  // 844 x 328, 780-926 x 360-428) that put the columns' tallest reports
  // across the chapter's title and left 14-25 px under their baseline, so a
  // focused report row in Origins' index showed only its middle; and up to
  // about 500 px tall (900 x 500) it ran both of Absence's fields under the
  // numerals, the split and the kinds line. There, and only where the
  // story's own place fails, the band moves:
  // - act 1 (the columns view): the baseline rises until the horizon (the
  //   baseline + 3 px) stands 48 px above the transport, room for one whole
  //   40 px row and its ring, and every column scales alike (as H18 does
  //   on phones) so the tallest stays 4 px under the title's box;
  // - act 2: both fields start 8 px under the foot of the numerals' block
  //   (.coverage-labels, which ends with the kinds line) and scale alike to
  //   end 8 px above the transport, so they keep one pitch and their areas
  //   their counts (H11); where Absence rests its thesis in that room (its
  //   published box, absenceRest below), they start under it or, where
  //   that leaves them under 24 px (every height up to about 430), stand
  //   beside it; and where even the kinds line leaves them under 12 px (a
  //   story about 295 px tall), they keep the story's own place, lifted
  //   clear of the transport.
  // On a phone held sideways (below 760 px, wider than tall) the story maps
  // act 2 lower and flatter (y' = 0.6y + 0.19h) and its fields stood across
  // the chapter's title: there they stand beside the title instead
  // (asideBand, below), in the story's own map (so the drawn fields land
  // there).
  // Each map is linear, applied to the layout before a frame is assembled,
  // so the handoff morphs into it and getFrame() is the band's: the
  // modules' labels, horizon and placements follow the drawn marks. Heights
  // stay in proportion to each report's cells, down to 5% where a screen is
  // shortest. The 1440 x 900, 1024 x 768 and every taller picture is the
  // story's own, unchanged (its places already clear the text there).
  // Measured where everything rests (the handoff's travel and any arrival
  // under way taken off), never per frame.
  let bands = { 1: null, 2: null };
  const restFoot = (el, panel) => {
    const box = el?.getBoundingClientRect();
    if (!box?.height) return null;
    let dy = risen(getComputedStyle(panel));
    for (let node = el; node && node !== panel; node = node.parentElement)
      if (rising(node)) dy += risen(getComputedStyle(node));
    return box.bottom - dy;
  };
  // Act 2 on a phone held sideways (568-760 x 320-430). Nothing under the
  // chapter's title can hold the fields there: Absence keeps its filter
  // right under the title, or, where that would run into the transport,
  // leads its scrolling region with it there, and the region's slot shows
  // the numerals and the claim once it is scrolled. A band squeezed between
  // the title and the transport stood 4-18 px tall, under that text once
  // scrolled, and at 375-390 px tall it fell under the transport itself
  // (667 x 375: fields at 320-323, transport at 314). Beside the title
  // there is ground: from 24 px right of its longest line to the text edge,
  // and from 12 px under the folio rule down to the title's last baseline
  // (667 x 375: 325-640 x 176-265). The two fields stand there as the
  // chapter's figure, both at one pitch (one map in x and one in y), so
  // their areas keep their counts (H11). Absence places nothing of its own
  // above the title's foot on a phone, and nothing from this band, so the
  // reading cannot feed back into it. Where a screen leaves too little room
  // beside the title, the fields stand under it (and under a filter that
  // rests there whole), never past the transport; with no room there
  // either, they keep the story's place.
  const asideBand = (absence, floor, W, H) => {
    const title = $(".absence-title", absence), folio = $(":scope > .eyebrow", absence);
    const foot = restFoot(title, absence), rule = restFoot(folio, absence);
    if (foot === null) return null;
    // The title's longest line: its words, not its block box.
    let right = -Infinity;
    const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const q of range.getClientRects()) if (q.width > 1 && q.right > right) right = q.right;
    }
    const panel = absence.getBoundingClientRect();
    const end = panel.right - (parseFloat(getComputedStyle(absence).paddingRight) || 0);
    if (rule !== null && Number.isFinite(right)) {
      // (2 px inside the edge: a mark is drawn 2 px wide about its centre.)
      const aside = { H, W, aside: true, left: right + 24, right: end - 2, top: rule + 12, bottom: foot - 4, drawn: W < 760 };
      if (aside.right - aside.left >= 160 && aside.bottom - aside.top >= 36) return aside;
    }
    const filter = restFoot($(".filter-row", absence), absence);
    const whole = filter !== null && filter <= floor;
    const minTop = Math.max(foot, whole ? filter : -Infinity) + 8, maxBottom = floor - 8;
    return maxBottom - minTop >= 12 ? { H, minTop, maxBottom, drawn: W < 760 } : null;
  };
  // Absence's thesis at rest (orchestrator's ruling, 21 Oct): on a short
  // screen at a desktop width "Unknown is not zero. Not recorded is not a
  // failure." rests in sight in Absence's low region, under the kinds line,
  // and the fields take the room left. Absence alone knows what it rests
  // there, so it publishes that box (__PULSE_ABSENCE_REST__(): viewport px
  // at rest, { top, bottom, left, right }, or null where it does not use its
  // low region). It is read from its own type and the numerals' block, never
  // from where the fields are drawn, so this reading cannot feed back into
  // it. Until Absence publishes it the band keeps the room under the kinds
  // line, and the claim waits in Absence's scrolling region as before.
  const absenceRest = () => {
    let r = null;
    try { r = globalThis.__PULSE_ABSENCE_REST__?.() ?? null; } catch { r = null; }
    if (!r || ![r.top, r.bottom, r.left, r.right].every(Number.isFinite) || !(r.bottom > r.top)) return {};
    return { restTop: r.top, restBottom: r.bottom, restLeft: r.left, restRight: r.right };
  };
  const measureBands = () => {
    const next = { 1: null, 2: null };
    const W = innerWidth, H = innerHeight;
    const origins = $(".panel.origins"), absence = $(".panel.absence");
    // From layout: in a scroll scene the transport slides under the edge.
    const foot = $(".transport"), floor = foot && getComputedStyle(foot).position === "fixed" ? foot.offsetTop : foot?.getBoundingClientRect().top;
    if (!document.body.classList.contains("read-mode") && floor > 0 && origins && absence) {
      if (W > 760) {
        const title = laidOut(origins, () => restFoot($(".section-heading h2", origins), origins));
        if (title !== null) next[1] = { H, maxBase: floor - 48 - 3, minTop: title + 4 };
        const labels = laidOut(absence, () => restFoot($(".coverage-labels", absence), absence));
        // The claim's two lines (its own line height, never its laid-out
        // box, which follows the arrangement this band leads to).
        const claim = $(".gap-footer > p", absence);
        const lh = claim ? parseFloat(getComputedStyle(claim).lineHeight) || 0 : 0;
        if (labels !== null) {
          const panel = absence.getBoundingClientRect(), pad = getComputedStyle(absence);
          next[2] = {
            H, W, minTop: labels + 8, maxBottom: floor - 8, floor, claim: 2 * lh,
            start: Math.max(panel.left + (parseFloat(pad.paddingLeft) || 0), lane), end: panel.right - (parseFloat(pad.paddingRight) || 0),
            ...absenceRest(),
          };
        }
      } else {
        // Exactly 760 px wide the page takes its phone layout (max-width:
        // 760px) while the story keeps its desktop places (it maps below
        // 760 only): act 1's columns stood across the title (760 x 400) or
        // the deck (760 x 1000), and act 2's fields across the title, its
        // number and the filter. There the columns fit under the heading
        // part shown last, as H18 fits them below 760, on a baseline that
        // leaves the room under it a short desktop leaves, in the story's
        // own (desktop) units.
        if (W === 760) {
          const head = laidOut(origins, () => restFoot(originsHead(origins), origins));
          if (head !== null) next[1] = { H, maxBase: floor - 48 - 3, minTop: head + 8 };
        }
        if (W > H) next[2] = laidOut(absence, () => asideBand(absence, floor, W, H));
      }
    }
    const key = (b) => (b ? Object.values(b).map((v) => (typeof v === "number" ? Math.round(v) : v)).join(",") : "");
    if (key(next[1]) === key(bands[1]) && key(next[2]) === key(bands[2])) return;
    bands = next;
    giveWay();
    window.dispatchEvent(new Event("scroll")); // the story redraws on its next frame
  };
  // One pass over a layout: its extent in y (px at the measured height)
  // and in x (a fraction of the width), and the foot of its cells without
  // a number (act 2's shorter field).
  const extents = new WeakMap();
  const extentOf = (layout, H) => {
    let e = extents.get(layout);
    if (!e) {
      const obs = index.data.observations;
      let y0 = Infinity, y1 = -Infinity, m1 = -Infinity, x0 = Infinity, x1 = -Infinity;
      layout.forEach((p, i) => {
        if (p.y < y0) y0 = p.y;
        if (p.y > y1) y1 = p.y;
        if (p.x < x0) x0 = p.x;
        if (p.x > x1) x1 = p.x;
        if (obs[i]?.value === null && p.y > m1) m1 = p.y;
      });
      extents.set(layout, (e = { y0, y1, m1, x0, x1 }));
    }
    return { y0: e.y0 * H, y1: e.y1 * H, m1: e.m1 * H, x0: e.x0, x1: e.x1 };
  };
  // The story's frame around act 2's two fields (H23) runs from 4.5% to 95%
  // of the width, a little wider than their marks.
  const FRAME_X0 = 0.045, FRAME_X1 = 0.95;
  // The band's map for a layout, as y' = a + b·y in the layout's own
  // (fractional) units (and, beside the title, x' = ax + bx·x too), or null
  // where the story's own place clears.
  const bandMap = (act, layout) => {
    const band = bands[act];
    if (!band || !layout?.length) return null;
    const { H } = band;
    const { y0, y1, m1, x0, x1 } = extentOf(layout, H);
    if (!(y1 > y0)) return null;
    // On a phone the story draws y as 0.6y + 0.19h: the band is placed in
    // drawn px and turned back into the story's units.
    const toDrawn = band.drawn ? (y) => 0.6 * y + 0.19 * H : (y) => y;
    const fromDrawn = band.drawn ? (d) => (d - 0.19 * H) / 0.6 : (d) => d;
    const d0 = toDrawn(y0), d1 = toDrawn(y1);
    let t0, t1;
    if (band.aside) {
      // Beside the title: the fields' right end at the text edge and their
      // top 12 px under the folio rule, each axis scaled alike for both
      // fields (in y up to twice the story's own height, never more).
      // The x map fits the story's frame around them (H23), not only their
      // marks, so that frame ends at the text edge too (at 740 x 360 its
      // corner had run 37 px past the last cell, past the edge).
      const X0 = Math.min(x0, FRAME_X0), X1 = Math.max(x1, FRAME_X1);
      if (!(X1 > X0)) return null;
      const bx = Math.min(1, (band.right - band.left) / ((X1 - X0) * band.W));
      const ky = Math.min(2, (band.bottom - band.top) / (d1 - d0));
      (t0 = band.top), (t1 = band.top + (d1 - d0) * ky);
      const u0 = fromDrawn(t0) / H, u1 = fromDrawn(t1) / H;
      const b = (u1 - u0) / ((y1 - y0) / H);
      return { a: u0 - (y0 / H) * b, b, ax: band.right / band.W - bx * X1, bx };
    }
    if (act === 1) {
      // Never across the title: where the room under it holds less than
      // the columns' least height (8 px) and the index's 48 px together (a
      // story under about 300 px tall: the studio in an 844 x 340 window
      // gives it 844 x 278), the index's room gives first, as its region
      // scrolls, and the columns stand 8 px tall under the title's foot.
      const base = Math.max(Math.min(d1, band.maxBase), Math.min(d1, band.minTop + 8));
      const k = Math.min(1, Math.max(0.05, (base - band.minTop) / (d1 - d0)));
      if (base === d1 && k === 1) return null;
      (t1 = base), (t0 = base - (d1 - d0) * k);
    } else {
      // The story's own place, wherever it clears the text above and the
      // transport below (800 x 600, 1024 x 768 and every taller size).
      if (d0 >= band.minTop && d1 <= band.maxBottom) return null;
      const top = Math.max(d0, band.minTop);
      // Never past the transport, and never across the chapter's words.
      // Where the room under the kinds line holds less than 12 px (a story
      // about 295 px tall or less: the studio in an 844-1280 x 340 window
      // gives it 844 x 278), a band started there was drawn wholly under the
      // transport, and the story's own place lay across the title's second
      // line, both numerals and their names and the kinds line (96 glyphs on
      // marks at 844 x 278). There is no ground for the fields at all, so
      // they keep the story's place in the frame the modules read (Absence
      // lays its words out as it always has there) but give way where they
      // are drawn (none: giveWay, above), as they do while Absence's region
      // is scrolled over them, with their frame and no share line. The
      // chapter keeps both counts in words (1,664 and 358, each named) and
      // the kinds line, so nothing it says is lost; the fields come back on
      // any taller screen.
      if (band.maxBottom - top < 12) return { a: 0, b: 1, none: true };
      let bottom = band.maxBottom;
      // Where the room allows, the fields leave the chapter's claim its
      // place beside them (§6.2): under the field of cells without a
      // number (its foot is the band's share m), 20 px under it and 8 px
      // above the transport, with the chapter's note under the numeric
      // field (Absence keeps it 9 px clear of the marks and 10 px above the
      // transport: the numeric field ends 54 px above it, a few px spare).
      // That is how 900 x 500 reads, as every taller size does. Where it
      // would leave the fields under 40 px (heights up to about 430), they
      // take the whole room instead and the claim waits below, in
      // Absence's own scrolling region.
      const m = d1 > d0 && m1 > y0 ? (toDrawn(m1) - d0) / (d1 - d0) : 1;
      let roomed = false;
      if (band.claim && !band.drawn) {
        const beside = Math.min((band.floor - 8 - 20 - 4 - band.claim - top) / m, band.floor - 54 - top);
        if (beside >= 40) (bottom = Math.min(bottom, top + beside)), (roomed = true);
      }
      // Shorter (heights up to about 430), the parts Absence keeps in sight
      // under the kinds line (its published box, above) come first: the
      // fields start 8 px under them where that leaves them 24 px or more,
      // and otherwise stand beside them, in the same low region, on the
      // side with more room (200 px at least), both fields under one map in
      // x and one in y, so their areas keep their counts (H11). Beside, they
      // keep the whole height under the kinds line, the height they would
      // have filling it (844 x 340: 19 px), so the thesis costs them width,
      // never height, down to the 12 px least height used below. With
      // neither, they fill the room under the kinds line and the claim
      // waits below.
      if (!roomed && Number.isFinite(band.restBottom)) {
        const under = band.restBottom + 8;
        if (band.maxBottom - under >= 24) {
          const k = Math.min(1, (band.maxBottom - under) / (d1 - d0));
          (t0 = under), (t1 = under + (d1 - d0) * k);
          const u0 = fromDrawn(t0) / H, u1 = fromDrawn(t1) / H;
          const b = (u1 - u0) / ((y1 - y0) / H);
          return { a: u0 - (y0 / H) * b, b };
        }
        const X0 = Math.min(x0, FRAME_X0), X1 = Math.max(x1, FRAME_X1);
        const right = { left: band.restRight + 24, right: band.end - 2 };
        const left = { left: band.start + 2, right: band.restLeft - 24 };
        const side = right.right - right.left >= left.right - left.left ? right : left;
        if (side.right - side.left >= 200 && band.maxBottom - top >= 12 && X1 > X0) {
          const bx = Math.min(1, (side.right - side.left) / ((X1 - X0) * band.W));
          const k = Math.min(1, (band.maxBottom - top) / (d1 - d0));
          (t0 = top), (t1 = top + (d1 - d0) * k);
          const u0 = fromDrawn(t0) / H, u1 = fromDrawn(t1) / H;
          const b = (u1 - u0) / ((y1 - y0) / H);
          const ax = side === right ? side.right / band.W - bx * X1 : side.left / band.W - bx * X0;
          return { a: u0 - (y0 / H) * b, b, ax, bx };
        }
      }
      const k = Math.min(1, Math.max(0.05, (bottom - top) / (d1 - d0)));
      if (top === d0 && k === 1) return null;
      (t0 = top), (t1 = top + (d1 - d0) * k);
    }
    const u0 = fromDrawn(t0) / H, u1 = fromDrawn(t1) / H;
    const b = (u1 - u0) / ((y1 - y0) / H);
    return { a: u0 - (y0 / H) * b, b };
  };
  const laned = new WeakMap();
  const fit = (layout, a, map) => {
    const key = `${a}|${map ? `${map.a},${map.b},${map.ax ?? ""},${map.bx ?? ""}` : ""}`;
    const kept = laned.get(layout);
    if (kept?.key === key) return kept.out;
    let x0 = Infinity, x1 = -Infinity;
    for (const p of layout) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; }
    const k = a && x0 < a && x1 > a ? (x1 - a) / (x1 - x0) : 1;
    // A map in x (beside the title, on a phone: no rail there) replaces the
    // lane's.
    const fx = map?.bx !== undefined ? (x) => map.ax + map.bx * x : k === 1 ? (x) => x : (x) => x1 - (x1 - x) * k;
    const out = k === 1 && !map ? layout : layout.map((p) => ({ ...p, x: fx(p.x), y: map ? map.a + map.b * p.y : p.y }));
    laned.set(layout, { key, out });
    return out;
  };
  let fieldLayout = null;
  noGround = () => Boolean(fieldLayout && bandMap(2, fieldLayout)?.none);
  globalThis.__PULSE_LANES__ = (layouts, landscape) => {
    fieldLayout = layouts?.[2] || fieldLayout;
    if ((!lane && !bands[1] && !bands[2]) || !innerWidth || !layouts?.[2]) return layouts;
    const a = lane / innerWidth;
    const out = [...layouts];
    if (!landscape) out[1] = fit(layouts[1], a, bandMap(1, layouts[1]));
    const field = bandMap(2, layouts[2]);
    out[2] = fit(layouts[2], a, field?.none ? null : field);
    return out;
  };
  // Act 2's band for the story's frame around its two fields (hook H23):
  // a story y (a fraction of the height) to where it is drawn, in px, so
  // the frame follows the fields it frames; null where the fields stand in
  // the story's own place (the frame is then the story's own).
  // Its .missing is the foot of the field of cells without a number (a
  // story y): the story's frame around that field ran down to the numeric
  // field's foot, the height both fields once shared, and in a fitted band
  // that is where Absence sets its claim, under the shorter field (900 x
  // 500: the frame's corner crossed "Unknown"). There the frame closes on
  // the field's own last row instead.
  // Beside the title on a phone held sideways, .x maps a story x (a
  // fraction of the width) to where it is drawn, in px, as the fields' x
  // map does (null elsewhere: x is the story's own). .keep is how much of
  // the fields is drawn while Absence's scrolled region gives way over
  // them (1 at rest; 0 where they give way for want of ground, bandMap's
  // none), so the frame goes with its fields.
  globalThis.__PULSE_FIELD_BAND__ = () => {
    const map = fieldLayout && bandMap(2, fieldLayout);
    if (!map) return null;
    const H = innerHeight, W = innerWidth;
    const fy = bands[2]?.drawn ? (v) => 0.6 * (map.a + map.b * v) * H + 0.19 * H : (v) => (map.a + map.b * v) * H;
    const m1 = extents.get(fieldLayout)?.m1;
    fy.missing = Number.isFinite(m1) ? m1 : null;
    fy.x = map.bx !== undefined ? (v) => (map.ax + map.bx * v) * W : null;
    fy.keep = fieldKeep;
    return fy;
  };
  on("modules", () => queueMicrotask(() => { measureLane(); measureBands(); }));
  on("motion", () => { measureLane(); measureBands(); }); // reading mode can take the rail away
  on("arrive", ({ act }) => { if (act === 1 || act === 2) measureBands(); });
  // Reading mode on or off. Where motion is already off (the system
  // setting, the dashboard switch, the story's menu), leaving reading mode
  // changes no motion state and starts no arrival, so neither of those
  // measured again: the bands stayed null and the fields went back across
  // the numerals, the split and the kinds line until the next resize. The
  // change is caught on the sync that applies it (before Absence lays the
  // chapter out again from the drawn frame), and the parts are measured
  // once more on the next frame and after the chrome's refit, as after a
  // resize.
  let readWas = document.body.classList.contains("read-mode"), bandTimer = 0;
  on("sync", () => {
    const read = document.body.classList.contains("read-mode");
    if (read === readWas) return;
    readWas = read;
    const all = () => { measureLane(); measureOrigins(); measureBands(); giveWay(); };
    all();
    requestAnimationFrame(all);
    clearTimeout(bandTimer);
    bandTimer = setTimeout(all, 160);
  });
  // Once now, and again when the story has measured its kinetic letters
  // (80 ms after the last resize).
  window.addEventListener("resize", () => {
    measureLane();
    measureBands();
    clearTimeout(bandTimer);
    bandTimer = setTimeout(measureBands, 160);
  }, { passive: true });
  document.fonts?.ready.then(() => { measureLane(); measureBands(); });
  // The story sizes each kinetic letter of a title to its glyph (a width in
  // px) 80 ms after the last resize (later on a loaded machine), and until
  // then every letter keeps the old size's width: Absence's title measured
  // in between, on the way from 1440 x 900 down to 740 x 360, reached 471 px
  // instead of 301, so the fields beside it began 170 px too far right, or
  // found no room there and fell back to the story's place, and nothing
  // measured them again. Whenever a letter of Absence's or Origins' title
  // takes another width, both are measured again on the next frame.
  if (typeof ResizeObserver === "function") {
    let letterRaf = 0;
    const lettered = new ResizeObserver(() => {
      cancelAnimationFrame(letterRaf);
      letterRaf = requestAnimationFrame(() => { measureOrigins(); measureBands(); });
    });
    on("modules", () => queueMicrotask(() => {
      for (const letter of $$(".panel.absence .absence-title .kinetic-letter, .panel.origins .section-heading h2 .kinetic-letter")) lettered.observe(letter);
    }));
  }
  // What Origins lets give way moves the parts these two measure.
  {
    const watched = [".panel.origins", ".panel.absence"].map((s) => $(s)).filter(Boolean);
    const moved = new MutationObserver(() => { measureOrigins(); measureBands(); });
    for (const panel of watched)
      moved.observe(panel, { attributes: true, attributeFilter: ["data-pj-o-deck-off", "data-pj-o-kicker-off", "data-pj-a-phone"] });
  }
  // Choices. Amber marks a selection only once the reader has made it
  // (.cache/design/SPEC.md §0: no default cursor on load). A kind is chosen
  // when the reader activates one of its controls, when a trusted input is
  // followed by a change of its value (a canvas pick, a keyboard step), or
  // when the entry URL named it (a cell other than its report's first).
  // Written to body[data-pj-chosen] (space-separated) and announced once.
  const KINDS = {
    cell: { value: (s) => s.cell || "", controls: "[data-ob]" },
    report: { value: (s) => s.report || "", controls: "[data-source], [data-map-source], #report-select" },
    release: { value: () => $("#frontier-rail > button.selected")?.dataset.frontierSelect || "", controls: "[data-frontier-select]" },
    bin: { value: (s) => String(s.bin ?? ""), controls: "[data-bin]" },
  };
  const chosenKinds = new Set();
  const choose = (kind) => {
    if (chosenKinds.has(kind)) return;
    chosenKinds.add(kind);
    document.body.dataset.pjChosen = [...chosenKinds].join(" ");
    emit("chosen", { kind, kinds: [...chosenKinds] });
  };
  const snapshot = () => {
    const state = app.getState();
    return Object.fromEntries(Object.entries(KINDS).map(([kind, d]) => [kind, d.value(state)]));
  };
  let before = null;
  for (const type of ["pointerdown", "keydown", "input", "change"])
    document.addEventListener(type, (event) => {
      if (!event.isTrusted) return;
      before ??= snapshot();
      const activates = type !== "keydown" || /^(Enter| |Arrow)/.test(event.key);
      for (const [kind, d] of Object.entries(KINDS)) if (activates && event.target?.closest?.(d.controls)) choose(kind);
    }, true);
  on("sync", () => {
    if (!before) return;
    const now = snapshot();
    for (const kind of Object.keys(KINDS)) if (now[kind] !== before[kind]) choose(kind);
    before = null;
  });
  {
    const entry = new URLSearchParams(String(globalThis.__PULSE_ENTRY__ || "").replace(/^#/, ""));
    const state = app.getState();
    if (entry.get("cell") && entry.get("cell") === state.cell && state.cell !== index.bySource.get(state.report)?.[0]?.id) choose("cell");
  }
  const kit = {
    app, index, $, $$, make, on, emit, watch, current, reduced, motionOff, ordinal, fmtDate, quietAt, measureQuiet,
    chosen: (kind) => chosenKinds.has(kind),
    registry: JSON.parse($("#frontier-data").textContent),
    inWorkspace: new URLSearchParams(location.search).get("mode") === "workspace",
    hosted: window.parent !== window,
    // Tokens resolve on body: .pulse-enhanced (body) overrides some of :root's.
    token: (name) => getComputedStyle(document.body).getPropertyValue(name).trim(),
    anchor, anchors: () => anchors, paceY,
    surface: (el) => (el.classList.add("pj-surface"), el),
    own: (el) => (el.setAttribute("data-pj-own", ""), el),
    // A region that scrolls: by itself, or carried by the page's own scroll (touch, scenes.js).
    scrolls: (el) => el.hasAttribute("data-one-scroll") || /auto|scroll/.test(getComputedStyle(el).overflowY),
    cohort: () => globalThis.__UB_COHORT__ || null,
    ink: (next) => globalThis.__PULSE_INK_SET__?.(next),
    provide: (extra) => Object.assign(kit, extra),
  };
  // One cell of evidence, as the dashboard draws it (components/evidence/EvidenceMark.tsx):
  // filled = a number, hollow = not reported, dashed = plotted without a number, slashed =
  // not applicable, dotted = no captured cell. The outline differs, not only the colour,
  // and the words beside it carry the meaning.
  kit.evidenceMark = (state, size = 12, name = "ev-mark ev-ink") => {
    const stroke = size === 8 ? 1.25 : size === 48 ? 2 : 1.5, wide = (size - stroke) / 2, high = wide * Math.sqrt(3) / 2, mid = size / 2;
    const dash = state === "unlabeled-chart-point" ? (size === 8 ? "2.4 1.6" : "3 2") : state === "absent" ? (size === 8 ? "0.01 2.4" : "0.01 3") : "";
    const at = (x, y) => `${(mid + x * wide).toFixed(2)} ${(mid + y * high).toFixed(2)}`;
    return (
      `<svg class="${name}" data-state="${state}" data-size="${size}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true" focusable="false">` +
      `<path d="M${[at(1, 0), at(0.5, 1), at(-0.5, 1), at(-1, 0), at(-0.5, -1), at(0.5, -1)].join("L")}Z" stroke-linejoin="round" stroke-width="${state === "absent" ? stroke + 0.25 : stroke}"` +
      `${dash ? ` stroke-dasharray="${dash}"` : ""}${state === "absent" ? ' stroke-linecap="round"' : ""}/>` +
      (state === "not-applicable" ? `<path d="M${at(-0.5, 1)}L${at(0.5, -1)}" stroke-width="${stroke}" stroke-linecap="round"/>` : "") +
      "</svg>"
    );
  };
  globalThis.__PULSE_KIT__ = kit;
})();

/* Host integration only. The supplied journal owns its scenes and original evidence. */
(() => {
  "use strict";
  const key = "unibench.pulse.workspace.v1";
  const app = window.__CONTINUUM__;
  if (!app || document.body.dataset.pjInit !== "true") return;
  const registry = JSON.parse(document.getElementById("frontier-data").textContent);
  // The original floating legend covered Context's save button. Give it a fixed
  // place in the transport so it never competes with chapter content.
  document.querySelector(".transport").insertBefore(document.getElementById("semantic-legend"), document.getElementById("inspect-button"));
  const parentHash = window.parent !== window ? window.parent.location.hash : location.hash;
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(key) || "null"); } catch { /* Private storage may be unavailable. */ }
  // A shared explicit URL owns the selected evidence; only matching sessions restore private controls.
  if (saved?.schema === 1 && (!parentHash || parentHash === saved.hash)) {
    if (!parentHash && typeof saved.hash === "string" && saved.hash.startsWith("#v=4&")) {
      history.replaceState(null, "", location.pathname + location.search + saved.hash);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    app.restoreSession(saved);
    // A restored session opens the story where the reader left it: that is
    // its entry chapter (hook H20), not a move before the lift.
    globalThis.__PULSE_ENTRY_ACT__ = Number(app.getState().act) || 0;
  }
  let lastHash = "";
  function save() {
    const session = app.exportSession();
    try { sessionStorage.setItem(key, JSON.stringify(session)); } catch { /* In-memory work remains usable. */ }
    if (session.hash !== lastHash) {
      lastHash = session.hash;
      window.parent.postMessage({ type: "unibench:pulse-state", hash: session.hash }, location.origin);
    }
    return session;
  }
  function route(view, values = {}) {
    const params = new URLSearchParams({ view, ...values });
    return `/dashboard?${params}`;
  }
  function link(label, href, id) {
    const a = document.createElement("a");
    a.textContent = label; a.href = href; a.target = "_top";
    if (id) a.id = id;
    return a;
  }
  function update() {
    const state = app.getState();
    const session = save();
    const workspace = document.getElementById("legacy-link");
    // The journal's own place is kept in the session; the dashboard opens on its Overview.
    // Written only when it changes: this runs on every scroll frame.
    const inWorkspace = new URLSearchParams(location.search).get("mode") === "workspace";
    const to = inWorkspace ? route("models", { observation: state.cell || "" }) : route("dashboard"), says = inWorkspace ? "Model scores ↗" : "Open dashboard ↗";
    if (workspace.getAttribute("href") !== to) workspace.setAttribute("href", to);
    if (workspace.textContent !== says) workspace.textContent = says;
    const content = document.getElementById("tool-content");
    if (!document.getElementById("tool-dialog").open) return;
    const track = content.querySelector(".frontier-release-track");
    if (track && !content.querySelector(".pulse-chronology-note")) {
      const note = document.createElement("p"); note.className = "pulse-chronology-note";
      note.textContent = "Release order: newest first · equal spacing, not elapsed time · unconfirmed dates last";
      track.before(note);
    }
    if (document.getElementById("export-inspected") && !content.querySelector(".pulse-workspace-actions")) {
      const row = app.index.maps.observations.get(state.cell);
      if (row) {
        const actions = document.createElement("div");
        actions.className = "dialog-actions pulse-workspace-actions";
        actions.append(link("Open exact evidence in dashboard ↗", route("models", { observation: row.id }), "pulse-evidence"));
        actions.append(link("Official API pricing ↗", route("live", { priceModel: row.modelId }), "pulse-pricing"));
        const metric = app.index.maps.benchmarks.get(row.benchmarkId);
        actions.append(link("Benchmark review & scope ↗", route("reviews", metric?.catalogIds?.length ? { catalog: metric.catalogIds[0] } : {}), "pulse-review"));
        actions.append(link("Continue in dashboard ↗", route("continuum") + session.hash, "pulse-continue"));
        content.append(actions);
      }
    }
    for (const card of content.querySelectorAll(".frontier-card")) {
      if (card.querySelector(".pulse-release-pricing")) continue;
      const id = card.querySelector("[data-frontier-select]")?.dataset.frontierSelect;
      const release = registry.models.find(model => model.id === id);
      if (!release) continue;
      const a = release.pricing
        ? link("Official pricing & conditions ↗", route("live", { priceModel: release.pricing.modelId }))
        : link("Release source & update status ↗", route("live", release.liveSourceId ? { liveSource: release.liveSourceId } : {}));
      a.className = "pulse-release-pricing";
      card.querySelector(".dialog-actions")?.append(a);
      // Summary prices are dated; the workbench exposes every tier and its source conditions.
      const note = document.createElement("small"); note.className = "pulse-price-date";
      const price = release.pricing;
      note.textContent = price?.priceStatus === "verified" && release.pricingVerifiedAt
        ? `Pricing checked ${release.pricingVerifiedAt.slice(0,10)} · ${price.currency || "currency not recorded"} · ${price.stale || Date.now()-Date.parse(release.pricingVerifiedAt)>86400000 ? "last known rate; refresh needed" : "verified rate"} · see all billing tiers and conditions`
        : "No verified API rate in this release record · inspect source availability";
      card.append(note);
      const releaseDate = document.createElement("small"); releaseDate.className = "pulse-price-date";
      releaseDate.textContent = `Release source checked ${release.verifiedAt?.slice(0,10) || "date not recorded"}`;
      card.append(releaseDate);
    }
  }
  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  }
  // The chapter the story draws is published on body[data-act]. A key on the
  // scrub (Home, End) asks for this frame before the story has drawn the
  // chapter it leads to, and the scroll it causes arrives while that frame
  // is still queued, so a drawn chapter this layer has not seen asks for one
  // more frame. The URL kept for the host then names the chapter on screen.
  let drawnAct = document.body.dataset.act;
  new MutationObserver(() => {
    if (document.body.dataset.act === drawnAct) return;
    drawnAct = document.body.dataset.act;
    schedule();
  }).observe(document.body, { attributes: true, attributeFilter: ["data-act"] });
  document.addEventListener("click", schedule);
  document.addEventListener("input", schedule);
  document.addEventListener("change", schedule);
  document.addEventListener("keydown", schedule);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("popstate", schedule);
  window.addEventListener("hashchange", schedule);
  window.addEventListener("pagehide", save);
  document.addEventListener("click", event => {
    const anchor = event.target.closest("a[target='_top']");
    if (anchor) save();
  }, true);
  // Prices refresh every 3 s while the local backend answers; on a static host
  // (or when it is down) the page backs off to one quiet retry per minute.
  const PRICE_INTERVAL = 3000, PRICE_BACKOFF = 60000;
  let priceFingerprint = "", pricingRequest = false, priceDelay = PRICE_INTERVAL;
  async function syncPrices() {
    if (document.hidden || pricingRequest) return;
    pricingRequest = true;
    try {
      const response = await fetch("/api/prices", { signal: AbortSignal.timeout(5000) });
      if (!response.ok) { priceDelay = PRICE_BACKOFF; return; }
      priceDelay = PRICE_INTERVAL;
      const snapshot = await response.json();
      if (!Array.isArray(snapshot.models)) return;
      const fingerprint = JSON.stringify(snapshot.models);
      if (fingerprint === priceFingerprint) return;
      priceFingerprint = fingerprint;
      for (const release of registry.models) {
        const price = snapshot.models.find(row => row.modelId === (release.pricing?.modelId || release.scoreModelIds?.[0] || release.id));
        if (price) { release.pricing = price; release.pricingVerifiedAt = price.verifiedAt; }
      }
      window.__LAB__?.updatePricing(snapshot.models);
      schedule();
    } catch { priceDelay = PRICE_BACKOFF; /* Static deployments keep clearly dated, last known prices. */ }
    finally { pricingRequest = false; }
  }
  let priceTimer = 0, pricePolling = false;
  function pollPrices() {
    priceTimer = setTimeout(async () => {
      await syncPrices();
      if (pricePolling) pollPrices();
    }, priceDelay);
  }
  function startPricePolling() {
    if (pricePolling) return;
    pricePolling = true;
    syncPrices();
    pollPrices();
  }
  function stopPricePolling() {
    pricePolling = false;
    clearTimeout(priceTimer);
    priceTimer = 0;
  }
  document.addEventListener("visibilitychange", syncPrices);
  window.addEventListener("pagehide", stopPricePolling);
  window.addEventListener("pageshow", startPricePolling);
  startPricePolling();
  update();
})();

/* Reader experience layer: navigation, announcements, sharing and reading mode.
   It only adds controls around the journal and drives it through its public
   API (window.__CONTINUUM__), so the reference renderer stays untouched. */
(() => {
  "use strict";
  const app = window.__CONTINUUM__;
  if (!app || document.body.dataset.pjInit !== "true") return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const chapters = [...document.querySelectorAll(".side-index button")].map((button, act) => ({
    act,
    button,
    name: (button.getAttribute("aria-label") || "").split(": ")[1] || `Chapter ${act + 1}`,
  }));
  const last = chapters.length - 1;

  // Chapter navigator: names beside the index, current chapter emphasised.
  document.body.classList.add("pulse-enhanced");
  // The journal sizes its kinetic headline letters at start-up, before this
  // layer's type scale applies; its resize handler measures them again.
  window.dispatchEvent(new Event("resize"));

  // A resize re-measures chapter offsets but keeps the scroll position, which
  // would land the reader in another chapter. Hold their place instead. The
  // place is read from the live scroll position against the offsets still in
  // use (the journal's own timeline only updates on its next frame).
  const place = () => {
    const offsets = app.getOffsets?.() || [0];
    const y = window.scrollY;
    const staged = globalThis.__PULSE_PLACE__?.(y, offsets); // scroll scenes (pulse/scenes.js)
    if (staged) return staged;
    let act = 0;
    while (act < offsets.length - 1 && y >= offsets[act + 1]) act++;
    const span = act === offsets.length - 1 ? offsets[1] - offsets[0] : offsets[act + 1] - offsets[act];
    return { act, local: Math.min(1, Math.max(0, (y - offsets[act]) / Math.max(1, span || 1))) };
  };
  // Only a real change of viewport moves chapter offsets; re-measure requests
  // (fonts, this layer) keep the size and must never pull the reader back.
  let anchor = null, anchorTimer = 0, size = `${innerWidth}x${innerHeight}`;
  window.addEventListener("resize", () => {
    const next = `${innerWidth}x${innerHeight}`;
    if (next === size) return;
    size = next;
    if (document.body.classList.contains("read-mode") || /stop/i.test($("#tour-button")?.textContent || "")) return;
    anchor ??= place();
    clearTimeout(anchorTimer);
    anchorTimer = setTimeout(() => {
      const { act, local } = anchor;
      anchor = null;
      app.go(act, local, false);
    }, 180);
  });
  // A reader who navigates during that moment keeps their own choice.
  for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
    window.addEventListener(type, () => { clearTimeout(anchorTimer); anchor = null; }, { capture: true, passive: true });
  }
  for (const chapter of chapters) {
    chapter.button.append(make("span", "pulse-index-name", chapter.name));
  }

  // Polite announcements for screen readers when the chapter changes.
  const live = make("div", "pulse-sr");
  live.setAttribute("aria-live", "polite");
  document.body.append(live);

  // Scrubber: chapter ticks and a hover preview of the chapter under the pointer.
  const scrub = $("#story-scrub");
  const track = make("div", "pulse-scrub");
  scrub.before(track);
  track.append(scrub);
  const ticks = make("div", "pulse-scrub-ticks");
  ticks.setAttribute("aria-hidden", "true");
  for (const chapter of chapters) {
    const tick = make("i");
    tick.style.left = `${(chapter.act / last) * 100}%`;
    ticks.append(tick);
  }
  const preview = make("div", "pulse-scrub-preview");
  preview.setAttribute("aria-hidden", "true");
  track.append(ticks, preview);
  scrub.addEventListener("pointermove", (event) => {
    const box = scrub.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const chapter = chapters[Math.round(x * last)];
    preview.textContent = `${String(chapter.act).padStart(2, "0")} · ${chapter.name}`;
    preview.style.left = `${x * 100}%`;
    preview.classList.add("is-visible");
  });
  scrub.addEventListener("pointerleave", () => preview.classList.remove("is-visible"));

  // Transport additions: reading mode, share link and keyboard help.
  const tools = make("div", "pulse-tools");
  const readButton = make("button", "pulse-tool pulse-read", "Read as article");
  readButton.type = "button";
  readButton.addEventListener("click", () => {
    // The journal toggles reading mode from its own #reading-toggle control.
    const trigger = make("button");
    trigger.id = "reading-toggle";
    trigger.hidden = true;
    document.body.append(trigger);
    trigger.click();
    trigger.remove();
    sync(true);
  });
  const shareButton = make("button", "pulse-tool pulse-share", "Copy link");
  shareButton.type = "button";
  shareButton.setAttribute("aria-label", "Copy a link to this exact view");
  shareButton.addEventListener("click", async () => {
    const top = window.parent !== window ? window.parent.location : location;
    const url = `${top.origin}${top.pathname === "/dashboard" ? "/pulse" : top.pathname}${location.hash}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("Link to this view copied.");
    } catch {
      toast("Copy is unavailable here; the address bar holds this exact view.");
    }
  });
  const helpButton = make("button", "pulse-tool pulse-help", "?");
  helpButton.type = "button";
  helpButton.setAttribute("aria-label", "Keyboard shortcuts");
  helpButton.setAttribute("aria-expanded", "false");
  const help = make("div", "pulse-shortcuts");
  help.id = "pulse-shortcuts";
  help.hidden = true;
  helpButton.setAttribute("aria-controls", help.id);
  for (const [keys, label] of [
    ["J / K", "Next / previous chapter"],
    ["⌘K or /", "Search the evidence"],
    ["I", "Inspect the selected cell"],
    ["B", "Pin to your notebook"],
    ["Scroll", "Move through the story"],
  ]) {
    const row = make("div");
    row.append(make("kbd", "", keys), make("span", "", label));
    help.append(row);
  }
  const toggleHelp = (open = help.hidden) => {
    help.hidden = !open;
    helpButton.setAttribute("aria-expanded", String(open));
  };
  helpButton.addEventListener("click", () => toggleHelp());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !help.hidden) toggleHelp(false);
  });
  document.addEventListener("click", (event) => {
    if (!help.hidden && !help.contains(event.target) && event.target !== helpButton) toggleHelp(false);
  });
  tools.append(readButton, shareButton, helpButton);
  $(".transport").append(tools, help);

  // First visit: the help button glows once instead of an overlay that could
  // cover the story.
  const GUIDE_KEY = "unibench.pulse.guide.v1";
  // It glows when the page is shown (the readiness gate lifts at "modules"),
  // not while it is still hidden.
  try {
    if (!localStorage.getItem(GUIDE_KEY)) {
      globalThis.__PULSE_KIT__?.on("modules", () => helpButton.classList.add("is-new"));
      localStorage.setItem(GUIDE_KEY, "seen");
    }
  } catch { /* Without storage the hint simply never glows. */ }

  function toast(message) {
    const node = $("#toast");
    if (!node) return;
    node.hidden = false;
    node.textContent = message;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { node.hidden = true; }, 2800);
  }

  // Search dialog: jump to a chapter or straight into a dashboard workspace.
  const destinations = [
    ["Overview", "dashboard"],
    ["Model scores", "models"],
    ["Frontier lab", "frontier"],
    ["Observatory", "observatory"],
    ["Journal", "journal"],
  ];
  function enhanceSearch() {
    const results = $("#search-results");
    if (!results || $(".pulse-jump")) return;
    const jump = make("div", "pulse-jump");
    const chaptersRow = make("div", "pulse-jump-row");
    chaptersRow.append(make("span", "pulse-jump-label", "Chapters"));
    for (const chapter of chapters) {
      const button = make("button", "pulse-jump-chip", `${String(chapter.act).padStart(2, "0")} ${chapter.name}`);
      button.type = "button";
      button.addEventListener("click", () => { app.close(); app.go(chapter.act); });
      chaptersRow.append(button);
    }
    const workspaceRow = make("div", "pulse-jump-row");
    workspaceRow.append(make("span", "pulse-jump-label", "Dashboard"));
    for (const [label, view] of destinations) {
      const link = make("a", "pulse-jump-chip", `${label} ↗`);
      link.href = `/dashboard?view=${view}`;
      link.target = "_top";
      workspaceRow.append(link);
    }
    jump.append(chaptersRow, workspaceRow);
    results.before(jump);
  }

  // Scrollable stages fade at the edge that still has more to show. Tables
  // keep their sticky header crisp, so they only ever fade at the foot.
  // The report deck and the provider chips scroll sideways, and the release
  // rail does on phones (a column on tablets), so each fades along the axis
  // it actually scrolls; a chip is never sliced mid-label without a cue.
  // The field, Context, Compare and Workflow scroll as whole chapters only on
  // a phone (the first three only on one too short for them); elsewhere their
  // overflow is clipped, so they have nothing more to show.
  const scrollers = ".matrix, #protocol-inline, .comparison-chart, .event-console, .scenario-scene, .source-deck, .provider-orbit, #frontier-rail, .panel:is(.hero, .context, .compare, .workflow)";
  const watched = new WeakSet();
  function markOverflow(node) {
    const sideways =
      node.matches(".source-deck, .provider-orbit") ||
      (node.matches("#frontier-rail") &&
        node.scrollWidth - node.clientWidth > node.scrollHeight - node.clientHeight);
    node.dataset.pjAxis = sideways ? "x" : "y";
    const clipped = node.matches(".panel") && !globalThis.__PULSE_KIT__.scrolls(node);
    const room = clipped ? 0 : sideways ? node.scrollWidth - node.clientWidth : node.scrollHeight - node.clientHeight;
    const offset = sideways ? node.scrollLeft : node.scrollTop;
    const before = room > 2 && offset > 2 && !node.matches(".matrix");
    const after = room > 2 && offset < room - 2;
    const value = before && after ? "both" : after ? "end" : before ? "start" : "";
    if (value) node.dataset.pjMore = value;
    else delete node.dataset.pjMore;
  }
  function watchScrollers(root) {
    const nodes = [...root.querySelectorAll(scrollers)];
    if (root.matches(scrollers)) nodes.push(root);
    for (const node of nodes) {
      if (!watched.has(node)) {
        watched.add(node);
        node.addEventListener("scroll", () => markOverflow(node), { passive: true });
      }
      markOverflow(node);
    }
  }

  // Keep the navigator, announcer and choreography in step with the story.
  let shownAct = -1, shownRead = null;
  function sync(force = false) {
    const state = app.getState();
    const act = Number(state.act) || 0;
    const read = document.body.classList.contains("read-mode");
    const activePanel = document.querySelectorAll(".panel")[act];
    if (activePanel) watchScrollers(activePanel);
    if (read !== shownRead || force) {
      shownRead = read;
      readButton.textContent = read ? "Interactive story" : "Read as article";
      readButton.setAttribute("aria-pressed", String(read));
    }
    if ($("#tool-dialog")?.open) enhanceSearch();
    if (act === shownAct) return;
    const first = shownAct === -1;
    shownAct = act;
    document.body.dataset.pulseChapter = String(act);
    scrub.setAttribute("aria-valuetext", `Chapter ${act + 1} of ${chapters.length}: ${chapters[act]?.name || ""}`);
    if (!first) live.textContent = `Chapter ${act + 1} of ${chapters.length}: ${chapters[act]?.name || ""}`;
    // The chapter's arrival (pulse-enter, its pace and its counts) starts in
    // the site layer below, together with the "arrive" it announces.
  }
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; sync(); });
  };
  for (const type of ["scroll", "resize", "popstate", "hashchange"]) window.addEventListener(type, schedule, { passive: true });
  for (const type of ["click", "keydown", "input"]) document.addEventListener(type, schedule);
  // A chapter the story has drawn but this layer has not shown (a Home or
  // End key on the scrub: the key's frame runs before the story draws the
  // chapter, and the scroll it causes is dropped while that frame is still
  // queued) asks for one more frame, so the scrub's name and the
  // announcement never stay on the chapter the reader left.
  new MutationObserver(() => {
    if (document.body.dataset.act !== String(shownAct)) schedule();
  }).observe(document.body, { attributes: true, attributeFilter: ["data-act"] });
  sync();
  // The host hears "unibench:pulse-ready", and the studio layout is applied,
  // once the page is complete: see the loader at the end of this file.
})();

/* Site integration: the journal wears the dashboard's chrome, every chapter
   opens its evidence in the matching dashboard workspace, bars use the
   dashboard's provider colours, and chapter arrivals are choreographed
   (count-ups, staggered reveals). Presentation only: state and evidence are
   read through window.__CONTINUUM__. */
(() => {
  "use strict";
  const app = window.__CONTINUUM__;
  if (!app || document.body.dataset.pjInit !== "true") return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const inWorkspace = new URLSearchParams(location.search).get("mode") === "workspace";
  const route = (view, values = {}) => `/dashboard?${new URLSearchParams({ view, ...values })}`;
  const icon = (paths, size = 16) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  // Lucide paths (ISC), the icon set the dashboard uses.
  const ICON = {
    arrowUpRight: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    overview: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
    models: '<circle cx="12" cy="12" r="3"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><path d="M10.4 21.9a10 10 0 0 0 9.941-15.416"/><path d="M13.5 2.1a10 10 0 0 0-9.841 15.416"/>',
    frontier: '<circle cx="12" cy="12" r="1"/><path d="M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z"/><path d="M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z"/>',
    observatory: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/>',
    journal: '<path d="M12 7v14"/><path d="M16 12h2"/><path d="M16 8h2"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/><path d="M6 12h2"/><path d="M6 8h2"/>',
    monitor: '<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>',
  };
  // The system setting or the dashboard's Motion switch, the story's own
  // motion menu, or reading mode.
  const motionOff = () =>
    globalThis.__PULSE_MOTION__.reduced() ||
    app.getState().motion === false ||
    document.body.classList.contains("read-mode");
  // The dashboard's motion grammar (pulse/10-system.css, spec §1.6): scripted
  // motion reads the same tokens as the CSS around it. Read when used, since
  // body's own overrides apply only once the page's rules have loaded.
  const kit = globalThis.__PULSE_KIT__;
  const token = (name, fallback) => kit?.token(name) || fallback;
  const duration = (name, fallback) => parseFloat(token(name, "")) || fallback;
  // Overshoots: only for marks that carry no value (radar node rise, lock ring).
  const SPRING = () => token("--ease-spring", "cubic-bezier(0.34, 1.4, 0.64, 1)");
  // Never overshoots: anything that moves a value or a selection.
  const STANDARD = () => token("--ease-standard", "cubic-bezier(0.2, 0, 0, 1)");
  const CONTINUITY = () => duration("--motion-continuity", 340);
  const SETTLE = () => duration("--motion-settle", 560);

  // Brand: the dashboard's mark and wordmark, with the journal as a crumb.
  const brand = $(".masthead .brand");
  if (brand) {
    const glyph = document.createElement("span");
    glyph.className = "pj-glyph";
    glyph.setAttribute("aria-hidden", "true");
    // The company mark: result tiles spelling a U, the picked one last
    // (scripts/build-brand.mjs draws the same tiles as files).
    glyph.innerHTML = `<svg viewBox="0 0 14 14">${[[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0]]
      .map(([x, y], i) => `<rect x="${x * 5}" y="${y * 5}" width="4" height="4" style="--i:${i}"/>`)
      .join("")}</svg>`;
    brand.prepend(glyph);
    const edition = $(".edition", brand);
    if (edition) edition.textContent = "Frontier Pulse";
    // The mark leads to the front door, as on every page; the strip's first
    // chapter is the way back to the beginning.
    brand.href = "/";
    brand.target = "_top";
    brand.setAttribute("aria-label", "UniBench home");
  }

  // Labels in sentence case, like every dashboard label. Only all-caps label
  // text is rewritten; status tags the journal reads back stay as they are.
  const PROPER = { unibench: "UniBench", ai: "AI", api: "API", usd: "USD", id: "ID", mcp: "MCP" };
  const sentence = (text) =>
    text
      .toLowerCase()
      .replace(/[a-z]+/g, (word) => PROPER[word] || word)
      .replace(/(^\s*|[.!?]\s+|\/\s+|—\s+|\[\s*)([a-z])/g, (_, lead, letter) => lead + letter.toUpperCase())
      .replace(/\s([a-z])$/, (_, letter) => ` ${letter.toUpperCase()}`);
  const LABELS = [
    ".eyebrow > span:not([id])",
    ".hero-coordinate > span",
    ".hero-stats span",
    "#frontier-reactor-core span",
    "#frontier-reactor-core small",
    ".section-baseline > span",
    ".coverage-big > span",
    ".control-label",
    ".trace-node small",
    ".workflow-details .micro",
    ".event-console > div > span:not([id])",
    ".semantic-legend > span:last-child",
    ".frontier-rail-head > span",
    ".frontier-rail-head button",
    ".source-card > span",
    ".workflow-node small",
    ".matrix th:first-child",
    ".lab-title > span",
    ".scenario-context > span",
    ".policy-stat > span",
    ".scenario-gate > span",
    ".policy-flow span",
    ".policy-flow small",
    ".scan-head > span",
    ".scan-table th",
    ".detail-grid dt",
    ".frontier-kpis span",
    ".search-result > span",
    ".spectrum-axis > span",
    ".hist-column small",
  ].join(",");
  const cased = new WeakSet();
  function caseLabels(root = document.body) {
    const scope = root.matches?.(LABELS) ? [root, ...$$(LABELS, root)] : $$(LABELS, root);
    for (const element of scope) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (cased.has(node)) continue;
        const text = node.nodeValue;
        if (/[A-Z]{2}/.test(text) && !/[a-z]/.test(text)) node.nodeValue = sentence(text);
        cased.add(node);
      }
    }
  }
  caseLabels();
  // One highlight slides to the selected release rather than jumping from
  // row to row; it follows each row's size as fonts and the window change.
  const rail = $("#frontier-rail");
  const railSizes = "ResizeObserver" in window ? new ResizeObserver(() => placeMark()) : null;
  function placeMark() {
    const row = rail && $(":scope > button.selected", rail);
    rail?.classList.toggle("pj-marked", Boolean(row));
    if (!row) return;
    rail.style.setProperty("--pj-mark-x", `${row.offsetLeft}px`);
    rail.style.setProperty("--pj-mark-y", `${row.offsetTop}px`);
    rail.style.setProperty("--pj-mark-w", `${row.offsetWidth}px`);
    rail.style.setProperty("--pj-mark-h", `${row.offsetHeight}px`);
  }
  // The release rail's own label says whether a release has cells in this
  // snapshot ("36 evidence cells") or only a registry entry; rows with cells
  // are marked so their label can carry the accent.
  function markRail() {
    const rows = $$("#frontier-rail > button");
    for (const row of rows)
      row.dataset.evidence = /^\d/.test($("small", row)?.textContent.trim() || "") ? "cells" : "registry";
    if (railSizes) {
      railSizes.disconnect();
      rows.forEach((row) => railSizes.observe(row));
    }
    placeMark();
  }
  markRail();

  // Field: the release radar. The story draws one node per newest release,
  // in the rail's order clockwise from the top; each node takes its full
  // name and its evidence status from its own label. While motion is on a
  // sweep circles the radar and each node pings as the sweep passes it. The
  // beam points at the selected release, or at the release under the
  // pointer in the radar or the rail, and the two light up together.
  const reactor = $("#frontier-reactor");
  const field = $(".panel.hero");
  let beam = null;
  let chosen = null;
  let hotId = null;
  if (reactor) {
    reactor.classList.add("pj-radar");
    reactor.insertAdjacentHTML("afterbegin", '<i class="pj-radar-sweep" aria-hidden="true"></i><i class="pj-radar-beam" aria-hidden="true"></i>');
  }
  function aim() {
    const nodes = $$(".reactor-node", reactor);
    const hot = hotId ? nodes.findIndex((node) => node.dataset.frontierSelect === hotId) : -1;
    const target = hot >= 0 ? hot : nodes.findIndex((node) => node.classList.contains("selected"));
    reactor.classList.toggle("pj-aimed", target >= 0);
    if (target < 0) return;
    const angle = (target / nodes.length) * 360;
    // Turn the short way round, so the beam never spins past the ring.
    beam = beam === null ? angle : beam + ((((angle - beam) % 360) + 540) % 360) - 180;
    reactor.style.setProperty("--pj-beam", `${beam}deg`);
  }
  function markReactor() {
    if (!reactor) return;
    const nodes = $$(".reactor-node", reactor);
    nodes.forEach((node, i) => {
      const [name = "", , status = ""] = (node.getAttribute("aria-label") || "").split(";").map((part) => part.trim());
      node.dataset.evidence = /^\d/.test(status) ? "cells" : "registry";
      node.dataset.side = ["top", "right", "right", "right", "bottom", "left", "left", "left"][Math.round((i / nodes.length) * 8) % 8];
      node.style.setProperty("--i", i);
      node.style.setProperty("--n", nodes.length);
      node.classList.toggle("pj-hot", node.dataset.frontierSelect === hotId);
      const label = $("span", node);
      if (label && label.textContent !== name) label.textContent = name;
      if (label) label.dataset.status = status.replace(" snapshot", "");
    });
    // The story draws the nodes afresh on every change; the new pings take
    // up the sweep's own time, so each still flashes as the sweep passes.
    const sweep = $(".pj-radar-sweep", reactor)?.getAnimations().find((run) => run.animationName === "pj-sweep");
    if (sweep && sweep.startTime !== null)
      for (const node of nodes)
        for (const ping of node.getAnimations({ subtree: true })) if (ping.animationName === "pj-ping") ping.startTime = sweep.startTime;
    // A newly selected release locks on: its dot settles into place with a
    // ring, once, where the beam arrives. Both marks carry no value, so they
    // may spring; each ends on the dot's own resting style.
    const selected = $(".reactor-node.selected", reactor);
    const id = selected?.dataset.frontierSelect || null;
    if (selected && chosen !== null && id !== chosen && !motionOff()) {
      selected.animate([{ scale: "2.6" }, {}], { duration: CONTINUITY(), easing: SPRING(), pseudoElement: "::before" });
      selected.animate({ opacity: [0.9, 0], scale: ["1", "4"] }, { duration: SETTLE(), easing: SPRING(), pseudoElement: "::after" });
    }
    chosen = id;
    aim();
  }
  // The radar arrives with its chapter. On the landing (spec §4.3, steps
  // 4–5) the nodes rise in the sweep's order, 30 ms apart from +340 ms, and
  // the beam reaches out to the selected release at +700 ms: all done by
  // 1,040 ms (the sweep's wedge fades in last, pulse/motion.js). On a later
  // return the same order is kept inside the 800 ms arrival budget (§4.4):
  // the nodes rise together from +160 ms with the rings, the beam reaches
  // out once they stand, at +440 ms, and the wedge that has kept circling
  // underneath is shown again from +500 ms, so it never sweeps an empty
  // radar: all done by 780 ms. A new arrival replaces one still under way.
  let rise = [];
  function arriveRadar({ landing = false, quick = false } = {}) {
    for (const run of rise) run.cancel();
    rise = [];
    if (!reactor || quick || motionOff()) return;
    const [start, step, beamAt] = landing ? [340, 30, 700] : [160, 0, 440];
    const span = CONTINUITY();
    $$(".reactor-node", reactor).forEach((node, i) =>
      rise.push(node.animate({ opacity: [0, 1], scale: ["0.2", "1"] }, { duration: span, delay: start + i * step, easing: SPRING(), fill: "backwards" })));
    const beam = $(".pj-radar-beam", reactor)?.animate({ scale: ["0 1", "1 1"] }, { duration: span, delay: beamAt, easing: STANDARD(), fill: "backwards" });
    if (beam) rise.push(beam);
    const wedge = landing ? null : $(".pj-radar-sweep", reactor);
    if (wedge) rise.push(wedge.animate([{ opacity: 0 }, {}], { duration: duration("--motion-disclose", 200), delay: 500, easing: STANDARD(), fill: "backwards" }));
  }
  // Rail and radar name the same releases: pointing at either lights both.
  function light() {
    for (const element of $$("[data-frontier-select]", field || document))
      element.classList.toggle("pj-hot", element.dataset.frontierSelect === hotId);
  }
  function point(id) {
    if (id === hotId) return;
    hotId = id;
    light();
    if (reactor) aim();
  }
  if (field) {
    const target = (event) => event.target.closest?.("[data-frontier-select]")?.dataset.frontierSelect || null;
    field.addEventListener("pointerover", (event) => point(target(event)));
    field.addEventListener("pointerleave", () => point(null));
    field.addEventListener("focusin", (event) => point(target(event)));
    field.addEventListener("focusout", () => point(null));
  }
  markReactor();

  // Workflow: a track runs through the stages and fills to the furthest one
  // the simulation has reached, with a token at its head; the stage in hand
  // beats while the simulation runs.
  const workflow = $("#workflow-graph");
  let simulated = 0;
  let blocked = false;
  let traced = $("#run-events li:last-child")?.textContent || "";
  function markWorkflow() {
    if (!workflow) return;
    const nodes = $$(".workflow-node", workflow);
    if (nodes.length < 2) return;
    // The story redraws every stage and the whole trace on each change, even
    // when a stage is only selected to read about it. Only what the change
    // brought is fresh: a stage simulated since the last redraw (from the
    // first stage again when the run restarts), a gate that has just failed,
    // and a new trace line.
    const done = nodes.filter((node) => node.matches(".done"));
    const since = done.length < simulated ? 0 : simulated;
    done.forEach((node, i) => node.classList.toggle("pj-fresh", i >= since));
    simulated = done.length;
    const failed = nodes.find((node) => node.matches(".failed"));
    failed?.classList.toggle("pj-fresh", !blocked);
    blocked = Boolean(failed);
    const line = $("#run-events li:last-child");
    line?.classList.toggle("pj-fresh", line.textContent !== traced);
    traced = line?.textContent || "";
    // A stage counts once the simulation has reached it: simulated, failed,
    // or in hand while it runs. Selecting a stage to read about it does not.
    const status = ($("#run-status")?.textContent || "").trim().toLowerCase();
    const reach = status === "running" ? ".done, .failed, .active" : ".done, .failed";
    const reached = nodes.reduce((last, node, i) => (node.matches(reach) ? i : last), 0);
    const first = nodes[0], last = nodes[nodes.length - 1];
    workflow.style.setProperty("--pj-track-start", `${first.offsetLeft + first.offsetWidth / 2}px`);
    workflow.style.setProperty("--pj-track-end", `${workflow.clientWidth - last.offsetLeft - last.offsetWidth / 2}px`);
    workflow.style.setProperty("--pj-track-y", `${first.offsetTop + first.offsetHeight / 2}px`);
    workflow.style.setProperty("--pj-flow", reached / (nodes.length - 1));
    workflow.dataset.pjRun = status;
  }
  markWorkflow();
  window.addEventListener("resize", () => requestAnimationFrame(markWorkflow), { passive: true });

  // Scenario: when the assumptions change, each count rolls from its old
  // value to its new one, and the allocation diagram's paths run while the
  // assumptions keep changing.
  const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
  const FIGURES = ".policy-stat b, .scenario-gate strong, .policy-flow b, .scenario-estimates b";
  // Only counts (slots, items, attempts) roll. The gate is a score and the
  // envelopes estimate time and cost: a figure in between would be one no
  // policy produced, so those change exactly. So does the eligible count
  // (the first figure, "2 / 4"): it swaps with a 110 ms underline (spec
  // §6.7, the scenario unit's), and a roll across a new cohort would pass
  // through cohort sizes no report has.
  const ROLLS = ".policy-stat:not(:first-child) b, .policy-flow b";
  // One roll per figure: a redraw that lands on the same value carries the
  // roll on in the new element; a new value rolls from what is on screen.
  function roll(flights, i, element, from, to, start) {
    if (!element.matches(ROLLS)) return (flights[i] = null);
    const a = from.match(NUMBER), b = to.match(NUMBER);
    if (!a || !b || a.length !== b.length || from === to || from.replace(NUMBER, "#") !== to.replace(NUMBER, "#")) return (flights[i] = null);
    const flight = { element, from, to, start, written: from };
    flights[i] = flight;
    const value = (text) => Number(text.replace(/,/g, ""));
    const shape = b.map((text) => ({ places: (text.split(".")[1] || "").length, grouped: text.includes(",") }));
    let written = element.textContent;
    const span = CONTINUITY();
    const deadline = start + span;
    // The first value on the way is written at once, one frame along, in
    // the task that drew the new value: the first frame painted after the
    // change already shows the roll under way, however late it comes. The
    // roll then lands on the frame nearest its deadline (start + 340 ms):
    // on a busy device drawing a frame every few hundred ms, the first
    // frame after the deadline could come long after it. A roll carried on
    // in a redrawn element keeps its start, so it never steps back.
    const FIRST = Math.min(1, 1000 / 60 / span);
    let last = performance.now();
    const step = () => {
      if (flights[i] !== flight || !element.isConnected || element.textContent !== written) return;
      // Read now, not the frame's start: in a long frame the callbacks
      // before this one can take most of the roll's span.
      const now = performance.now();
      const due = now + (now - last) / 2 >= deadline;
      last = now;
      // Motion turned off mid-roll: the count lands on its value at once.
      const t = motionOff() || due ? 1 : Math.max(FIRST, Math.min(1, (now - start) / span));
      const eased = 1 - (1 - t) ** 3;
      let k = 0;
      written = t < 1
        ? to.replace(NUMBER, () => {
            const n = k++;
            const v = value(a[n]) + (value(b[n]) - value(a[n])) * eased;
            return v.toLocaleString("en", { minimumFractionDigits: shape[n].places, maximumFractionDigits: shape[n].places, useGrouping: shape[n].grouped });
          })
        : to;
      element.textContent = flight.written = written;
      if (t < 1) requestAnimationFrame(step);
      else flights[i] = null;
    };
    step();
  }
  // The studio redraws its output on every input, and all of itself on a
  // committed change, so the figures are followed through the studio.
  const studio = $("#scenario-studio");
  if (studio) {
    const figuresOf = () => $$("[data-scenario-output] " + FIGURES.split(", ").join(", [data-scenario-output] "), studio);
    let shown = figuresOf().map((figure) => figure.textContent);
    const flights = [];
    // Only the latest change settles the paths: an earlier change's timer
    // never stops them while the reader is still adjusting the policy.
    let flowTimer = 0;
    new MutationObserver((mutations) => {
      // The rolls' own writes are not the story's.
      if (mutations.every((mutation) => mutation.target.matches?.(FIGURES))) return;
      const figures = figuresOf();
      // A figure on its way shows the roll's own value, not the story's: other
      // words can change in the same task, and must not make it a destination.
      const now = figures.map((figure, i) => {
        const text = figure.textContent, flight = flights[i];
        return flight?.element === figure && flight.written === text ? flight.to : text;
      });
      if (!motionOff()) {
        figures.forEach((figure, i) => {
          const flight = flights[i];
          if (flight && flight.to === now[i]) {
            if (flight.element !== figure) roll(flights, i, figure, flight.from, now[i], flight.start);
          } else if (shown[i] !== undefined && shown[i] !== now[i]) roll(flights, i, figure, flight?.written ?? shown[i], now[i], performance.now());
        });
        if (now.join("|") !== shown.join("|")) {
          $("[data-scenario-output] .policy-flow", studio)?.classList.add("pj-flowing");
          clearTimeout(flowTimer);
          flowTimer = setTimeout(() => {
            for (const flow of $$(".policy-flow.pj-flowing", studio)) flow.classList.remove("pj-flowing");
          }, 1800);
        }
      }
      shown = now;
    }).observe(studio, { childList: true, subtree: true });
  }

  // Absence: between its two counts, one bar splits all original cells into
  // the numeric share and the nonnumeric share.
  const counts = $$(".coverage-labels .coverage-big");
  const amounts = counts.map((count) => Number(($("strong", count)?.textContent || "0").replace(/,/g, "")));
  const total = amounts.reduce((sum, n) => sum + n, 0);
  if (counts.length === 2 && total > 0) {
    const [numeric, missing] = amounts.map((n) => (n / total) * 100);
    counts[0].insertAdjacentHTML(
      "afterend",
      `<div class="pj-split" aria-hidden="true" style="--numeric:${numeric}%"><div class="pj-split-bar"><i class="pj-split-numeric"></i><i class="pj-split-missing"></i></div><div class="pj-split-key"><span>${Math.round(numeric)}% numeric</span><em>of ${total.toLocaleString("en")} original cells</em><span>${Math.round(missing)}% nonnumeric</span></div></div>`,
    );
  }
  // The home page is Frontier Pulse; "Journal" names the article section.
  for (const label of $$(".hero .eyebrow > span:not([id]):not(.eyebrow-right)"))
    if (label.textContent.trim() === "UniBench research journal") label.textContent = "UniBench · Frontier Pulse";
  // The journal re-renders these regions; each change is re-cased once.
  const RENDERED = "#source-deck, #lineage-graph, #workflow-graph, #scenario-studio, #protocol-inline, #frontier-rail, #frontier-reactor-nodes, #matrix, #tool-content, #comparison-chart";
  const pending = new Set();
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const region = mutation.target.closest?.(RENDERED);
      if (region) pending.add(region);
    }
    if (!pending.size) return;
    requestAnimationFrame(() => {
      for (const region of pending) {
        caseLabels(region);
        if (region.id === "frontier-rail") markRail();
        if (region.id === "frontier-reactor-nodes") markReactor();
        if (region.id === "frontier-rail" || region.id === "frontier-reactor-nodes") light();
        if (region.id === "workflow-graph") markWorkflow();
      }
      pending.clear();
    });
  }).observe(document.body, { childList: true, subtree: true });

  // Every chapter opens its evidence in the matching dashboard workspace.
  const OPEN = [
    null,
    { label: "Open reports in Model scores", short: "Model scores", href: (s) => route("models", { scoreSource: s.report, scoreTab: "ledger" }) },
    { label: "Open coverage in the Observatory", short: "Observatory", href: () => route("observatory") },
    { label: "Open this cell in Model scores", short: "Model scores", href: (s) => route("models", s.cell ? { observation: s.cell } : { scoreSource: s.report }) },
    { label: "Compare in Model scores", short: "Model scores", href: (s) => route("models", { scoreSource: s.report, ...(s.metric ? { scoreMetric: s.metric } : {}) }) },
    { label: "Trace in the evidence ledger", short: "Ledger", href: (s) => route("models", s.cell ? { observation: s.cell } : { scoreSource: s.report }) },
    { label: "Open Agent monitor", short: "Agent monitor", href: () => route("monitor") },
    { label: "Open Frontier lab", short: "Frontier lab", href: () => route("frontier") },
  ];
  const deepLinks = [];
  $$(".panel").forEach((panel, act) => {
    const spec = OPEN[act];
    const eyebrow = $(".eyebrow", panel);
    if (!spec || !eyebrow) return;
    const a = document.createElement("a");
    a.className = "pj-open";
    a.target = "_top";
    a.setAttribute("aria-label", spec.label);
    a.innerHTML = `<span class="pj-open-long">${spec.label}</span><span class="pj-open-short" aria-hidden="true">${spec.short}</span>${icon(ICON.arrowUpRight, 14)}`;
    eyebrow.append(a);
    deepLinks.push([a, spec]);
  });
  // The field's own call to action, beside the scroll cue.
  const scrollCue = $(".hero-note .text-link");
  if (scrollCue) {
    const cta = document.createElement("a");
    cta.className = "pj-cta";
    cta.href = route("dashboard");
    cta.target = "_top";
    cta.innerHTML = `<span>Explore the dashboard</span>${icon(ICON.arrowRight, 16)}`;
    const row = document.createElement("div");
    row.className = "pj-hero-actions";
    scrollCue.before(row);
    row.append(cta, scrollCue);
  }
  // The story ends in the dashboard: one card per workspace it drew from.
  const DOCK = [
    ["dashboard", "Overview", "The newest results, every source report and where coverage sits.", ICON.overview],
    ["models", "Model scores", "Every original cell, with its source, conditions and ledger.", ICON.models],
    ["frontier", "Frontier lab", "Discover releases. Trace their evidence. Test your assumptions.", ICON.frontier],
    ["observatory", "Observatory", "Every catalog record in motion and every cell in publication order.", ICON.observatory],
    ["monitor", "Agent monitor", "Plan the work. Inspect the route. Rehearse every dependency.", ICON.monitor],
    ["journal", "Journal", "Essays, the release roundup and a digest for every imported report.", ICON.journal],
  ];
  const finale = $(".panel.horizon");
  if (finale) {
    const dock = document.createElement("section");
    dock.className = "pj-dock";
    dock.setAttribute("aria-labelledby", "pj-dock-title");
    dock.innerHTML = `<div class="pj-dock-head"><h3 id="pj-dock-title">Continue in the dashboard</h3><p>Every chart in this story opens as a live workspace over the same evidence.</p></div><div class="pj-dock-grid">${DOCK.map(
      ([view, title, text, paths]) =>
        `<a class="pj-dock-card" href="${route(view)}" target="_top"><span class="pj-dock-icon">${icon(paths, 18)}</span><b>${title}</b><span class="pj-dock-text">${text}</span><span class="pj-dock-go">${icon(ICON.arrowUpRight, 15)}</span></a>`,
    ).join("")}</div>`;
    finale.append(dock);
    // The Journal's guide to this story, in story order (its series
    // "Inside Frontier Pulse"; a unit test keeps the two lists in step).
    const SERIES = [
      ["a-guided-tour-of-frontier-pulse", "A guided tour of Frontier Pulse"],
      ["the-field-chapter", "One mark, one original cell: the Field chapter"],
      ["the-origins-chapter", "Everything starts somewhere: the Origins chapter"],
      ["the-absence-chapter", "Absence is information: the Absence chapter"],
      ["the-context-chapter", "Same cell, different perspective: the Context chapter"],
      ["the-compare-chapter", "One evaluation, three views: the Compare chapter"],
      ["trace-a-number-to-its-source", "Trace a number to its source"],
      ["the-workflow-chapter", "Keep authority separate: the Workflow chapter"],
      ["what-a-scenario-can-tell-you", "What a scenario can — and can’t — tell you"],
    ];
    const parts = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][SERIES.length - 1] || SERIES.length;
    const article = /^(eight|eleven|8|11|18)\b/.test(String(parts)) ? "An" : "A";
    const series = document.createElement("section");
    series.className = "pj-series";
    series.setAttribute("aria-labelledby", "pj-series-title");
    series.innerHTML = `<div class="pj-dock-head"><h3 id="pj-series-title">Inside Frontier Pulse</h3><p>${article} ${parts}-part guide in the Journal: what each chapter shows, how its tools work, and what they cannot tell you.</p></div><ol class="pj-series-list" style="--parts:${SERIES.length}">${SERIES.map(
      ([slug, title], i) =>
        `<li><a class="pj-series-card" href="${route("journal", { post: slug })}" target="_top" style="--part:${i + 1}"><span class="pj-series-part">Part ${i + 1} of ${SERIES.length}</span><b>${title}</b><span class="pj-dock-go">${icon(ICON.arrowUpRight, 15)}</span></a></li>`,
    ).join("")}</ol>`;
    finale.append(series);
  }

  // Provider colours shared with the dashboard's charts.
  const PROVIDER = {
    OpenAI: "#f8f0ed", Anthropic: "#bb6a51", Google: "#b5853f", DeepSeek: "#c4ad93", "Moonshot AI": "#dbb8ab",
    Moonshot: "#dbb8ab", Meta: "#aca4a2", Alibaba: "#bd6c01", Zhipu: "#b47a53", "Z.ai": "#b47a53", NVIDIA: "#a27c71",
    Mistral: "#d5cdca", "Mistral AI": "#d5cdca", xAI: "#efdac2", SpaceXAI: "#efdac2", MiniMax: "#bb8271",
    "Thinking Machines Lab": "#847f7a", Xiaomi: "#b49873", Tencent: "#98918d",
  };
  const providerColor = (provider = "") =>
    PROVIDER[provider] || ["#b49873", "#beb8b3", "#ddc7ab", "#9d7b4d"][[...provider].reduce((a, c) => a + c.charCodeAt(0), 0) % 4];
  const modelOf = (observationId) => app.index.maps.models.get(app.index.maps.observations.get(observationId)?.modelId);
  const modelByName = new Map([...app.index.maps.models.values()].map((m) => [m.name, m]));
  globalThis.__PULSE_KIT__?.provide({ route, icon, ICON, PROVIDER, providerColor, modelOf,
    providerMark: (name) => app.index.data.providerMarks?.[name] || "" });
  function paintProviders() {
    for (const row of $$("#comparison-chart [data-ob]")) {
      const model = modelOf(row.dataset.ob);
      if (model) row.style.setProperty("--pj-provider", providerColor(model.provider));
    }
    for (const th of $$("#matrix thead th:not(:first-child)")) {
      if (th.querySelector(".pj-dot")) continue;
      const model = modelByName.get(th.textContent.trim());
      if (!model) continue;
      const dot = document.createElement("i");
      dot.className = "pj-dot";
      dot.style.setProperty("--pj-provider", providerColor(model.provider));
      th.prepend(dot);
    }
  }
  for (const id of ["comparison-chart", "matrix"]) {
    const node = document.getElementById(id);
    if (node) new MutationObserver(paintProviders).observe(node, { childList: true, subtree: false });
  }
  paintProviders();

  // Compare: the story redraws the chart on every change. A redraw of the
  // same marks in the same view (a new selection, a new order) stays still
  // instead of growing every bar again, and rows that change place glide
  // from where they are on screen. Rows follow their evaluation, never their
  // rank; a row's place is its rank, so it settles without overshooting into
  // a neighbour's. A second order mid-glide carries on from there, and past
  // GLIDES rows they simply take their places.
  const chart = document.getElementById("comparison-chart");
  const GLIDES = 80;
  let drawn = { marks: "", width: 0, places: new Map(), glides: new Map() };
  // Modules insert their own nodes ([data-pj-own]) inside these regions. Those
  // nodes are not the story's marks: they never make a redraw count as new,
  // and inserting or removing them is not a redraw at all.
  const ownedNode = (node) => (node.nodeType === 1 ? node : node.parentElement)?.closest("[data-pj-own]");
  const moduleOnly = (records) => records.every((r) => [...r.addedNodes, ...r.removedNodes].every(ownedNode));
  function settleChart(records) {
    if (records && moduleOnly(records)) return;
    const marks = $$("[data-ob]", chart);
    const lead = [...chart.children].find((node) => !node.hasAttribute("data-pj-own"));
    const key = `${lead?.className || ""}|${marks.map((mark) => mark.dataset.ob).sort().join(" ")}`;
    const steady = key === drawn.marks;
    chart.classList.toggle("pj-steady", steady);
    const places = new Map(marks.map((mark) => [mark.dataset.ob, mark.offsetTop]));
    const glides = new Map();
    if (steady && drawn.width === chart.clientWidth && !motionOff() && marks.length <= GLIDES)
      for (const mark of marks) {
        const id = mark.dataset.ob;
        // On screen, a gliding row is still short of its last place by what
        // its glide has left to travel.
        const glide = drawn.glides.get(id);
        const left = glide ? glide.dy * (1 - (glide.run.effect.getComputedTiming().progress ?? 1)) : 0;
        const dy = (drawn.places.get(id) ?? mark.offsetTop) + left - mark.offsetTop;
        if (Math.abs(dy) > 1) glides.set(id, { dy, run: mark.animate({ translate: [`0 ${dy}px`, "0 0"] }, { duration: CONTINUITY(), easing: STANDARD() }) });
      }
    for (const glide of drawn.glides.values()) glide.run.cancel();
    drawn = { marks: key, width: chart.clientWidth, places, glides };
  }
  if (chart) {
    new MutationObserver(settleChart).observe(chart, { childList: true });
    settleChart();
    chart.classList.remove("pj-steady");
  }
  // A module that changes the rows' size after they were drawn (Compare
  // gives them their tall-screen height when the chapter arrives or the
  // screen changes) has their places read again, so the next new order
  // glides from where the rows stand now. Nothing is drawn, nothing starts
  // gliding, and a glide under way runs on.
  kit?.provide({
    remeasure: (target) => {
      if (!chart || (target !== chart && target !== "#comparison-chart")) return false;
      drawn = { ...drawn, width: chart.clientWidth, places: new Map($$("[data-ob]", chart).map((mark) => [mark.dataset.ob, mark.offsetTop])) };
      return true;
    },
  });
  // The same holds for the report deck, the matrix and the workflow stages:
  // once a chapter has arrived, a redraw of the same marks (a selection, a
  // simulation step) is steady and does not play the arrival again; marks
  // that are new (a new report, the next page) arrive as usual.
  const STEADY = ["#source-deck", "#matrix", "#workflow-graph"];
  const identity = (region) =>
    $$("[data-ob], [data-source], [data-step]", region).map((mark) => mark.dataset.ob || mark.dataset.source || mark.dataset.step).sort().join(" ");
  for (const region of STEADY.map((selector) => $(selector)).filter(Boolean)) {
    let seen = identity(region);
    new MutationObserver((records) => {
      if (records && moduleOnly(records)) return;
      const now = identity(region);
      // A redraw while the page is still hidden (pj-pending, until load) was
      // never seen, so it is not steady: the story's start-up re-measure would
      // otherwise play the matrix's lock on a hidden chapter, and the arrival
      // would inherit that lock's clock instead of locking on anew.
      region.toggleAttribute("data-pj-steady", now === seen && !document.body.classList.contains("pj-pending"));
      seen = now;
    }).observe(region, { childList: true, subtree: region.id === "matrix" });
  }

  // Arrivals: counts run up and groups settle in sequence.
  const format = new Intl.NumberFormat("en");
  // A figure counts up once, the first time its chapter arrives; coming back
  // shows the number as it stands instead of restarting it. It counts from 10
  // (never a lone "0" at display size), and while it moves the moving figure
  // is hidden from assistive technology, which reads a copy of the exact value.
  // A figure the reader has already seen never counts: a chapter reached by
  // scrolling was on screen during the handoff, so its figures stay exact
  // (they would otherwise step back to 10). Only counts count: the field's
  // "2,022" is the numeral the landing's marks leave, exact from its first
  // frame (spec §1.5 point 6, §4.3).
  const counted = new WeakSet();
  const painted = new WeakSet();
  const counting = new Map();
  const COUNT_MS = 800; // the arrival budget: every count ends inside it (§4.1)
  function countUp(element) {
    if (element.pjCounting || counted.has(element) || painted.has(element)) return;
    const target = element.textContent.trim();
    const value = Number(target.replace(/,/g, ""));
    if (!/^[\d,]+$/.test(target) || !Number.isFinite(value) || value < 2) return;
    counted.add(element);
    if (element.closest(".hero-stats") && value === app.index.data.observations.length) return;
    element.pjCounting = true;
    const from = Math.min(10, value);
    const exact = document.createElement("span");
    exact.className = "sr-only pj-count-exact";
    exact.textContent = target;
    element.setAttribute("aria-hidden", "true");
    element.after(exact);
    // Start at once, so the exact value never shows again before the count.
    element.textContent = format.format(from);
    const done = () => {
      counting.delete(element);
      element.pjCounting = false;
      element.removeAttribute("aria-hidden");
      exact.remove();
    };
    // It ends inside its arrival's budget, counted from the arrival itself,
    // and starts from its first painted frame, which therefore shows 10
    // however long that frame took to come (the lift's first frame is a
    // heavy one). Motion turned off mid-count: it lands on its value at once.
    // On a busy device, where frames come far apart, it lands on the last
    // frame before its end rather than on the first one after it: the next
    // frame is expected no sooner than this one came (and at least 50 ms
    // on), so the exact figure is on screen by the end even when the frame
    // after it is late. Landing a frame early only cuts the ease's last,
    // slowest stretch; its first frame always shows 10.
    const end = performance.now() + COUNT_MS;
    let begin = null, last = null;
    let written = element.textContent;
    const step = () => {
      // Another writer owns the element now; leave its value alone.
      if (element.textContent !== written) return done();
      const now = performance.now();
      begin ??= now;
      const due = last !== null && now + Math.max(now - last, 50) >= end;
      last = now;
      const t = motionOff() || due ? 1 : Math.max(0, Math.min(1, (now - begin) / Math.max(1, end - begin)));
      written = t < 1 ? format.format(Math.round(from + (value - from) * (1 - (1 - t) ** 3))) : target;
      element.textContent = written;
      if (t < 1) requestAnimationFrame(step);
      else done();
    };
    counting.set(element, () => { if (element.textContent === written) element.textContent = target; done(); });
    requestAnimationFrame(step);
  }
  const COUNTS = [".hero-stats b", ".coverage-big strong", "#frontier-reactor-core b"].join(",");
  const GROUPS = [".hero-stats > div", ".provider-orbit > button", ".frontier-rail > button", ".source-card", ".trace-node", ".workflow-node", ".policy-stat", ".pj-dock-card"];
  function arrive(panel, pace = "full") {
    for (const selector of GROUPS) $$(selector, panel).forEach((element, i) => element.style.setProperty("--pj-i", Math.min(i, 12)));
    $$("#source-guides > button", panel).forEach((guide, i) => guide.style.setProperty("--pj-g", i));
    for (const region of $$("[data-pj-steady]", panel)) region.removeAttribute("data-pj-steady");
    // Arrival reads every mark in anew, so nothing is left fresh from before.
    for (const mark of $$(".pj-fresh", panel)) mark.classList.remove("pj-fresh");
    // A chapter the reader passes through (quick pace) shows its figures exact.
    if (!motionOff() && pace !== "quick") $$(COUNTS, panel).forEach(countUp);
  }

  // Transport: the chapter's name in sentence case beside its number.
  const activeLabel = $("#active-label");
  const chapterName = document.createElement("span");
  chapterName.className = "pj-chapter";
  chapterName.setAttribute("aria-hidden", "true");
  activeLabel?.after(chapterName);
  const names = ["The field", "Origins", "Absence", "Context", "Compare", "Lineage", "Workflow", "Scenario"];

  // The story's closing cards arrive as the reader reaches them.
  const dockCards = $$(".pj-dock-card, .pj-series-card");
  if ("IntersectionObserver" in window && dockCards.length) {
    const reveal = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-in");
        reveal.unobserve(entry.target);
      }
    }, { threshold: 0.2 });
    dockCards.forEach((card) => { card.classList.add("pj-await"); reveal.observe(card); });
  }

  // Chapter arrivals (spec §4.4). Each chapter change starts its arrival at
  // once: pulse-enter goes on the new panel and comes off every other one,
  // so it never needs a forced reflow to restart. A change less than 700 ms
  // after the previous change (not the load) is a pass-through: quick pace,
  // one short settle of the whole panel and no counts, so scrubbing or
  // pressing Next repeatedly never queues a reading of every chapter. The
  // latest arrival wins.
  const panels = $$(".panel");
  let shown = -1, lastChange = -Infinity, announced = false, pendingFirst = null;
  // An end of the story (00 or 07) is never passed through: a quick change
  // into one is where the reader stops (the last Previous or Next, the end of
  // a scrub, a jump home), so it arrives in full. Chapter 00's radar rise is
  // therefore never played inside a pass-through, which shows nothing moving.
  const ends = [panels[0], panels[panels.length - 1]];
  function enter(panel, { first = false, landing = false, quick = false } = {}) {
    const now = performance.now();
    quick ||= !first && !ends.includes(panel) && now - lastChange < 700;
    if (!first) lastChange = now;
    for (const other of panels) {
      if (other === panel) continue;
      other.classList.remove("pulse-enter");
      delete other.dataset.pjPace;
    }
    if (quick) panel.dataset.pjPace = "quick";
    else delete panel.dataset.pjPace;
    const pace = quick ? "quick" : "full";
    arrive(panel, pace);
    // The radar rises only in a full arrival; settled at once, it stands.
    if (panel === field) arriveRadar({ landing, quick });
    if (!motionOff()) {
      // Only a panel that never lost it (a return within one frame) needs
      // the class re-applied, one frame later, to start again.
      if (!panel.classList.contains("pulse-enter")) panel.classList.add("pulse-enter");
      else {
        panel.classList.remove("pulse-enter");
        requestAnimationFrame(() => { if (panel.classList.contains("active")) panel.classList.add("pulse-enter"); });
      }
    }
    const act = panels.indexOf(panel);
    kit?.emit("arrive", { act, panel, first: !announced, pace });
    announced = true;
  }
  // The first chapter is not announced by the first sync: it arrives at the
  // lift (pulse/motion.js, spec §4.3), so its counts, its radar rise and
  // pulse-enter start in the task that shows it, and "arrive" is emitted
  // once. A reader who changes chapter before the lift gets that chapter's
  // arrival instead, at the lift too.
  kit?.provide({
    arriveFirst: ({ landing = false, quick = false } = {}) => {
      const panel = pendingFirst;
      // A chapter change the story has taken but not drawn yet (go(k) just
      // before the lift) arrives on its next frame instead, announced once.
      if (!panel || panel !== panels[Number(app.getState().act) || 0]) return null;
      pendingFirst = null;
      enter(panel, { first: true, landing, quick });
      return panel;
    },
  });
  // Fail-safe: if the motion module never lifts the page (it failed to
  // load or threw), the story is shown, still, and its first chapter
  // announced. Once the modules are ready this is the only fail-safe for
  // pj-boot: the early script's own leaves it to the lift from then on. Its
  // time counts, like the motion module's own wait for the host, from the
  // end of the load task, so a long one never lets it lift first.
  kit?.on("modules", () => queueMicrotask(() => setTimeout(() => {
    const body = document.body;
    if (body.hasAttribute("data-pj-lifted")) return;
    body.classList.remove("pj-boot");
    body.dataset.pjLifted = String(Math.round(performance.now()));
    kit.emit("lift", { act: shown, landing: false });
    const panel = pendingFirst;
    pendingFirst = null;
    if (panel) enter(panel, { first: true, quick: true });
  }, 1500)));
  // Where the scroll position is now, read live (the story's own timeline
  // updates on its next frame).
  function position() {
    const offsets = app.getOffsets?.() || [0];
    const y = window.scrollY;
    const staged = globalThis.__PULSE_PLACE__?.(y, offsets);
    if (staged) return { at: staged.act, local: staged.local };
    let at = 0;
    while (at < offsets.length - 1 && y >= offsets[at + 1]) at++;
    const span = (offsets[at + 1] ?? offsets[at] + innerHeight) - offsets[at];
    return { at, local: (y - offsets[at]) / Math.max(1, span) };
  }
  // Cost (§4.10): an inactive panel skips rendering (pulse/90-motion.css)
  // unless the handoff shows it: the incoming panel is live from the moment
  // the crossfade can give it any opacity.
  // A panel that skipped rendering kept the style it had when it was last
  // drawn, so anything changed since (a module's class set while the page
  // loaded, a theme switched while the reader was elsewhere) would run its
  // transition the moment the panel is shown again: the chapter's links and
  // cards re-tinting during the handoff, a motion no one asked for. So a
  // panel being shown is styled once as it now is, with its transitions
  // held (90-motion.css), and only then marked awake; its own motions (its
  // arrival, a hover, a selection) run from then on. This comes first in
  // each sync, before any module hears of the frame, and a panel that goes
  // back to skipping its rendering goes back to sleep.
  let readying = -1;
  function wakePanels(read, at, local) {
    let woken = null;
    panels.forEach((panel, i) => {
      const active = panel.classList.contains("active");
      const live = !read && !active &&
        (Number(panel.style.opacity || 0) > 0 || (i === at + 1 && local > 0.78) || i === readying);
      if (live !== panel.hasAttribute("data-pj-live")) panel.toggleAttribute("data-pj-live", live);
      const shown = read || active || live;
      if (shown === panel.hasAttribute("data-pj-awake")) return;
      if (shown) (woken ||= []).push(panel);
      else panel.removeAttribute("data-pj-awake");
    });
    if (!woken) return;
    void getComputedStyle(woken[0]).opacity; // the one style pass, transitions held
    for (const panel of woken) panel.setAttribute("data-pj-awake", "");
  }
  function sync() {
    const state = app.getState();
    const act = Number(state.act) || 0;
    const body = document.body;
    const read = body.classList.contains("read-mode");
    const { at, local } = position();
    wakePanels(read, at, local);
    const motion = motionOff() ? "off" : "on", type = state.textMotion === false ? "off" : "on";
    if (body.dataset.pjMotion !== motion) body.dataset.pjMotion = motion;
    // The kinetic-type toggle now means "headlines wipe in on arrival".
    if (body.dataset.pjType !== type) body.dataset.pjType = type;
    kit?.emit("sync", { state, act });
    for (const [a, spec] of deepLinks) {
      const href = spec.href(state);
      if (a.getAttribute("href") !== href) a.setAttribute("href", href);
    }
    // The selected evaluation is marked wherever it is charted.
    for (const row of $$("#comparison-chart .pj-selected")) if (row.dataset.ob !== state.cell) row.classList.remove("pj-selected");
    if (state.cell) $(`#comparison-chart [data-ob="${CSS.escape(state.cell)}"]:not(.pj-selected)`)?.classList.add("pj-selected");
    if (act !== shown) {
      const first = shown === -1;
      shown = act;
      chapterName.innerHTML = `<b>${String(act).padStart(2, "0")}</b><span>${names[act] || ""}</span>`;
      const panel = panels[act];
      if (first) {
        pendingFirst = panel || null;
        // The chapter the story opened at (its URL or a restored session),
        // as the story noted it when it started (hook H20): a chapter change
        // made since, before the lift (the reader, a guide, a host, go(k)),
        // is told from this one (pulse/motion.js), even one made before
        // this layer ran.
        kit?.provide({ entryAct: Number(globalThis.__PULSE_ENTRY_ACT__ ?? act) || 0 });
      } else if (panel && !body.hasAttribute("data-pj-lifted")) {
        // A chapter change made before the lift while no module is there to
        // lift at once (a guide, a host or go(k) while the modules still
        // load; with the motion module loaded, the change lifts the page
        // when the kit hears this sync, before this point) would play its
        // arrival behind the readiness gate, and the lift would show only
        // its tail. It arrives at the lift instead, announced once, as the
        // chapter the reader is on, and the reader counts as having moved
        // first (data-pj-moved, read by pulse/motion.js): no landing plays,
        // even if they come back to the chapter they opened at.
        pendingFirst = panel;
        body.dataset.pjMoved = "";
      } else if (panel) {
        pendingFirst = null;
        // Reached by scrolling, the chapter becomes current mid-handoff and
        // is shown by the crossfade that follows: its figures stay exact.
        // Reached by a jump, it was never on screen: they count once.
        const scrolled = at + 1 === act || (at === act && local > 0.5);
        if (scrolled && !body.classList.contains("pj-boot")) for (const figure of $$(COUNTS, panel)) painted.add(figure);
        enter(panel);
      }
    }
    // The lift left the first arrival to a chapter change that the reader
    // then took back before it was drawn: the chapter they are on arrives,
    // settled, so it is still announced once.
    if (pendingFirst && body.hasAttribute("data-pj-lifted")) {
      const panel = pendingFirst;
      pendingFirst = null;
      enter(panel, { first: true, quick: true });
    }
    // What this frame shows has been seen: its figures never count again.
    if (!body.classList.contains("pj-pending") && !body.classList.contains("pj-boot"))
      for (const panel of panels)
        if (read || Number(panel.style.opacity || 0) > 0) for (const figure of $$(COUNTS, panel)) painted.add(figure);
  }
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; sync(); });
  };
  for (const type of ["scroll", "popstate", "hashchange", "resize"]) window.addEventListener(type, schedule, { passive: true });
  for (const type of ["click", "keydown", "input", "change"]) document.addEventListener(type, schedule);
  // The two chapters after the first have the most to lay out, and did it in
  // the frame they came into view: a visible catch in the scroll. Each is
  // drawn once ahead of time instead, unseen (it has no opacity) and still
  // inert, while the reader rests on the first chapter and nothing scrolls;
  // its own modules lay it out then, and find it ready later.
  const ahead = [1, 2];
  let scrolledAt = 0;
  addEventListener("scroll", () => { scrolledAt = performance.now(); }, { passive: true });
  function readyNext() {
    if (!ahead.length || app.getState().act !== 0) return;
    const busy = document.hidden || document.body.classList.contains("read-mode") || performance.now() - scrolledAt < 400;
    if (busy) return void setTimeout(readyNext, 500);
    readying = ahead.shift();
    schedule();
    setTimeout(() => {
      readying = -1;
      schedule();
      setTimeout(readyNext, 200);
    }, 120);
  }
  kit?.on("lift", () => setTimeout(readyNext, 900));
  // Every chapter the story draws is synced, whatever moved it. A Home or
  // End key on the scrub asks for this layer's frame first; the story draws
  // the new chapter after it, and the scroll that move causes arrives while
  // the frame is still queued, so nothing else would ask again: the chapter
  // would be on screen unannounced (no arrival, its panel never awake, the
  // crumb, the rail's place and the horizon on the chapter left). The story
  // publishes the chapter it drew on body[data-act]; one it has drawn that
  // this layer has not shown asks for one more frame. It compares, so the
  // story's own redraws of the same chapter never ask for frames at rest.
  new MutationObserver(() => {
    if (document.body.dataset.act !== String(shown)) schedule();
  }).observe(document.body, { attributes: true, attributeFilter: ["data-act"] });
  sync();

  // Motion reduced mid-story, from the system or the dashboard's switch: the
  // story reacts to its own menu at once, but to these only on its next
  // frame. A running tour stops, as it does for a system request, and the
  // story redraws still (its scroll handler asks for the frame).
  window.addEventListener("unibench:motion", () => {
    if (globalThis.__PULSE_MOTION__.reduced()) {
      const tour = $("#tour-button");
      if (tour && /stop/i.test(tour.textContent || "")) tour.click();
      settleMotion();
    }
    window.dispatchEvent(new Event("scroll"));
    schedule();
  });
  // Whatever turned motion off (any of the four sources, announced once by
  // the kit), this layer's own scripted motion already under way (a radar
  // still rising, a row still gliding, a figure still counting) lands where
  // it was going; its CSS motion stops with data-pj-motion.
  function settleMotion() {
    for (const run of document.getAnimations())
      if (!(run instanceof CSSAnimation) && !(run instanceof CSSTransition) && run.effect?.getComputedTiming().endTime !== Infinity) run.finish();
    for (const finish of [...counting.values()]) finish();
  }
  kit?.on("motion", ({ off }) => { if (off) settleMotion(); });

  // The story says why motion is off in its own words ("your system
  // requests…"). When the dashboard's switch is the reason, say so.
  const SYSTEM_REASON = /^Your system requests reduced motion/;
  const toastNode = $("#toast");
  function nameReason(root) {
    const motion = globalThis.__PULSE_MOTION__;
    if (!motion.switched() || motion.system()) return;
    const note = $("#motion-toggle", root)?.closest(".motion-row")?.querySelector("small");
    if (note && SYSTEM_REASON.test(note.textContent))
      note.textContent = "The dashboard’s Reduce motion switch is on; that preference takes priority.";
    if (toastNode && /system reduced-motion request to play the tour/.test(toastNode.textContent))
      toastNode.textContent = "The dashboard’s Reduce motion switch is on; turn it off to play the tour.";
  }
  const toolContent = $("#tool-content");
  if (toolContent) new MutationObserver(() => nameReason(toolContent)).observe(toolContent, { childList: true, subtree: true });
  if (toastNode) new MutationObserver(() => nameReason(document)).observe(toastNode, { childList: true, characterData: true, subtree: true });
})();

/* Pulse studio and shared polish. Dialogs name their place and tool instead of
   the build's codename, and segmented controls slide one selection between
   their choices. Inside the dashboard (?mode=workspace) the story becomes a
   workspace: the chapter index is a stepper in the studio bar, search is scoped
   to the story while ⌘K stays the dashboard's search everything, and the host
   dims its own chrome while a story dialog is open. Presentation only; the
   story is driven through window.__CONTINUUM__. */
(() => {
  "use strict";
  const app = window.__CONTINUUM__;
  if (!app || document.body.dataset.pjInit !== "true") return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const inWorkspace = new URLSearchParams(location.search).get("mode") === "workspace";
  const hosted = window.parent !== window;
  const tell = (message) => {
    if (hosted) window.parent.postMessage(message, location.origin);
  };
  const still = () =>
    document.body.dataset.pjMotion === "off" || globalThis.__PULSE_MOTION__.reduced();

  // Dialogs: "Pulse studio · Evidence ledger", not "CONTINUUM / LEDGER". The
  // tool's key stays readable on data-kind.
  const TOOLS = {
    search: "Search",
    notebook: "Notebook",
    frontier: "Frontier registry",
    motion: "Motion",
    layers: "Layers",
    ledger: "Evidence ledger",
    paired: "Paired evaluations",
    cohort: "Cohort",
    "lab-cohort": "Cohort",
    sources: "Source reports",
    inspect: "Inspector",
    protocol: "Protocol scanner",
    map: "Coverage map",
    "map-group": "Coverage group",
    bin: "Distribution bin",
    "trace-source": "Trace · Source",
    "trace-model": "Trace · Model",
    "trace-evaluation": "Trace · Evaluation",
    "trace-observation": "Trace · Original cell",
  };
  const kind = $("#dialog-kind");
  function nameDialog() {
    const match = /^CONTINUUM \/ (.+)$/.exec(kind.textContent.trim());
    if (!match) return;
    const key = match[1].toLowerCase();
    const tool = TOOLS[key] || key.replace(/-/g, " ").replace(/^./, (letter) => letter.toUpperCase());
    kind.dataset.kind = key;
    kind.textContent = `${inWorkspace ? "Pulse studio" : "Frontier Pulse"} · ${tool}`;
  }
  if (kind) {
    new MutationObserver(nameDialog).observe(kind, { childList: true, characterData: true, subtree: true });
    nameDialog();
  }

  // Segmented controls: the selection is one thumb that slides to the pressed
  // choice. It is the group's ::before, placed with the pressed button's own
  // layout box, so no markup is added and clicks always reach the buttons.
  const groups = $$(".lens-switch, .segmented, .filter-row, .origin-modes").filter((group) =>
    group.querySelector(":scope > button[aria-pressed]"),
  );
  function placeThumb(group) {
    const pressed = group.querySelector(':scope > button[aria-pressed="true"]');
    if (!pressed || !pressed.offsetWidth) {
      group.classList.remove("pj-seg-on");
      return;
    }
    group.style.setProperty("--pj-thumb-x", `${pressed.offsetLeft}px`);
    group.style.setProperty("--pj-thumb-y", `${pressed.offsetTop}px`);
    group.style.setProperty("--pj-thumb-w", `${pressed.offsetWidth}px`);
    group.style.setProperty("--pj-thumb-h", `${pressed.offsetHeight}px`);
    group.classList.add("pj-seg-on");
  }
  const placeThumbs = () => groups.forEach(placeThumb);
  for (const group of groups) {
    group.classList.add("pj-seg");
    new MutationObserver(() => placeThumb(group)).observe(group, {
      attributes: true,
      attributeFilter: ["aria-pressed"],
      subtree: true,
    });
  }
  placeThumbs();
  // Slide only between choices, never in from the corner on arrival.
  requestAnimationFrame(() => requestAnimationFrame(() => groups.forEach((group) => group.classList.add("pj-seg-ready"))));
  if ("ResizeObserver" in window) {
    const resized = new ResizeObserver((entries) => entries.forEach((entry) => placeThumb(entry.target)));
    groups.forEach((group) => resized.observe(group));
  }
  window.addEventListener("resize", placeThumbs, { passive: true });
  document.fonts?.ready.then(placeThumbs);

  if (!inWorkspace) return;

  // Chapter stepper: the index sits in the studio bar; chapters already read
  // are marked, and the current one fills as the reader moves through it.
  const steps = $$(".side-index button");
  // The stepper sits left of the tools, so it comes first in tab order too;
  // the dashboard owns the primary navigation.
  $(".masthead")?.before($(".side-index"));
  $(".masthead nav")?.setAttribute("aria-label", "Story tools");
  // Chapter guide: the dashboard keeps a guide to each chapter beside the
  // story. This button shows or hides it; the host reports which (ContinuumFrame).
  const guideButton = document.createElement("button");
  if (hosted) {
    guideButton.id = "pj-guide";
    guideButton.type = "button";
    guideButton.title = "Chapter guide";
    guideButton.setAttribute("aria-pressed", "false");
    guideButton.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/></svg><span>Guide</span>';
    guideButton.addEventListener("click", () => tell({ type: "unibench:guide-toggle" }));
    $(".masthead nav")?.append(guideButton);
  }
  steps.forEach((step, i) => step.style.setProperty("--pj-step", i));
  $$(".masthead nav > *").forEach((tool, i) => tool.style.setProperty("--pj-tool", i));
  function paintSteps() {
    const act = Number(app.getState().act) || 0;
    const timeline = app.getTimeline?.() || { act, local: 0 };
    steps.forEach((step, i) => {
      const fill = i < act ? 1 : i > act || timeline.act !== act ? 0 : Math.min(1, Math.max(0, timeline.local));
      step.style.setProperty("--pj-fill", fill.toFixed(3));
      step.classList.toggle("is-past", i < act);
    });
  }
  let painting = false;
  const schedule = () => {
    if (painting) return;
    painting = true;
    requestAnimationFrame(() => {
      painting = false;
      paintSteps();
    });
  };
  for (const type of ["scroll", "resize", "popstate", "hashchange"]) window.addEventListener(type, schedule, { passive: true });
  for (const type of ["click", "keydown"]) document.addEventListener(type, schedule);
  // A chapter drawn after this frame ran (a Home or End key on the scrub)
  // paints the steps once more.
  let drawnAct = document.body.dataset.act;
  new MutationObserver(() => {
    if (document.body.dataset.act === drawnAct) return;
    drawnAct = document.body.dataset.act;
    schedule();
  }).observe(document.body, { attributes: true, attributeFilter: ["data-act"] });
  paintSteps();

  // Search here finds evidence in the story (/). ⌘K is the dashboard's search
  // everything, wherever the focus is.
  const search = $("#search-open");
  if (search) {
    const label = [...search.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim());
    if (label) label.nodeValue = "Find evidence ";
    const key = $("kbd", search);
    if (key) key.textContent = "/";
    search.setAttribute("aria-keyshortcuts", "/");
    search.title = "Find evidence in this story (/)";
  }
  window.addEventListener(
    "keydown",
    (event) => {
      // Opened on its own, the page keeps its own ⌘K search.
      if (!hosted || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if ($("#tool-dialog")?.open) app.close();
      tell({ type: "unibench:open-palette" });
    },
    true,
  );
  const shortcuts = $("#pulse-shortcuts");
  if (shortcuts) {
    for (const row of $$(":scope > div", shortcuts)) {
      if ($("kbd", row)?.textContent !== "⌘K or /") continue;
      $("kbd", row).textContent = "/";
      $("span", row).textContent = "Find evidence in this story";
      const everything = document.createElement("div");
      everything.innerHTML = "<kbd>⌘K</kbd><span>Search everything in UniBench</span>";
      row.after(everything);
    }
  }

  // The host dims its rail and top bar while a story dialog is open, and a
  // click there closes the dialog, as a backdrop click does here.
  const dialog = $("#tool-dialog");
  let reported = false;
  const report = () => {
    const open = Boolean(dialog?.open);
    if (open === reported) return;
    reported = open;
    tell({ type: "unibench:pulse-dialog", open });
  };
  if (dialog) new MutationObserver(report).observe(dialog, { attributes: true, attributeFilter: ["open"] });
  window.addEventListener("pagehide", () => {
    if (!reported) return;
    reported = false;
    tell({ type: "unibench:pulse-dialog", open: false });
  });
  // The guide may open these tools, and press only these controls, each in its
  // own chapter. Workflow runs restart so every press plays the same way.
  const OPENS = new Set(["frontier", "notebook", "search", "ledger", "sources", "paired", "inspect"]);
  const restartRun = (fail) => () => {
    $("#run-reset")?.click();
    const gate = $("#run-fail");
    if (gate) gate.checked = fail;
  };
  const PRESS = {
    "lens-sphere": [0, '.lens-switch [data-lens="sphere"]'],
    "origins-landscape": [1, '[data-origin-view="landscape"]'],
    "absence-missing": [2, '.filter-row [data-kind="missing"]'],
    "absence-numeric": [2, '.filter-row [data-kind="numeric"]'],
    "context-scanner": [3, "#lab-show-scanner"],
    "compare-spectrum": [4, '.chart-toolbar [data-chart="spectrum"]'],
    "compare-distribution": [4, '.chart-toolbar [data-chart="distribution"]'],
    "lineage-follow": [5, "#follow-trace"],
    "workflow-play": [6, "#run-play", restartRun(false)],
    "workflow-break": [6, "#run-play", restartRun(true)],
    "scenario-lean": [7, '#scenario-studio [data-policy-preset="lean"]'],
    "scenario-redundant": [7, '#scenario-studio [data-policy-preset="redundant"]'],
  };
  const validAct = (act) => Number.isInteger(act) && act >= 0 && act < steps.length;
  let guided = null, guidedTimer = 0;
  function perform({ act, press, tool }) {
    const control = typeof press === "string" && Object.hasOwn(PRESS, press) ? PRESS[press] : null;
    const opens = typeof tool === "string" && OPENS.has(tool) ? tool : null;
    if (!control && !opens) return;
    const chapter = control ? control[0] : validAct(act) ? act : null;
    if (dialog?.open) app.close();
    if (chapter !== null && Number(app.getState().act) !== chapter) app.go(chapter);
    // The chapter becomes interactive on the story's next frame.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (opens) {
          app.open(opens);
          return;
        }
        const [, selector, prepare] = control;
        const target = $(selector);
        if (!target) return;
        prepare?.();
        if (target.disabled) return;
        target.click();
        // Show the reader which control the guide pressed. Some controls
        // re-render when pressed, so the ring goes on the current one. Only
        // the latest press rings; an earlier ring's timer never cuts it short.
        if (still()) return;
        requestAnimationFrame(() => {
          const pressed = $(selector);
          if (!pressed) return;
          if (guided && guided !== pressed) guided.classList.remove("pj-guided");
          clearTimeout(guidedTimer);
          pressed.classList.remove("pj-guided");
          void pressed.offsetWidth;
          pressed.classList.add("pj-guided");
          guided = pressed;
          guidedTimer = setTimeout(() => {
            pressed.classList.remove("pj-guided");
            guided = null;
          }, 2400);
        });
      }),
    );
  }
  window.addEventListener("message", (event) => {
    if (event.origin !== location.origin || event.source !== window.parent) return;
    const { type, act } = event.data || {};
    if (type === "unibench:pulse-close" && dialog?.open) app.close();
    if (type === "unibench:pulse-go" && validAct(act)) {
      if (dialog?.open) app.close();
      app.go(act);
    }
    if (type === "unibench:pulse-do") perform(event.data);
    if (type === "unibench:guide-state" && guideButton.isConnected) {
      guideButton.setAttribute("aria-pressed", String(event.data.open === true));
      if (event.data.focus === true) guideButton.focus({ preventScroll: true });
    }
  });

  // Arrival: the studio bar settles from above and the transport from below.
  if (!still()) {
    document.body.classList.add("pj-arrive");
    setTimeout(() => document.body.classList.remove("pj-arrive"), 1600);
  }
})();

/* Per-area modules (public/continuum/pulse/), one owner each, run in this
   order after this file and before the load event (async = false keeps the
   order and holds load). Never import(): the specs read module-made DOM
   straight after load. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  Object.freeze(kit);
  document.body.dataset.pjModules = "loading";
  // Every appended script holds the load event, so load means they have all
  // run. The page becomes complete in this one task (§2.7): modules ready,
  // studio layout, the gate lifted, data-ready, the host told, then "modules".
  window.addEventListener("load", () => {
    const body = document.body;
    body.dataset.pjModules = "ready";
    if (kit.inWorkspace) body.classList.add("pulse-in-workspace");
    body.classList.remove("pj-pending");
    body.dataset.ready = "true";
    if (kit.hosted) window.parent.postMessage({ type: "unibench:pulse-ready" }, location.origin);
    kit.emit("modules");
    // Still in this task, so before any frame: the story measures its
    // kinetic letters again in the type every module has now applied (hook
    // H17); its own re-measure waits 80 ms after a resize.
    window.__CONTINUUM__?.measureType?.();
  }, { once: true });
  const names = ["cohort", "motion", "chrome", "field", "origins-absence", "context-compare", "lineage-workflow", "scenario-closing", "scenes", "chapters"];
  // When the last of them has run (or failed to load), the time is noted for
  // the early script's fail-safe: from then on only load itself is awaited,
  // and a load held up by something else does not keep the page hidden.
  let waiting = names.length;
  const ran = () => {
    if (--waiting === 0) globalThis.__PULSE_MODULES_RAN__ = performance.now();
  };
  for (const name of names) {
    const script = document.createElement("script");
    script.src = `/continuum/pulse/${name}.js`;
    script.async = false;
    script.addEventListener("load", ran, { once: true });
    script.addEventListener("error", ran, { once: true });
    document.body.append(script);
  }
})();
