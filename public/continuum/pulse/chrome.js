/* Frontier Pulse · chrome. Owner: U2 chrome. Spec: .cache/pulse-design/PULSE-SPEC.md §5, §3.6.
   Everything around the chapters: the masthead (one DOM order, measured
   width tiers, a truthful "Find evidence"), the chapter rail and the studio
   stepper (one gliding indicator), the transport, dialogs and their Story
   tools, the inspector and hover card, the chapter frame (folio number,
   crossing kicker) and the evidence horizon. Presentation only: the story is
   read and driven through the kit, never through its internals. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  const { app, index, $, $$, make, on, watch, current, motionOff } = kit;
  const body = document.body;
  const studio = kit.inWorkspace;
  const pad = (n) => String(n).padStart(2, "0");
  const cohort = () => kit.cohort();
  // The chrome's CSS keys the home bar and the studio bar apart from the start
  // (pulse-in-workspace only arrives with the load event).
  body.dataset.pjChrome = studio ? "studio" : "home";

  const steps = $$(".side-index button");
  const NAMES = steps.map((step, act) => (step.getAttribute("aria-label") || "").split(": ")[1] || `Chapter ${act + 1}`);
  const panels = $$(".panel");
  const actOf = () => Number(app.getState().act) || 0;

  // The observation a surface shows, and the words for a cell without a number.
  const observation = (id) => index.maps.observations.get(id) || null;
  const stateOf = (o) => (cohort()?.cellState ? cohort().cellState(o) : o.value === null ? "not-reported" : "numeric");
  const stateWords = (o) => {
    const state = stateOf(o);
    return state === "numeric" ? "" : cohort()?.cellStateLabel ? cohort().cellStateLabel(state, o.displayValue) : o.displayValue;
  };
  // EvidenceMark, as the dashboard draws it (src/components/evidence/EvidenceMark.tsx):
  // filled numeric, hollow not reported, dashed plotted without a number,
  // slashed not applicable. The words beside it carry the meaning.
  const SVG = "http://www.w3.org/2000/svg";
  function evMark(state, size = 12) {
    const stroke = size === 48 ? 2 : size === 12 ? 1.5 : 1.25;
    const inset = stroke / 2, edge = size - stroke, radius = size === 48 ? 4 : 1;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "ev-mark ev-ink");
    svg.setAttribute("data-state", state);
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.style.setProperty("--ev-ink", "var(--muted)");
    const rect = document.createElementNS(SVG, "rect");
    for (const [k, v] of Object.entries({ x: inset, y: inset, width: edge, height: edge, rx: radius, "stroke-width": stroke })) rect.setAttribute(k, v);
    if (state === "unlabeled-chart-point") rect.setAttribute("stroke-dasharray", size === 12 ? "3 2" : "2.4 1.6");
    svg.append(rect);
    if (state === "not-applicable") {
      const c = inset + radius * (1 - Math.SQRT1_2);
      const line = document.createElementNS(SVG, "line");
      for (const [k, v] of Object.entries({ x1: c, y1: size - c, x2: size - c, y2: c, "stroke-width": stroke, "stroke-linecap": "round" })) line.setAttribute(k, v);
      svg.append(line);
    }
    return svg;
  }
  // "[04] · 1 Jun 2026": the report's number and date, the same everywhere.
  const provenance = (o) => {
    const source = index.maps.sources.get(o.sourceId);
    return `[${kit.ordinal(o.sourceId)}] · ${kit.fmtDate(source?.publishedAt)}`;
  };
  const setText = (node, text) => {
    if (node && node.textContent !== text) node.textContent = text;
  };
  const setAttr = (node, name, value) => {
    if (!node) return;
    if (value === null) node.removeAttribute(name);
    else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  };

  // The standalone story is its own tab: it wears the site's mark (without a
  // link the browser asked for /favicon.ico, which is not there).
  if (!document.querySelector('link[rel~="icon"]')) {
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/svg+xml";
    icon.href = "/favicon.svg";
    document.head.append(icon);
  }

  /* ---- Masthead (home and standalone; the studio bar is unchanged). -------
     The bar's nodes move once, now, while the readiness gate still hides
     them, so the reorder is never painted: brand, crumb, search, theme,
     Notebook, Frontier, Scenario, Play tour, ≋, Open dashboard. The DOM
     order is the visual order at every width; CSS only hides by tier. */
  const bar = $(".masthead");
  const nav = $(".masthead nav");
  const crumbPlace = make("span", "pj-crumb-place");
  if (!studio && bar && nav) {
    const brand = $(".brand", bar);
    const edition = brand && $(".edition", brand);
    const crumb = make("span", "pj-crumb");
    if (edition) crumb.append(edition);
    crumb.append(crumbPlace);
    brand?.after(crumb);
    const order = ["#search-open", ".pj-theme-toggle", "#notebook-open", "#frontier-open", ".nav-scenario", "#tour-button", "#motion-open", "#legacy-link"];
    for (const selector of order) {
      const node = $(selector, bar);
      if (node) nav.append(node);
    }
    // Scenario is a chapter of this story, not another page: no "↗".
    const scenario = $(".nav-scenario", nav);
    if (scenario) setText(scenario, "Scenario");
    // Search finds evidence in this story ("/"); ⌘K on the dashboard searches
    // everything. On this page both keys open the story's search, as before.
    const search = $("#search-open", nav);
    if (search) {
      const label = [...search.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim());
      if (label) label.nodeValue = "Find evidence";
      const key = $("kbd", search);
      if (key) key.textContent = "/";
      search.setAttribute("aria-label", "Find evidence");
      search.setAttribute("aria-keyshortcuts", "/");
      search.title = "Find evidence in this story (/)";
    }
  }
  // Where the bar's nav scrolls sideways (the studio's bar on phones, which
  // the spec keeps as it is), a control reached by Tab is brought wholly
  // into view: "Model scores ↗" took focus half past the edge, ring and all.
  nav?.addEventListener("focusin", (event) => {
    if (nav.scrollWidth <= nav.clientWidth + 1 || !(event.target instanceof Element)) return;
    const room = nav.getBoundingClientRect(), box = event.target.getBoundingClientRect(), ring = 6;
    if (box.right + ring > room.right) nav.scrollLeft += box.right + ring - room.right;
    else if (box.left - ring < room.left) nav.scrollLeft -= room.left - (box.left - ring);
  });
  function paintCrumb(act) {
    const text = `${pad(act)} ${NAMES[act] || ""}`;
    if (crumbPlace.dataset.pjAct === String(act)) return;
    crumbPlace.dataset.pjAct = String(act);
    crumbPlace.replaceChildren(make("i", "", "·"), make("span", "pj-crumb-n", pad(act)), make("span", "pj-crumb-name", NAMES[act] || ""));
    crumbPlace.firstChild.setAttribute("aria-hidden", "true");
    crumbPlace.setAttribute("aria-label", `Chapter ${text}`);
  }
  paintCrumb(actOf());

  /* ---- Chapter rail and studio stepper: one indicator. -------------------
     The indicator is the list's ::before, placed from the current button's
     own layout box, as the release rail and the segmented thumbs are. Its
     first placement never travels; later moves glide on translate (and
     width and height in the stepper) at the continuity token. Under motion
     off the CSS gate makes every move a jump. */
  const rail = $(".side-index");
  let marked = "", glideUntil = 0;
  // Only a change of chapter travels. Every other placement (the first one,
  // the studio's bar taking its final layout at load, a resize, fonts) lands
  // at once: the transition is held off while the new place is committed.
  function jump(apply) {
    rail.classList.add("pj-ind-jump");
    apply();
    getComputedStyle(rail, "::before").translate;
    rail.classList.remove("pj-ind-jump");
  }
  function placeIndicator({ glide = false } = {}) {
    if (!rail) return;
    const act = steps.findIndex((step) => step.getAttribute("aria-current") === "true");
    steps.forEach((step, i) => {
      const when = i < act ? "past" : i === act ? "now" : "next";
      if (step.dataset.pjWhen !== when) step.dataset.pjWhen = when;
    });
    const step = steps[act];
    if (!step || !step.offsetWidth) {
      rail.classList.remove("pj-marked");
      marked = "";
      return;
    }
    const box = `${step.offsetLeft}|${step.offsetTop}|${step.offsetWidth}|${step.offsetHeight}`;
    if (box === marked) return;
    const first = !marked || !rail.classList.contains("pj-marked");
    marked = box;
    rail.style.setProperty("--pj-ind-step", String(act));
    const apply = () => {
      rail.style.setProperty("--pj-ind-x", `${step.offsetLeft}px`);
      rail.style.setProperty("--pj-ind-y", `${step.offsetTop}px`);
      rail.style.setProperty("--pj-ind-w", `${step.offsetWidth}px`);
      rail.style.setProperty("--pj-ind-h", `${step.offsetHeight}px`);
      rail.classList.add("pj-marked");
    };
    // A glide that is still under way follows its target if the layout
    // settles mid-way (the stepper's names swap as the chapter changes).
    const now = performance.now();
    if (glide && !first) glideUntil = now + 420;
    if ((glide || now < glideUntil) && !first && !motionOff()) apply();
    else jump(apply);
  }
  // The chapter number is metadata (12px mono), the name an action label:
  // the number gets its own element so only it is marked as metadata.
  for (const step of steps) {
    const number = [...step.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue.trim());
    if (!number) continue;
    const wrap = make("span", "pj-step-n");
    wrap.setAttribute("data-pj-meta", "");
    number.before(wrap);
    wrap.append(number);
  }
  // Counts in the bar are metadata too; the transport's text label is for
  // screen readers only (the visible label is .pj-chapter). The page's own
  // sr-only class, not .pulse-sr: that one names the live announcement.
  for (const count of $$("#pin-count, #frontier-count")) count.setAttribute("data-pj-meta", "");
  $("#active-label")?.classList.add("sr-only");
  // The bars are surfaces (§1.4): a click on their own background, or in the
  // gaps between the rail's rows, belongs to the chrome. It never reaches
  // through to the field, where it picked the nearest mark and silently
  // changed the story's cell, and hovering there shows no card.
  for (const surface of $$(".masthead, .side-index, .transport, #toast")) kit.surface(surface);
  if (rail && "ResizeObserver" in window) new ResizeObserver(() => placeIndicator()).observe(rail);
  // The studio's bar takes its layout in the load task (pulse-in-workspace),
  // the same task that lifts the gate: place the indicator there, so the
  // first frame the reader sees already has it on the current step.
  on("modules", () => placeIndicator(), { replay: true });

  /* ---- Transport. -------------------------------------------------------- */
  // The strip between the floating bar and the window's foot is the bar's
  // surface (20-chrome.css, ::after): a field mark glimpsed there is neither
  // picked nor carded. A chapter control resting there (Scenario's inputs, a
  // trace node, cut by the window's edge) keeps its pointer, though: over a
  // control the strip steps aside. A mouse is read as it moves, a touch as it
  // lands (the tap that follows is hit-tested again, and finds the control).
  const transport = $(".transport");
  const CONTROL = "button, a[href], input, select, textarea, label, summary, [role='button'], [role='slider'], [tabindex]:not([tabindex='-1'])";
  // The strip exists from 761px (the phone bar sits on the window's foot).
  const stripped = matchMedia("(min-width: 761px)");
  let stripOff = false;
  function readStrip(event) {
    if (!transport) return;
    const bar = stripped.matches ? transport.getBoundingClientRect() : null;
    const inStrip = Boolean(bar?.height) && event.clientY > bar.bottom && event.clientX >= bar.left && event.clientX <= bar.right;
    let off = false;
    if (inStrip) {
      const under = document.elementsFromPoint(event.clientX, event.clientY).find((node) => !transport.contains(node));
      off = Boolean(under?.closest(CONTROL));
    }
    if (off === stripOff) return;
    // Leaving a control for the ground beside it: this one move already
    // went to the ground, so it stops here rather than carding a mark.
    if (stripOff && inStrip && !transport.contains(event.target)) event.stopPropagation();
    stripOff = off;
    if (off) transport.dataset.pjStrip = "off";
    else delete transport.dataset.pjStrip;
  }
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "touch") readStrip(event);
  }, { capture: true, passive: true });
  document.addEventListener("pointerdown", readStrip, { capture: true, passive: true });
  const inspect = $("#inspect-button");
  function nameInspect() {
    const o = observation(app.getState().cell);
    const model = o && index.maps.models.get(o.modelId);
    // The visible label stays "Inspect 81.3 ↗" (the phone transport keeps one
    // row); the name says whose value it is, and for a cell without a number
    // which kind of missing it is, in words: the report's own mark ("-",
    // "null") is kept as printed, but a screen reader never hears only that.
    const words = o ? stateWords(o) : "";
    const name = o && model ? `Inspect ${model.name} · ${o.displayValue}${words && words !== o.displayValue ? ` · ${words}` : ""}` : null;
    setAttr(inspect, "aria-label", name);
  }
  // A cell without a number is never a bare dash or "null" in the bar. The
  // story prints "Inspect <displayValue> ↗"; for a missing kind the chrome
  // prints its evidence mark and its words instead, as the hover card and
  // the inspector do: hollow "Not reported", dashed "Plotted without a
  // number", slashed "N/A (…)". A report's own qualifier ("— no tools")
  // stays beside the words. A number reads as the story prints it. Either
  // way the label is set in parts (verb, value or mark and words, arrow), so
  // a tight row can let one part go at a time (fitInspect).
  function labelInspect() {
    if (!inspect) return;
    const o = observation(app.getState().cell);
    // Without a cell the story's own words ("Source details ↗") stay.
    if (!o) {
      if (inspect.dataset.pjState) delete inspect.dataset.pjState;
      return;
    }
    // Already printed for this cell (the story rewrites the whole label when
    // the selection changes, which removes this one).
    if ($(":scope > .pj-insp", inspect)?.dataset.pjFor === o.id) return;
    const state = stateOf(o);
    const label = kit.own(make("span", "pj-insp"));
    label.dataset.pjFor = o.id;
    const parts = [make("span", "pj-insp-verb", "Inspect")];
    if (state === "numeric") parts.push(make("span", "pj-insp-value", o.displayValue));
    else {
      const qualifier = o.displayValue.replace(/^[\s\-–—]+/, "").trim();
      const said = make("span", "pj-insp-words", stateWords(o));
      // The qualifier is its own span: on a tight row it is the first part
      // of the label to go, so the kind's words outlast it.
      if (state === "not-reported" && qualifier && qualifier !== "null") said.append(make("span", "pj-insp-qual", ` · ${qualifier}`));
      parts.push(evMark(state), said);
    }
    parts.push(make("span", "pj-insp-go", "↗"));
    // Spaces between the parts keep the button's text "Inspect 81.3 ↗" for
    // anything that reads it; the row itself spaces them with its gap.
    label.append(...parts.flatMap((part, i) => (i ? [" ", part] : [part])));
    if (state === "numeric") delete inspect.dataset.pjState;
    else inspect.dataset.pjState = state;
    inspect.replaceChildren(label);
  }
  // The visible value is left out whole, never cropped, when the transport's
  // row cannot hold it (a long value or state on a phone). The row gives way
  // in steps, least telling first, until it fits:
  //   tight  the progress figure goes (the scrub's fill already shows it);
  //   kind   a report's qualifier goes ("Inspect [hollow] Not reported ↗");
  //   bare   the arrow goes ("Inspect [hollow] Not reported"): the verb
  //          still says it is an action;
  //   words  the verb goes, the arrow returns ("[hollow] Not reported ↗";
  //          the name still begins "Inspect");
  //   short  "Inspect ↗": the value and the words go whole, and the mark
  //          with them (alone it read as an empty checkbox).
  // The name always carries the value and the words. Measured when the
  // label, the chapter or the size changes, never on scroll frames.
  function fitInspect() {
    if (!inspect) return;
    const row = inspect.closest(".transport");
    delete inspect.dataset.pjFit;
    if (row?.dataset.pjFit) delete row.dataset.pjFit;
    // Without a named cell the words are the name: they stay as printed.
    if (!row || !inspect.offsetWidth || !inspect.hasAttribute("aria-label")) return;
    const next = $("#next-act", row);
    // How far the row runs past its own content edge (0 when it fits).
    const overhang = () => {
      const box = row.getBoundingClientRect(), style = getComputedStyle(row);
      const edge = Math.min(innerWidth, box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth));
      const own = inspect.getBoundingClientRect();
      // The row's last item, not Inspect alone: from 1101px the reader's
      // tools follow it, and a long label pushed "?" past the bar while
      // Inspect itself still fitted. The scrub's own floor (CSS) is what
      // makes the row overflow instead of crowding its eight ticks together.
      let right = own.right;
      for (const item of row.children) {
        if (!item.offsetWidth || /absolute|fixed/.test(getComputedStyle(item).position)) continue;
        right = Math.max(right, item.getBoundingClientRect().right);
      }
      // On a line of its own: a row that wraps (any layer that lets it) puts
      // Inspect below the bar, which is a crop too.
      const at = next?.getBoundingClientRect();
      if (at && at.height && Math.abs((own.top + own.bottom) / 2 - (at.top + at.bottom) / 2) > own.height / 2) return Infinity;
      return Math.max(0, right - edge);
    };
    const first = overhang();
    if (first <= 0.5) return;
    const steps = ["tight"];
    if ($(".pj-insp-qual", inspect)) steps.push("kind");
    // The parts are the chrome's own label; the story's plain text (no cell)
    // can only be shortened whole.
    if ($(".pj-insp-go", inspect)) steps.push("bare");
    if (inspect.dataset.pjState) steps.push("words");
    steps.push("short");
    let last = first;
    for (const step of steps) {
      if (step === "tight") row.dataset.pjFit = "tight";
      else inspect.dataset.pjFit = step;
      last = overhang();
      if (last <= 0.5) return;
    }
    // Shortening did not help at all: the overhang is not Inspect's to fix
    // (the studio's bar sizes to its content and re-centres, so its last
    // item kept the same couple of pixels whatever Inspect said). Print it
    // whole.
    if (last >= first - 0.5) {
      delete inspect.dataset.pjFit;
      delete row.dataset.pjFit;
    }
  }
  // "+ Layers ↗": a screen reader heard "plus Layers" and the arrow, and on
  // phones, where only the plus shows, just "plus". The button is named for
  // its word at every width (glyphs are never part of a name, §1.7), with
  // the current layer when that shows too.
  const legend = $("#semantic-legend");
  function nameLegend() {
    if (!legend) return;
    const layer = $("#semantic-label", legend);
    const shown = layer?.getClientRects().length ? layer.textContent.trim() : "";
    setAttr(legend, "aria-label", shown ? `Layers · ${shown}` : "Layers");
  }
  // The story rewrites the current layer's label when the layer changes,
  // and Inspect's label whenever the selection changes.
  if (legend) watch("#semantic-legend", nameLegend, { now: false });
  if (inspect)
    watch("#inspect-button", () => {
      nameInspect();
      labelInspect();
      fitInspect();
    }, { now: false });
  /* ---- The tour's stop control. -----------------------------------------
     Below 1101px Play tour lives in Story tools; while a tour plays, the bar
     shows its stop control too, so the reader can always see how to end it. */
  const tourButton = $("#tour-button");
  if (tourButton)
    watch("#tour-button", () => {
      const playing = /stop/i.test(tourButton.textContent || "");
      if (playing !== (body.dataset.pjTour === "on")) {
        if (playing) body.dataset.pjTour = "on";
        else delete body.dataset.pjTour;
      }
    });

  /* ---- Dialogs: an exit, and a reopen that carries on from the screen. ----
     The exit is CSS (discrete display and overlay). A reopen during the exit
     turns the dialog back from where it is instead of replaying its entry
     from nothing; the latest target wins. */
  const dialog = $("#tool-dialog");
  // A dialog closed while its entry is still playing would skip its exit
  // (a running animation keeps the transition from starting, so it simply
  // vanished): the entry is finished first, so the exit always plays.
  if (dialog) {
    const settleEntry = () => {
      for (const run of dialog.getAnimations({ subtree: true }))
        if (run instanceof CSSAnimation && /^pj-(dialog|fade)-in$/.test(run.animationName) && run.playState === "running") run.finish();
    };
    const close = dialog.close;
    dialog.close = function (...args) {
      if (this.open && !motionOff()) settleEntry();
      return close.apply(this, args);
    };
    dialog.addEventListener("cancel", () => { if (!motionOff()) settleEntry(); });
  }
  // The exit counts as under way from the close until its transitions have
  // ended, read on each frame rather than from the clock: under load the
  // next frame can come long after the close, with the dialog still fully
  // on screen, and a reopen then must not start it again from nothing.
  let exiting = false, exitFrame = 0;
  function followExit() {
    cancelAnimationFrame(exitFrame);
    exiting = !motionOff();
    if (!exiting) return;
    const check = () => {
      exiting = !dialog.open && dialog.getAnimations().some((run) => run instanceof CSSTransition);
      if (exiting) exitFrame = requestAnimationFrame(check);
    };
    exitFrame = requestAnimationFrame(check);
  }
  // The class stays until the next close: removing it while open would start
  // the entry animation over the dialog the reader is already using.
  if (dialog)
    new MutationObserver((records) => {
      // A close and a reopen can arrive in one batch; read them in order.
      for (const record of records) {
        if (record.oldValue !== null) {
          dialog.classList.remove("pj-reopen");
          followExit();
        } else {
          cancelAnimationFrame(exitFrame);
          if (exiting && !motionOff()) dialog.classList.add("pj-reopen");
          exiting = false;
        }
      }
    }).observe(dialog, { attributes: true, attributeFilter: ["open"], attributeOldValue: true });

  /* ---- Quiet labels. -----------------------------------------------------
     Canvas labels are not drawn behind a chapter's text and evidence (the
     quiet zones every chapter marks). They are atmosphere, so the reader may
     have them back everywhere: the switch lives in Layers and ≋. */
  const QUIET_KEY = "unibench.pulse.quiet-labels";
  let quietOn = true;
  try { quietOn = localStorage.getItem(QUIET_KEY) !== "off"; } catch { /* Stays on. */ }
  kit.ink({ both: { quiet: (x, y) => quietOn && kit.quietAt(x, y) } });
  function setQuiet(next) {
    quietOn = next;
    try { localStorage.setItem(QUIET_KEY, next ? "on" : "off"); } catch { /* This page only. */ }
    for (const node of $$(".pj-quiet-switch")) node.setAttribute("aria-checked", String(next));
    window.dispatchEvent(new Event("scroll")); // the field redraws on its next frame
  }
  function quietRow(id) {
    const row = kit.own(make("div", "pj-tool-row pj-switch-row"));
    const button = make("button", "pj-tool-row pj-switch pj-quiet-switch");
    button.type = "button";
    button.id = id;
    button.setAttribute("role", "switch");
    button.setAttribute("aria-checked", String(quietOn));
    button.setAttribute("aria-describedby", `${id}-note`);
    button.append(make("span", "pj-switch-label", "Quiet labels"), make("i", "pj-switch-track"));
    button.lastChild.setAttribute("aria-hidden", "true");
    button.addEventListener("click", () => setQuiet(!quietOn));
    const note = make("small", "", "Keeps the field’s small labels out from behind each chapter’s text and evidence. Off draws them there too, never across a chart’s marks, another label or the screen’s edge.");
    note.id = `${id}-note`;
    row.append(button, note);
    return row;
  }

  /* ---- Story tools (≋). ---------------------------------------------------
     Below 1101px the masthead and transport drop Notebook, Frontier,
     Scenario, Play tour, Read as article, Copy link and help; they all live
     here, and the tour is reachable at every width. Only one copy of a
     control is visible at a time, so no two share a name on screen. */
  function toolButton(label, run, extra = {}) {
    const button = make("button", "pj-tool-row pj-tool-button", label);
    button.type = "button";
    for (const [k, v] of Object.entries(extra)) button.setAttribute(k, v);
    button.addEventListener("click", run);
    return button;
  }
  const shortcutsList = () => {
    const list = kit.own(make("div", "pj-story-keys"));
    list.id = "pj-story-keys";
    list.hidden = true;
    for (const row of $$("#pulse-shortcuts > div")) list.append(row.cloneNode(true));
    return list;
  };
  function storyTools() {
    const section = kit.own(make("section", "pj-story-tools"));
    section.setAttribute("aria-labelledby", "pj-story-tools-title");
    const title = make("h3", "", "Story tools");
    title.id = "pj-story-tools-title";
    const narrow = make("div", "pj-tools-narrow");
    const readMode = body.classList.contains("read-mode");
    const read = toolButton(readMode ? "Interactive story" : "Read as article", () => $(".pulse-read")?.click(), { "aria-pressed": String(readMode) });
    // The toast confirms the copy, so the dialog steps aside first (a modal
    // dialog would cover it).
    const copy = toolButton("Copy link", () => {
      app.close();
      $(".pulse-share")?.click();
    }, { "aria-label": "Copy a link to this exact view" });
    const keys = shortcutsList();
    const keysButton = toolButton("Keyboard shortcuts", () => {
      keys.hidden = !keys.hidden;
      keysButton.setAttribute("aria-expanded", String(!keys.hidden));
    }, { "aria-expanded": "false", "aria-controls": keys.id });
    const touring = /stop/i.test($("#tour-button")?.textContent || "");
    const tour = toolButton(touring ? "Stop tour" : "Play tour", () => {
      app.close();
      $("#tour-button")?.click();
    });
    const notebook = toolButton("Notebook", () => $("#notebook-open")?.click());
    const registry = toolButton("Frontier registry", () => $("#frontier-open")?.click());
    const scenario = toolButton("Scenario", () => {
      app.close();
      app.go(7);
    });
    // A switch, named for the state it sets, so it never repeats the
    // masthead's "Switch to … theme" button beside it on tablets.
    const light = globalThis.__PULSE_THEME__?.get() === "light";
    // It shows the theme in force; the theme may arrive a frame later, after
    // its cross-fade (the "theme" event says when).
    const theme = toolButton("", () => {
      globalThis.__PULSE_THEME__?.set(globalThis.__PULSE_THEME__?.get() === "light" ? "dark" : "light");
    }, { role: "switch", "aria-checked": String(light) });
    theme.classList.add("pj-switch", "pj-theme-switch");
    theme.append(make("span", "pj-switch-label", "Light theme"), make("i", "pj-switch-track"));
    theme.lastChild.setAttribute("aria-hidden", "true");
    narrow.append(read, copy, keysButton, keys, tour, notebook, registry, scenario);
    if (!studio && globalThis.__PULSE_THEME__) narrow.append(theme);
    section.append(title, narrow, quietRow("pj-quiet-motion"));
    return section;
  }

  on("theme", () => {
    const light = String(globalThis.__PULSE_THEME__?.get() === "light");
    for (const node of $$(".pj-theme-switch")) node.setAttribute("aria-checked", light);
  });

  /* ---- Tool content: Story tools, Layers, the inspector, one voice. ------ */
  function enhanceTool(content) {
    // ≋: Story tools lead, under the dialog's own introduction.
    if ($("#motion-toggle", content) && !$(".pj-story-tools", content)) {
      const intro = $(".dialog-intro", content);
      const tools = storyTools();
      if (intro) intro.after(tools);
      else content.prepend(tools);
    }
    // One voice for the intensity slider: a labelled range shows its value.
    const intensity = $("#intensity", content);
    if (intensity && !intensity.nextElementSibling?.matches?.(".pj-range-value")) {
      const value = kit.own(make("output", "pj-range-value", `${intensity.value}%`));
      value.setAttribute("for", "intensity");
      value.setAttribute("aria-hidden", "true");
      intensity.after(value);
    }
    // Layers: the quiet-label switch sits with the twelve layers; each
    // layer is one row target, its number and value are metadata.
    if ($(".layer-list", content) && !$(".pj-quiet-switch", content)) {
      $(".layer-list", content).before(quietRow("pj-quiet-layers"));
    }
    for (const row of $$(".layer-list > label", content)) setAttr(row, "data-pj-row", "");
    for (const out of $$(".policy-control output, .layer-glyph", content)) setAttr(out, "data-pj-meta", "");
    // Inspector: the value exactly as printed; a cell without a number says
    // which kind of missing it is, in words and with its evidence mark.
    const value = $(".inspector-value", content);
    if (value) {
      const o = observation(app.getState().cell);
      const words = o && value.textContent.trim() === o.displayValue ? stateWords(o) : "";
      const old = $(".pj-state", content);
      if (words && old?.dataset.pjFor !== o.id) {
        old?.remove();
        const note = kit.own(make("p", "pj-state"));
        note.dataset.pjFor = o.id;
        note.append(evMark(stateOf(o)), make("span", "", words));
        value.after(note);
      } else if (!words) old?.remove();
      // "score · higher is better": the unit and the direction in words.
      for (const dt of $$(".detail-grid dt", content)) {
        if (!o) break;
        const label = dt.textContent.trim();
        if (/^evaluation$/i.test(label)) {
          const b = index.maps.benchmarks.get(o.benchmarkId);
          if (b) setText(dt.nextElementSibling, `${b.name} · ${b.unit} · ${b.direction === "lower" ? "lower" : "higher"} is better`);
        }
        // The report's date as every date on the site is written ("1 Jun
        // 2026"), and an undated report says so instead of "not recorded".
        if (/^source report$/i.test(label)) {
          const source = index.maps.sources.get(o.sourceId);
          for (const node of dt.nextElementSibling?.childNodes || []) {
            if (node.nodeType !== Node.TEXT_NODE || !/^\s*Published:/.test(node.nodeValue)) continue;
            node.nodeValue = source?.publishedAt ? `Published ${kit.fmtDate(source.publishedAt)}` : "Undated";
          }
        }
      }
    }
    // The evidence ledger's table (ledger, cohort, bin and map groups): its
    // heads in sentence case, as every label on the site is (the story wrote
    // them in capitals), and each row's "↗" names the cell it inspects.
    for (const table of $$(".data-table", content)) {
      const heads = $$("thead th", table);
      if (!heads.some((th) => /^inspect$/i.test(th.textContent.trim()))) continue;
      for (const th of heads) {
        const text = th.textContent.trim();
        if (/^[A-Z ]+$/.test(text)) setText(th, text.charAt(0) + text.slice(1).toLowerCase());
      }
      const labelAt = heads.findIndex((th) => /^original label$/i.test(th.textContent.trim()));
      for (const button of $$("td > button[data-ob]", table)) {
        const o = observation(button.dataset.ob);
        const model = o && index.maps.models.get(o.modelId), bench = o && index.maps.benchmarks.get(o.benchmarkId);
        // A cell without a number adds its kind's words, as Inspect does,
        // and its original label ("-", "null") gets the mark and the words
        // beside it, never in place of it.
        const words = model && bench ? stateWords(o) : "";
        if (model && bench) setAttr(button, "aria-label", `Inspect ${model.name} · ${bench.name} · ${o.displayValue}${words && words !== o.displayValue ? ` · ${words}` : ""}`);
        const label = labelAt >= 0 ? button.closest("tr")?.children[labelAt] : null;
        if (words && words !== o.displayValue && label && !$(".pj-cell-state", label)) {
          const note = kit.own(make("small", "pj-cell-state"));
          note.setAttribute("data-pj-meta", "");
          note.append(evMark(stateOf(o)), make("span", "", words));
          label.append(note);
        }
        // Where the original label already is the kind's words ("N/A (max
        // 256K)"), the words are not written twice: the label gets its mark
        // in front, as the transport and the inspector show it.
        if (words && words === o.displayValue && label && !$(":scope > .pj-cell-mark", label)) {
          const mark = kit.own(make("span", "pj-cell-mark"));
          mark.append(evMark(stateOf(o)));
          label.prepend(mark);
        }
      }
    }
    // Search: each cell result names its report number and, without a
    // number, the kind of missing.
    // A result's kind ("Report", "Cell") is metadata beside its name.
    for (const kind of $$(".search-result > span", content)) setAttr(kind, "data-pj-meta", "");
    for (const result of $$('.search-result[data-result-kind="cell"]', content)) {
      if ($(".pj-result-meta", result)) continue;
      const o = observation(result.dataset.resultId);
      if (!o) continue;
      const meta = kit.own(make("small", "pj-result-meta"));
      meta.append(make("span", "", `[${kit.ordinal(o.sourceId)}]`));
      const words = stateWords(o);
      if (words) {
        meta.append(evMark(stateOf(o)), make("span", "", words));
      }
      $("div", result)?.append(meta);
    }
  }
  const content = $("#tool-content");
  if (content) {
    watch("#tool-content", enhanceTool);
    content.addEventListener("input", (event) => {
      if (event.target.id !== "intensity") return;
      const out = event.target.nextElementSibling;
      if (out?.matches(".pj-range-value")) out.textContent = `${event.target.value}%`;
    });
  }

  /* ---- Hover card: model, value verbatim, [n] · date, state words. -------
     It never covers what the pointer is on: it sits below and to the right
     of the pointer, and flips to the other side at an edge. */
  const card = $("#hover-card");
  let pointer = { x: -1, y: -1 };
  function cardFor(nodes) {
    // The story writes "model<b>value</b>evaluation"; the cell is the one
    // with those names nearest the pointer (names repeat across reports).
    const [model, value, evaluation] = nodes;
    const matches = index.data.observations.filter((o) =>
      o.displayValue === value &&
      index.maps.models.get(o.modelId)?.name === model &&
      index.maps.benchmarks.get(o.benchmarkId)?.name === evaluation);
    if (matches.length < 2) return matches[0] || null;
    let best = null, gap = Infinity;
    for (const o of matches) {
      const at = app.project?.(o.id);
      const d = at ? Math.hypot((at.x ?? at[0]) - pointer.x, (at.y ?? at[1]) - pointer.y) : Infinity;
      if (d < gap) { gap = d; best = o; }
    }
    return best || matches[0];
  }
  function enhanceCard() {
    if (!card || card.hidden || $(".pj-hc-meta", card)) return;
    const b = $(":scope > b", card);
    if (!b) return;
    const texts = [b.previousSibling?.textContent || "", b.textContent, b.nextSibling?.textContent || ""];
    const o = cardFor(texts);
    if (!o) return;
    const meta = kit.own(make("span", "pj-hc-meta", provenance(o)));
    meta.setAttribute("data-pj-meta", "");
    card.append(meta);
    const words = stateWords(o);
    if (words) {
      const state = kit.own(make("span", "pj-hc-state"));
      state.append(evMark(stateOf(o)), make("span", "", words));
      card.append(state);
    }
    placeCard();
  }
  function placeCard() {
    if (!card || card.hidden || pointer.x < 0) return;
    const w = card.offsetWidth, h = card.offsetHeight, gap = 16;
    const floor = Math.min(innerHeight, ($(".transport")?.getBoundingClientRect().top ?? innerHeight) - 8);
    let x = pointer.x + gap, y = pointer.y + gap;
    if (x + w > innerWidth - 8) x = pointer.x - gap - w;
    if (y + h > floor) y = pointer.y - gap - h;
    // With the pointer in the strip beside or below the transport, the
    // flipped card still reached under the bar, which hid its evaluation
    // and its "[n] · date": the card always ends above the floor. The
    // pointer is below the floor then, so the card still clears it.
    y = Math.min(y, floor - h);
    card.style.left = `${Math.max(8, Math.round(x))}px`;
    card.style.top = `${Math.max(8, Math.round(y))}px`;
  }
  if (card) {
    watch("#hover-card", enhanceCard, { now: false });
    // After the story's own handler (registered earlier) has written the card.
    document.addEventListener("pointermove", (event) => {
      pointer = { x: event.clientX, y: event.clientY };
      placeCard();
    }, { passive: true });
  }

  /* ---- Chapter frame (01–07). ---------------------------------------------
     The folio number hangs in the lane beside the kicker's first line, with
     a short rule the height of the kicker's capitals. The kicker's first line
     crosses the folio rule; where a first line would reach the folio's right
     cluster it wraps (Scenario) or stays under the rule. */
  const KICKERS = ".section-heading h2, .absence-title, .compact-heading h2, .lineage-title, .lab-title h2";
  const kickers = new Map();
  // Sizes at which each chapter's kicker has been fitted (fitKicker, below).
  const roomed = new Map();
  function frame(act) {
    const panel = panels[act];
    const h2 = panel && $(KICKERS, panel);
    if (!h2) return;
    // A redrawn heading is a new element: it is fitted afresh.
    if (kickers.has(act) && kickers.get(act) !== h2) roomed.delete(act);
    kickers.set(act, h2);
    panel.classList.add("pj-frame");
    h2.classList.add("pj-kicker");
    // Scenario's first line is plain text before a <br>: wrap it, so only
    // that line is held short of the folio's right cluster.
    if (!$("[data-kinetic]", h2) && !$(".pj-kicker-first", h2)) {
      const first = [];
      for (const node of h2.childNodes) {
        if (node.nodeName === "BR" || node.matches?.(".pj-folio-n")) break;
        first.push(node);
      }
      if (first.some((node) => node.textContent.trim())) {
        const line = kit.own(make("span", "pj-kicker-first"));
        first[0].before(line);
        line.append(...first);
      }
    }
    // Appended last: the reference styles a heading's second line by
    // nth-child, and the number is placed absolutely anyway.
    if (!$(":scope > .pj-folio-n", h2)) {
      const n = kit.own(make("i", "pj-folio-n"));
      n.setAttribute("aria-hidden", "true");
      n.append(make("span", "", pad(act)));
      h2.append(n);
    }
  }
  panels.forEach((_, act) => act && frame(act));
  // The frame moves its own blocks onto the text edge from wherever the
  // chapter's padding puts them; a chapter unit may already have moved its
  // whole panel there, so the padding is read, never assumed.
  function framePads() {
    for (const act of kickers.keys()) {
      const panel = panels[act], style = getComputedStyle(panel);
      panel.style.setProperty("--pj-frame-pad", style.paddingLeft);
      panel.style.setProperty("--pj-frame-pad-end", style.paddingRight);
    }
  }
  framePads();
  // The scenario studio redraws itself, heading included, on a committed change.
  watch("#scenario-studio", () => frame(panels.length - 1), { now: false });
  // Room for the first line: from the kicker's start to 24px short of the
  // folio's right cluster, measured once per panel and viewport size. When
  // the first line needs more room than that and the folio's tagline is what
  // stands in the way, the tagline steps aside (as it does below 1280px), so
  // the line crosses whole instead of breaking.
  // Set from a resize until the refit after it (below): the story's kinetic
  // letters keep the old size's widths until it sizes them again, so a line
  // measured then reads as long as it was at the old size. A kicker coming
  // down from 1440 x 900 to 844 x 390 was put under the rule on that stale
  // reading and back over it a few frames later (the title dropped 43 px
  // and rose again). In between, the kicker keeps the place it has.
  let resizing = false;
  function fitKicker(act) {
    const h2 = kickers.get(act), panel = panels[act];
    if (!h2 || !panel || resizing) return;
    const size = `${innerWidth}x${innerHeight}|${document.fonts?.status || ""}`;
    if (roomed.get(act) === size) return;
    const eyebrow = $(".eyebrow", panel);
    if (!eyebrow) return;
    // Measure with the whole folio showing and the first line unbounded.
    delete panel.dataset.pjFolio;
    h2.style.removeProperty("--pj-kicker-room");
    const items = [...eyebrow.children].map((node) => ({ node, box: node.getBoundingClientRect() })).filter(({ box }) => box.width > 0);
    const head = h2.getBoundingClientRect();
    if (!head.width || !items.length) return;
    roomed.set(act, size);
    const tagline = $(":scope > span:nth-child(2)", eyebrow);
    // A heading set in a grid column (Scenario's) can use no more than it.
    const track = parseFloat(getComputedStyle(h2.parentElement).gridTemplateColumns);
    const column = Number.isFinite(track) ? track : Infinity;
    const roomBefore = (list) => Math.min(column, Math.floor(Math.min(...list.map(({ box }) => box.left)) - 24 - head.left));
    const full = roomBefore(items);
    const rest = items.filter(({ node }) => node !== tagline);
    const short = rest.length && rest.length < items.length ? roomBefore(rest) : full;
    // The first line's own width. A kinetic line never wraps (its letters are
    // one word each); Scenario's plain line is measured unwrapped.
    const line = $("[data-kinetic], .pj-kicker-first", h2);
    let width = 0;
    if (line?.matches(".pj-kicker-first")) {
      line.style.whiteSpace = "nowrap";
      width = line.getBoundingClientRect().width;
      line.style.whiteSpace = "";
    } else if (line) {
      const range = document.createRange();
      range.selectNodeContents(line);
      let right = head.left;
      for (const rect of range.getClientRects()) if (rect.top < head.top + head.height / 2) right = Math.max(right, rect.right);
      width = right - head.left;
    }
    let room = full;
    if (width > full + 1 && width <= short + 1) {
      panel.dataset.pjFolio = "short";
      room = short;
    }
    room = Math.max(120, room);
    h2.style.setProperty("--pj-kicker-room", `${room}px`);
    // A plain first line wraps within its room; a kinetic one that cannot
    // fit keeps the kicker below the rule at this size.
    const fits = !line || line.matches(".pj-kicker-first") || width <= room + 1;
    if (fits) delete panel.dataset.pjCross;
    else panel.dataset.pjCross = "off";
  }

  /* ---- The evidence horizon (C1). ----------------------------------------
     One hairline under the field, placed at each chapter's own baseline or
     scale. It is ground: marks and text always paint over it. It glides to a
     new chapter's anchor on arrival and follows everything else at once. */
  const world = $("#world");
  const horizon = kit.own(make("i", "pj-horizon"));
  horizon.setAttribute("aria-hidden", "true");
  horizon.dataset.pjOff = "";
  if (world) world.before(horizon);
  let horizonAct = null, horizonY = null, horizonGrace = 0, horizonGlideUntil = 0, horizonArriveUntil = 0;
  const panelShift = (panel) => {
    const m = /translateY\((-?[\d.]+)px\)/.exec(panel?.style.transform || "");
    return m ? Number(m[1]) : 0;
  };
  const hideHorizon = (act) => {
    clearTimeout(horizonGrace);
    horizonGrace = 0;
    horizon.dataset.pjOff = "";
    horizonY = null;
    horizonAct = act;
  };
  // Where the horizon's height falls within the chapter rail (home, 761px
  // and up), it starts 8px right of the rail: it passes behind the rail,
  // never through a chapter's number, tick or pill. A chapter may also stop
  // it short of a column of text (its resolver returns { y, end }); the
  // element still spans the viewport, only its drawn part ends there.
  let horizonFrom = 0, horizonTo = null;
  function clearRail(y, end) {
    let from = 0;
    if (!studio && rail?.offsetWidth) {
      const box = rail.getBoundingClientRect();
      if (y >= box.top - 2 && y <= box.bottom + 2) from = Math.ceil(box.right + 8);
    }
    const to = Number.isFinite(end) && end > from ? Math.floor(end) : null;
    if (to !== horizonTo) {
      horizonTo = to;
      horizon.style.setProperty("--pj-horizon-to", to === null ? "100%" : `${to}px`);
    }
    if (from === horizonFrom) return;
    horizonFrom = from;
    horizon.style.setProperty("--pj-horizon-from", `${from}px`);
  }
  function resolveHorizon({ glide = false, same = false, final = false } = {}) {
    const { act, panel } = current();
    const resolve = kit.anchors().get(act);
    if (!resolve || !panel || innerWidth <= 760 || body.classList.contains("read-mode")) return hideHorizon(act);
    let y = null, end = null;
    try {
      const at = resolve();
      if (at && typeof at === "object") ({ y, end } = at);
      else y = at;
    } catch (error) { console.error("Frontier Pulse horizon anchor:", error); y = null; }
    if (typeof y === "number" && Number.isFinite(y)) y -= panelShift(panel);
    else y = null;
    if (y === null) {
      // A chapter's anchor can be missing for a moment while it lays itself
      // out on arrival. The horizon holds its place for that moment, so the
      // anchor that follows is still reached by a glide; only a chapter
      // that stays without an anchor hides it. Outside an arrival a missing
      // anchor is the chapter's answer (Scenario's scale scrolled out of
      // view): the line goes at once, with the content it stood on.
      const arriving = act !== horizonAct || performance.now() < horizonArriveUntil;
      if (horizonY === null || final || !arriving) return hideHorizon(act);
      if (!horizonGrace) horizonGrace = setTimeout(() => {
        horizonGrace = 0;
        resolveHorizon({ final: true });
      }, 360);
      return;
    }
    clearTimeout(horizonGrace);
    horizonGrace = 0;
    y = Math.round(y * 2) / 2;
    // The first placement, and every placement after it was hidden, never
    // travels; a change of chapter glides (whichever event places it first),
    // and so does a chapter's own anchor settling after its arrival.
    // A placement during a glide (the chapter's layout settling) retargets
    // it rather than cutting it short.
    const now = performance.now();
    const travel = horizonY !== null && !motionOff() && (horizonAct !== act || (glide && same) || now < horizonGlideUntil);
    if (travel && (horizonAct !== act || same)) horizonGlideUntil = now + 400;
    horizon.classList.toggle("pj-glide", travel);
    clearRail(y, end);
    if (y !== horizonY || horizon.hasAttribute("data-pj-off")) horizon.style.setProperty("--pj-horizon-y", `${y}px`);
    delete horizon.dataset.pjOff;
    horizonY = y;
    horizonAct = act;
  }
  let horizonQueued = false;
  const queueHorizon = () => {
    if (horizonQueued) return;
    horizonQueued = true;
    requestAnimationFrame(() => {
      horizonQueued = false;
      resolveHorizon();
    });
  };
  // A chapter that scrolls inside itself carries its anchor with it.
  for (const panel of panels)
    panel.addEventListener("scroll", () => {
      if (panel.classList.contains("active")) queueHorizon();
    }, { passive: true });
  window.addEventListener("resize", queueHorizon, { passive: true });
  document.fonts?.ready.then(queueHorizon);
  on("anchors", queueHorizon);
  // The landing draws it from the left, once (landing step 1b). The lift
  // starts every pending animation on one clock, so the draw can wait a
  // frame before it begins: it fills backwards, or that frame painted the
  // whole line before the draw collapsed it and drew it again.
  on("lift", () => {
    if (motionOff() || horizon.hasAttribute("data-pj-off")) return;
    horizon.animate({ scale: ["0 1", "1 1"] }, { duration: 340, easing: kit.token("--ease-standard") || "ease-out", fill: "backwards" });
  });

  /* ---- Keeping step with the story. -------------------------------------- */
  // The chapter marked at start is already placed (below): only a later
  // change of chapter is a move.
  let shownAct = -1, shownRead = null;
  let markedAct = steps.findIndex((step) => step.getAttribute("aria-current") === "true");
  on("sync", ({ act }) => {
    // Measure the rail only when its current chapter changes (and on resize):
    // the story's scroll frames should not pay for a layout read.
    const marking = steps.findIndex((step) => step.getAttribute("aria-current") === "true");
    if (marking !== markedAct) {
      markedAct = marking;
      placeIndicator({ glide: true });
    }
    nameInspect();
    const read = body.classList.contains("read-mode");
    if (act !== shownAct) {
      shownAct = act;
      paintCrumb(act);
      // The transport's chapter label changes width with the chapter.
      fitInspect();
    }
    fitKicker(act);
    if (panels[act + 1]?.style.opacity > 0) fitKicker(act + 1);
    if (read !== shownRead) {
      shownRead = read;
      framePads();
      resolveHorizon();
      fitInspect();
    }
  });
  // Some anchors settle after the arrival starts (Origins stands on the
  // field's columns, which finish their morph within the arrival budget), so
  // the horizon looks again once the arrival has landed: when the chapter's
  // own entrances have finished, never mid-way through one (a reading taken
  // then sent it gliding to a passing place and back).
  let settleTimer = 0;
  const entering = (panel) => panel.getAnimations({ subtree: true }).some((run) =>
    run.playState === "running" && Number.isFinite(run.effect?.getComputedTiming().endTime));
  on("arrive", ({ act }) => {
    fitKicker(act);
    // The arrival's own budget (800ms), plus a frame's slack.
    horizonArriveUntil = performance.now() + 900;
    resolveHorizon({ glide: true });
    clearTimeout(settleTimer);
    const since = performance.now();
    const settle = () => {
      if (actOf() !== act) return;
      if (panels[act] && entering(panels[act]) && performance.now() - since < 1600) {
        settleTimer = setTimeout(settle, 120);
        return;
      }
      resolveHorizon({ glide: true, same: true });
    };
    settleTimer = setTimeout(settle, 400);
  }, { replay: true });
  on("motion", () => resolveHorizon());
  // The kicker is fitted once more after the story has sized its kinetic
  // letters for the new size: it does that 80 ms after the last resize (its
  // timer is set first, so it runs first), and until then each letter keeps
  // its old width. Measured on the first frame alone, a line coming down
  // from a wider screen (1440 x 900 to 844 x 390) still had its wide letters,
  // did not fit, and the kicker stayed under the rule (data-pj-cross="off")
  // until the next load, so Absence's split gave way under a title that had
  // moved down. Origins and Absence lay out again 400 ms after a resize, so
  // they read the kicker as it rests. Until then no fit is made at all
  // (resizing, above), so the kicker changes its place once, to the right one.
  let refitTimer = 0;
  const refit = () => {
    resizing = false;
    roomed.clear();
    fitKicker(actOf());
    if (panels[actOf() + 1]?.style.opacity > 0) fitKicker(actOf() + 1);
  };
  window.addEventListener("resize", () => {
    resizing = true;
    requestAnimationFrame(() => {
      roomed.clear();
      framePads();
      placeIndicator();
      fitInspect();
      nameLegend();
    });
    clearTimeout(refitTimer);
    refitTimer = setTimeout(refit, 120);
  }, { passive: true });
  document.fonts?.ready.then(() => {
    roomed.clear();
    placeIndicator();
    fitKicker(actOf());
    fitInspect();
  });
  placeIndicator();
  nameInspect();
  labelInspect();
  fitKicker(actOf());
  nameLegend();
  // The studio's transport takes its final layout with the load task.
  on("modules", () => {
    fitInspect();
    nameLegend();
  }, { replay: true });
})();
