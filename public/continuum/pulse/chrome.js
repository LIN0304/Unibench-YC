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
  if (rail && "ResizeObserver" in window) new ResizeObserver(() => placeIndicator()).observe(rail);
  // The studio's bar takes its layout in the load task (pulse-in-workspace),
  // the same task that lifts the gate: place the indicator there, so the
  // first frame the reader sees already has it on the current step.
  on("modules", () => placeIndicator(), { replay: true });

  /* ---- Transport. -------------------------------------------------------- */
  const inspect = $("#inspect-button");
  function nameInspect() {
    const o = observation(app.getState().cell);
    const model = o && index.maps.models.get(o.modelId);
    // The visible label stays "Inspect 81.3 ↗" (the phone transport keeps one
    // row); the name says whose value it is.
    setAttr(inspect, "aria-label", o && model ? `Inspect ${model.name} · ${o.displayValue}` : null);
  }
  // The story rewrites the button's label whenever the selection changes.
  if (inspect) watch("#inspect-button", nameInspect, { now: false });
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
  const EXIT = 200;
  let closedAt = -Infinity;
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
  // The class stays until the next close: removing it while open would start
  // the entry animation over the dialog the reader is already using.
  if (dialog)
    new MutationObserver((records) => {
      // A close and a reopen can arrive in one batch; read them in order.
      for (const record of records) {
        if (record.oldValue !== null) {
          closedAt = performance.now();
          dialog.classList.remove("pj-reopen");
        } else if (performance.now() - closedAt < EXIT && !motionOff()) dialog.classList.add("pj-reopen");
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
    const note = make("small", "", "Keeps the field’s small labels out from behind each chapter’s text and evidence. Off draws them everywhere.");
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
    // The story names a kinetic heading from its rendered text at start-up,
    // which the readiness gate now hides (it wrote aria-label=""); name it
    // from its lines instead. Plain headings keep their own text.
    const lines = $$("[data-kinetic]", h2).map((line) => line.dataset.kinetic);
    if (lines.length && !(h2.getAttribute("aria-label") || "").trim()) h2.setAttribute("aria-label", lines.join(" "));
    // Scenario's first line is plain text before a <br>: wrap it, so only
    // that line is held short of the folio's right cluster.
    if (!lines.length && !$(".pj-kicker-first", h2)) {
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
  function fitKicker(act) {
    const h2 = kickers.get(act), panel = panels[act];
    if (!h2 || !panel) return;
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
  let horizonAct = null, horizonY = null;
  const panelShift = (panel) => {
    const m = /translateY\((-?[\d.]+)px\)/.exec(panel?.style.transform || "");
    return m ? Number(m[1]) : 0;
  };
  function resolveHorizon({ glide = false, same = false } = {}) {
    const { act, panel } = current();
    let y = null;
    const resolve = kit.anchors().get(act);
    if (resolve && panel && innerWidth > 760 && !body.classList.contains("read-mode")) {
      try { y = resolve(); } catch (error) { console.error("Frontier Pulse horizon anchor:", error); y = null; }
      if (typeof y === "number" && Number.isFinite(y)) y -= panelShift(panel);
      else y = null;
    }
    if (y === null) {
      horizon.dataset.pjOff = "";
      horizonY = null;
      horizonAct = act;
      return;
    }
    y = Math.round(y * 2) / 2;
    // The first placement, and every placement after it was hidden, never
    // travels; only a change of chapter glides.
    const travel = glide && horizonY !== null && (same || horizonAct !== act) && !motionOff();
    horizon.classList.toggle("pj-glide", travel);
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
  // The landing draws it from the left, once (landing step 1b).
  on("lift", () => {
    if (motionOff() || horizon.hasAttribute("data-pj-off")) return;
    horizon.animate({ scale: ["0 1", "1 1"] }, { duration: 340, easing: kit.token("--ease-standard") || "ease-out" });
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
    }
    fitKicker(act);
    if (panels[act + 1]?.style.opacity > 0) fitKicker(act + 1);
    if (read !== shownRead) {
      shownRead = read;
      framePads();
      resolveHorizon();
    }
  });
  // Some anchors settle after the arrival starts (Origins stands on the
  // field's columns, which finish their morph within the arrival budget), so
  // the horizon looks again once the arrival has had time to land.
  let settleTimers = [];
  on("arrive", ({ act }) => {
    fitKicker(act);
    resolveHorizon({ glide: true });
    settleTimers.forEach(clearTimeout);
    settleTimers = [400, 850].map((ms) => setTimeout(() => {
      if (actOf() === act) resolveHorizon({ glide: true, same: true });
    }, ms));
  }, { replay: true });
  on("motion", () => resolveHorizon());
  window.addEventListener("resize", () => requestAnimationFrame(() => {
    roomed.clear();
    framePads();
    placeIndicator();
    fitKicker(actOf());
  }), { passive: true });
  document.fonts?.ready.then(() => {
    roomed.clear();
    placeIndicator();
    fitKicker(actOf());
  });
  placeIndicator();
  nameInspect();
  fitKicker(actOf());
})();
