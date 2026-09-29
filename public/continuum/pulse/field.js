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
  // "18 Sep" and "19 Sep 2026", as the dashboard writes dates. Not Intl:
  // its en-GB short month for September is "Sept".
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const ymd = (iso) => /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  const dayMonth = (iso) => {
    const m = ymd(iso);
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : "Undated";
  };
  const fullDate = (iso) => {
    const m = ymd(iso);
    return m ? `${dayMonth(iso)} ${m[1]}` : "Undated";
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
  function flushWaiting() {
    if (covered() || !waiting.size) return;
    for (const job of waiting) later(job);
    waiting.clear();
  }
  dialog?.addEventListener("close", flushWaiting);

  /* ---- Folio: the snapshot chip, as the dashboard's top bar states it
     ("Through" the latest retrieval date of the snapshot's reports). ----- */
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
    parts.push(through ? timeOf(through, through) : "an unknown date");
    parts.push(` · ${data.sources.length} reports`);
    chip.replaceChildren(...parts);
  }

  /* ---- Poster: a zero-height probe on "A system."'s baseline anchors the
     evidence horizon for act 0 (§3.6): the rule lies at baseline + 0.18em,
     so the descender of the y crosses it. ------------------------------- */
  const title = $(".hero-title", hero);
  const probe = own(make("i", "pj-baseline"));
  probe.setAttribute("aria-hidden", "true");
  $(".type-line.outline", title || hero)?.append(probe);
  kit.anchor(0, () => {
    if (!probe.isConnected || !lane()) return null;
    const size = parseFloat(getComputedStyle(title).fontSize) || 0;
    return probe.getBoundingClientRect().top + 0.18 * size;
  });

  /* ---- Lens switch: its caption follows it, in reading order. ---------- */
  const coordinate = $(".hero-coordinate", hero);
  if (coordinate && !$(".pj-lens-caption", coordinate)) {
    const caption = own(make("p", "pj-lens-caption"));
    caption.append(
      make("span", "", "One mark = one original cell"),
      " · ",
      make("small", "", "schematic arrangement, not measured capability"),
    );
    coordinate.append(caption);
  }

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
    cells.dataset.pjNote = note.textContent;
    setAttr($(":scope > span", cells), "aria-describedby", note.id);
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

  // A scroller that holds more than it shows fades at the edge that has
  // more (§6.0, the fades of 90e6b06), and a count outside it says how many
  // wait there: a row or chip is never simply cut. Focus, a page button or
  // a selection brings the one wanted clear of the fade.
  const FADE_Y = 32; // the rail's foot fade
  const FADE_X = 72; // the legend's edge fades (03-instrument.css)

  /* ---- The rail's count, under its foot. It sits outside the scroller,
     so no row ever passes under it and its words never change how far the
     rail scrolls; the rail gives up its foot to it only while its rows
     overrun the rail's full height. Rows scrolled up pass under the rail's
     sticky head; rows below fade out at its foot. -------------------------- */
  const railMore = own(make("p", "pj-rail-more"));
  railMore.setAttribute("aria-hidden", "true");
  railMore.setAttribute("data-pj-meta", "");
  railMore.hidden = true;
  rail?.after(railMore);
  function markRail() {
    if (!rail) return;
    const rows = railRows();
    // Whether the rows overrun the rail's full height, with its foot given
    // back: the answer does not depend on the count's own place, so it never
    // flips back and forth.
    const given = hero.style.getPropertyValue("--pj-rail-cue") ? 24 : 0;
    const scrolls = lane() && rail.scrollHeight > rail.clientHeight + given + 1;
    setVar(hero, "--pj-rail-cue", scrolls ? "24px" : "");
    const more = scrolls && rail.scrollTop + rail.clientHeight < rail.scrollHeight - 1;
    toggle(rail, "data-pj-fade", more);
    let above = 0, below = 0;
    if (scrolls) {
      const box = rail.getBoundingClientRect();
      const top = railHead()?.getBoundingClientRect().bottom ?? box.top;
      const foot = box.bottom - (more ? FADE_Y : 0);
      for (const row of rows) {
        const r = row.getBoundingClientRect();
        if (r.top < top - 0.5) above++;
        else if (r.bottom > foot + 0.5) below++;
      }
    }
    for (const row of rows) toggle(row, "data-pj-out", false);
    const words = [above && `↑ ${above} above`, below && `↓ ${below} more`].filter(Boolean).join(" · ");
    setText(railMore, words);
    if (railMore.hidden !== !words) railMore.hidden = !words;
  }

  /* ---- The legend's pager: where the chips run past the row, two small
     buttons right at its end page through them and say how many wait each
     way ("‹ 3", "11 ›"). Pointer-only: the chips are one roving tab stop,
     and their arrow keys reach every chip. -------------------------------- */
  const PAGER = 124; // two 56px page buttons, their 6px gap and 6px of air
  const pager = own(make("div", "pj-legend-pager"));
  pager.setAttribute("aria-hidden", "true");
  pager.hidden = true;
  kit.surface(pager);
  const pageBack = make("button", "pj-legend-page", "‹");
  const pageOn = make("button", "pj-legend-page", "›");
  for (const button of [pageBack, pageOn]) {
    button.type = "button";
    button.tabIndex = -1;
    // A click pages the chips and leaves the reader's focus where it was.
    button.addEventListener("pointerdown", (event) => event.preventDefault());
  }
  pager.append(pageBack, pageOn);
  orbit?.after(pager);
  function markChips() {
    if (!orbit) return { before: [], after: [] };
    const list = chips();
    const given = hero.style.getPropertyValue("--pj-legend-pager") ? PAGER : 0;
    const overflows = lane() && orbit.scrollWidth > orbit.clientWidth + given + 1;
    setVar(hero, "--pj-legend-pager", overflows ? `${PAGER}px` : "");
    const start = overflows && orbit.scrollLeft > 2;
    const end = overflows && orbit.scrollLeft < orbit.scrollWidth - orbit.clientWidth - 2;
    setAttr(orbit, "data-pj-fade", start && end ? "both" : start ? "start" : end ? "end" : "none");
    const before = [], after = [];
    if (overflows) {
      // A chip waits until it is clear of the fade on its side.
      const box = orbit.getBoundingClientRect();
      const left = box.left + (start ? FADE_X - 8 : 0), right = box.right - (end ? FADE_X - 8 : 0);
      for (const chip of list) {
        const r = chip.getBoundingClientRect();
        if (r.left < left - 0.5) before.push(chip);
        else if (r.right > right + 0.5) after.push(chip);
      }
    }
    for (const chip of list) toggle(chip, "data-pj-out", false);
    if (pager.hidden !== !overflows) pager.hidden = !overflows;
    setText(pageBack, before.length ? `‹ ${before.length}` : "‹");
    setText(pageOn, after.length ? `${after.length} ›` : "›");
    if (pageBack.disabled !== !before.length) pageBack.disabled = !before.length;
    if (pageOn.disabled !== !after.length) pageOn.disabled = !after.length;
    const more = (n, way) => (n ? `${n} more ${n === 1 ? "provider" : "providers"} ${way}` : "");
    setAttr(pageBack, "title", more(before.length, "before"));
    setAttr(pageOn, "title", more(after.length, "after"));
    return { before, after };
  }
  // Where the row must scroll so that one chip reads clear of both fades
  // (the first and the last chip go all the way to their end).
  function chipScroll(chip) {
    const list = chips(), room = orbit.scrollWidth - orbit.clientWidth;
    const first = chip === list[0], last = chip === list.at(-1);
    const left = first ? 0 : chip.offsetLeft - FADE_X;
    const right = last ? room : chip.offsetLeft + chip.offsetWidth + FADE_X - orbit.clientWidth;
    const now = orbit.scrollLeft;
    return Math.max(0, Math.min(room, now > left ? left : now < right ? right : now));
  }
  function page(step) {
    const { before, after } = markChips();
    const behavior = motionOff() ? "instant" : "smooth";
    const room = orbit.scrollWidth - orbit.clientWidth;
    if (step > 0 && after.length) orbit.scrollTo({ left: Math.min(room, Math.max(0, after[0].offsetLeft - FADE_X)), behavior });
    if (step < 0 && before.length) {
      const last = before.at(-1);
      orbit.scrollTo({ left: Math.min(room, Math.max(0, last.offsetLeft + last.offsetWidth + FADE_X - orbit.clientWidth)), behavior });
    }
  }
  pageBack.addEventListener("click", () => page(-1));
  pageOn.addEventListener("click", () => page(1));

  /* ---- Where the frame is too short for the field (a phone, or past the
     last fit step), the chapter scrolls: a block cut by its top (under the
     masthead) or its foot (at the transport) waits, transparent, until it
     is scrolled in whole; while more waits below, "More below ↓" reads right
     under the last block shown. -------------------------------------------- */
  const fieldMore = own(make("p", "pj-field-more", "More below ↓"));
  fieldMore.setAttribute("aria-hidden", "true");
  fieldMore.setAttribute("data-pj-meta", "");
  fieldMore.hidden = true;
  (railMore.isConnected ? railMore : rail)?.after(fieldMore);
  const UNITS = ".hero-note p, .pj-hero-actions, .hero-coordinate .lens-switch, .pj-lens-caption, .hero-stats > div, .hero-stats .round-action";
  // On a phone the rail closes the column; on a wide frame it heads the
  // lane (it fades out under the masthead instead) and the legend and the
  // radar close the column.
  const units = () => $$(wide() ? `${UNITS}, .provider-orbit, .pj-legend-pager, #frontier-reactor` : `${UNITS}, .frontier-rail`, hero);
  const scrolling = () => !reading() && (!wide() || hero.dataset.pjFit === "scroll");
  function markField() {
    const scrolls = scrolling() && hero.scrollHeight > hero.clientHeight + 1;
    const more = scrolls && hero.scrollTop + hero.clientHeight < hero.scrollHeight - 1;
    const box = hero.getBoundingClientRect();
    const top = Math.max(box.top, $(".masthead")?.getBoundingClientRect().bottom ?? box.top);
    const foot = box.bottom - (more ? 28 : 0);
    let first = Infinity;
    const out = new Set();
    if (scrolls)
      for (const unit of units()) {
        const r = unit.getBoundingClientRect();
        if (!r.height || !(r.top < top - 1 || r.bottom > foot + 1)) continue;
        out.add(unit);
        // (The cue reads in the column, so the lane's radar does not place it.)
        if (r.bottom > foot + 1 && unit !== reactor) first = Math.min(first, r.top);
      }
    for (const unit of $$(`${UNITS}, .frontier-rail, .provider-orbit, .pj-legend-pager, #frontier-reactor`, hero)) toggle(unit, "data-pj-out", out.has(unit));
    const show = more && first < Infinity;
    if (fieldMore.hidden !== !show) fieldMore.hidden = !show;
    // The cue sits at the top of the first block that waits.
    const lift = show ? Math.max(0, Math.min(box.height - 56, Math.round(box.bottom - Math.max(first, top) - 32))) : 0;
    setVar(hero, "--pj-more-lift", lift ? `${lift}px` : "");
  }
  hero.addEventListener("scroll", () => {
    markField();
    later(() => kit.measureQuiet());
  }, { passive: true });
  orbit?.addEventListener("scroll", () => later(markChips), { passive: true });

  /* ---- The legend: each chip wears its provider's field ink, and the
     chips are one tab stop (arrow keys move within, as in a toolbar). ---- */
  function rove() {
    const list = chips();
    if (!list.length) return;
    const inside = list.find((chip) => chip === document.activeElement);
    const stop = inside || list.find((chip) => chip.getAttribute("aria-pressed") === "true") || list[0];
    for (const chip of list) setAttr(chip, "tabindex", chip === stop ? "0" : "-1");
  }
  function decorateChips() {
    for (const chip of chips()) {
      const provider = chip.dataset.labProvider || "";
      const ink = kit.providerColor?.(provider);
      if (ink && chip.style.getPropertyValue("--pj-provider") !== ink) chip.style.setProperty("--pj-provider", ink);
      const light = lightInkOf(provider);
      if (light) setVar(chip, "--pj-provider-light", `rgb(${light})`);
      const initials = $(".provider-initial", chip);
      if (initials && !initials.hasAttribute("data-pj-meta")) {
        initials.setAttribute("data-pj-meta", "");
        initials.setAttribute("aria-hidden", "true");
      }
    }
    rove();
    laneJob(markChips);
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
      target.focus({ preventScroll: true });
      // Bring it into the sideways row, clear of the edge fades, without
      // moving the chapter.
      orbit.scrollLeft = chipScroll(target);
      later(markChips);
    });
    orbit.addEventListener("focusout", () => requestAnimationFrame(rove));
  }

  /* ---- The rail: registry date, undated releases counted from the
     registry, dates as "18 Sep" in <time>, and a release's configurations
     named where it has more than one with cells (§1.5.5). ---------------- */
  const releases = new Map(registry.models.map((release) => [release.id, release]));
  const scored = new Set(data.observations.map((row) => row.modelId));
  const configurations = (release) => (release?.scoreModelIds || []).filter((id) => scored.has(id)).length;
  const undated = registry.models.filter((release) => !release.releaseDate).length;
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
    laneJob(fitRail);
  }
  function fitRail() {
    keepSelectedInView();
    markRail();
  }
  // Scroll one row wholly into the rail's view (its own scroll only, never
  // the chapter's), with room for the focus ring, under the sticky head and
  // clear of the foot's fade (the last row goes all the way down).
  function reveal(row, behavior = motionOff() ? "instant" : "smooth") {
    if (!rail || !row) return;
    if (lane() || reading()) {
      if (rail.scrollHeight <= rail.clientHeight + 1) return;
      const head = lane() ? railHead()?.offsetHeight || 0 : 0;
      const tail = lane() && row !== railRows().at(-1) ? FADE_Y : RING;
      const top = row.offsetTop - head - RING;
      const bottom = row.offsetTop + row.offsetHeight + tail - rail.clientHeight;
      const next = rail.scrollTop > top ? top : rail.scrollTop < bottom ? bottom : rail.scrollTop;
      if (Math.abs(next - rail.scrollTop) > 1) rail.scrollTo({ top: Math.max(0, next), behavior });
    } else {
      if (rail.scrollWidth <= rail.clientWidth + 1) return;
      const head = railHead()?.offsetWidth || 0;
      const left = row.offsetLeft - head - RING;
      const right = row.offsetLeft + row.offsetWidth + RING - rail.clientWidth;
      const next = rail.scrollLeft > left ? left : rail.scrollLeft < right ? right : rail.scrollLeft;
      if (Math.abs(next - rail.scrollLeft) > 1) rail.scrollTo({ left: Math.max(0, next), behavior });
    }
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
      if (hot || drawn || kit.chosen("release")) later(drawTether);
    }, { passive: true });
    // Keyboard focus lands a row wholly in view, clear of the head and the
    // foot (the browser's own focus scroll stops at the edge).
    rail.addEventListener("focusin", (event) => {
      const row = event.target.closest?.("#frontier-rail > button");
      if (row) later(() => reveal(row, "instant"));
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

  /* ---- Quiet zones (M13): the canvas's 7–10px labels never print on the
     chapter's words. A label is anchored at a point and runs up to about
     150px to its right (or half its width either side), so each zone is
     the block's own box widened by that much, and the lane's reaches the
     edge of the page. The ground between the blocks keeps its labels. -- */
  // The band under the poster, from the title's box to the deck: the
  // horizon crosses it (§3.6), and nothing but ground may lie there (PA1),
  // so no label either.
  const band = () => {
    const t = title?.getBoundingClientRect(), n = $(".hero-note", hero)?.getBoundingClientRect();
    return t && n && n.top > t.bottom ? new DOMRect(t.left, t.bottom, t.width, n.top - t.bottom) : null;
  };
  const QUIET = [
    () => [folio],
    () => [title, band()],
    () => [$(".hero-note p", hero)],
    () => $$(".pj-hero-actions > *", hero),
    () => [$(".lens-switch", coordinate || hero)],
    () => [$(".pj-lens-caption", coordinate || hero)],
    () => [stats],
    () => [orbit, pager.hidden ? null : pager],
  ];
  const halos = QUIET.map(() => {
    const halo = own(make("i", "pj-quiet-zone"));
    halo.setAttribute("aria-hidden", "true");
    halo.setAttribute("data-pj-quiet", "");
    halo.hidden = true;
    hero.append(halo);
    return halo;
  });
  const laneHalo = own(make("i", "pj-quiet-zone"));
  laneHalo.setAttribute("aria-hidden", "true");
  laneHalo.setAttribute("data-pj-quiet", "");
  laneHalo.hidden = true;
  hero.append(laneHalo);
  const rectOf = (item) => (item instanceof Element ? item.getBoundingClientRect() : item);
  function placeQuiet() {
    const box = hero.getBoundingClientRect();
    // A halo is placed against the chapter's padding box as it stands at
    // its scroll origin (an absolutely placed child of a scrolling box):
    // its insets count from that box, so a bottom inset goes negative where
    // the halo lies below the fold of a scrolled chapter.
    const width = hero.clientWidth, height = hero.clientHeight;
    const reach = Math.max(height, hero.scrollHeight);
    const place = (halo, rects, [left, right, up, down]) => {
      const seen = rects.filter((r) => r && r.width && r.height);
      const off = () => { if (!halo.hidden) halo.hidden = true; };
      if (!seen.length) return off();
      const x0 = Math.max(0, Math.min(...seen.map((r) => r.left)) - box.left - hero.clientLeft + hero.scrollLeft - left);
      const x1 = Math.min(width, Math.max(...seen.map((r) => r.right)) - box.left - hero.clientLeft + hero.scrollLeft + right);
      const y0 = Math.max(0, Math.min(...seen.map((r) => r.top)) - box.top - hero.clientTop + hero.scrollTop - up);
      const y1 = Math.min(reach, Math.max(...seen.map((r) => r.bottom)) - box.top - hero.clientTop + hero.scrollTop + down);
      if (x1 <= x0 || y1 <= y0) return off();
      setVar(halo, "--pj-quiet", `${Math.round(y0)}px ${Math.round(width - x1)}px ${Math.round(height - y1)}px ${Math.round(x0)}px`);
      if (halo.hidden) halo.hidden = false;
    };
    QUIET.forEach((blocks, i) => place(halos[i], blocks().filter(Boolean).map(rectOf), [152, 60, 10, 10]));
    const laneBoxes = lane() ? [rail, railMore.hidden ? null : railMore, reactor].filter(Boolean).map((el) => el.getBoundingClientRect()) : [];
    if (laneBoxes.length) laneBoxes.push(new DOMRect(box.right - 1, laneBoxes[0].top, 1, 1));
    place(laneHalo, laneBoxes, [152, 0, 10, 10]);
  }

  /* ---- Field ink (§3.4, open question 5). Marks are neutral; on acts 0
     and 1 each cell wears its provider's ink (the legend above names it).
     In light, each provider's pastel keeps its hue and gains chroma, and
     only its lightness drops, until a mark drawn at 65% alpha measures 3:1
     on the page (about 4.4:1 at the canvas's full 82% draw alpha): the
     providers stay tellable apart, as in the dark theme, and the legend's
     swatches wear the same ink.
     Missing cells are hollow. The cursor stays unset (the crosshair draws
     in the neutral fg) until the reader chooses a cell. ------------------ */
  const NEUTRAL = { dark: "186,192,204", light: "92,99,114" };
  const LIGHT_PAGE = [244, 245, 248]; // --bg in the light theme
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
  function lightInk(rgb) {
    const [, a, b] = oklab(rgb);
    const hue = Math.atan2(b, a), chroma = Math.hypot(a, b) * 1.6;
    for (let L = 0.8; L > 0.2; L -= 0.005) {
      let c = chroma, lin = linearOf([L, c * Math.cos(hue), c * Math.sin(hue)]);
      while (c > 0 && lin.some((v) => v < -1e-4 || v > 1 + 1e-4)) {
        c = Math.max(0, c - 0.002);
        lin = linearOf([L, c * Math.cos(hue), c * Math.sin(hue)]);
      }
      const ink = lin.map(toGamma);
      const drawn = ink.map((v, i) => v * 0.65 + LIGHT_PAGE[i] * 0.35);
      if (contrast(drawn, LIGHT_PAGE) >= 3) return ink.join(",");
    }
    return NEUTRAL.light;
  }
  const lightInks = new Map();
  function lightInkOf(provider) {
    if (!lightInks.has(provider)) {
      const rgb = hex(kit.providerColor?.(provider) || "");
      lightInks.set(provider, rgb ? lightInk(rgb) : null);
    }
    return lightInks.get(provider);
  }
  const ink = { dark: new Map(), light: new Map() };
  const inkOfModel = new Map();
  for (const model of data.models) {
    const rgb = hex(kit.providerColor?.(model.provider || "") || "");
    if (!rgb) continue;
    inkOfModel.set(model.id, { dark: rgb.join(","), light: lightInkOf(model.provider || "") });
  }
  for (const row of data.observations) {
    const drawn = inkOfModel.get(row.modelId);
    if (!drawn) continue;
    ink.dark.set(row.id, drawn.dark);
    ink.light.set(row.id, drawn.light);
  }
  let act = Number(app.getState().act) || 0;
  // Asked once per mark per frame by the canvas: one lookup, no allocation.
  const markFor = (mode) => {
    const inks = ink[mode];
    return (id) => (act <= 1 ? inks.get(id) : undefined);
  };
  kit.ink({
    dark: { mark: NEUTRAL.dark, hollow: true, markFor: markFor("dark") },
    light: { mark: NEUTRAL.light, hollow: true, markFor: markFor("light") },
  });
  const theme = () => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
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
    if (rgb && globalThis.__PULSE_INK__?.().cursor !== rgb) kit.ink({ [theme()]: { cursor: rgb } });
  }
  placeCursor();
  on("chosen", ({ kind }) => { if (kind === "cell") placeCursor(); });
  on("theme", placeCursor);

  /* ---- The tether: one neutral 1px connector from a release's rail row
     to its radar node while it is pointed at, or once the reader has
     chosen it. It runs through ground only, by the shortest way the lane
     leaves: out of the row into the page margin, down the margin, then
     into the node from its own side (right-hand nodes straight across,
     the others over the radar's top or under its foot, along the box's
     empty edge), so it never crosses a word or the rail. ---------------- */
  const SVG = "http://www.w3.org/2000/svg";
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
    // Only from a row in the rail's clear view (under its head, above the
    // foot's fade).
    const head = railHead()?.getBoundingClientRect().bottom ?? laneBox.top;
    const foot = laneBox.bottom - (rail.hasAttribute("data-pj-fade") ? FADE_Y : 0);
    if (y0 < head || y0 > foot) return null;
    // The svg lies in the chapter's scrolled content (a scrolling chapter
    // on a short frame carries it along).
    const x = (v) => v - panel.left - hero.clientLeft + hero.scrollLeft, y = (v) => v - panel.top - hero.clientTop + hero.scrollTop;
    const start = x(laneBox.right) + 2;
    const bus = x(laneBox.right) + Math.max(8, Math.min(20, (panel.right - laneBox.right) / 2));
    const cx = x(dot.left + dot.width / 2), cy = y(dot.top + dot.height / 2);
    const top = y(radar.top) + 4, bottom = y(radar.bottom) - 4;
    const stop = 8; // short of the dot and its lock ring
    // Nodes sit at i·45° clockwise from the top.
    const turn = ((Number(node.style.getPropertyValue("--i")) || 0) / (Number(node.style.getPropertyValue("--n")) || 8)) * 360;
    const points = [[start, y(y0)], [bus, y(y0)]];
    if (turn > 0 && turn < 180) points.push([bus, cy], [cx + stop, cy]);
    else if (turn >= 180 && turn < 270) points.push([bus, bottom], [cx, bottom], [cx, cy + stop]);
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
    // Where the lane leaves the radar no room for its readout, pointing at
    // a node names the release in the rail itself: its row scrolls into
    // view, lit, and the tether joins the two.
    if (id && event.target.closest?.(".reactor-node") && reactor?.dataset.pjReadout === "none") {
      const row = rowOf(id);
      if (row) reveal(row);
    }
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

  /* ---- The lane. The rail spans the poster to the deck (its grid area);
     where the lane is taller than the flow column needs, it reaches on
     down toward the radar, stopping clear of the radar's readout and at
     the lens switch's row line at the latest (field.js measures this on
     resize, never on a selection). ----------------------------------------
     The radar's readout (the name of the release it points at) reads over
     the radar when the lane leaves room above it, beside it when the lane
     is wide, and not at all otherwise: it is never set where it would
     cover the rail, the figures or the legend. Every label is measured in
     place, so the longest name decides. */
  function layLane() {
    if (!rail || !reactor || !lane()) {
      setVar(hero, "--pj-rail-reach", "");
      setVar(rail, "--pj-rail-head", "");
      reactor?.setAttribute("data-pj-readout", "none");
      return;
    }
    const style = getComputedStyle(hero);
    // The used row sizes, without the line names ("[poster] 147.5px …").
    const tracks = style.gridTemplateRows.replace(/\[[^\]]*\]/g, " ").trim().split(/\s+/).map(parseFloat);
    const gap = parseFloat(style.rowGap) || 0;
    if (tracks.length < 8 || tracks.some((t) => !Number.isFinite(t))) return;
    const box = hero.getBoundingClientRect();
    const origin = box.top + hero.clientTop + (parseFloat(style.paddingTop) || 0);
    const noteEnd = origin + tracks.slice(0, 4).reduce((sum, t) => sum + t, 0) + 3 * gap;
    const coordTop = noteEnd + gap + tracks[4] + gap;
    const labels = $$(".reactor-node span", reactor);
    const tallest = () => Math.max(0, ...labels.map((label) => label.offsetHeight));
    const laneBox = rail.getBoundingClientRect();
    // In order: over a full-size radar where the lane already leaves the
    // room; beside it, where the lane is wide enough that only the longest
    // name takes a third line; over a radar that gives up some of its size
    // (never below 140px) to make the room.
    let room = 0;
    const fits = (place) => {
      reactor.setAttribute("data-pj-readout", place);
      const radar = reactor.getBoundingClientRect();
      if (!radar.width || !laneBox.width) return false;
      const spare = radar.left - laneBox.left, tall = tallest();
      room = place === "beside" ? 12 : tall + 10;
      return place === "beside"
        ? (spare >= 136 && tall <= 58) || (spare >= 110 && tall <= 40)
        : tall <= radar.top - noteEnd - 10;
    };
    const place = ["over", "beside", "above"].find(fits) || "none";
    if (place === "none") {
      reactor.setAttribute("data-pj-readout", "none");
      room = 12;
    }
    const radarTop = reactor.getBoundingClientRect().top;
    const reach = Math.max(0, Math.min(radarTop - room - noteEnd, coordTop - gap - noteEnd));
    setVar(hero, "--pj-rail-reach", reach >= 1 ? `${Math.floor(reach)}px` : "");
    const head = railHead();
    if (head) setVar(rail, "--pj-rail-head", `${head.offsetHeight}px`);
  }

  /* ---- The fit: the flow column ends clear of the transport. The tiers
     in 21-field.css size it for common frames; here it is measured as laid
     out (the deck's own wrapping counts) and, where it still runs past its
     room, the next fit step is set until it fits. Past the last step the
     chapter scrolls inside. It runs on resize, in one frame, from the
     loosest step, so nothing is seen in between. ------------------------ */
  const FITS = ["", "1", "2", "3", "scroll"];
  const setFit = (step) => {
    if ((hero.dataset.pjFit || "") === step) return;
    if (step) hero.dataset.pjFit = step;
    else delete hero.dataset.pjFit;
  };
  // How far the column's foot runs past the grid's content box, which ends
  // --pj-field-bottom (the transport and some air) above the frame's foot.
  function overrun() {
    const end = hero.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(hero).paddingBottom) || 0);
    const feet = [stats, orbit, ledger].filter(Boolean).map((el) => el.getBoundingClientRect().bottom);
    return Math.max(...feet) - end;
  }
  function fit() {
    const was = hero.dataset.pjFit || "";
    if (!lane()) setFit("");
    else
      for (const step of FITS) {
        setFit(step);
        if (step === "scroll" || overrun() <= 0.5) break;
      }
    // The journal sets each of the poster's kinetic letters to its measured
    // px width (and measures again 80ms after a resize): a step that changed
    // the poster's size measures them again at once, the journal's way, so
    // no frame shows the letters spaced for the old size.
    if ((hero.dataset.pjFit || "") !== was && title) {
      const letters = $$(".kinetic-letter", title);
      for (const letter of letters) letter.style.width = "auto";
      const widths = letters.map((letter) => letter.getBoundingClientRect().width);
      letters.forEach((letter, i) => (letter.style.width = `${widths[i]}px`));
    }
  }

  /* ---- The note on "Original cells" opens where it covers no word: in
     the ground above the lens switch where the spacer leaves the room, and
     otherwise in the caption's place beside the switch, the caption
     stepping aside while it shows (21-field.css). ------------------------- */
  const cellsFigure = figures[2];
  function noteHeight(width) {
    const probe = make("div", "", cellsFigure.dataset.pjNote);
    probe.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;box-sizing:border-box;width:max-content;max-width:${width}px;padding:8px 10px;border:1px solid;font:500 12px/1.5 var(--sans);white-space:normal`;
    hero.append(probe);
    const height = probe.offsetHeight;
    probe.remove();
    return height;
  }
  function placeNote() {
    const off = () => {
      for (const name of ["--pj-note-lift", "--pj-note-shift", "--pj-note-room"]) setVar(hero, name, "");
      if (hero.dataset.pjNoteAt) delete hero.dataset.pjNoteAt;
    };
    if (!cellsFigure?.dataset.pjNote || !coordinate || !lane() || !matchMedia("(hover: hover)").matches) return off();
    const fig = cellsFigure.getBoundingClientRect(), coord = coordinate.getBoundingClientRect();
    const above = ($(".pj-hero-actions", hero) || $(".hero-note", hero))?.getBoundingClientRect().bottom ?? coord.top;
    const room = coord.right - fig.left;
    const span = Math.min(408, innerWidth * 0.7, room);
    if (coord.top - above >= noteHeight(span) + 16) {
      setVar(hero, "--pj-note-lift", `${Math.round(fig.top - coord.top + 8)}px`);
      setVar(hero, "--pj-note-shift", "");
      setVar(hero, "--pj-note-room", `${Math.floor(room)}px`);
      hero.dataset.pjNoteAt = "spacer";
    } else {
      const lens = $(".lens-switch", coordinate)?.getBoundingClientRect();
      const shift = lens ? Math.max(0, Math.round(lens.right + 12 - fig.left)) : 0;
      setVar(hero, "--pj-note-lift", `${Math.round(fig.top - coord.bottom)}px`);
      setVar(hero, "--pj-note-shift", shift ? `${shift}px` : "");
      setVar(hero, "--pj-note-room", `${Math.floor(coord.right - fig.left - shift)}px`);
      hero.dataset.pjNoteAt = "caption";
    }
  }

  /* ---- The chrome's edges: the grid's block padding clears the masthead
     and the transport as they actually measure. ------------------------- */
  let measured = "";
  function measureChrome(now = false) {
    const key = `${innerWidth}×${innerHeight}|${reading()}`;
    if (key === measured) return;
    measured = key;
    const bar = $(".masthead")?.getBoundingClientRect();
    const transport = $(".transport")?.getBoundingClientRect();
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
      fit();
      layLane();
      keepSelectedInView(true);
      markRail();
      markChips();
      markField();
      placeNote();
      placeQuiet();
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
      if (date && !$("time", date) && release) {
        if (release.releaseDate) date.replaceChildren(timeOf(release.releaseDate, dayMonth(release.releaseDate)));
        else setText(date, "Undated");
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
  on("sync", ({ act: now }) => {
    act = now;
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
