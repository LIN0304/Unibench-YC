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
  // its cells reports ("0.1238 ± 0.0086" is four). It is rounded to the
  // nearest step when that printed threshold still admits exactly the cells
  // the story admits (the Journal's worked example reads its cutoff the same
  // way: 72.005 is "about 72.0"), and otherwise toward the side that passes
  // (up when higher is better, down when lower is), which always does,
  // since every cell is a multiple of that step. A cell that carries more
  // digits than it prints adds decimals until the words and the ghosts
  // agree. The story's own two decimals said "≤ 0.12" for a Brier cohort
  // whose cells differ in the third, where 0.1238 passed and 0.1252 did not.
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
      const nearest = Math.round(r.cutoff * f) / f;
      const toward = lower ? Math.floor((r.cutoff + 1e-10) * f + 1e-9) / f : Math.ceil((r.cutoff - 1e-10) * f - 1e-9) / f;
      for (const at of [nearest, toward]) {
        const text = (Object.is(at, -0) ? 0 : at).toFixed(p);
        const printed = Number(text);
        if (cells.every((o) => admits(o) === (lower ? o.value <= printed + 1e-12 : o.value >= printed - 1e-12))) return text;
      }
    }
    return String(r.cutoff);
  }
  // Each slider step prints the gate up to three times (the story's two
  // printings and the head), so the last print is kept for its cutoff.
  let gateMemo = { key: "", text: null };
  const gateText = (r) => {
    if (r.cutoff === null) return null;
    const key = `${r.report}|${r.metric}|${r.cohort.length}|${r.evaluation?.direction}|${r.cutoff}`;
    if (gateMemo.key !== key) gateMemo = { key, text: `${r.evaluation?.direction === "lower" ? "≤" : "≥"} ${gateNumber(r)}` };
    return gateMemo.text;
  };
  // Dates print as everywhere in Pulse ("1 Jun 2026", the kit's fmtDate); a
  // report without a date reads "Undated". The dateline's month labels use
  // the same short months.
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const parts = (iso) => {
    const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number);
    return y && m && d ? { y, m, d } : null;
  };
  const fullDate = (iso) => {
    const p = parts(iso);
    if (!p) return "Undated";
    return kit.fmtDate ? kit.fmtDate(iso) : `${p.d} ${MON[p.m - 1]} ${p.y}`;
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
  const deck = $(".lab-title > p", studio);
  if (deck) setText(deck, "Set a score cutoff and see which published results pass. Then size the job: calls, time and cost, from numbers you enter.");
  // Each control says what it sets; the visible words lead its accessible
  // name.
  for (const [key, text, name = text] of [
    ["gate", "Score cutoff"],
    ["items", "Work items"],
    ["fanout", "Models per item"],
    ["checks", "Checks per item"],
    ["retries", "Retries per item"],
    ["seconds", "Time per call", "Time per call, in seconds, your estimate"],
    ["usd", "Cost per call", "Cost per call, in US dollars, your estimate"],
    ["conditions", " Only results with recorded conditions"],
  ]) {
    const control = $(`.policy-panel input[data-policy="${key}"]`, studio);
    const holder = control?.closest("label");
    const words = [...((holder && $(":scope > span", holder)) || holder)?.childNodes || []].find((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());
    if (words) words.data = text;
    if (control?.hasAttribute("aria-label")) control.setAttribute("aria-label", name);
  }
  const unitNote = $(".policy-panel > .lab-note", studio);
  if (unitNote) setText(unitNote, "The time and cost are yours to set. They are not measured speeds or provider prices.");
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
  for (const [key, unit] of [["seconds", "sec"], ["usd", "USD"]]) {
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
  // Letting go of the gate settles its lane (arrange, below).
  const letGo = () => {
    const held = studio.dataset.pjHand;
    delete studio.dataset.pjHand;
    if (held === "gate") arrange(true);
  };
  const release = () => {
    pointerHeld = false;
    letGo();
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
    if (!pointerHeld && studio.dataset.pjHand && rangeOf(event)) letGo();
  });
  studio.addEventListener("focusout", (event) => {
    if (!pointerHeld && studio.dataset.pjHand && rangeOf(event)) letGo();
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
  const gateWord = make("span", "pj-sc-gate-word", "Cutoff");
  const gateValue = make("span", "pj-sc-gate-value");
  const pass = make("span", "pj-sc-pass");
  const missingNote = make("span", "pj-sc-missing");
  // Cells past the gate that "Only results with recorded conditions" leaves out: they
  // stay ghosts although the rule is behind them, so the head says why.
  const conditionsNote = make("span", "pj-sc-conditions");
  // The "·" after the gate is drawn by CSS at the end of the gate's value,
  // so a wrapped head never starts a line with it.
  state.append(gateWord, gateValue, pass, conditionsNote, missingNote);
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
  // The cohort's scale, its zero line (signed scales) and the lane's form
  // for the current width (plan, below).
  let laneScale = null, laneZero = null, lanePlan = null;
  // The head is a drawing, hidden from assistive technology; its words
  // (unit and direction, the gate, how many cells pass, the missing kinds,
  // or the kind-none words with the one cell and its value) describe the
  // gate slider, the control that moves it (spec §1.7, Glyphs).
  const gateInput = $('.policy-panel input[type="range"][data-policy="gate"]', studio);
  // Hidden outright, not merely visually: a description referenced by
  // aria-describedby is still read as the slider's description, but is not
  // read a second time as page text in a screen reader's browse mode.
  const described = own(make("span", "pj-sc-sr"));
  described.id = "pj-sc-gate-words";
  described.hidden = true;
  if (gateInput) {
    (gateInput.closest("label") || gateInput).after(described);
    const ids = (gateInput.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    if (!ids.includes(described.id)) gateInput.setAttribute("aria-describedby", [...ids, described.id].join(" "));
  }
  // On a phone the outputs come first and the controls below them, so the
  // figures are out of view while a slider is in hand: the sheet carries
  // them in a strip that stays under the chrome (CSS shows it only there).
  // It has room for three, so it shows the most a plan can take, in full, at
  // any amount: a number is never cut short.
  const live = own(make("p", "pj-sc-live"));
  live.setAttribute("aria-hidden", "true");
  const liveValues = ["Passing", "Max calls", "Max cost"].map((text) => {
    const item = make("span", "", text), value = make("b");
    item.append(value);
    live.append(item);
    return value;
  });
  // The presets differ in how careful the plan is. The one that matches is
  // marked, and the line under them says the mix, whichever way it was set.
  const presets = $(".policy-presets", studio);
  const mix = own(make("p", "pj-sc-mix"));
  // The story opens on one of them; it wears the lock's cream only once the
  // reader has picked (docs/COSMIC.md: cream is the reader's own).
  studio.addEventListener("click", (e) => {
    if (e.target.closest?.("[data-policy-preset]")) studio.dataset.pjPicked = "";
  });
  presets?.before(live);
  presets?.after(mix);
  // Models, checks and retries per item in the story's presets.
  const PRESET_MIX = { lean: "1/0/0", verified: "2/1/1", redundant: "3/2/2" };
  function updateSheet(r, output) {
    const p = r.policy, now = `${p.fanout}/${p.checks}/${p.retries}`;
    for (const button of $$("[data-policy-preset]", studio))
      button.setAttribute("aria-pressed", String(PRESET_MIX[button.dataset.policyPreset] === now));
    setText(mix, `${plural(p.fanout, "model")} per item, ${p.checks ? plural(p.checks, "check") : "no checks"}, ${p.retries ? retriesText(p.retries) : "no retries"}.`);
    [`${r.eligible.length} / ${r.cohort.length}`, count(r.maxCalls), money(r.maxUSD)].forEach((text, i) => setText(liveValues[i], text));
  }
  function describe(r, scale) {
    const sentence = (text) => (text ? `${text.trim().replace(/[.:]$/, "")}.` : "");
    const listed = [...single.children].map((row) => [...row.children].map((part) => part.textContent.trim()).join(" ")).join("; ");
    const missing = [...missingNote.children].map((item) => item.textContent.trim()).join(", ");
    const text = [
      ...(scale.kind === "none"
        ? [sentence(`${scale.caption}${listed ? `: ${listed}` : ""}`), sentence([scale.unit, better(scale.direction)].filter(Boolean).join(", "))]
        : [sentence(`Drawn on ${r.evaluation?.name || "its evaluation"}: ${words.textContent}`)]),
      sentence(r.cutoff === null ? gateValue.textContent : `Cutoff ${gateValue.textContent}`),
      sentence(pass.textContent),
      sentence(conditionsNote.textContent),
      sentence(missing),
    ].filter(Boolean).join(" ");
    setText(described, text.replace(/[ \u00a0]· /g, ", "));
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
    laneScale = scale;
    laneZero = null;
    lanePlan = null;
    delete head.dataset.pjForm;
    delete head.dataset.pjPlaced;
    for (const { run } of settling.values()) run.cancel();
    settling.clear();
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
      // Each "·" is bound to the word before it (a no-break space), so a
      // wrapped line never starts with one.
      setText(words, scale.caption);
      words.append(make("span", "pj-sc-words-unit", `\u00a0· ${[scale.unit, better(scale.direction)].filter(Boolean).join("\u00a0· ")}`));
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
    setText(words, [scale.unit, better(scale.direction), qualifier].filter(Boolean).join("\u00a0· "));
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
      laneZero = zero;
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
      // The row's guide in the list form (ground: under the rule, the dot
      // and the name; CSS shows it only there).
      const guide = make("i", "pj-sc-guide");
      lane.append(guide, dot, name);
      laneCells.push({ ...cell, dot, label: name, guide });
    }
  }

  // The lane takes one of two forms, chosen once per cohort and width, never
  // by where the gate is, so moving the gate never changes the lane's form:
  //
  // packed: each name beside its dot or in the row right under it, never
  //   over any dot, and on its dot's side of the gate's rule (a passing name
  //   never reads among the ghosts, nor a ghost among the passing), set on
  //   two or three lines, broken at its spaces, if that is what it takes. It
  //   is used only where that holds at every one of the gate slider's 101
  //   positions, in no more rows than the list takes and with its height
  //   changing by one row at most.
  // list: a ranked dot plot, best first. The names stand in a column of
  //   their own, right-aligned against the scale, which starts after them;
  //   each dot sits on its name's row, with a guide across the scale. No
  //   name ever meets the rule, and the lane never re-lays: only the ghosts
  //   change as the gate moves. Lanes narrower than 440 px (phones, the
  //   two-column studio up to 1000 px) and dense cohorts take it.
  //
  // placeLane measures (the lane's width, each name's widths, once per
  // cohort and width) and plans; arrange places, without reading the layout.
  function measureNames() {
    // Every run of whole words each name could set as one line, measured
    // in one layout pass, in the passing weight and in the ghost's lighter
    // one. A line's width includes the name's knock-out padding.
    const box = make("span", "pj-sc-measure");
    const runs = laneCells.map((cell) => {
      const words = cell.name.split(/\s+/).filter(Boolean);
      const spans = [false, true].map((ghost) => words.map((_, i) => words.map((__, j) => {
        if (j < i) return null;
        const span = make("span", "pj-sc-name", words.slice(i, j + 1).join(" "));
        if (ghost) span.dataset.pjGhost = "";
        box.append(span);
        return span;
      })));
      return { cell, words, spans };
    });
    lane.append(box);
    for (const { cell, words, spans } of runs) {
      const n = words.length;
      const [pass, ghost] = spans.map((grid) => grid.map((row) => row.map((span) => (span ? span.getBoundingClientRect().width : 0))));
      // Every shape keeps the width it needs in either weight, so a cell
      // whose weight flips as the gate passes it never needs another line
      // or more room: the plan holds whichever side of the gate it is on.
      const W = (i, j) => Math.max(pass[i][j - 1], ghost[i][j - 1]); // words i .. j-1
      let two = Infinity, three = Infinity;
      for (let a = 1; a < n; a++) {
        two = Math.min(two, Math.max(W(0, a), W(a, n)));
        for (let b = a + 1; b < n; b++) three = Math.min(three, Math.max(W(0, a), W(a, b), W(b, n)));
      }
      // One line; then the narrowest break into two lines, and into three,
      // each only when it is clearly narrower. One pixel of slack: the
      // browser breaks the name greedily at this width, which never takes
      // more lines than the break measured here.
      cell.forms = [{ lines: 1, w: W(0, n) }];
      // Its one line in each weight, passing and ghost (see arrange).
      cell.oneLine = [pass[0][n - 1], ghost[0][n - 1]];
      if (two < W(0, n) - 4) cell.forms.push({ lines: 2, w: Math.ceil(two) + 1 });
      if (three < Math.min(two, W(0, n)) - 4) cell.forms.push({ lines: 3, w: Math.ceil(three) + 1 });
    }
    box.remove();
  }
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
    measureNames();
    lanePlan = plan(width);
    if (head.dataset.pjForm !== lanePlan.form) head.dataset.pjForm = lanePlan.form;
    // A packed lane holds still while the gate is in hand; letting go
    // settles it. A list never re-lays.
    if (lanePlan.form === "list" || studio.dataset.pjHand !== "gate") arrange();
    thinTicks();
    kit.emit("anchors", { act: ACT });
  }
  // GAP: a name to its dot. CLEAR: between neighbours in a row. APART:
  // around a name away from its dot (its second line, or a name under its
  // dot), so it is never read as the name of the next dot along. PAD: the
  // name's knock-out padding, kept off the rule. R: the dot's radius.
  const GAP = 6, CLEAR = 10, APART = 16, R = 5, PAD = 3;
  // One packed layout of the lane for a rule at x = g. "own": every name on
  // its dot's side of the rule, set on two or three lines if that is what
  // it takes. Otherwise the compact layout: names on one line, beside their
  // dots, where only a name with no room on its own side crosses the rule,
  // as little as it can. Either way no name is ever drawn over a dot. The
  // compact layout is only a fallback for a gate the slider cannot set (a
  // restored session's fractional gate) in a lane planned as packed.
  function layout(width, g, passRight, own) {
    const rows = [];
    const free = (i, left, bare) => i >= rows.length || left >= rows[i].right + (bare || rows[i].bare ? APART : CLEAR);
    const take = (i, right, bare) => {
      while (rows.length <= i) rows.push({ right: -Infinity, bare: false });
      rows[i] = { right, bare };
    };
    const geometry = laneCells.map((cell) => {
      const x = cell.at * width;
      // The dot as drawn (CSS keeps it inside the lane at either end).
      const dl = Math.min(Math.max(0, x - R), width - 2 * R), dr = dl + 2 * R;
      // The dot's own side of the rule (a dot on the rule passes), as the
      // span its name may use. A name's text stays inside the lane; only its
      // knock-out padding (ground) may reach past either end.
      let lo = -PAD, hi = width + PAD, right = true;
      if (g !== null) {
        right = Math.abs(x - g) < 0.5 ? passRight : x > g;
        if (right) lo = g + 1 + PAD;
        else hi = g - 1 - PAD;
      }
      const across = (start, w) => Math.max(0, right ? lo - start : start + w - hi);
      // The places, in order: beside the dot (the open end first), then in
      // the row under it, starting at its left edge and shifted back only as
      // far as its side needs (against the lane's end on that side when the
      // side is narrower than the name); each in every shape allowed.
      const first = -PAD, last = width + PAD;
      const options = [];
      for (const { lines, w } of own ? cell.forms : cell.forms.slice(0, 1)) {
        for (const side of ["end", "start"]) {
          const start = side === "end" ? dr + GAP : dl - GAP - w;
          if (start >= first && start + w <= last) options.push({ side, lines, w, start, cross: across(start, w) });
        }
        const start = Math.max(first, Math.min(last - w, Math.min(Math.max(dl, lo), hi - w)));
        options.push({ side: "under", lines, w, start, cross: across(start, w) });
      }
      return { cell, dl, dr, options };
    });
    // In the compact layout a name with no room beside its dot on its own
    // side drops to the row under the dot only while few do: a column of
    // dropped names would lose which dot each belongs to. A name with no
    // room beside its dot at all always drops, so it never covers one.
    const drops = own || geometry.filter(({ options }) => !options.some((o) => o.side !== "under" && o.cross <= 0.5)).length <= 2;
    const picks = [];
    let crossed = 0;
    for (const { cell, dl, options } of geometry) {
      const beside = options.filter((o) => o.side !== "under");
      const pool = drops || !beside.length ? options : beside;
      // The first row where a place clears everything already there. A
      // name under its dot holds the dot's row and the rows right below.
      const fits = (o, row) => {
        const under = o.side === "under";
        if (!free(row, under ? dl : Math.min(o.start, dl), false)) return false;
        for (let k = 0, more = under ? o.lines : o.lines - 1; k < more; k++) if (!free(row + 1 + k, o.start, true)) return false;
        return true;
      };
      pool.forEach((o, order) => {
        o.row = 0;
        while (!fits(o, o.row)) o.row++;
        o.bottom = o.row + (o.side === "under" ? o.lines : o.lines - 1);
        // own: on its side, in as few lines as it can, then the place that
        // grows the lane least, beside before under, the higher row.
        // compact: on its side in the order above, else crossing least.
        const crossing = o.cross > 0.5 ? 1 : 0;
        o.rank = own
          ? [crossing, crossing && o.cross, o.lines, Math.max(rows.length, o.bottom + 1), o.side === "under" ? 1 : 0, o.row]
          : [crossing, crossing && o.cross, order];
      });
      const before = (a, b) => {
        for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] < b.rank[i];
        return false;
      };
      const pick = pool.reduce((best, o) => (!best || before(o, best) ? o : best), null);
      const under = pick.side === "under";
      const labelRow = under ? pick.row + 1 : pick.row;
      take(pick.row, under ? dl + 2 * R : Math.max(pick.start + pick.w, dl + 2 * R), false);
      for (let k = under ? 0 : 1; k < pick.lines; k++) take(labelRow + k, pick.start + pick.w, true);
      if (pick.cross > 0.5) crossed++;
      picks.push({ cell, pick, labelRow });
    }
    return { picks, rows: Math.max(1, rows.length), crossed };
  }
  // Where the gate's rule can stand: the 101 positions of the slider, which
  // the story turns into a cutoff between the cohort's lowest and highest
  // value (from the better end), placed on the cohort's scale.
  function gatePositions() {
    const values = laneCells.map((cell) => cell.o.value);
    const lo = Math.min(...values), hi = Math.max(...values);
    const lower = head.dataset.direction === "lower";
    const seen = new Set(), at = [];
    // From both ends inward: a packed lane fails, if it does, where one
    // side of the rule is narrowest, so the plan learns it first.
    for (let k = 0; k <= 100; k++) {
      const g = k % 2 ? 100 - (k >> 1) : k >> 1;
      const p = C.positionOn(laneScale, lower ? hi - ((hi - lo) * g) / 100 : lo + ((hi - lo) * g) / 100);
      const key = p.toFixed(5);
      if (!seen.has(key)) {
        seen.add(key);
        at.push(p);
      }
    }
    return at;
  }
  // Lanes narrower than this are always lists: beside a dot on a phone
  // there is no room for a name on a narrow side of the rule.
  const LIST_BELOW = 440;
  // The list's name column: up to 42% of the lane, more only when a name
  // cannot be set in three lines within it (up to 55%), and 12 px clear
  // of the scale.
  const LIST_SHARE = 0.42, LIST_MOST = 0.55, LIST_GAP = 12;
  // A packed lane may grow or shrink by one row as the gate moves (it
  // glides); one that would swing further is a list, which never does.
  const PACKED_SWING = 1;
  function planList(width) {
    const lower = head.dataset.direction === "lower";
    const order = [...laneCells].sort((a, b) => (lower ? a.at - b.at : b.at - a.at) || a.name.localeCompare(b.name));
    const one = (cell) => cell.forms[0].w;
    const narrowest = (cell) => cell.forms[cell.forms.length - 1].w;
    let col = Math.min(width * LIST_SHARE, Math.max(...order.map(one)));
    col = Math.ceil(Math.min(width * LIST_MOST, Math.max(col, ...order.map(narrowest))));
    let row = 0;
    const picks = order.map((cell) => {
      const form = cell.forms.find((f) => f.w <= col) || cell.forms[cell.forms.length - 1];
      const pick = { cell, row, lines: form.lines };
      row += form.lines;
      return pick;
    });
    return { form: "list", picks, rows: Math.max(1, row), col, x0: col + LIST_GAP };
  }
  function plan(width) {
    const list = planList(width);
    if (width < LIST_BELOW || laneScale?.kind === "none") return list;
    const passRight = head.dataset.direction !== "lower";
    let fewest = Infinity, most = 0;
    for (const at of gatePositions()) {
      const own = layout(width, at * width, passRight, true);
      fewest = Math.min(fewest, own.rows);
      most = Math.max(most, own.rows);
      if (own.crossed || most > list.rows || most - fewest > PACKED_SWING) return list;
    }
    return { form: "packed" };
  }
  // arrange(true) follows a change of the gate: a packed lane already in
  // place glides to its new layout (settleLane, below). Its first placement
  // and a new width or cohort place it at once.
  function arrange(release = false) {
    const width = laneWidth;
    if (!width || laneDirty || !laneCells.length || !laneCells[0].forms || !lanePlan) return;
    if (lanePlan.form === "list") {
      const { picks, rows, col, x0 } = lanePlan;
      const span = width - x0;
      setVar(head, "--pj-sc-x0", `${x0}px`);
      setVar(head, "--pj-sc-label", `${col}px`);
      for (const { cell, row, lines } of picks) {
        const label = cell.label;
        if (label.dataset.side !== "list") label.dataset.side = "list";
        // The rows hold the name in either weight; it is marked with the
        // lines it takes in its weight now (a ghost's lighter one can fit
        // on one line where the passing weight needs two).
        const set = lines > 1 && cell.oneLine[cell.dot.hasAttribute("data-pj-ghost") ? 1 : 0] > col ? lines : 1;
        if (set > 1) {
          if (label.dataset.lines !== String(set)) label.dataset.lines = String(set);
        } else if (label.hasAttribute("data-lines")) delete label.dataset.lines;
        label.style.removeProperty("--pj-w");
        label.style.removeProperty("--pj-x");
        for (const el of [cell.dot, label, cell.guide]) setVar(el, "--pj-row", String(row));
        setVar(cell.dot, "--pj-dx", `${(x0 + Math.min(Math.max(0, cell.at * span - R), span - 2 * R)).toFixed(1)}px`);
      }
      if (laneZero) setVar(laneZero, "--pj-zx", `${(x0 + C.positionOn(laneScale, 0) * span - 0.5).toFixed(1)}px`);
      setVar(lane, "--pj-rows", String(rows));
      head.dataset.pjPlaced = "list";
      return;
    }
    // The rule's x, when there is one, and which side of it passes.
    const g = rule.hidden || !rule.dataset.pjAt ? null : Number(rule.dataset.pjAt) * width;
    const passRight = head.dataset.direction !== "lower";
    // Planned as packed, the own-side layout holds at every gate the slider
    // can set. A gate it cannot set falls back as before: the own-side
    // layout unless it costs more than two rows over the compact one.
    let chosen = layout(width, g, passRight, true);
    if (chosen.crossed) {
      const compact = layout(width, g, passRight, false);
      if (chosen.rows > compact.rows + 2 || compact.crossed < chosen.crossed) chosen = compact;
    }
    const was = release && head.dataset.pjPlaced === "packed" && !motionOff() ? placed() : null;
    for (const { cell, pick, labelRow } of chosen.picks) {
      const label = cell.label;
      if (label.dataset.side !== pick.side) label.dataset.side = pick.side;
      if (pick.lines > 1) {
        if (label.dataset.lines !== String(pick.lines)) label.dataset.lines = String(pick.lines);
        setVar(label, "--pj-w", `${pick.w}px`);
      } else if (label.hasAttribute("data-lines")) {
        delete label.dataset.lines;
        label.style.removeProperty("--pj-w");
      }
      setVar(cell.dot, "--pj-row", String(pick.row));
      setVar(label, "--pj-row", String(labelRow));
      setVar(label, "--pj-x", `${pick.start.toFixed(1)}px`);
    }
    setVar(lane, "--pj-rows", String(chosen.rows));
    head.dataset.pjPlaced = "packed";
    if (was) settleLane(was);
  }
  // Where the packed lane's names and dots are placed now (their custom
  // properties: no layout is read), and its height in rows.
  const ROW = 20; // --pj-sc-row
  const num = (el, name) => parseFloat(el.style.getPropertyValue(name)) || 0;
  const placed = () => ({
    rows: num(lane, "--pj-rows") || 1,
    cells: laneCells.map((cell) => ({ row: num(cell.dot, "--pj-row"), labelRow: num(cell.label, "--pj-row"), x: num(cell.label, "--pj-x") })),
  });
  // The settle glide (FLIP on the continuity token, as the dashboard's sorts
  // glide): letting go of the gate moves each name and dot from where it was
  // to its new place, and the lane's height with them, so the figures below
  // glide rather than jump. Rows carry nothing, so nothing that moves is a
  // value. A glide that starts while another runs picks up from where the
  // element is, so stepping the gate key by key never jumps. Motion off
  // (from any source): the lane is simply in its new place.
  // Each running glide with where it started: [x, y] for a name or a
  // dot, which end at 0 0; [from, to] heights for the lane.
  const settling = new Map();
  function glideFrom(el, frames, ends) {
    const run = animate(el, frames, {
      duration: parseFloat(kit.token("--motion-continuity")) || 340,
      easing: kit.token("--ease-standard") || "cubic-bezier(0.2, 0, 0, 1)",
    });
    if (!run) return;
    settling.set(el, { run, ends });
    const done = () => {
      if (settling.get(el)?.run === run) settling.delete(el);
    };
    run.finished.then(done, done);
  }
  // Where an element's running glide has it now, from the glide's own
  // eased progress (no style is read); the glide is then let go, for the
  // new one to start from there.
  function letGoOf(el) {
    const held = settling.get(el);
    if (!held) return null;
    const p = held.run.effect?.getComputedTiming().progress ?? 1;
    held.run.cancel();
    settling.delete(el);
    return { p, ends: held.ends };
  }
  function offsetNow(el) {
    const held = letGoOf(el);
    return held ? held.ends.map((v) => v * (1 - held.p)) : [0, 0];
  }
  function settleLane(was) {
    const now = placed();
    now.cells.forEach((cell, i) => {
      const before = was.cells[i], { dot, label } = laneCells[i];
      const [dx0, dy0] = offsetNow(dot);
      const dotY = (before.row - cell.row) * ROW + dy0;
      if (Math.abs(dotY) > 0.5 || Math.abs(dx0) > 0.5) glideFrom(dot, [{ translate: `${dx0}px ${dotY}px` }, { translate: "0px 0px" }], [dx0, dotY]);
      const [lx0, ly0] = offsetNow(label);
      const labelX = before.x - cell.x + lx0, labelY = (before.labelRow - cell.labelRow) * ROW + ly0;
      if (Math.abs(labelX) > 0.5 || Math.abs(labelY) > 0.5) glideFrom(label, [{ translate: `${labelX}px ${labelY}px` }, { translate: "0px 0px" }], [labelX, labelY]);
    });
    let from = was.rows * ROW;
    const held = letGoOf(lane);
    if (held) from = held.ends[0] + (held.ends[1] - held.ends[0]) * held.p;
    const to = now.rows * ROW;
    if (Math.abs(from - to) > 0.5) glideFrom(lane, [{ height: `${from}px` }, { height: `${to}px` }], [from, to]);
  }
  // Tick labels that would touch at this width are thinned (their ticks
  // stay), the way the dashboard's DimensionHead does: the scale's ends and
  // its zero always keep theirs.
  function thinTicks() {
    const ticks = [...scaleEl.children];
    if (!ticks.length) return;
    for (const t of ticks) t.firstElementChild?.removeAttribute("data-thin");
    const boxes = ticks.map((t) => t.firstElementChild?.getBoundingClientRect());
    const fixed = (i) => i === 0 || i === ticks.length - 1 || ticks[i].hasAttribute("data-zero");
    const SPACE = 8;
    let last = null;
    ticks.forEach((t, i) => {
      const b = boxes[i];
      if (!b) return;
      const next = boxes.findIndex((nb, k) => k > i && nb && fixed(k));
      const clash = (last && b.left < last.right + SPACE) || (!fixed(i) && next > i && b.right > boxes[next].left - SPACE);
      if (clash && !fixed(i)) t.firstElementChild.dataset.thin = "";
      else last = b;
    });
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
    const none = unscored(r);
    setText(gateWord, none ? "" : "Cutoff");
    setText(pass, none ? `${plural(of, "result")}, none with a score` : `${n} of ${plural(of, "result")} ${of === 1 ? "passes" : "pass"}`);
    // Nothing to cut off, so nothing to drag.
    if (gateInput && gateInput.disabled !== none) gateInput.disabled = none;
    // The eligible count figure swaps exactly, with a 110 ms underline
    // (spec §6.7); the story draws a new figure on every redraw.
    const figure = $(":scope > .policy-stats > .policy-stat:first-child > b", output);
    if (figure && lastPass !== null && lastPass !== n)
      animate(figure, [{ textDecorationColor: "currentcolor" }, { textDecorationColor: "transparent" }], { duration: 110, easing: "linear" });
    lastPass = n;
    const b = r.evaluation;
    const printed = gateText(r);
    setText(gateValue, printed === null ? "No cutoff" : `${printed} ${b.unit || ""}`.trim());
    setText(gateUnit, printed === null ? "" : b.unit || "");
    // The slider's own value is a position (0-100), not a score: it is
    // announced as the gate it sets, in the cohort's unit.
    if (gateInput && gateInput.getAttribute("aria-valuetext") !== gateValue.textContent)
      gateInput.setAttribute("aria-valuetext", gateValue.textContent);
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
    setText(conditionsNote, unconditioned ? `${unconditioned} past the cutoff without recorded conditions` : "");
    for (const cell of laneCells) {
      const out = !eligible.has(cell.o.id);
      if (cell.dot.hasAttribute("data-pj-ghost") !== out) {
        cell.dot.toggleAttribute("data-pj-ghost", out);
        cell.label.toggleAttribute("data-pj-ghost", out);
        // A result that starts to pass lights in the cursor's cream, once,
        // and settles to its own ink.
        if (!out && isActive())
          animate(cell.dot, [{ background: "var(--lock)", scale: 1.6 }, {}], { id: "pj-sc-light", duration: 200, easing: "steps(3)" });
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
    // A packed lane holds still while the gate is in hand, under the moving
    // rule (the names knock it out), and settles to the new gate when the
    // hand lets go; a gate set any other way (a preset, a restored session)
    // settles at once. Either way it glides there from where it was.
    if (lanePlan?.form === "list" || studio.dataset.pjHand !== "gate") arrange(true);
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
  // The sum behind the figures, in one line.
  const retriesText = (n) => (n === 1 ? "1 retry" : `${n} retries`);
  const timesText = (n) => ["", "once", "twice"][n] || `${n} times`;
  const count = (n) => n.toLocaleString("en");
  const money = (n) => `$${n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // From the plan to its most, or one value where the two are the same.
  const span = (from, to, say) => (say(from) === say(to) ? say(to) : `${say(from)}–${say(to)}`);
  function duration(from, to) {
    const [by, unit, places] = to >= 7200 ? [3600, "h", 1] : to >= 600 ? [60, "min", 1] : [1, "s", 2];
    return `${span(from, to, (n) => (n / by).toLocaleString("en", { maximumFractionDigits: places }))} ${unit}`;
  }
  // A report that prints only words or charts here has nothing to cut off.
  const unscored = (r) => r.cutoff === null;
  function arithmetic(r) {
    if (unscored(r)) return "No scores to plan from, so no calls are planned.";
    if (r.blocked) return "Nothing passes the cutoff, so no calls are planned.";
    const p = r.policy, checks = p.items * p.checks;
    const calls = `${plural(p.items, "item")} × ${plural(r.fanout, "model")}${r.fanout < p.fanout ? ` (only ${r.fanout} ${r.fanout === 1 ? "passes" : "pass"})` : ""}${checks ? ` + ${plural(checks, "check")}` : ""} = ${plural(r.baseCalls, "call")}.`;
    return p.retries ? `${calls} Each item can be retried ${timesText(p.retries)}, so ${count(r.maxCalls)} at most.` : `${calls} No retries.`;
  }
  // The story names its own parts ("base call slots", "fan-out"); a reader
  // needs to know what each number counts. The values are the story's own;
  // only how a long one is written changes ("2,800", "23.3–93.3 h").
  function plainWords(output, r) {
    const label = (selector, text) => {
      const node = [...($(`:scope > ${selector}`, output)?.childNodes || [])].find((child) => child.nodeType === Node.TEXT_NODE);
      if (node && node.data !== text) node.data = text;
    };
    ["Passing", "Planned calls", "Calls at most"].forEach((text, i) => label(`.policy-stats > :nth-child(${i + 1}) > span`, text));
    ["Work items", "Model calls", "Tries each"].forEach((text, i) => label(`.policy-flow > div:nth-of-type(${i + 1}) > span`, text));
    if (r) label(".policy-flow small", `+ ${plural(r.blocked ? 0 : r.policy.items * r.policy.checks, "check")}`);
    label(".scenario-estimates > :first-child", "Time, one call after another");
    label(".scenario-estimates > :last-child", "Cost, at your price per call");
    label(".scenario-candidates > p", "No result passes, so there is no model to list.");
    if (r) label(".scenario-candidates > small", `${r.eligible.length - 8} more in the export.`);
    label(".lab-note", "A plan on paper: no model was called, and nothing here measures reliability. A retry repeats the whole item.");
    if (r) {
      const [time, cost] = $$(":scope > .scenario-estimates > span > b", output);
      if (time) setText(time, duration(r.baseSeconds, r.maxSeconds));
      if (cost) setText(cost, span(r.baseUSD, r.maxUSD, money));
    }
    const delta = $(":scope > .policy-delta > b", output);
    if (delta)
      setText(delta, delta.textContent.replace("base slots", "planned calls").replace("cost cap", "at most").replace("Different evidence cohort; no like-for-like delta.", "Different results, so the two cannot be compared."));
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
    // The cutoff is drawn once, on its scale; the row under the figures keeps
    // what the scale cannot say, or why nothing passes.
    const blocked = !!gate?.classList.contains("blocked");
    const wordless = !!r && unscored(r);
    chip($(":scope > span", gate), wordless ? "No scores" : blocked ? "Nothing passes" : "Cutoff");
    $(":scope > span", gate)?.classList.toggle("sr-only", !blocked);
    $(":scope > strong", gate)?.classList.toggle("sr-only", !blocked || wordless);
    const caveat = $(":scope > small", gate);
    if (caveat)
      setText(caveat, wordless ? "This report prints no scores here, so there is nothing to cut off."
        : blocked ? "No result meets this cutoff." : "A score cutoff, not a chance of success.");
    plainWords(output, r);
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
    const cohortButton = $(':scope > div > button[data-open="lab-cohort"]', context);
    if (cohortButton && r) setText(cohortButton, `${plural(r.cohort.length, "result")} ↗`);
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
    if (flow && !flow.nextElementSibling?.classList.contains("pj-sc-flow-note"))
      flow.after(own(make("p", "pj-sc-flow-note", arithmetic(r))));
    // The same calls, one square each (pulse/chapters.js).
    if (flow) kit.emit("plan", (globalThis.__PULSE_PLAN__ = { r, money, note: flow.nextElementSibling }));
    updateSheet(r, output);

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
  // The transport's top at rest, from layout: in a scroll scene it slides
  // under the edge, and a reading of its painted box caught it on its way.
  const footTop = () => !transport?.offsetHeight ? innerHeight : getComputedStyle(transport).position === "fixed" ? transport.offsetTop : transport.getBoundingClientRect().top;
  kit.anchor(ACT, () => {
    // A cohort without a scale (kind none) has no rule to anchor to.
    if (!head.isConnected || head.dataset.kind === "none") return null;
    const box = scaleEl.getBoundingClientRect();
    if (!box.width) return null;
    const y = box.bottom - 0.5;
    const top = masthead?.getBoundingClientRect().bottom ?? 0;
    const bottom = footTop();
    return y >= top && y <= bottom ? y : null;
  });

  /* ---- The scroll region clears the transport ------------------------------ */
  // The chapter scrolls inside itself; its end stops the transport's height
  // plus 16 px above the bottom, so the last control is never under it. What
  // focus brings into view lands between the masthead (with the phone's
  // chapter strip under it) and the transport, never under either.
  const strip = $(".side-index");
  function clearTransport() {
    const top = footTop();
    const clear = top > 0 && top < innerHeight ? Math.ceil(innerHeight - top) : 0;
    setVar(panel, "--pj-sc-clear", `${clear}px`);
    let ceiling = masthead?.getBoundingClientRect().bottom ?? 0;
    const band = strip?.getBoundingClientRect();
    // The strip is a band across the top only on phones; on wider screens
    // it is the rail at the side, which covers nothing in the column.
    if (band && band.width > innerWidth / 2 && band.top < innerHeight / 2) ceiling = Math.max(ceiling, band.bottom);
    ceiling = Math.max(0, Math.ceil(ceiling));
    setVar(panel, "--pj-sc-ceil", `${ceiling}px`);
    setVar(panel, "--pj-sc-pad", getComputedStyle(panel).paddingTop);
    return ceiling;
  }
  clearTransport();
  addEventListener("resize", () => requestAnimationFrame(clearTransport), { passive: true });

  // "Adjust assumptions ↓" (phones, where the outputs come first) takes the
  // reader to the controls. The story scrolls the sheet to a fixed 30 px
  // from the chapter's top, which is under the masthead and the phone's
  // chapter strip (they end at 92 px), so the presets it means to show were
  // covered. The sheet is sent to 12 px under the chrome instead, the same
  // place focus brings a control (scroll-padding-top): at once with motion
  // off, gliding otherwise. The window hears the click after the story's
  // own handler (on the document) has started its scroll, and replaces it
  // in the same task, so no frame shows the covered place. In the article
  // (reading mode) the chapter does not scroll by itself and the story's
  // scroll moved nothing: the page is scrolled instead.
  addEventListener("click", (event) => {
    const button = event.target.closest?.('[data-lab-action="lab-adjust"]');
    if (!button || !panel.contains(button)) return;
    const sheet = $(".policy-panel", panel);
    if (!sheet) return;
    const ceiling = clearTransport();
    const own = panel.scrollHeight > panel.clientHeight + 1;
    const scroller = own ? panel : document.scrollingElement || document.documentElement;
    const room = own ? panel.clientHeight : innerHeight;
    const want = scroller.scrollTop + sheet.getBoundingClientRect().top - (ceiling + 12);
    const top = Math.max(0, Math.min(scroller.scrollHeight - room, Math.round(want)));
    // With touch the page carries this chapter (scenes.js): the page goes, and the story's own glide of the panel ends where it is.
    const page = own ? globalThis.__PULSE_SCENES__?.pageFor(7, top) : undefined;
    if (page !== undefined) panel.scrollTo({ top: panel.scrollTop, behavior: "instant" });
    (own && page === undefined ? panel : window).scrollTo({ top: page ?? top, behavior: motionOff() ? "instant" : "smooth" });
  });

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
      // counts, not inside "1 not reported" (CSS lets only a count wider
      // than the whole column break). The dot stays with the count before
      // it, so no line starts with one.
      const count = make("span", "pj-src-cells");
      cellParts.forEach((part, i) => {
        if (i) count.append(" ");
        count.append(make("span", "pj-src-count", i < cellParts.length - 1 ? `${part}\u00a0·` : part));
      });
      count.dataset.pjMeta = "";
      // On a phone the arrow alone says where the row goes; the words stay
      // in the row's accessible name.
      const go = make("span", "pj-src-go");
      go.append(make("span", "pj-src-go-words", "Model scores"), arrow());
      const stair = make("i", "pj-src-tick");
      stair.setAttribute("aria-hidden", "true");
      row.setAttribute("aria-label", `Report ${n}: ${src.name}, ${fullDate(src.publishedAt)}, ${cellWords.replaceAll(" · ", ", ")}. Open its ledger in Model scores`);
      // The date and the counts: two columns of the row on wider screens
      // (the wrapper is display: contents there), one run of metadata under
      // the name on a phone, so a narrow row spends its width on words.
      const meta = make("span", "pj-src-meta");
      meta.append(when, count);
      row.append(stair, tag, name, meta, go);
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
    // A panel out of sight stops its motions where they are; one cut short
    // by leaving would play its end when the reader comes back.
    if (arrived !== panel) return void [...running].forEach((run) => run.finish());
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
  // The names are measured in their face: again once fonts are ready, and
  // whenever a face finishes loading later (a face is fetched when text
  // first needs it, which can be after "ready" has already resolved).
  const remeasure = () => {
    laneDirty = true;
    if (isActive()) placeLane();
  };
  document.fonts?.ready.then(remeasure);
  document.fonts?.addEventListener?.("loadingdone", remeasure);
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
