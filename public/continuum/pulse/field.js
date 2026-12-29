/* Frontier Pulse · chapter 00, the field. Owner: U3 field. Spec: .cache/pulse-design/PULSE-SPEC.md §6.0. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  const { app, index, $, $$, make, on, watch, motionOff } = kit;
  const hero = $(".panel.hero");
  if (!hero) return;
  const data = index.data;
  const registry = kit.registry;
  const format = new Intl.NumberFormat("en");
  const SVG = "http://www.w3.org/2000/svg";
  // "18 Sep" and "19 Sep 2026", as the dashboard writes dates. Not Intl:
  // its en-GB short month for September is "Sept". A full date is the kit's
  // (every chapter writes it the same way); the rail's day and month, which
  // drop the year the head already states, are written here.
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const ymd = (iso) => /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  const dayMonth = (iso) => {
    const m = ymd(iso);
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : "Undated";
  };
  const fullDate = (iso) => {
    const m = ymd(iso);
    if (!m) return "Undated";
    return kit.fmtDate ? kit.fmtDate(m[0]) : `${dayMonth(iso)} ${m[1]}`;
  };
  const own = (el) => kit.own(el);
  const wide = () => innerWidth > 760;
  const reading = () => document.body.classList.contains("read-mode");
  const lane = () => wide() && !reading();
  const timeOf = (iso, text) => {
    const time = own(make("time", "", text));
    time.dateTime = String(iso).slice(0, 10);
    return time;
  };
  // Every write below is guarded, so re-running a decorator after one of
  // the story's re-renders changes nothing that is already right.
  const setAttr = (el, name, value) => {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const setText = (el, text) => {
    if (el && el.textContent !== text) el.textContent = text;
  };
  const setVar = (el, name, value) => {
    if (!el || (el.style.getPropertyValue(name) || "") === (value || "")) return;
    if (value) el.style.setProperty(name, value);
    else el.style.removeProperty(name);
  };
  const toggle = (el, name, on) => {
    if (el.hasAttribute(name) !== on) el.toggleAttribute(name, on);
  };

  /* ---- One measuring pass per frame. The story re-renders the rail, the
     radar, the legend and the registry in one go on every selection. The
     decorators below only write words and attributes in reply; everything
     that reads layout is queued here and runs once, in the next frame, after
     all of the story's writes, so no decorator forces a layout in between
     them (the registry dialog repaints 26 cards on every pick). --------- */
  const queue = new Set();
  let queued = 0;
  function later(job) {
    queue.add(job);
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      const jobs = [...queue];
      queue.clear();
      for (const run of jobs) {
        try { run(); } catch (error) { console.error("Frontier Pulse field:", error); }
      }
    });
  }

  // While a dialog covers the page (the registry repaints the rail, the
  // radar and the legend on every pick in it), the lane's measuring waits
  // for the dialog to close and then runs once.
  const dialog = $("#tool-dialog");
  const covered = () => Boolean(dialog?.open);
  const waiting = new Set();
  function laneJob(job) {
    if (covered()) waiting.add(job);
    else later(job);
  }
  // Rows rewritten while the dialog covered the rail are brought into view
  // at once when it closes (reveal): no glide plays behind a closing dialog,
  // and the reader's pick is in place, whole, as soon as the rail shows.
  let hushed = false;
  function flushWaiting() {
    if (covered() || !waiting.size) return;
    hushed = true;
    for (const job of waiting) later(job);
    later(() => { hushed = false; });
    waiting.clear();
  }
  dialog?.addEventListener("close", flushWaiting);

  /* ---- Field ink (§3.4, open question 5). On acts 0 and 1 each cell wears
     its provider's ink (the legend above names it); every other act draws
     the story's lit ember. The canvas fades a mark with its depth: at act 0
     it draws them at 30% to 82% alpha, most of them at 50% or more, where
     each pastel measures 3:1 or more on the page. The legend's swatches wear
     the same ink; missing cells keep their own ink, drawn hollow. The cursor
     stays unset (the crosshair draws in the neutral fg) until the reader
     chooses a cell. ------------------------------------------------------ */
  const INK_ALPHA = 0.5;
  const PAGE = [14, 8, 4]; // --bg
  const hex = (value) => {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(value).trim());
    return m ? m.slice(1).map((part) => parseInt(part, 16)) : null;
  };
  // sRGB ⇄ OKLab (the published OKLab matrices), to move in lightness alone.
  const toLinear = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toGamma = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
  const oklab = ([r, g, b]) => {
    [r, g, b] = [r, g, b].map(toLinear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const linearOf = ([L, A, B]) => {
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map(toLinear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // The missing ink is lifted in lightness alone, until its outline at half
  // alpha reaches 3:1 on the page.
  function lifted3(rgb) {
    const [L0, a, b] = oklab(rgb);
    for (let L = L0; L < 1; L += 0.005) {
      const ink = linearOf([L, a, b]).map(toGamma);
      const drawn = ink.map((v, i) => v * INK_ALPHA + PAGE[i] * (1 - INK_ALPHA));
      if (contrast(drawn, PAGE) >= 3) return ink.join(",");
    }
    return rgb.join(",");
  }
  /* ---- Folio: the snapshot chip, as the dashboard's top bar states it
     ("Through" the latest retrieval date of the snapshot's reports, the day
     written as the bar writes it: "12 Sep 2026"). ---------------------- */
  const folio = $(".eyebrow", hero);
  const chip = $(".eyebrow-right", folio || hero);
  const through = data.sources
    .map((source) => String(source.retrievedAt || "").slice(0, 10))
    .filter(Boolean)
    .sort()
    .at(-1);
  if (chip) {
    chip.classList.add("pj-snapshot");
    const dot = own(make("i"));
    dot.setAttribute("aria-hidden", "true");
    const parts = [dot, "Snapshot · Through "];
    parts.push(through ? timeOf(through, fullDate(through)) : "an unknown date");
    parts.push(` · ${data.sources.length} reports`);
    chip.replaceChildren(...parts);
  }

  /* ---- Live: the newest language model on a public API, between the two,
     asked for once a minute (api/new-models.js words it). The page's other
     figures are a snapshot; this one line is not, and says so. A host
     without the endpoint shows no line. ------------------------------- */
  const live = own(make("a", "pj-live"));
  live.href = "/dashboard?view=launches";
  live.target = "_top";
  const askLive = async () => {
    if (document.hidden) return;
    try {
      const response = await fetch("/api/new-models?newest");
      const newest = response.ok ? await response.json() : null;
      if (typeof newest?.name !== "string") return;
      const part = (name, text) => make("span", name, text);
      live.replaceChildren(
        part("pj-live-tag", "New"),
        make("b", "", newest.name),
        part("pj-live-company", newest.company),
        part("pj-live-price", newest.price.replace(" per 1M tokens", " per 1M")),
        part("pj-live-since", newest.since),
      );
      live.title = `Newest language model on an API: ${newest.name} from ${newest.company}, ${newest.price}. Open all models`;
      if (!live.isConnected) chip?.before(live);
    } catch {
      // Offline or no answer: the line stands as it was.
    }
  };
  if (folio && chip) {
    void askLive();
    setInterval(askLive, 60_000);
    document.addEventListener("visibilitychange", askLive);
  }

  const title = $(".hero-title", hero);

  /* ---- Lens switch: its caption follows it, in reading order. ---------- */
  const coordinate = $(".hero-coordinate", hero);
  const arms = make("span");
  if (coordinate) {
    const caption = own(make("p", "pj-lens-caption"));
    caption.append(arms, make("i", "", " · "), make("small", "", "brighter = nearer the best in its own test, hollow = no number"));
    coordinate.append(caption);
  }
  const sayLens = (lens) => setText(arms, lens === "sphere" ? "One cell = one result" : lens === "helix" ? "One cell = one result, one strand = one report" : "One cell = one result, one arm = one report");
  sayLens(app.getState().lens);

  /* ---- Figures: three counts with their words; the cells figure carries a
     note whose every number is computed from the snapshot (§1.5.9). ------ */
  const stats = $(".hero-stats", hero);
  const figures = stats ? $$(":scope > div", stats) : [];
  ["Source reports", "Model configurations", "Original cells"].forEach((words, i) =>
    setText(figures[i] && $(":scope > span", figures[i]), words));
  const cohort = kit.cohort();
  const total = data.observations.length;
  const numeric = data.observations.filter((row) =>
    cohort ? cohort.cellState(row) === "numeric" : Number.isFinite(row.value)).length;
  const original = data.manifest?.originalSnapshot;
  const first = [original?.numeric, original?.nonnumeric].every(Number.isFinite) ? original.numeric + original.nonnumeric : null;
  const cells = figures[2];
  if (cells) {
    const note = make(
      "span",
      "sr-only pj-figure-note",
      `${format.format(numeric)} with a number, ${format.format(total - numeric)} without.` +
        (first !== null && first <= total
          ? ` ${format.format(first)} came with the story's first snapshot; ${format.format(total - first)} were imported since.`
          : ""),
    );
    note.id = "pj-field-cells-note";
    own(note);
    cells.append(note);
    setAttr($(":scope > span", cells), "aria-describedby", note.id);
    // The same words on screen: under the figures on a phone, beside them on a wide frame.
    const under = own(make("p", "pj-figures-note", note.textContent));
    under.setAttribute("aria-hidden", "true");
    cells.after(under);
  }
  // The ledger: the row's last text action, named in words.
  const ledger = stats && $(".round-action", stats);
  if (ledger) {
    const arrow = make("span", "", "↗");
    arrow.setAttribute("aria-hidden", "true");
    ledger.replaceChildren("Open the evidence ledger ", arrow);
    ledger.setAttribute("aria-label", "Open the evidence ledger");
  }

  const rail = $("#frontier-rail", hero);
  const orbit = $("#provider-orbit", hero);
  const reactor = $("#frontier-reactor", hero);
  const chips = () => (orbit ? $$(":scope > button", orbit) : []);
  const railRows = () => (rail ? $$(":scope > button", rail) : []);
  const railHead = () => rail && $(".frontier-rail-head", rail);
  // The 2px focus ring at its 2px offset needs 4px of room inside a
  // scroller; rows and chips are scrolled into view with that room kept.
  const RING = 4;

  // The phone strip shows a release that peeks in at its end once its date
  // reads whole there (the 6px inset and the 43px date, with a little air);
  // a thinner sliver waits. At rest the peek is its date alone: the name
  // starts 62px into a release (21-field.css), past the strip's end.
  const PEEK = 58;
  // The releases that waited at the last measure, by id: the story rewrites
  // the rail's rows on every pick, and its new rows start out as they were
  // (decorateRail), so a row that waits is never drawn for a frame and then
  // faded out again.
  let waitingIds = new Set(), peekIds = new Set();
  // A release the strip is gliding to (a smooth reveal in flight): it reads
  // as it slides in, rather than waiting until the glide has brought it in
  // whole, so the reader's own pick is never briefly invisible.
  let glide = null;
  function markRail() {
    if (!rail) return;
    const rows = railRows();
    const out = new Set();
    // On a phone the rail is a sideways strip under its head, and what a
    // tap does matches what it lands on. A release wholly in view is picked
    // by a tap. One passing the strip's start edge (mid-swipe) waits,
    // transparent and out of the pointer's way, over its whole remnant: a
    // tap on what looks like empty ground never picks it, and no fragment
    // of a name is left at that edge. One that peeks in at the end, its date
    // whole in view (the strip's end fade thins the rest of it), is the cue
    // that more follow: a tap on it brings it in whole, as a swipe would
    // (the strip's own click, below), and a tap on it then picks it. A
    // thinner sliver waits. A
    // swipe rests on a release's start (21-field.css), and the strip's end
    // is padded so that its last rest is one too (padStrip): at rest nothing
    // is cut at the start.
    const peeks = new Set();
    if (!wide() && !reading()) {
      const strip = rail.getBoundingClientRect();
      for (const row of rows) {
        if (row.dataset.frontierSelect === glide) continue;
        const r = row.getBoundingClientRect();
        if (r.left >= strip.left - 0.5 && r.right <= strip.right + 0.5) continue;
        // (Within a pixel: stripWidth leaves exactly PEEK at rest, and the
        // strip's width is measured in whole pixels.)
        if (r.left >= strip.left - 0.5 && strip.right - r.left >= PEEK - 1) peeks.add(row);
        else out.add(row);
      }
    }
    for (const row of rows) toggle(row, "data-pj-peek", peeks.has(row));
    peekIds = new Set([...peeks].map((row) => row.dataset.frontierSelect));
    for (const row of rows) toggle(row, "data-pj-out", out.has(row));
    waitingIds = new Set([...out].map((row) => row.dataset.frontierSelect));
    // New rows now carry their own state: from here on, a change of it is
    // a change the reader sees, and fades (21-field.css). (One style read
    // settles the new rows as they are, so dropping the mark below does not
    // turn the state they were born with into a fade.)
    const fresh = rows.filter((row) => row.hasAttribute("data-pj-fresh"));
    if (fresh.length) {
      void getComputedStyle(fresh[0]).opacity;
      for (const row of fresh) row.removeAttribute("data-pj-fresh");
    }
    // The sliding outline is the rail's own ::before (21-field.css), so it
    // is told apart: it goes transparent while its row waits, and never
    // frames an empty band or the half of a row under the head.
    toggle(rail, "data-pj-mark-out", rows.some((row) => out.has(row) && row.classList.contains("selected")));
  }
  // Every release in the strip is one width, set from the strip's own: as
  // many whole releases as fit at 176px or more, sharing the strip so that
  // PEEK px of the next one are left over (to within a pixel or two of
  // rounding). Every rest then shows the same thing: whole releases and the
  // next one's date peeking in, the cue that more follow, and never a cut
  // word. (As wide as each name, a 236px release at a 320px phone's start
  // left 30px of the next: too thin to show, so the strip ended on blank
  // ground; capped at 236px, a 390px phone's peek showed half a name.) The
  // wider releases also keep the longest names to two lines.
  const STRIP_MIN = 176;
  function stripWidth(view) {
    const room = view - RING - PEEK;
    const fit = Math.max(1, Math.floor(room / (STRIP_MIN + RING)));
    return Math.max(STRIP_MIN, Math.floor(room / fit) - RING);
  }
  // The phone strip's end is padded so that its last rest, too, is a
  // release's start: the strip then never comes to rest with its first
  // release cut. The pad is what the strip's natural end lacks to bring the
  // first release from which the rest all fit whole to that start (less
  // than one release of ground after the last, the list's own end).
  function padStrip() {
    if (!rail) return;
    const rows = railRows(), last = rows.at(-1);
    if (wide() || reading() || !last) {
      setVar(rail, "--pj-strip-w", "");
      return setVar(rail, "--pj-strip-end", "");
    }
    const view = rail.clientWidth;
    setVar(rail, "--pj-strip-w", `${stripWidth(view)}px`);
    const end = last.offsetLeft + last.offsetWidth + RING;
    const first = rows.find((row) => end - (row.offsetLeft - RING) <= view + 0.5);
    const pad = first ? Math.max(0, Math.ceil(first.offsetLeft - RING - (end - view))) : 0;
    setVar(rail, "--pj-strip-end", pad ? `${pad}px` : "");
  }

  /* ---- The chapter scrolls with the page: a block cut by its top (under the
     masthead, and on a phone the chapter strip under it) or its foot (at
     the transport) waits, transparent, until it is scrolled in whole; the
     folio and each line of the poster too. While more waits below, "More
     below ↓" reads right under the last block shown. ----------------------- */
  const fieldMore = own(make("p", "pj-field-more", "More below ↓"));
  fieldMore.setAttribute("aria-hidden", "true");
  fieldMore.setAttribute("data-pj-meta", "");
  fieldMore.hidden = true;
  rail?.after(fieldMore);
  const UNITS = ".hero > .eyebrow, .hero-title .type-line, .hero-note p, .pj-hero-actions, .hero-coordinate .lens-switch, .pj-lens-caption, .hero-stats > div, .pj-figures-note, .hero-stats .round-action";
  // A list or a dial taller than the view would wait for ever: on a wide
  // frame they pass under the chrome's own fade instead.
  const units = () => $$(wide() ? `${UNITS}, .provider-orbit > button` : `${UNITS}, .frontier-rail`, hero);
  const scrolling = () => !reading();
  function markField() {
    const scrolls = scrolling() && hero.scrollHeight > hero.clientHeight + 1;
    const more = scrolls && hero.scrollTop + hero.clientHeight < hero.scrollHeight - 1;
    const box = hero.getBoundingClientRect();
    // On a phone the chapter strip is a second band of chrome under the
    // masthead: a block passing under it is cut as well, and waits.
    const bar = $(".masthead")?.getBoundingClientRect();
    const strip = $(".side-index")?.getBoundingClientRect();
    const band = strip && strip.width >= box.width - 2 && strip.top <= (bar?.bottom ?? 0) + 1 ? strip.bottom : 0;
    const top = Math.max(box.top, bar?.bottom ?? box.top, band);
    // The cue sticks to the foot of the chapter's scrollport, which stops
    // short of its box by the chapter's foot padding; the cue's lowest place
    // is the foot that the blocks shown must clear.
    const pad = parseFloat(getComputedStyle(hero).paddingBottom) || 0;
    const rest = box.bottom - pad;
    const foot = more ? rest - 28 : box.bottom;
    let first = Infinity;
    const out = new Set(), shown = [];
    if (scrolls)
      for (const unit of units()) {
        const r = unit.getBoundingClientRect();
        if (!r.height) continue;
        if (!(r.top < top - 1 || r.bottom > foot + 1)) {
          shown.push([unit, r]);
          continue;
        }
        out.add(unit);
        if (r.bottom > foot + 1) first = Math.min(first, r.top);
      }
    for (const unit of $$(`${UNITS}, .frontier-rail, .provider-orbit > button`, hero)) toggle(unit, "data-pj-out", out.has(unit));
    const show = more && first < Infinity;
    if (fieldMore.hidden !== !show) fieldMore.hidden = !show;
    // The cue sits at the top of the first block that waits, and never on
    // the ink of the last one shown above it: a poster line's glyphs (the y
    // of "A system.") and its static rule run below the line's own box.
    let end = -Infinity;
    if (show)
      for (const [unit, r] of shown) {
        if (r.bottom > first + 1) continue;
        let ink = r.bottom;
        if (unit.matches(".type-line")) {
          const range = document.createRange();
          range.selectNodeContents(unit);
          const size = parseFloat(getComputedStyle(unit).fontSize) || 0;
          ink = Math.max(ink + (unit.matches(".outline") ? 0.074 * size + 1 : 0), range.getBoundingClientRect().bottom);
        }
        end = Math.max(end, ink);
      }
    const at = Math.max(Math.max(first, top) + 4, end + 2);
    const lift = show ? Math.max(0, Math.min(box.height - 56, Math.round(rest - at - 28))) : 0;
    setVar(hero, "--pj-more-lift", lift ? `${lift}px` : "");
  }
  // The picture stands on the story's canvas, behind the chapter: once a
  // frame, after a scroll of the chapter, the words it keeps clear of are
  // measured again and a new one is asked for (a window scroll event is how
  // the story hears it), with motion off too.
  const redraw = () => {
    kit.measureQuiet();
    window.dispatchEvent(new Event("scroll"));
  };
  hero.addEventListener("scroll", () => {
    markField();
    later(redraw);
  }, { passive: true });

  /* ---- The providers: one tab stop (arrow keys move within, as in a
     toolbar). ----------------------------------------------------------- */
  function rove() {
    const list = chips();
    if (!list.length) return;
    const inside = list.find((chip) => chip === document.activeElement);
    const stop = inside || list.find((chip) => chip.getAttribute("aria-pressed") === "true") || list[0];
    for (const chip of list) setAttr(chip, "tabindex", chip === stop ? "0" : "-1");
  }
  function decorateChips() {
    for (const chip of chips()) {
      const initials = $(".provider-initial", chip);
      if (initials && !initials.hasAttribute("data-pj-meta")) {
        initials.setAttribute("data-pj-meta", "");
        initials.setAttribute("aria-hidden", "true");
      }
    }
    rove();
  }
  if (orbit) {
    setAttr(orbit, "role", "toolbar");
    orbit.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if ((!step && event.key !== "Home" && event.key !== "End") || event.altKey || event.ctrlKey || event.metaKey) return;
      const list = chips();
      const at = list.indexOf(event.target.closest?.("button"));
      if (at < 0) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : (at + step + list.length) % list.length;
      list.forEach((chip, i) => setAttr(chip, "tabindex", i === next ? "0" : "-1"));
      const target = list[next];
      target.focus();
    });
    orbit.addEventListener("focusout", () => requestAnimationFrame(rove));
  }

  /* ---- The rail: registry date, undated releases counted from the
     registry, dates as "18 Sep" in <time>, and a release's configurations
     named where it has more than one with cells (§1.5.5). ---------------- */
  const releases = new Map(registry.models.map((release) => [release.id, release]));
  const scored = new Set(data.observations.map((row) => row.modelId));
  // Asked for every row of the rail and the registry on each of the story's
  // re-renders (every pick): counted once per release.
  const configCounts = new Map();
  const configurations = (release) => {
    if (!release) return 0;
    if (!configCounts.has(release.id)) configCounts.set(release.id, (release.scoreModelIds || []).filter((id) => scored.has(id)).length);
    return configCounts.get(release.id);
  };
  const undated = registry.models.filter((release) => !release.releaseDate).length;
  const seenRows = new WeakSet();
  function decorateRail() {
    const head = rail && $(".frontier-rail-head > span", rail);
    if (head && !$("time", head)) {
      // Reads "Frontier registry · 19 Sep 2026 · 5 undated"; set on two
      // lines, the first separator is not drawn.
      const count = own(make("span", "pj-rail-undated", `${undated} undated`));
      count.title = `${undated} ${undated === 1 ? "release" : "releases"} without a confirmed release date`;
      const meta = own(make("span", "pj-rail-meta"));
      meta.append(timeOf(registry.asOf, fullDate(registry.asOf)), own(make("span", "pj-sep", " · ")), count);
      head.replaceChildren(own(make("b", "", "Frontier registry")), own(make("span", "pj-sep", " · ")), meta);
    }
    for (const row of railRows()) {
      // A new row starts out as its release was at the last measure, at
      // once (no fade), so a row that waits never flashes in for a frame.
      if (!seenRows.has(row)) {
        seenRows.add(row);
        row.setAttribute("data-pj-fresh", "");
        toggle(row, "data-pj-out", waitingIds.has(row.dataset.frontierSelect));
        toggle(row, "data-pj-peek", peekIds.has(row.dataset.frontierSelect));
      }
      const release = releases.get(row.dataset.frontierSelect);
      const date = row.firstElementChild;
      if (date?.matches("span") && !$("time", date) && date.textContent !== "Undated") {
        if (release?.releaseDate) date.replaceChildren(timeOf(release.releaseDate, dayMonth(release.releaseDate)));
        else date.textContent = "Undated";
      }
      const count = configurations(release);
      if (count > 1 && !$(".pj-rail-configs", row)) {
        const configs = own(make("span", "pj-rail-configs", `· ${count} configurations`));
        configs.setAttribute("data-pj-meta", "");
        row.append(configs);
      }
    }
    keepFocus();
    laneJob(fitRail);
  }
  // The story rewrites the list on every pick, so the row the keyboard just
  // pressed is a new element afterwards and focus falls to the page. For a
  // moment after a key press on a row, the same release's new row takes
  // focus back (without scrolling anything), so Tab carries on from there.
  let pressed = null;
  function keepFocus() {
    if (!pressed || performance.now() - pressed.at > 1500) return;
    const now = document.activeElement;
    if (now && now !== document.body && now.isConnected) return;
    railRows().find((row) => row.dataset.frontierSelect === pressed.id)?.focus({ preventScroll: true });
  }
  rail?.addEventListener("keydown", (event) => {
    const row = event.target.closest?.("#frontier-rail > button");
    if (row && (event.key === "Enter" || event.key === " ")) pressed = { id: row.dataset.frontierSelect, at: performance.now() };
  });
  function fitRail() {
    padStrip();
    keepSelectedInView();
    markRail();
  }
  const scrollTo = (row, to, behavior) => {
    if (behavior === "smooth") {
      glide = row.dataset.frontierSelect;
      // (A browser without scrollend lets the glide go after its usual
      // length.)
      if (!("onscrollend" in window)) setTimeout(endGlide, 900);
    }
    rail.scrollTo({ ...to, behavior });
  };
  function endGlide() {
    if (glide === null) return;
    glide = null;
    markRail();
  }
  // Scroll one release wholly into the phone strip's view (its own scroll
  // only, never the chapter's), with room for the focus ring.
  function reveal(row, behavior = motionOff() || hushed ? "instant" : "smooth") {
    // (A row the story has replaced since measures all zeros: it would send
    // the strip back to its start.)
    if (!rail || !row?.isConnected || wide() || reading() || rail.scrollWidth <= rail.clientWidth + 1) return;
    // (The phone strip's head reads over the releases, not beside them,
    // so none of the strip's width is the head's.)
    const left = row.offsetLeft - RING;
    const right = row.offsetLeft + row.offsetWidth + RING - rail.clientWidth;
    // From either side it comes to rest at the strip's start, where a
    // swipe rests too (21-field.css), so the release before it is never
    // left half-cut at that edge (the strip's end is padded so that every
    // release can rest there, padStrip).
    const next = rail.scrollLeft > left || rail.scrollLeft < right ? left : rail.scrollLeft;
    if (Math.abs(next - rail.scrollLeft) > 1) scrollTo(row, { left: Math.max(0, next) }, behavior);
  }
  // The selected release is always in the rail's view: at load and on
  // every selection.
  let inView = null;
  function keepSelectedInView(force = false) {
    const row = rail && $(":scope > button.selected", rail);
    if (!row || (!force && row.dataset.frontierSelect === inView)) return;
    inView = row.dataset.frontierSelect;
    reveal(row);
  }
  if (rail) {
    rail.addEventListener("scroll", () => {
      markRail();
    }, { passive: true });
    let idle = 0;
    if ("onscrollend" in window) rail.addEventListener("scrollend", endGlide);
    else rail.addEventListener("scroll", () => {
      clearTimeout(idle);
      idle = setTimeout(endGlide, 160);
    }, { passive: true });
    // A tap on a release peeking in at the phone strip's end brings it in
    // whole (the release lets the pointer through to the strip, markRail).
    rail.addEventListener("click", (event) => {
      if (wide() || reading() || event.target.closest?.("#frontier-rail > button, .frontier-rail-head")) return;
      const at = (one) => {
        const r = one.getBoundingClientRect();
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      };
      const row = railRows().find((one) => one.hasAttribute("data-pj-peek") && at(one));
      if (row) reveal(row);
    });
    // Keyboard focus lands a row wholly in view, clear of the head and the
    // foot (the browser's own focus scroll stops at the edge). The job runs
    // a frame later, by which time a tap (whose focus and click arrive
    // together) has had the story rewrite the list: the release's row is
    // looked up again then, and only one that still holds the keyboard's
    // focus is brought in. A row a tap focused is the selection, which
    // keepSelectedInView brings in by itself; and a row the story has since
    // replaced measures as if it lay at the list's start.
    rail.addEventListener("focusin", (event) => {
      const id = event.target.closest?.("#frontier-rail > button")?.dataset.frontierSelect;
      if (!id) return;
      later(() => {
        const row = rowOf(id);
        if (row && row === document.activeElement && row.matches(":focus-visible")) reveal(row, "instant");
      });
    });
  }

  /* ---- The radar is a pointer instrument that duplicates the rail: hidden
     from assistive technology, out of the tab order (§1.7), its buttons
     re-marked after every re-render of the nodes. ------------------------ */
  if (reactor) {
    reactor.setAttribute("aria-hidden", "true");
    setAttr($("#frontier-reactor-core", reactor), "tabindex", "-1");
    watch("#frontier-reactor-nodes", (region) => {
      for (const node of $$(".reactor-node", region)) {
        setAttr(node, "tabindex", "-1");
        const label = $("span", node);
        if (label && !label.hasAttribute("data-pj-meta")) label.setAttribute("data-pj-meta", "");
      }
    });
  }

  /* ---- Text surfaces over the field: a click on their words never picks
     a mark behind them (§1.4). ------------------------------------------- */
  for (const block of [folio, coordinate, stats, orbit, rail, $(".hero-note", hero)]) if (block) kit.surface(block);
  for (const block of [rail, reactor]) block?.setAttribute("data-pj-quiet", "");

  const ink = new Map();
  const inkOfModel = new Map();
  for (const model of data.models) {
    const rgb = hex(kit.providerColor?.(model.provider || "") || "");
    if (!rgb) continue;
    inkOfModel.set(model.id, rgb.join(","));
  }
  for (const row of data.observations) {
    const drawn = inkOfModel.get(row.modelId);
    if (!drawn) continue;
    ink.set(row.id, drawn);
  }
  let act = Number(app.getState().act) || 0;
  // Asked once per mark per frame by the canvas: one lookup, no allocation.
  kit.ink({ hollow: true, markFor: (id) => (act <= 1 ? ink.get(id) : undefined) });
  // The depth fade, lifted. The canvas draws its farthest marks at 30%
  // alpha on the Orbit and at 12% to 20% on the far side of the Sphere and
  // the Helix, where no ink reaches 3:1 on the page. On acts 0 to 2 this
  // curve maps a mark's drawn alpha so that every mark of the field lands
  // at 52% or more, still in depth order (12% → 52%, 30% → 57%, 50% → 69%,
  // 82% → 91%). What the story dims on purpose stays as faint as it was:
  // on these acts that is an isolated report's other cells (at most 7.4%
  // drawn, ×0.09) and a filtered-out kind (at most 5.3%, ×0.065), all under
  // 8%, with a short ramp from 8% to 12% so no alpha ever steps. The canvas
  // asks for it through the ink (seam S2's alphaFor). A CSS filter on the
  // canvas would do the same, but it re-rasterises the whole field on
  // every frame the story draws.
  const LIFT = [[0, 0], [0.08, 0.08], [0.12, 0.52], [0.3, 0.57], [0.4, 0.63], [0.5, 0.69], [0.6, 0.76], [0.7, 0.84], [0.8, 0.9], [0.9, 0.96], [1, 1]];
  const DRAWN = 0.82; // the canvas's own factor on a mark's alpha
  const lifted = (drawn) => {
    const d = Math.max(0, Math.min(1, drawn));
    let i = 1;
    while (i < LIFT.length - 1 && LIFT[i][0] < d) i++;
    const [x0, y0] = LIFT[i - 1], [x1, y1] = LIFT[i];
    return y0 + ((y1 - y0) * (d - x0)) / (x1 - x0);
  };
  // In the canvas's own terms: it multiplies what this returns by 0.82 for
  // a fill and by 0.95 for a missing cell's hollow outline.
  // The lift leaves with the marks: over Absence's last third, while they
  // travel to Context (the story's own ease), so no mark steps in one frame.
  let lift = 1;
  const alphaFor = (a) => (lift && a > 0 ? a + (lifted(a * DRAWN) / DRAWN - a) * lift : a);
  const marksDrawn = globalThis.__PULSE_MARKS_DRAWN__;
  globalThis.__PULSE_MARKS_DRAWN__ = (points, s) => {
    const t = s.reduced ? 0 : Math.max(0, (s.phase - 2.64) / 0.36);
    lift = s.act < 2 ? 1 : s.act > 2 ? 0 : 1 - t * t * (3 - 2 * t);
    marksDrawn?.(points, s);
  };
  // A missing cell's outline is 1px wide and lands between pixels, so it
  // shows at about half its alpha: on acts 0 to 2 the ink keeps its hue
  // and only its lightness rises until it reaches 3:1 there too. Every
  // other act draws the story's own missing ink.
  // (Several hundred asks a frame: the last answer is kept, and a new one is
  // worked out only when the story's slate itself changes.)
  let seen = null, slate;
  const missingFor = () => {
    if (act > 2) return undefined;
    const base = globalThis.__PULSE_INK__?.()?.missing;
    if (!base) return undefined;
    if (base !== seen) {
      const rgb = base.split(",").map(Number);
      slate = rgb.length !== 3 || rgb.some((v) => !Number.isFinite(v)) ? base : lifted3(rgb);
      seen = base;
    }
    return slate;
  };
  kit.ink({ alphaFor, missingFor });
  function accentRgb() {
    const swatch = make("i");
    swatch.style.cssText = "position:absolute;visibility:hidden;color:var(--accent)";
    document.body.append(swatch);
    const channels = (getComputedStyle(swatch).color.match(/[\d.]+/g) || []).slice(0, 3).map((c) => Math.round(Number(c)));
    swatch.remove();
    return channels.length === 3 ? channels.join(",") : null;
  }
  function placeCursor() {
    if (!kit.chosen("cell")) return;
    const rgb = accentRgb();
    if (rgb && globalThis.__PULSE_INK__?.().cursor !== rgb) kit.ink({ cursor: rgb });
  }
  placeCursor();
  on("chosen", ({ kind }) => { if (kind === "cell") placeCursor(); });

  /* ---- The tether: one neutral 1px connector from a release's rail row
     to its radar node while it is pointed at, or once the reader has
     chosen it. It runs through ground only, and leaves the row on the side
     its node lies: a right-hand node is met out of the row's right end,
     down the page margin and straight across; a left-hand node out of the
     row's left end, down the gap between the columns and straight across
     the lane's open ground; the top and the foot along the radar box's
     empty edge. It never crosses a word, the rail or the radar's rings. -- */
  const tether = own(document.createElementNS(SVG, "svg"));
  tether.classList.add("pj-tether");
  tether.setAttribute("aria-hidden", "true");
  tether.setAttribute("focusable", "false");
  tether.dataset.state = "off";
  const cable = document.createElementNS(SVG, "path");
  cable.setAttribute("pathLength", "1");
  tether.append(cable);
  hero.append(tether);
  let hot = null, drawn = null;
  const rowOf = (id) => railRows().find((row) => row.dataset.frontierSelect === id);
  const nodeOf = (id) => reactor && $$(".reactor-node", reactor).find((node) => node.dataset.frontierSelect === id);
  // A polyline with softened corners.
  function rounded(points, radius = 6) {
    let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i], [px, py] = points[i - 1], [nx, ny] = points[i + 1];
      const into = Math.hypot(x - px, y - py), out = Math.hypot(nx - x, ny - y);
      const r = Math.min(radius, into / 2, out / 2);
      const ax = x - ((x - px) / (into || 1)) * r, ay = y - ((y - py) / (into || 1)) * r;
      const bx = x + ((nx - x) / (out || 1)) * r, by = y + ((ny - y) / (out || 1)) * r;
      d += ` L${ax.toFixed(1)} ${ay.toFixed(1)} Q${x.toFixed(1)} ${y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
    }
    const [lx, ly] = points[points.length - 1];
    return `${d} L${lx.toFixed(1)} ${ly.toFixed(1)}`;
  }
  function route(id) {
    const row = rowOf(id), node = nodeOf(id);
    if (!row || !node || !lane() || !hero.classList.contains("active")) return null;
    const panel = hero.getBoundingClientRect();
    const box = row.getBoundingClientRect(), laneBox = rail.getBoundingClientRect();
    const radar = reactor.getBoundingClientRect(), dot = node.getBoundingClientRect();
    if (!radar.width || !dot.width) return null;
    const y0 = box.top + box.height / 2;
    // The svg lies in the chapter's scrolled content (a scrolling chapter
    // on a short frame carries it along).
    const x = (v) => v - panel.left - hero.clientLeft + hero.scrollLeft, y = (v) => v - panel.top - hero.clientTop + hero.scrollTop;
    const start = x(laneBox.right) + 2;
    const bus = x(laneBox.right) + Math.max(8, Math.min(28, (radar.left - laneBox.right) / 2));
    const cx = x(dot.left + dot.width / 2), cy = y(dot.top + dot.height / 2);
    const top = y(radar.top) + 4, bottom = y(radar.bottom) - 4;
    const stop = 8; // short of the dot and its lock ring
    // Nodes sit at i·45° clockwise from the top.
    const turn = ((Number(node.style.getPropertyValue("--i")) || 0) / (Number(node.style.getPropertyValue("--n")) || 8)) * 360;
    // The left-hand half is reached straight from the gap; the right-hand
    // half over the dial's top or under its foot, never through its middle.
    const points = [[start, y(y0)], [bus, y(y0)]];
    if (turn > 180) points.push([bus, cy], [cx - stop, cy]);
    else if (turn >= 90) points.push([bus, bottom], [cx, bottom], [cx, cy + stop]);
    else points.push([bus, top], [cx, top], [cx, cy - stop]);
    return rounded(points);
  }
  function drawTether() {
    const id = hot || (kit.chosen("release") ? $(":scope > button.selected", rail || hero)?.dataset.frontierSelect || null : null);
    const d = id ? route(id) : null;
    if (!d) {
      drawn = null;
      tether.dataset.state = "off";
      return;
    }
    if (cable.getAttribute("d") !== d) cable.setAttribute("d", d);
    if (id === drawn) return;
    // A new release: the connector draws afresh from its row. The latest
    // pointer wins; a draw in flight restarts on the new path.
    drawn = id;
    tether.dataset.state = "reset";
    requestAnimationFrame(() => {
      if (drawn === id) tether.dataset.state = "on";
    });
  }
  const releaseAt = (event) => event.target.closest?.("[data-frontier-select]")?.dataset.frontierSelect || null;
  hero.addEventListener("pointerover", (event) => {
    const id = releaseAt(event);
    if (id === hot) return;
    hot = id;
    drawTether();
  });
  hero.addEventListener("pointerleave", () => {
    hot = null;
    drawTether();
  });
  hero.addEventListener("focusin", (event) => {
    hot = releaseAt(event);
    later(drawTether);
  });
  hero.addEventListener("focusout", () => {
    hot = null;
    later(drawTether);
  });

  /* ---- On a phone the head reads over the sideways strip of releases: the
     strip's edge fade leaves its band whole (21-field.css). -------------- */
  function layBand() {
    const head = railHead();
    setVar(rail, "--pj-rail-band", head && !wide() && !reading() ? `${Math.ceil(head.offsetTop + head.offsetHeight)}px` : "");
  }

  // The sliding outline is placed by integration.js from the selected row's
  // offset box whenever a row changes size. A change of the head's height
  // alone (the phone strip's head takes a third line under 330px) moves
  // the rows without resizing them, so after a resize the outline is
  // placed again here, from the same offset box.
  function syncMark() {
    const row = rail && $(":scope > button.selected", rail);
    if (!row || !rail.classList.contains("pj-marked")) return;
    setVar(rail, "--pj-mark-x", `${row.offsetLeft}px`);
    setVar(rail, "--pj-mark-y", `${row.offsetTop}px`);
    setVar(rail, "--pj-mark-w", `${row.offsetWidth}px`);
    setVar(rail, "--pj-mark-h", `${row.offsetHeight}px`);
  }

  /* ---- The chrome's edges: the grid's block padding clears the masthead
     and the transport as they actually measure. ------------------------- */
  let measured = "";
  function measureChrome(now = false) {
    const key = `${innerWidth}×${innerHeight}|${reading()}`;
    if (key === measured) return;
    measured = key;
    const bar = $(".masthead")?.getBoundingClientRect();
    // The transport from layout: this is read once a size, and a painted box
    // read while it slides under a scene would stay wrong until the next one.
    const foot = $(".transport");
    const transport = foot && { height: foot.offsetHeight, top: getComputedStyle(foot).position === "fixed" ? foot.offsetTop : foot.getBoundingClientRect().top };
    // Where the chapter scrolls (a phone, or a frame past the last fit
    // step), its box ends where the transport begins.
    const floor = !reading() && transport?.height ? `${Math.max(0, Math.round(innerHeight - transport.top))}px` : "";
    setVar(hero, "--pj-field-floor", floor);
    setVar(hero, "--pj-field-mast", bar ? `${Math.round(bar.bottom)}px` : "");
    if (!lane() || !bar || !transport || !transport.height) {
      setVar(hero, "--pj-field-top", "");
      setVar(hero, "--pj-field-bottom", "");
    } else {
      const air = (lo, hi, per) => Math.round(Math.min(hi, Math.max(lo, (innerHeight - 600) / per)));
      setVar(hero, "--pj-field-top", `${Math.round(bar.bottom) + air(10, 30, 10)}px`);
      setVar(hero, "--pj-field-bottom", `${Math.round(innerHeight - transport.top) + air(10, 20, 15)}px`);
    }
    const settle = () => {
      layBand();
      syncMark();
      padStrip();
      keepSelectedInView(true);
      markRail();
      markField();
      kit.measureQuiet();
      if (hot || drawn || kit.chosen("release")) drawTether();
    };
    if (now) settle();
    else later(settle);
  }
  // Inter may arrive after the first measure: the column is fitted again.
  document.fonts?.ready.then(() => {
    measured = "";
    measureChrome();
  });
  addEventListener("resize", () => measureChrome(), { passive: true });

  /* ---- The Frontier registry dialog (M15): a dateline. Slots in date
     order (oldest left), each on a leader to its true date on the ruler;
     date labels closer than 56px merge; undated releases sit in their own
     bin after a break. The names read in the list under it (the track's
     own buttons), horizontal and whole. ---------------------------------- */
  const dayOf = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null;
  };
  const parts = (day) => {
    const date = new Date(day * 86400000);
    return { d: date.getUTCDate(), m: MONTHS[date.getUTCMonth()], y: date.getUTCFullYear() };
  };
  const rangeLabel = (a, b) => {
    const [p, q] = [parts(Math.min(a, b)), parts(Math.max(a, b))];
    if (a === b) return `${p.d} ${p.m} ${p.y}`;
    if (p.y !== q.y) return `${p.d} ${p.m} ${p.y} – ${q.d} ${q.m} ${q.y}`;
    if (p.m !== q.m) return `${p.d} ${p.m} – ${q.d} ${q.m} ${q.y}`;
    return `${p.d}–${q.d} ${p.m} ${p.y}`;
  };
  const labelWidth = (text) => Math.ceil([...text].length * 7.3 + 4);
  const hasCells = (release) => configurations(release) > 0;
  function datelineLayout(width) {
    const dated = registry.models
      .filter((release) => dayOf(release.releaseDate) !== null)
      .map((release, order) => ({ release, day: dayOf(release.releaseDate), order }))
      .sort((a, b) => a.day - b.day || a.order - b.order);
    const loose = registry.models.filter((release) => dayOf(release.releaseDate) === null);
    const breakWidth = dated.length && loose.length ? 24 : 0;
    const binLabel = `Undated · ${loose.length}`;
    const shared = (width - breakWidth) / Math.max(1, dated.length + loose.length);
    const binPitch = Math.min(40, Math.max(12, shared));
    const binWidth = loose.length ? Math.max(loose.length * binPitch, labelWidth(binLabel) + 8) : 0;
    const datedWidth = Math.max(0, width - binWidth - breakWidth);
    const pitch = dated.length ? datedWidth / dated.length : 0;
    const slots = dated.map((slot, i) => ({ ...slot, x: (i + 0.5) * pitch }));
    const binLeft = datedWidth + breakWidth;
    const bin = loose.map((release, i) => ({ release, x: binLeft + (i + 0.5) * (binWidth / loose.length) }));
    let ruler = null, ticks = [], labels = [];
    if (slots.length) {
      const left = slots[0].x, right = slots.at(-1).x;
      const firstDay = slots[0].day, lastDay = slots.at(-1).day;
      const at = (day) => (lastDay === firstDay ? (left + right) / 2 : left + ((day - firstDay) / (lastDay - firstDay)) * (right - left));
      ruler = { left, right };
      for (const slot of slots) {
        slot.rulerX = at(slot.day);
        if (!ticks.some((tick) => tick.day === slot.day)) ticks.push({ day: slot.day, x: slot.rulerX });
      }
      // Ticks closer than 56px share one label; a label that would still
      // touch its neighbour merges with it too, so no label overprints.
      let clusters = [];
      for (const tick of ticks) {
        const last = clusters.at(-1);
        if (last && tick.x - last.at(-1).x < 56) last.push(tick);
        else clusters.push([tick]);
      }
      const box = (cluster) => {
        const text = rangeLabel(cluster[0].day, cluster.at(-1).day);
        const w = labelWidth(text);
        const centre = (cluster[0].x + cluster.at(-1).x) / 2;
        const limit = loose.length ? datedWidth : width;
        const x = Math.min(Math.max(centre - w / 2, 0), Math.max(0, limit - w));
        return { text, x, w, from: cluster[0].x, to: cluster.at(-1).x };
      };
      for (let merged = true; merged; ) {
        merged = false;
        const boxes = clusters.map(box);
        for (let i = 1; i < boxes.length; i++) {
          if (boxes[i].x < boxes[i - 1].x + boxes[i - 1].w + 8) {
            clusters.splice(i - 1, 2, [...clusters[i - 1], ...clusters[i]]);
            merged = true;
            break;
          }
        }
      }
      labels = clusters.map(box);
    }
    return { slots, bin, binLeft, binWidth, binLabel, breakX: breakWidth ? datedWidth + breakWidth / 2 : null, ruler, ticks, labels, pitch: Math.min(pitch || binPitch, binPitch) };
  }
  function svgEl(name, attrs = {}) {
    const el = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
    return el;
  }
  function drawDateline(host, width, selected) {
    const layout = datelineLayout(width);
    const slotY = 12, rulerY = 58, labelY = 80;
    const size = Math.max(4, Math.min(5, layout.pitch / 2 - 1.5));
    const svg = svgEl("svg", { viewBox: `0 0 ${width} 92`, height: 92, "aria-hidden": "true", focusable: "false" });
    const diamond = (x, y, s) => `M${x} ${y - s} L${x + s} ${y} L${x} ${y + s} L${x - s} ${y} Z`;
    const glyph = (release, x) => {
      const g = svgEl("path", { d: diamond(x, slotY, size), class: "pj-dl-slot", "data-release": release.id, "data-evidence": hasCells(release) ? "cells" : "registry" });
      if (release.id === selected) g.setAttribute("data-selected", "");
      return g;
    };
    if (layout.ruler) {
      svg.append(svgEl("line", { x1: layout.ruler.left, x2: layout.ruler.right, y1: rulerY, y2: rulerY, class: "pj-dl-axis" }));
      for (const slot of layout.slots)
        svg.append(svgEl("path", { d: `M${slot.x} ${slotY + size + 3} L${slot.x} ${slotY + size + 9} L${slot.rulerX} ${rulerY - 4} L${slot.rulerX} ${rulerY}`, class: "pj-dl-lead" }));
      for (const tick of layout.ticks) svg.append(svgEl("line", { x1: tick.x, x2: tick.x, y1: rulerY, y2: rulerY + 5, class: "pj-dl-tick" }));
      for (const label of layout.labels) {
        const text = svgEl("text", { x: label.x + label.w / 2, y: labelY, "text-anchor": "middle" });
        text.textContent = label.text;
        svg.append(text);
      }
    }
    if (layout.bin.length) {
      if (layout.breakX !== null)
        svg.append(svgEl("path", { d: `M${layout.breakX - 6} ${rulerY + 3} q3 -6 6 0 t6 0 M${layout.breakX - 6} ${rulerY - 3} q3 -6 6 0 t6 0`, class: "pj-dl-break" }));
      const text = svgEl("text", { x: layout.binLeft + layout.binWidth / 2, y: labelY, "text-anchor": "middle" });
      text.textContent = layout.binLabel;
      svg.append(text);
    }
    for (const slot of layout.slots) svg.append(glyph(slot.release, slot.x));
    for (const slot of layout.bin) svg.append(glyph(slot.release, slot.x));
    const ring = [...layout.slots, ...layout.bin].find((slot) => slot.release.id === selected);
    if (ring) svg.append(svgEl("circle", { cx: ring.x, cy: slotY, r: size + 4, class: "pj-dl-ring" }));
    host.querySelector("svg")?.replaceWith(svg);
  }
  // The dateline's width comes from a ResizeObserver, read after layout, and
  // is kept: a re-render of the dialog (every pick in it) draws at once with
  // the width it had, and never asks the page for its layout.
  let datelineWidth = 0;
  function drawIfNeeded(host) {
    if (!host.isConnected || datelineWidth <= 40) return;
    const selected = $(".frontier-release-track > button.selected", host.parentElement)?.dataset.frontierSelect || "";
    const key = `${datelineWidth}|${selected}`;
    if (host.dataset.pjDrawn === key) return;
    host.dataset.pjDrawn = key;
    drawDateline(host, datelineWidth, selected);
  }
  let observed = null;
  const datelineSizes = "ResizeObserver" in window
    ? new ResizeObserver((entries) => {
      for (const entry of entries) {
        const width = Math.round(entry.contentRect.width);
        if (width > 40 && width !== datelineWidth) datelineWidth = width;
        drawIfNeeded(entry.target);
      }
    })
    : null;
  function decorateRegistry(content) {
    const track = $(".frontier-release-track", content);
    if (!track) return;
    // The registry's date as the rail writes it.
    const kicker = $(".frontier-title > span", content);
    if (kicker && !$("time", kicker)) kicker.replaceChildren("Frontier registry · updated ", timeOf(registry.asOf, fullDate(registry.asOf)));
    // Card tops and track rows in sentence case, with the evidence glyph.
    for (const b of $$(".frontier-card-top b", content)) {
      const words = b.textContent.trim();
      const count = /^(\d+) SNAPSHOT CELLS$/.exec(words);
      if (count) {
        setText(b, `${count[1]} snapshot cells`);
        setAttr(b, "data-pj-state", "cells");
      } else if (words === "REGISTRY ONLY") {
        setText(b, "Registry only");
        setAttr(b, "data-pj-state", "registry");
      }
    }
    for (const row of $$(":scope > button", track)) {
      const release = releases.get(row.dataset.frontierSelect);
      setAttr(row, "data-evidence", hasCells(release) ? "cells" : "registry");
      setAttr(row, "data-pj-row", "");
      const date = $("span", row);
      if (date && release) {
        // The date is the row's metadata, as in the rail.
        setAttr(date, "data-pj-meta", "");
        if (!$("time", date)) {
          if (release.releaseDate) date.replaceChildren(timeOf(release.releaseDate, dayMonth(release.releaseDate)));
          else setText(date, "Undated");
        }
      }
    }
    // A card dates its release as the list and the rail do ("18 Sep 2026").
    for (const top of $$(".frontier-card-top > span", content)) {
      const iso = top.textContent.trim();
      if (!$("time", top) && ymd(iso)) top.replaceChildren(timeOf(iso, fullDate(iso)));
    }
    // Labels in sentence case, as every dashboard label; values untouched.
    const relabel = (el, words) => {
      const label = el?.firstChild;
      const next = label?.nodeType === Node.TEXT_NODE && words[label.nodeValue.trim()];
      if (next && label.nodeValue !== next) label.nodeValue = next;
    };
    const SPECS = { CONTEXT: "Context", "MAX OUTPUT": "Max output", INPUT: "Input", OUTPUT: "Output" };
    for (const spec of $$(".frontier-specs > span", content)) relabel(spec, SPECS);
    // The two sides of the comparison, in the protocol scanner's words.
    for (const label of $$(".frontier-compare .pair-choices > label", content)) relabel(label, { "A / RELEASE": "A · release", "B / RELEASE": "B · release" });
    for (const th of $$(".frontier-compare thead th", content)) relabel(th, { FIELD: "Field", STATE: "State" });
    // Each field's state in words, with a neutral glyph drawn beside them
    // (21-field.css): the same words as the protocol scanner's.
    const STATES = { "[=] SAME": ["same", "Same"], "[!] DIFF": ["different", "Different"], "[?] UNKNOWN": ["unknown", "Unknown"] };
    for (const row of $$(".frontier-compare tbody tr", content)) {
      const cells = $$(":scope > td", row);
      const state = cells.at(-1), known = state && STATES[state.textContent.trim()];
      if (known) {
        setAttr(state, "data-pj-state", known[0]);
        setText(state, known[1]);
      }
      // Release dates read as they do everywhere else in the registry.
      if ($(":scope > th", row)?.textContent.trim() === "Release date")
        for (const cell of cells.slice(0, -1)) {
          const iso = cell.textContent.trim();
          if (!$("time", cell) && ymd(iso)) cell.replaceChildren(timeOf(iso, fullDate(iso)));
        }
    }
    let host = content.querySelector(".pj-dateline");
    if (!host || host.parentElement !== track.parentElement) {
      host?.remove();
      host = own(make("div", "pj-dateline"));
      const caption = make("p", "pj-dateline-caption", "Every release in date order, oldest at the left; each leader meets its release date on the ruler, and nearby dates share one label. ◆ has evidence cells in this snapshot, ◇ is registry only. Releases without a confirmed date sit apart. The list below reads newest first, undated releases last.");
      // An empty drawing of the dateline's own height holds its place until
      // the first width is known, so nothing below it moves.
      host.append(caption, svgEl("svg", { height: 92, "aria-hidden": "true", focusable: "false" }));
      track.before(host);
    }
    drawIfNeeded(host);
    if (datelineSizes && observed !== host) {
      if (observed) datelineSizes.unobserve(observed);
      datelineSizes.observe(host);
      observed = host;
    }
  }
  watch("#tool-content", decorateRegistry);
  // The list points at its slot on the dateline.
  const toolContent = $("#tool-content");
  const pointSlot = (event) => {
    const row = event.target.closest?.(".frontier-release-track > button");
    if (!toolContent.querySelector(".pj-dateline")) return;
    for (const slot of $$(".pj-dl-slot[data-hot]", toolContent)) if (slot.dataset.release !== row?.dataset.frontierSelect) slot.removeAttribute("data-hot");
    if (row) $$(".pj-dl-slot", toolContent).find((slot) => slot.dataset.release === row.dataset.frontierSelect)?.setAttribute("data-hot", "");
  };
  toolContent?.addEventListener("pointerover", pointSlot);
  toolContent?.addEventListener("focusin", pointSlot);

  /* ---- Keep everything in step with the story. ------------------------- */
  // (The legend and the rail are decorated now and after each re-render.)
  if (orbit) watch("#provider-orbit", decorateChips);
  if (rail) watch("#frontier-rail", decorateRail);
  on("sync", ({ act: now, state }) => {
    act = now;
    sayLens(state.lens);
    measureChrome();
    rove();
    flushWaiting();
    if (!covered() && (drawn || hot || kit.chosen("release"))) later(drawTether);
  });
  on("arrive", ({ act: now }) => {
    measured = "";
    measureChrome(now === 0);
  }, { replay: true });
  on("chosen", ({ kind }) => { if (kind === "release") laneJob(drawTether); });
  on("modules", () => {
    measured = "";
    measureChrome(true);
  });
})();
