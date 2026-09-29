/* Frontier Pulse · chapter 07, scenario and the close. Owner: U7 scenario-closing. Spec: .cache/pulse-design/PULSE-SPEC.md §6.7.

   07 Scenario: a what-if built on one real cohort, one report and one
   evaluation. The evidence gate is drawn on that cohort's own scale (the
   dashboard's scaleFor): every numeric cell is a dot on it, and the cells
   short of the gate stay as ghosts, never removed. The gate's rule follows
   the slider 1:1, neutral at rest and amber only while the slider is in
   hand. Only counts may roll (the core rolls them); the gate, the values and
   the time and cost envelopes change exactly.

   The close: where every number comes from (the eighteen reports on the
   Origins dateline, read down as a staircase), the dashboard's workspaces
   and the Journal's guide as flat rows, and a pager into the dashboard.
   Presentation only: the story's own state and markup are never changed,
   only labelled and drawn. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  const C = kit.cohort();
  const { index, $, $$, make, own, surface, on, watch, motionOff } = kit;
  const panels = $$(".panel");
  const panel = $(".panel.horizon");
  const studio = $("#scenario-studio");
  if (!C || !panel || !studio) return;
  const ACT = panels.indexOf(panel);
  const body = document.body;

  /* ---- Helpers ------------------------------------------------------------ */
  const model = (id) => index.maps.models.get(id);
  const observation = (id) => index.maps.observations.get(id);
  const numeric = (o) => o.value !== null && Number.isFinite(o.value);
  const plural = (n, word) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
  const better = (direction) => (direction === "lower" ? "lower is better" : "higher is better");
  // Ticks are nice values (niceTicks) with at most two decimals.
  const TICK = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const tick = (value) => TICK.format(Object.is(value, -0) ? 0 : value);
  // The gate prints at its cohort's own precision: the most decimals any of
  // its cells reports ("0.1238 ± 0.0086" is four). It is rounded toward the
  // side that passes (up when higher is better, down when lower is), so the
  // printed threshold admits exactly the cells the story admits: every cell
  // is a multiple of that step. A cell that carries more digits than it
  // prints adds decimals until the words and the ghosts agree. The story's
  // own two decimals said "≤ 0.12" for a Brier cohort whose cells differ in
  // the third, where 0.1238 passed and 0.1252 did not.
  const decimals = (text) =>
    Math.max(0, ...[...String(text ?? "").matchAll(/\d+(?:\.(\d+))?/g)].map((m) => (m[1] || "").length));
  function gateNumber(r) {
    const lower = r.evaluation?.direction === "lower";
    const cells = r.cohort.filter(numeric);
    // The story's own test, with its own tolerance.
    const admits = (o) => (lower ? o.value <= r.cutoff + 1e-10 : o.value >= r.cutoff - 1e-10);
    const start = Math.min(8, Math.max(0, ...cells.map((o) => decimals(o.displayValue))));
    for (let p = start; p <= 10; p++) {
      const f = 10 ** p;
      const at = lower ? Math.floor((r.cutoff + 1e-10) * f + 1e-9) / f : Math.ceil((r.cutoff - 1e-10) * f - 1e-9) / f;
      const text = (Object.is(at, -0) ? 0 : at).toFixed(p);
      const printed = Number(text);
      if (cells.every((o) => admits(o) === (lower ? o.value <= printed + 1e-12 : o.value >= printed - 1e-12))) return text;
    }
    return String(r.cutoff);
  }
  const gateText = (r) =>
    r.cutoff === null ? null : `${r.evaluation?.direction === "lower" ? "≤" : "≥"} ${gateNumber(r)}`;
  // Dates print "1 Jun 2026" (en-GB, UTC). A fixed month table, because
  // Chromium's en-GB short month for September is "Sept".
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const parts = (iso) => {
    const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number);
    return y && m && d ? { y, m, d } : null;
  };
  const fullDate = (iso) => {
    const p = parts(iso);
    return p ? `${p.d} ${MON[p.m - 1]} ${p.y}` : "Undated";
  };
  const WORD_NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
    "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty"];
  const inWords = (n) => WORD_NUMBERS[n] || n.toLocaleString("en");
  // The missing kinds keep their own words (the dashboard's cellStateLabel,
  // counted): N/A keeps the report's own text on the cell; counted, it is
  // "not applicable".
  const KIND_WORDS = {
    "not-reported": "not reported",
    "unlabeled-chart-point": "plotted without a number",
    "not-applicable": "not applicable",
  };
  const MISSING = Object.keys(KIND_WORDS);
  const kindCounts = (cells) => {
    const counts = { numeric: 0, "not-reported": 0, "unlabeled-chart-point": 0, "not-applicable": 0 };
    for (const o of cells) counts[C.cellState(o)]++;
    return counts;
  };
  const setVar = (el, name, value) => {
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
  };
  const setText = (el, text) => {
    if (el.textContent !== text) el.textContent = text;
  };
  const SVG = "http://www.w3.org/2000/svg";
  // The dashboard's EvidenceMark (12 px): filled = numeric, hollow = not
  // reported, dashed = plotted without a number, slashed = not applicable.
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
    svg.append(rect);
    if (state === "not-applicable") {
      const corner = inset + 1 * (1 - Math.SQRT1_2);
      const line = document.createElementNS(SVG, "line");
      for (const [k, v] of Object.entries({ x1: corner, y1: size - corner, x2: size - corner, y2: corner, "stroke-width": stroke, "stroke-linecap": "round" })) line.setAttribute(k, v);
      svg.append(line);
    }
    return svg;
  }
  // Scripted motion is finite and finishes at once when motion turns off,
  // from any of the four sources.
  const running = new Set();
  const animate = (el, frames, options) => {
    if (motionOff() || !el.animate) return null;
    const run = el.animate(frames, options);
    running.add(run);
    run.finished.then(() => running.delete(run), () => running.delete(run));
    return run;
  };
  on("motion", ({ off }) => {
    if (!off) return;
    for (const run of [...running]) run.finish();
  });
  const isActive = () => panel.classList.contains("active");

  // The story's own policy result (the same object its export writes), so
  // the drawing can never disagree with the arithmetic it illustrates.
  const scenario = () => {
    try {
      return globalThis.__LAB__?.stats?.().result || null;
    } catch {
      return null;
    }
  };

  /* ---- The heading's label and the blocks it frames ------------------------ */
  // "Scenario studio / Local what-if" becomes a neutral chip that says what
  // the chapter is and is not.
  const label = $(".lab-title > span", studio);
  if (label) {
    label.classList.add("ev-chip", "pj-sc-chip");
    setText(label, "Local what-if · not a prediction");
  }
  // Text blocks and the evidence frame keep the field's small labels out
  // from behind them; the chapter is a surface, so a click on its text never
  // picks a mark in the field underneath.
  surface(studio);
  for (const node of [$(".lab-title", studio), $(".policy-panel", studio), $(".scenario-output", studio), $(".lab-actions", studio), $(".scenario-exit", panel)])
    if (node) node.setAttribute("data-pj-quiet", "");
  const exit = $(".scenario-exit", panel);
  if (exit) surface(exit);

  /* ---- Sliders: neutral, with their fill and units ------------------------- */
  // The fill is drawn from a custom property, because a native range only
  // paints its progress in Firefox. The story sets values programmatically
  // (presets, restored sessions), so every redraw refreshes it.
  const ranges = $$('.policy-panel input[type="range"][data-policy]', studio);
  function fillRanges() {
    for (const range of ranges) {
      const min = Number(range.min) || 0, max = Number(range.max) || 100;
      const share = max > min ? (Number(range.value) - min) / (max - min) : 0;
      setVar(range, "--pj-sc-fill", `${(Math.min(1, Math.max(0, share)) * 100).toFixed(2)}%`);
    }
  }
  fillRanges();
  studio.addEventListener("input", (event) => {
    if (event.target.matches?.('input[type="range"][data-policy]')) fillRanges();
  });
  // The seconds and dollars are illustrations per call: their units sit in
  // the field beside the value, in the code face.
  for (const [key, unit] of [["seconds", "s / call"], ["usd", "USD / call"]]) {
    const input = $(`.unit-assumptions input[data-policy="${key}"]`, studio);
    if (!input || input.nextElementSibling?.classList.contains("pj-sc-unit")) continue;
    const tag = own(make("span", "pj-sc-unit", unit));
    tag.setAttribute("aria-hidden", "true");
    tag.dataset.pjMeta = "";
    input.after(tag);
    input.closest("label")?.classList.add("pj-sc-field");
  }
  // The gate's value is in the cohort's own unit.
  const gateOutput = $('[data-policy-output="gate"]', studio);
  const gateUnit = own(make("span", "pj-sc-out-unit"));
  gateUnit.setAttribute("aria-hidden", "true");
  gateUnit.dataset.pjMeta = "";
  gateOutput?.after(gateUnit);
  // The slider's readout is the story's: each time it prints the gate, the
  // print takes the cohort's precision (gateText), from the story's current
  // result, so it can never lag a step behind.
  const printGate = (printed) => {
    if (gateOutput && printed !== null) setText(gateOutput, printed);
  };
  if (gateOutput && "MutationObserver" in window)
    new MutationObserver(() => {
      const r = scenario();
      if (r?.evaluation) printGate(gateText(r));
    }).observe(gateOutput, { childList: true, characterData: true, subtree: true });

  // In hand: a slider is held from pointer down to pointer up (a drag), or,
  // from the keyboard, while a key that moves it is down. The gate's rule
  // turns amber only then (CSS reads the flag); focus alone is not a hand,
  // so a slider left focused after a step rests neutral.
  const STEP_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);
  const rangeOf = (event) => event.target.closest?.('input[type="range"][data-policy]');
  let pointerHeld = false;
  const release = () => {
    pointerHeld = false;
    delete studio.dataset.pjHand;
    removeEventListener("pointerup", release, true);
    removeEventListener("pointercancel", release, true);
  };
  studio.addEventListener("pointerdown", (event) => {
    const range = rangeOf(event);
    if (!range) return;
    pointerHeld = true;
    studio.dataset.pjHand = range.dataset.policy;
    addEventListener("pointerup", release, true);
    addEventListener("pointercancel", release, true);
  });
  studio.addEventListener("keydown", (event) => {
    const range = rangeOf(event);
    if (range && STEP_KEYS.has(event.key) && studio.dataset.pjHand !== range.dataset.policy) studio.dataset.pjHand = range.dataset.policy;
  });
  studio.addEventListener("keyup", (event) => {
    if (!pointerHeld && studio.dataset.pjHand && rangeOf(event)) delete studio.dataset.pjHand;
  });
  studio.addEventListener("focusout", (event) => {
    if (!pointerHeld && rangeOf(event)) delete studio.dataset.pjHand;
  });

  /* ---- The gate on its cohort (PB7) -----------------------------------------
     An .ev-head for the scenario's exact cohort: the unit and direction in
     words at the better end, niceTicks on the scale's rule, and a lane below
     it where each numeric cell is a dot with its model's name beside it.
     Names take the fewest rows that keep them apart; y carries nothing. The
     gate's rule drops from the scale's rule through the lane and across the
     figures' top rule. Built once per cohort and moved back into the output
     each time the story redraws it. */
  const head = own(make("div", "pj-sc-head ev-head"));
  head.setAttribute("aria-hidden", "true");
  const headLine = make("div", "pj-sc-head-line");
  const state = make("span", "pj-sc-state");
  const gateWord = make("span", "pj-sc-gate-word", "Gate");
  const gateValue = make("span", "pj-sc-gate-value");
  const pass = make("span", "pj-sc-pass");
  const missingNote = make("span", "pj-sc-missing");
  // Cells past the gate that "Require recorded conditions" leaves out: they
  // stay ghosts although the rule is behind them, so the head says why.
  const conditionsNote = make("span", "pj-sc-conditions");
  const dot = () => make("span", "pj-sc-sep", "·");
  state.append(gateWord, gateValue, dot(), pass, conditionsNote, missingNote);
  state.dataset.pjMeta = "";
  const words = make("span", "ev-head-words pj-sc-words");
  headLine.append(state, words);
  const plot = make("div", "pj-sc-plot");
  const scaleEl = make("div", "ev-head-scale pj-sc-scale");
  const lane = make("div", "pj-sc-lane");
  const rule = make("i", "pj-sc-rule");
  const single = make("p", "pj-sc-single");
  plot.append(scaleEl, lane, rule);
  head.append(headLine, plot, single);
  let cohortKey = "", laneCells = [], laneWidth = 0, laneDirty = true, lastPass = null;
  // The head is a drawing, hidden from assistive technology; its words
  // (unit and direction, the gate, how many cells pass, the missing kinds,
  // or the kind-none words with the one cell and its value) describe the
  // gate slider, the control that moves it (spec §1.7, Glyphs).
  const gateInput = $('.policy-panel input[type="range"][data-policy="gate"]', studio);
  const described = own(make("span", "pj-sc-sr"));
  described.id = "pj-sc-gate-words";
  if (gateInput) {
    (gateInput.closest("label") || gateInput).after(described);
    const ids = (gateInput.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    if (!ids.includes(described.id)) gateInput.setAttribute("aria-describedby", [...ids, described.id].join(" "));
  }
  // On a phone the outputs come first and the controls below them, so the
  // head is out of view while the gate slider is in hand: the slider says
  // under itself how many cells its gate lets through (CSS shows it only
  // there; the description above already carries the words).
  const gateEcho = own(make("span", "pj-sc-echo"));
  gateEcho.setAttribute("aria-hidden", "true");
  gateEcho.dataset.pjMeta = "";
  gateInput?.after(gateEcho);
  function describe(r, scale) {
    const sentence = (text) => (text ? `${text.trim().replace(/[.:]$/, "")}.` : "");
    const listed = [...single.children].map((row) => [...row.children].map((part) => part.textContent.trim()).join(" ")).join("; ");
    const missing = [...missingNote.children].map((item) => item.textContent.trim()).join(", ");
    const text = [
      ...(scale.kind === "none"
        ? [sentence(`${scale.caption}${listed ? `: ${listed}` : ""}`), sentence([scale.unit, better(scale.direction)].filter(Boolean).join(", "))]
        : [sentence(`Drawn on ${r.evaluation?.name || "its evaluation"}: ${words.textContent}`)]),
      sentence(r.cutoff === null ? gateValue.textContent : `Gate ${gateValue.textContent}`),
      sentence(pass.textContent),
      sentence(conditionsNote.textContent),
      sentence(missing),
    ].filter(Boolean).join(" ");
    setText(described, text.replaceAll(" · ", ", "));
  }

  function buildHead(r, scale) {
    head.dataset.kind = scale.kind;
    head.dataset.direction = scale.direction === "lower" ? "lower" : "higher";
    head.dataset.pjMin = String(scale.min);
    head.dataset.pjMax = String(scale.max);
    scaleEl.replaceChildren();
    lane.replaceChildren();
    single.replaceChildren();
    laneCells = [];
    laneWidth = 0;
    laneDirty = true;
    const counts = kindCounts(r.cohort);
    // Missing kinds are counted in words beside the gate, never drawn on
    // the scale: a cell without a number has no place on it.
    missingNote.replaceChildren();
    for (const kind of MISSING) {
      if (!counts[kind]) continue;
      const item = make("span", "pj-sc-kind");
      item.append(evMark(kind), document.createTextNode(`${counts[kind].toLocaleString("en")} ${KIND_WORDS[kind]}`));
      missingNote.append(item);
    }
    if (scale.kind === "none") {
      // No scale to cross: the words the dashboard prints, and the cell or
      // cells themselves with their values, verbatim.
      setText(words, scale.caption);
      words.append(make("span", "pj-sc-words-unit", ` · ${[scale.unit, better(scale.direction)].filter(Boolean).join(" · ")}`));
      for (const o of r.cohort.filter(numeric)) {
        const row = make("span", "pj-sc-single-row");
        row.append(make("span", "pj-sc-single-name", model(o.modelId)?.name || o.modelId), make("b", "pj-sc-single-value", o.displayValue));
        single.append(row);
      }
      return;
    }
    // The unit, the direction and the qualifier are the scale's own (the
    // dashboard's DimensionHead words), so the head can never describe a
    // scale other than the one its ticks and dots are placed on. A zero-based
    // scale adds its span, which its ticks already print.
    const qualifier = scale.kind === "range" || scale.kind === "signed" ? scale.caption : `${tick(scale.min)}–${tick(scale.max)}`;
    setText(words, [scale.unit, better(scale.direction), qualifier].filter(Boolean).join(" · "));
    for (const value of scale.ticks) {
      const at = C.positionOn(scale, value);
      const mark = make("span", "ev-head-tick");
      mark.style.setProperty("--at", `${(at * 100).toFixed(3)}%`);
      if (at <= 0.005) mark.dataset.edge = "start";
      else if (at >= 0.995) mark.dataset.edge = "end";
      if (scale.kind === "signed" && value === 0) mark.dataset.zero = "";
      mark.append(make("span", "ev-head-label", tick(value)));
      scaleEl.append(mark);
    }
    if (scale.kind === "signed") {
      const zero = make("i", "ev-zero-line pj-sc-zero");
      zero.style.setProperty("--at", `${(C.positionOn(scale, 0) * 100).toFixed(3)}%`);
      lane.append(zero);
    }
    // Best first along the scale's own direction, then by name, so ties
    // always stack in the same order.
    const cells = r.cohort.filter(numeric).map((o) => ({ o, at: C.positionOn(scale, o.value), name: model(o.modelId)?.name || o.modelId }));
    cells.sort((a, b2) => a.at - b2.at || a.name.localeCompare(b2.name));
    for (const cell of cells) {
      const dot = make("i", "pj-sc-dot ev-ink");
      const provider = model(cell.o.modelId)?.provider || "";
      dot.style.setProperty("--ev-ink", kit.providerColor?.(provider) || "var(--text-strong)");
      dot.style.setProperty("--at", `${(cell.at * 100).toFixed(3)}%`);
      dot.dataset.pjOb = cell.o.id;
      const name = make("span", "pj-sc-name", cell.name);
      lane.append(dot, name);
      laneCells.push({ ...cell, dot, label: name });
    }
  }

  // Rows for the names: each label sits beside its dot on the side with
  // room, in the first row where it clears every label already there.
  function placeLane() {
    if (!head.isConnected) return;
    if (!laneCells.length) {
      laneDirty = false;
      return;
    }
    const width = lane.clientWidth;
    if (!width) return;
    laneWidth = width;
    laneDirty = false;
    const GAP = 6, CLEAR = 10, R = 5;
    const rows = [];
    for (const cell of laneCells) {
      const x = cell.at * width, w = cell.label.offsetWidth;
      let left = x - R, right = x + R + GAP + w, side = "end";
      if (right > width && x - R - GAP - w >= 0) {
        side = "start";
        left = x - R - GAP - w;
        right = x + R;
      }
      let row = rows.findIndex((edge) => left >= edge + CLEAR);
      if (row < 0) row = rows.push(-Infinity) - 1;
      rows[row] = right;
      cell.label.dataset.side = side;
      setVar(cell.dot, "--pj-row", String(row));
      setVar(cell.label, "--pj-row", String(row));
      // A name that fits on neither side stays inside the lane, as close
      // to its dot as the lane allows.
      const start = side === "end" ? Math.min(x + R + GAP, width - w) : Math.max(0, x - R - GAP - w);
      setVar(cell.label, "--pj-x", `${Math.max(0, start).toFixed(1)}px`);
    }
    setVar(lane, "--pj-rows", String(Math.max(1, rows.length)));
    kit.emit("anchors", { act: ACT });
  }
  if ("ResizeObserver" in window)
    new ResizeObserver(() => {
      if (lane.clientWidth && lane.clientWidth !== laneWidth) {
        laneDirty = true;
        placeLane();
      }
    }).observe(lane);

  // Each redraw: the rule to the gate, the ghosts to the cells short of it.
  function updateGate(r, scale, output) {
    const eligible = new Set(r.eligible.map((o) => o.id));
    const n = r.eligible.length, of = r.cohort.length;
    setText(pass, `${n} of ${plural(of, "cell")} ${n === 1 && of === 1 ? "passes" : "pass"}`);
    setText(gateEcho, `${pass.textContent} this gate`);
    // The eligible count figure swaps exactly, with a 110 ms underline
    // (spec §6.7); the story draws a new figure on every redraw.
    const figure = $(":scope > .policy-stats > .policy-stat:first-child > b", output);
    if (figure && lastPass !== null && lastPass !== n)
      animate(figure, [{ textDecorationColor: "currentcolor" }, { textDecorationColor: "transparent" }], { duration: 110, easing: "linear" });
    lastPass = n;
    const b = r.evaluation;
    const printed = gateText(r);
    setText(gateValue, printed === null ? "No numeric gate" : `${printed} ${b.unit || ""}`.trim());
    setText(gateUnit, printed === null ? "" : b.unit || "");
    // The story's own two printings of the gate (the slider's readout and
    // the gate figure) take the same precision, so all three agree.
    if (printed !== null) {
      printGate(printed);
      const strong = $(":scope > .scenario-gate > strong", output);
      if (strong) setText(strong, `${printed} ${b.unit || ""}`.trim());
    }
    // Cells past the gate that the conditions requirement leaves out.
    const unconditioned = r.policy?.conditions && r.cutoff !== null
      ? r.cohort.filter((o) => numeric(o) && !eligible.has(o.id) && (b.direction === "lower" ? o.value <= r.cutoff + 1e-10 : o.value >= r.cutoff - 1e-10)).length
      : 0;
    setText(conditionsNote, unconditioned ? `${unconditioned} past the gate without recorded conditions` : "");
    for (const cell of laneCells) {
      const out = !eligible.has(cell.o.id);
      if (cell.dot.hasAttribute("data-pj-ghost") !== out) {
        cell.dot.toggleAttribute("data-pj-ghost", out);
        cell.label.toggleAttribute("data-pj-ghost", out);
      }
    }
    // The rule is placed exactly where the cutoff sits on the cohort's
    // scale, every redraw: no transition, so a drag moves it 1:1.
    const drawn = scale.kind !== "none" && r.cutoff !== null;
    rule.hidden = !drawn;
    head.toggleAttribute("data-pj-gated", drawn);
    if (drawn) {
      // Set on the rule itself, so a step restyles one element.
      const at = C.positionOn(scale, r.cutoff);
      setVar(rule, "--pj-gate-at", at.toFixed(5));
      rule.dataset.pjGate = String(r.cutoff);
      rule.dataset.pjAt = at.toFixed(5);
    } else {
      delete rule.dataset.pjGate;
      delete rule.dataset.pjAt;
    }
    describe(r, scale);
  }

  /* ---- The output, each time the story redraws it -------------------------- */
  const decorated = new WeakSet();
  const reportTag = (id) => `[${kit.ordinal(id)}]`;
  function chip(el, text) {
    if (!el) return;
    el.classList.add("ev-chip", "pj-sc-chip");
    setText(el, text);
  }
  function decorate(output) {
    const context = $(":scope > .scenario-context", output);
    if (!context || decorated.has(context)) return;
    decorated.add(context);
    const r = scenario();
    const b = r?.evaluation;
    // Bracketed capitals become sentence-case chips.
    chip($(":scope > span", context), "One report · one evaluation");
    const gate = $(":scope > .scenario-gate", output);
    chip($(":scope > span", gate), gate?.classList.contains("blocked") ? "Blocked" : "Gate");
    // The report keeps its number and date, as everywhere in Pulse.
    const src = r && index.maps.sources.get(r.report);
    const small = $(":scope > small", context);
    if (small && src && !$(".pj-sc-n", small)) {
      const n = own(make("span", "pj-sc-n", reportTag(src.id)));
      n.setAttribute("aria-hidden", "true");
      small.prepend(n);
      small.append(own(make("span", "pj-sc-date", ` · ${fullDate(src.publishedAt)}`)));
    }
    for (const button of $$(":scope > div > button", context)) button.classList.add("pj-sc-link");
    if (!r || !b) {
      head.remove();
      setText(described, "");
      return;
    }
    const scale = C.scaleFor(b.unit, b.direction, r.cohort.filter(numeric).map((o) => o.value));
    const key = `${r.report}|${r.metric}|${scale.key}`;
    if (key !== cohortKey) {
      cohortKey = key;
      buildHead(r, scale);
      lastPass = null;
    }
    if (context.nextElementSibling !== head) context.after(head);
    updateGate(r, scale, output);
    if (laneDirty && isActive()) placeLane();

    // Still paths, and the words for what they are.
    const flow = $(":scope > .policy-flow", output);
    if (flow && !flow.nextElementSibling?.classList.contains("pj-sc-flow-note")) {
      const note = own(make("p", "pj-sc-flow-note", "Illustrative allocation, not measured throughput"));
      flow.after(note);
    }

    // The eligible cells in the cohort-row grammar: the name, a bar on the
    // head's scale (a dot on a range scale, nothing without one) and the
    // value, verbatim, on the open edge.
    const list = $(":scope > .scenario-candidates", output);
    if (list) {
      list.dataset.pjKind = scale.kind;
      const zero = scale.kind === "signed" ? C.positionOn(scale, 0) : 0;
      for (const button of $$(":scope > button[data-lab-inspect]", list)) {
        button.dataset.pjRow = "";
        const o = observation(button.dataset.labInspect);
        const value = $(":scope > b", button);
        if (!o || !value || scale.kind === "none" || !numeric(o)) continue;
        const track = own(make("span", "pj-sc-track ev-track ev-ink"));
        track.setAttribute("aria-hidden", "true");
        track.dataset.kind = scale.kind;
        track.style.setProperty("--ev-ink", kit.providerColor?.(model(o.modelId)?.provider || "") || "var(--text-strong)");
        const spine = make("span", "ev-spine");
        for (const t of scale.ticks) {
          const line = make("i");
          line.style.setProperty("--at", `${(C.positionOn(scale, t) * 100).toFixed(3)}%`);
          spine.append(line);
        }
        track.append(spine);
        const at = C.positionOn(scale, o.value);
        if (scale.kind === "range") {
          const dot = make("i", "ev-dot");
          dot.style.setProperty("--at", `${(at * 100).toFixed(3)}%`);
          track.append(dot);
        } else {
          if (scale.kind === "signed") {
            const line = make("i", "ev-zero-line");
            line.style.setProperty("--at", `${(zero * 100).toFixed(3)}%`);
            track.append(line);
          }
          const bar = make("i", "ev-bar");
          const from = Math.min(zero, at), to = Math.max(zero, at);
          bar.style.left = `${(from * 100).toFixed(3)}%`;
          bar.style.width = `${((to - from) * 100).toFixed(3)}%`;
          if (at < zero) bar.dataset.sign = "negative";
          track.append(bar);
        }
        value.before(track);
      }
    }
    fillRanges();
  }
  watch("#scenario-studio [data-scenario-output]", decorate);

  /* ---- The horizon: the gate's scale while it is in view (T16) ------------ */
  const masthead = $(".masthead"), transport = $(".transport");
  kit.anchor(ACT, () => {
    // A cohort without a scale (kind none) has no rule to anchor to.
    if (!head.isConnected || head.dataset.kind === "none") return null;
    const box = scaleEl.getBoundingClientRect();
    if (!box.width) return null;
    const y = box.bottom - 0.5;
    const top = masthead?.getBoundingClientRect().bottom ?? 0;
    const bottom = transport?.getBoundingClientRect().top ?? innerHeight;
    return y >= top && y <= bottom ? y : null;
  });

  /* ---- The scroll region clears the transport ------------------------------ */
  // The chapter scrolls inside itself; its end stops the transport's height
  // plus 16 px above the bottom, so the last control is never under it. What
  // focus brings into view lands between the masthead (with the phone's
  // chapter strip under it) and the transport, never under either.
  const strip = $(".side-index");
  function clearTransport() {
    const top = transport?.getBoundingClientRect().top;
    const clear = transport && top > 0 && top < innerHeight ? Math.ceil(innerHeight - top) : 0;
    setVar(panel, "--pj-sc-clear", `${clear}px`);
    let ceiling = masthead?.getBoundingClientRect().bottom ?? 0;
    const band = strip?.getBoundingClientRect();
    // The strip is a band across the top only on phones; on wider screens
    // it is the rail at the side, which covers nothing in the column.
    if (band && band.width > innerWidth / 2 && band.top < innerHeight / 2) ceiling = Math.max(ceiling, band.bottom);
    setVar(panel, "--pj-sc-ceil", `${Math.max(0, Math.ceil(ceiling))}px`);
  }
  clearTransport();
  addEventListener("resize", () => requestAnimationFrame(clearTransport), { passive: true });

  /* ---- The close ------------------------------------------------------------ */
  const sources = index.data.sources;
  const order = (id) => index.sourceOrder?.get(id) ?? sources.findIndex((s) => s.id === id);
  const bySlot = [...sources].sort((a, b) => order(a.id) - order(b.id));
  const SLOTS = bySlot.length;
  const route = (view, values) => kit.route?.(view, values) || `/dashboard?${new URLSearchParams({ view, ...values })}`;
  const arrow = () => {
    const holder = make("span", "pj-close-go");
    holder.setAttribute("aria-hidden", "true");
    holder.innerHTML = kit.icon && kit.ICON ? kit.icon(kit.ICON.arrowUpRight, 15) : "↗";
    return holder;
  };

  // 1. Where every number comes from: eighteen report rows. Each row's tick
  // hangs from its top rule at the report's slot on the Origins dateline
  // (capture order, the undated run under its "≈"), so reading down the
  // list the ticks step right: the horizon returns as a staircase.
  function buildSources() {
    const section = own(surface(make("section", "pj-sources")));
    section.setAttribute("aria-labelledby", "pj-sources-title");
    section.dataset.pjQuiet = "";
    const headEl = make("div", "pj-dock-head pj-close-head");
    const title = make("h3", "", "Where every number comes from");
    title.id = "pj-sources-title";
    const undated = bySlot.filter((s) => !parts(s.publishedAt)).length;
    const deck = make("p", "",
      `${inWords(SLOTS)} reports, numbered in the story’s capture order: the same [n] as everywhere in Pulse. ` +
      `${inWords(undated)} ${undated === 1 ? "is" : "are"} undated, and none is given a date it did not print. Each row opens its ledger in Model scores.`);
    headEl.append(title, deck);
    const dateline = make("div", "pj-src-dateline");
    dateline.setAttribute("aria-hidden", "true");
    const list = make("ol", "pj-src-list");
    list.style.setProperty("--pj-slots", String(SLOTS));
    bySlot.forEach((src, slot) => {
      const cells = index.bySource.get(src.id) || [];
      const counts = kindCounts(cells);
      const dated = Boolean(parts(src.publishedAt));
      const n = kit.ordinal(src.id);
      const item = make("li");
      const row = make("a", "pj-src-row");
      row.href = route("models", { scoreSource: src.id, scoreTab: "ledger" });
      row.target = "_top";
      row.dataset.pjRow = "";
      row.dataset.pjSource = src.id;
      row.toggleAttribute("data-dated", dated);
      row.style.setProperty("--pj-slot", String(slot));
      const cellParts = cells.length
        ? [plural(cells.length, "cell"), `${counts.numeric.toLocaleString("en")} numeric`,
          ...MISSING.filter((k) => counts[k]).map((k) => `${counts[k].toLocaleString("en")} ${KIND_WORDS[k]}`)]
        : ["No cells imported"];
      const cellWords = cellParts.join(" · ");
      const tag = make("span", "pj-src-n", `[${n}]`);
      tag.setAttribute("aria-hidden", "true");
      tag.dataset.pjMeta = "";
      const name = make("span", "pj-src-name", src.name);
      const when = make("time", "pj-src-date", fullDate(src.publishedAt));
      if (dated) when.dateTime = String(src.publishedAt).slice(0, 10);
      // Each count keeps its words together: a narrow row breaks between
      // counts, never inside "1 not reported".
      const count = make("span", "pj-src-cells");
      cellParts.forEach((part, i) => {
        if (i) count.append(" · ");
        count.append(make("span", "pj-src-count", part));
      });
      count.dataset.pjMeta = "";
      // On a phone the arrow alone says where the row goes; the words stay
      // in the row's accessible name.
      const go = make("span", "pj-src-go");
      go.append(make("span", "pj-src-go-words", "Model scores"), arrow());
      const stair = make("i", "pj-src-tick");
      stair.setAttribute("aria-hidden", "true");
      row.setAttribute("aria-label", `Report ${n}: ${src.name}, ${fullDate(src.publishedAt)}, ${cellWords.replaceAll(" · ", ", ")}. Open its ledger in Model scores`);
      row.append(stair, tag, name, when, count, go);
      item.append(row);
      list.append(item);
    });
    section.append(headEl, dateline, list);
    return { section, dateline, list };
  }

  // The dateline over the rows: one rule per dated run, "≈" over the
  // undated run with its count, months where they begin. Labels that would
  // touch are left out (the rows print every date); the undated bin's
  // label always stays.
  function drawDateline(dateline) {
    const width = dateline.clientWidth;
    if (!width || dateline.dataset.pjWidth === String(width)) return;
    dateline.dataset.pjWidth = String(width);
    dateline.replaceChildren();
    const pitch = width / SLOTS;
    const runs = [];
    bySlot.forEach((src, slot) => {
      const date = parts(src.publishedAt);
      const last = runs[runs.length - 1];
      if (last && last.dated === Boolean(date)) last.slots.push({ slot, date });
      else runs.push({ dated: Boolean(date), slots: [{ slot, date }] });
    });
    const labels = [];
    let lastYear = null;
    for (const run of runs) {
      const from = run.slots[0].slot * pitch, to = (run.slots[run.slots.length - 1].slot + 1) * pitch;
      if (!run.dated) {
        const brk = make("span", "pj-src-dl-break");
        brk.style.left = `${from}px`;
        brk.style.width = `${to - from}px`;
        brk.append(make("i", "pj-src-dl-mark", "≈"));
        dateline.append(brk);
        labels.push({ text: `Undated · ${run.slots.length}`, cx: (from + to) / 2, keep: true });
        lastYear = null;
        continue;
      }
      const line = make("i", "pj-src-dl-rule");
      line.style.left = `${from}px`;
      line.style.width = `${to - from}px`;
      dateline.append(line);
      let month = null;
      for (const { slot, date } of run.slots) {
        const t = make("i", "pj-src-dl-tick");
        t.style.left = `${(slot + 0.5) * pitch}px`;
        dateline.append(t);
        const key = `${date.y}-${date.m}`;
        if (key === month) continue;
        month = key;
        const text = lastYear === date.y ? MON[date.m - 1] : `${MON[date.m - 1]} ${date.y}`;
        lastYear = date.y;
        labels.push({ text, cx: (slot + 0.5) * pitch, keep: labels.length === 0 });
      }
    }
    // The code face is monospaced: 0.6 em a character at 12 px.
    const CHAR = 7.2, CLEAR = 10;
    const placed = [];
    const box = (l) => {
      const w = l.text.length * CHAR;
      const left = Math.min(Math.max(0, l.cx - w / 2), width - w);
      return { left, right: left + w };
    };
    for (const l of [...labels.filter((l) => l.keep), ...labels.filter((l) => !l.keep)]) {
      const b = box(l);
      if (placed.some((p) => b.left < p.right + CLEAR && b.right > p.left - CLEAR)) continue;
      placed.push(b);
      const el = make("span", "pj-src-dl-label", l.text);
      el.style.left = `${b.left}px`;
      dateline.append(el);
    }
  }

  // 4. The pager (PA6): the story continues in the dashboard's Overview.
  function buildPager() {
    const nav = own(surface(make("nav", "pj-pager")));
    nav.setAttribute("aria-label", "Where the story continues");
    nav.dataset.pjQuiet = "";
    const link = make("a", "pj-pager-link");
    link.href = route("dashboard");
    link.target = "_top";
    link.setAttribute("aria-label", "Next: Overview, the newest results");
    const dir = make("span", "pj-pager-dir", "Next →");
    dir.dataset.pjMeta = "";
    const name = make("span", "pj-pager-name", "Overview · the newest results");
    const rulePart = make("i", "pj-pager-rule");
    rulePart.setAttribute("aria-hidden", "true");
    link.append(dir, name, rulePart);
    nav.append(link);
    return nav;
  }

  const dock = $(":scope > .pj-dock", panel);
  const series = $(":scope > .pj-series", panel);
  const built = buildSources();
  const pager = buildPager();
  // In this order after the studio: sources, the dock, the series, the pager.
  const firstClosing = dock || series;
  if (firstClosing) firstClosing.before(built.section);
  else panel.append(built.section);
  if (series) series.after(pager);
  else panel.append(pager);
  for (const section of [dock, series]) {
    if (!section) continue;
    surface(section);
    section.dataset.pjQuiet = "";
  }
  for (const card of $$(".pj-dock-card, .pj-series-card", panel)) card.dataset.pjRow = "";
  // The dock's glyphs are the workspace's mark, not a control: hidden from
  // assistive technology, which reads the row's name.
  for (const glyph of $$(".pj-dock-icon, .pj-dock-go", panel)) glyph.setAttribute("aria-hidden", "true");

  // The Journal part for the chapter just read carries the current-place
  // rule. It is the place only while the series is being read, so the rule
  // shows while the series is in view.
  const seriesCards = $$(".pj-series-card", panel);
  // "Part 1 of 9" is set on two lines in the lane ("Part 1" over "of 9");
  // its text is unchanged.
  for (const part of $$(".pj-series-part", panel)) {
    part.dataset.pjMeta = "";
    const match = /^(Part \d+) (of \d+)$/.exec(part.textContent.trim());
    if (!match || part.children.length) continue;
    part.replaceChildren(make("span", "", match[1]), document.createTextNode(" "), make("span", "", match[2]));
  }
  let markedPart = -1;
  function markPart() {
    const part = Math.min(seriesCards.length - 1, (Number(kit.current().act) || 0) + 1);
    if (part === markedPart) return;
    markedPart = part;
    seriesCards.forEach((card, i) => {
      card.toggleAttribute("data-pj-current", i === part);
      if (i === part) card.setAttribute("aria-current", "true");
      else card.removeAttribute("aria-current");
    });
  }
  markPart();

  /* ---- Rows reveal once per group ------------------------------------------ */
  // Each group (sources, dock, series, pager) arrives together the first
  // time it scrolls into view, with the disclose token. Under motion off
  // everything is simply there (CSS), and nothing is ever held for it.
  const groups = [
    [built.list, $$(".pj-src-row", built.list)],
    [dock && $(".pj-dock-grid", dock), $$(".pj-dock-card", panel)],
    [series && $(".pj-series-list", series), seriesCards],
    [pager, $$(".pj-pager-link", pager)],
  ].filter(([group, rows]) => group && rows.length);
  for (const [, rows] of groups) for (const row of rows) row.classList.add("pj-await");
  const revealed = new WeakSet();
  const reveal = (group, rows) => {
    if (revealed.has(group)) return;
    revealed.add(group);
    for (const row of rows) row.classList.add("is-in");
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const clip = body.classList.contains("read-mode") ? { top: 0, bottom: innerHeight } : panel.getBoundingClientRect();
    return r.height > 0 && r.bottom > Math.max(0, clip.top) && r.top < Math.min(innerHeight, clip.bottom);
  };
  let io = null;
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === series) {
          series.toggleAttribute("data-pj-here", entry.isIntersecting);
          continue;
        }
        if (!entry.isIntersecting) continue;
        // A group in an inactive chapter is not being read yet.
        if (!isActive() && !body.classList.contains("read-mode")) continue;
        const found = groups.find(([group]) => group === entry.target);
        if (!found) continue;
        reveal(...found);
        io.unobserve(entry.target);
      }
    }, { threshold: 0 });
    for (const [group] of groups) io.observe(group);
    if (series) io.observe(series);
  } else {
    for (const found of groups) reveal(...found);
    series?.setAttribute("data-pj-here", "");
  }
  // On arrival, a group already in view (the chapter was scrolled while it
  // was away) is revealed at once.
  const revealInView = () => {
    for (const found of groups) if (!revealed.has(found[0]) && visible(found[0])) reveal(...found);
  };

  /* ---- Keeping step with the story ----------------------------------------- */
  const measure = () => {
    placeLane();
    drawDateline(built.dateline);
    clearTransport();
  };
  // The chapter's own arrival plays once per arrival (data-pj-sc-arrive):
  // the story redraws the outputs on every input, and those redraws must
  // never replay it. It ends at the designed end, or as soon as the reader
  // reaches for a control.
  let arriveTimer = 0;
  const settle = () => {
    clearTimeout(arriveTimer);
    delete panel.dataset.pjScArrive;
  };
  for (const type of ["pointerdown", "keydown", "input"]) studio.addEventListener(type, settle, true);
  on("arrive", ({ panel: arrived, pace }) => {
    settle();
    if (arrived !== panel) return;
    if (pace !== "quick" && !motionOff()) {
      panel.dataset.pjScArrive = "";
      arriveTimer = setTimeout(settle, 800);
    }
    requestAnimationFrame(() => {
      measure();
      revealInView();
    });
  }, { replay: true });
  if ("ResizeObserver" in window) new ResizeObserver(() => drawDateline(built.dateline)).observe(built.dateline);
  document.fonts?.ready.then(() => {
    laneDirty = true;
    if (isActive()) placeLane();
  });
  let lastRead = null;
  on("sync", ({ act }) => {
    markPart();
    const read = body.classList.contains("read-mode");
    if (read !== lastRead) {
      lastRead = read;
      if (read) requestAnimationFrame(() => { measure(); revealInView(); });
    }
    // The lane and the dateline are measured while their chapter is
    // visible (an inactive chapter is not laid out), each only while it
    // still needs it, so the story's scroll frames never pay for a read.
    if (act !== ACT) return;
    if (laneDirty && head.isConnected) placeLane();
    if (!built.dateline.dataset.pjWidth) drawDateline(built.dateline);
  });
  on("motion", ({ off }) => {
    if (off) for (const found of groups) reveal(...found);
  });
  if (motionOff()) for (const found of groups) reveal(...found);
})();
