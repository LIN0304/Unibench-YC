/* Frontier Pulse · chapters 03-04, context and compare. Owner: U5 context-compare. Spec: .cache/pulse-design/PULSE-SPEC.md §6.3-§6.4. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  const C = kit.cohort();
  const context = kit.$(".panel.context");
  const compare = kit.$(".panel.compare");
  if (!C || !context || !compare) return;
  const { app, index, $, $$, make, own, surface } = kit;

  /* ---- Evidence helpers ------------------------------------------------------
     Everything drawn here is computed inside one exact cohort, (report,
     evaluation), with the dashboard's own cohort code (pulse/cohort.js): the
     scale, the ranks and the missing kinds are the ones Model scores shows. */
  const bench = (id) => index.maps.benchmarks.get(id);
  const source = (id) => index.maps.sources.get(id);
  const model = (id) => index.maps.models.get(id);
  const observation = (id) => index.maps.observations.get(id);
  const numeric = (o) => o.value !== null && Number.isFinite(o.value);
  const cohortOf = (sourceId, benchmarkId) =>
    (index.bySource.get(sourceId) || []).filter((o) => o.benchmarkId === benchmarkId);
  const scaleOf = (rows, b) => C.scaleFor(b.unit, b.direction, rows.filter(numeric).map((o) => o.value));
  const modelByName = new Map([...index.maps.models.values()].map((m) => [m.name, m]));

  // Words for a unit and its direction: the glyph ("score ↑") is decoration,
  // the words ("score, higher is better") are what a screen reader hears.
  const SPOKEN = { "%": "percent", USD: "US dollars", CNY: "Chinese yuan", "1 - OMR-NED": "1 minus OMR-NED" };
  const better = (direction) => (direction === "lower" ? "lower is better" : "higher is better");
  const glyph = (b) => `${b.unit} ${b.direction === "lower" ? "↓" : "↑"}`;
  const spoken = (b) => `${SPOKEN[b.unit] ?? b.unit}, ${better(b.direction)}`;
  const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
  const nth = (n) => ORDINALS[n - 1] ?? `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

  // Ticks are nice values with at most two decimals (niceTicks), printed as
  // the dashboard's DimensionHead prints them: "1,500", "-9", "0.12".
  const TICK = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  const tickLabel = (tick) => TICK.format(tick === 0 ? 0 : tick);
  // The report's own precision: the most decimals among the cohort's printed
  // numbers, read before any "±", so a Brier score of 0.1155 keeps four
  // decimals and never prints as "0.1".
  const decimals = (rows) =>
    rows.reduce((most, o) => {
      const match = /\d[\d,]*(?:\.(\d+))?/.exec(String(o.displayValue).split("±")[0]);
      return Math.max(most, match?.[1]?.length || 0);
    }, 0);
  const FIXED = new Map();
  const fixed = (value, places) => {
    if (!FIXED.has(places))
      FIXED.set(places, new Intl.NumberFormat("en-US", { minimumFractionDigits: places, maximumFractionDigits: places }));
    return FIXED.get(places).format(Object.is(value, -0) ? 0 : value);
  };
  // Printed edges must stay distinct: at least the report's precision, and
  // more only when two different edges would otherwise print alike.
  const distinctPlaces = (values, places) => {
    for (let p = places; p <= places + 3; p++) {
      const printed = values.map((v) => fixed(v, p));
      if (new Set(printed).size === new Set(values.map(String)).size) return p;
    }
    return places + 3;
  };

  const reportTag = (sourceId) => `[${kit.ordinal(sourceId)}]`;
  const plural = (n, word) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

  // Provider marks come from the snapshot (the dashboard's CompanyMark
  // artwork). Their <title> would give every head a tooltip and a second
  // name, so it goes; the mark is aria-hidden beside the words it marks.
  // The story redraws its rows on every selection, so each mark is parsed
  // once per provider and cloned after that.
  const LOGOS = new Map();
  function logo(provider = "") {
    if (!LOGOS.has(provider)) {
      const art = String(kit.providerMark?.(provider) || "")
        .replace(/<title>[\s\S]*?<\/title>/g, "")
        .replace(/\s(width|height)="1em"/g, ' $1="16"')
        .replace(/\sstyle="[^"]*"/, "");
      const initials = provider.split(/\s+/).map((word) => word[0] || "").join("").slice(0, 2).toUpperCase();
      const mark = own(make("i", "pj-logo"));
      mark.setAttribute("aria-hidden", "true");
      mark.innerHTML = art || `<span class="pj-logo-initials">${initials.replace(/[^A-Z0-9.]/g, "")}</span>`;
      LOGOS.set(provider, mark);
    }
    return LOGOS.get(provider).cloneNode(true);
  }

  // The dashboard's EvidenceMark at 12 px: filled = a number, hollow = not
  // reported, dashed = plotted without a number, slashed = not applicable,
  // dotted = no captured cell. The outline, not only the colour, differs.
  function evidenceMark(state, size = 12) {
    const stroke = size === 8 ? 1.25 : 1.5;
    const inset = stroke / 2;
    const edge = size - stroke;
    const corner = inset + 1 - Math.SQRT1_2;
    const dash = state === "unlabeled-chart-point" ? (size === 8 ? "2.4 1.6" : "3 2") : state === "absent" ? (size === 8 ? "0.01 2.4" : "0.01 3") : "";
    return (
      `<svg class="ev-mark ev-ink" data-state="${state}" data-size="${size}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true" focusable="false">` +
      `<rect x="${inset}" y="${inset}" width="${edge}" height="${edge}" rx="1" stroke-width="${state === "absent" ? stroke + 0.25 : stroke}"` +
      `${dash ? ` stroke-dasharray="${dash}"` : ""}${state === "absent" ? ' stroke-linecap="round"' : ""}/>` +
      (state === "not-applicable"
        ? `<line x1="${corner}" y1="${size - corner}" x2="${size - corner}" y2="${corner}" stroke-width="${stroke}" stroke-linecap="round"/>`
        : "") +
      "</svg>"
    );
  }

  // A value printed as a raw token ("null", a lone dash) says nothing by
  // itself, so its state's words are shown beside it; a value that is
  // already words ("Not numerically labeled", "N/A ...") keeps them alone.
  const bareToken = (text) => /^(null|none|nan|n\/?a|[-–—−‒]+|\s*)$/i.test(String(text).trim());

  // The hang lane (spec §3.2) holds a glyph only when it fits, 6 px clear
  // of the frame; a wider unit ("Brier score ↓") leads its line instead.
  // Widths come from a canvas in the glyph's own font (no layout read), and
  // the lane is read once per breakpoint, never while the story redraws.
  const readLane = () => parseFloat(kit.token("--hang-lane")) || 0;
  let laneWidth = readLane();
  const GLYPH_FONT = `500 12px ${kit.token("--code-font") || "monospace"}`;
  const pen = document.createElement("canvas").getContext("2d");
  const widths = new Map();
  const glyphWidth = (text) => {
    if (!widths.has(text)) {
      if (pen) pen.font = GLYPH_FONT;
      widths.set(text, pen ? pen.measureText(text).width : text.length * 7.2);
    }
    return widths.get(text);
  };
  const hangs = (text) => laneWidth > 0 && glyphWidth(text) <= laneWidth - 6;

  // A chapter is drawn while it is current or the handoff shows it; the
  // others skip rendering (content-visibility), so nothing measures them.
  const shown = (panel) => panel.classList.contains("active") || panel.hasAttribute("data-pj-live");

  // Undo the story's own handoff travel, so an anchor is where the rule rests.
  const restY = (panel, y) => {
    const moved = /translateY\((-?[\d.]+)px\)/.exec(panel.style.transform || "");
    return y - (moved ? parseFloat(moved[1]) : 0);
  };

  /* ---- The frame kicker (PA5) -------------------------------------------------
     The report or evaluation is set into its frame's top rule like a legend,
     and a text-only chip rides the top-right border. Neither holds a control,
     a value or a bar: the menus stay in their rows inside the frame. */
  function frameHead(id) {
    const head = own(surface(make("div", "pj-frame-head")));
    const kicker = make("h3", "pj-eval-kicker");
    kicker.id = `${id}-kicker`;
    kicker.setAttribute("aria-describedby", `${id}-chip`);
    const text = make("span", "pj-eval-text");
    kicker.append(text);
    const chip = make("p", "pj-frame-chip");
    chip.id = `${id}-chip`;
    chip.setAttribute("aria-hidden", "true");
    head.append(kicker, chip);
    return { head, text, chip };
  }
  function setChip(chip, parts) {
    const key = parts.join("|");
    if (chip.dataset.key === key) return;
    chip.dataset.key = key;
    const [tag, ...rest] = parts;
    const n = make("span", "pj-n", tag);
    chip.replaceChildren(n, document.createTextNode(` · ${rest.join(" · ")}`));
  }
  const setText = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };

  /* ---- 03 Context ------------------------------------------------------------ */
  const shell = $(".matrix-shell", context);
  const matrix = $("#matrix", context);
  const scanner = $("#protocol-inline", context);
  const baseline = $(".section-baseline", context);
  const controlRow = $(".compact-heading > div", context);

  // Text blocks and the frame are surfaces: a click on their padding reads
  // them rather than picking a mark from the field behind, and the field
  // prints no canvas label under them (quiet zones).
  for (const block of [shell, baseline, controlRow, $(".context-tools", context)].filter(Boolean)) {
    surface(block);
    block.setAttribute("data-pj-quiet", "");
  }
  // The two views keep their words ("Original matrix", "Protocol scanner",
  // quoted by the Journal); only the bracket codes before them go.
  for (const button of $$(".context-tools button", context))
    for (const node of button.childNodes)
      if (node.nodeType === 3 && /^\s*\[[^\]]*\]\s*/.test(node.nodeValue)) node.nodeValue = node.nodeValue.replace(/^\s*\[[^\]]*\]\s*/, "");

  const cx = frameHead("pj-cx");
  shell?.prepend(cx.head);
  // The frame holds its own views, as Compare's frame holds its toolbar:
  // the matrix/scanner switch and the two dialogs join the caption row
  // inside the frame (the buttons keep their ids, names and handlers). The
  // chapter's height goes to the table and the conditions plane instead.
  const tools = $(".context-tools", context);
  const captionRow = $(".matrix-caption", context);
  if (tools && captionRow) captionRow.prepend(tools);
  // The page count reads as the pager's caption, on its own short line
  // after the arrows (moved, not restyled out of order, so the reading
  // order is the visual order).
  const summary = $("#matrix-summary", context);
  if (summary && captionRow) captionRow.append(summary);

  // A real key replaces "Cell tint = within-row value": the tint is gone, and
  // the key names the line, the four evidence marks and the dash.
  const key = $(":scope > span:first-child", baseline || document.createElement("i"));
  if (key) {
    key.classList.add("pj-cx-key");
    key.innerHTML =
      `<span class="pj-cx-key-line"><i class="pj-cx-key-track" aria-hidden="true"></i>Line under a value = its place on its own row’s scale (one report, one evaluation)</span>` +
      `<span class="pj-cx-key-marks">` +
      `<span>${evidenceMark("numeric")}number</span>` +
      `<span>${evidenceMark("not-reported")}not reported</span>` +
      `<span>${evidenceMark("unlabeled-chart-point")}plotted without a number</span>` +
      `<span>${evidenceMark("not-applicable")}not applicable</span>` +
      `<span><b aria-hidden="true">—</b>not captured</span></span>`;
  }

  // The band under the matrix holds the selected cell's conditions, so the
  // numbers are read with the terms they were measured under.
  const plane = own(surface(make("section", "pj-cx-plane")));
  plane.setAttribute("data-pj-quiet", "");
  plane.setAttribute("aria-labelledby", "pj-cx-plane-head");
  plane.innerHTML =
    `<p class="pj-cx-plane-head" id="pj-cx-plane-head"></p><p class="pj-cx-plane-conditions"></p>` +
    `<p class="pj-cx-plane-go"><a class="pj-cx-plane-link" target="_top">Open this cell in Model scores ↗</a></p>`;
  shell?.after(plane);
  // The plane is the first thing to give way when the chapter is short: it
  // shrinks before the table does, and once it cannot show whole it is
  // hidden rather than cut (law 1: crop only ground). It is measured after
  // layout (a resize, or the frame after new words), never mid-redraw.
  const fitPlane = () => {
    const whole = plane.scrollHeight <= plane.clientHeight + 1 && plane.clientHeight > 0;
    if (plane.hasAttribute("data-pj-cut") === whole) plane.toggleAttribute("data-pj-cut", !whole);
  };
  if ("ResizeObserver" in window) new ResizeObserver(fitPlane).observe(plane);
  let fitting = 0;
  const fitPlaneSoon = () => {
    cancelAnimationFrame(fitting);
    fitting = requestAnimationFrame(fitPlane);
  };

  function paintContextFrame(state) {
    const s = source(state.report);
    if (!s) return;
    const cells = (index.bySource.get(s.id) || []).length;
    setText(cx.text, s.name);
    setChip(cx.chip, [reportTag(s.id), kit.fmtDate(s.publishedAt), plural(cells, "cell")]);
    const o = observation(state.cell);
    const b = o && bench(o.benchmarkId);
    const m = o && model(o.modelId);
    const head = $(".pj-cx-plane-head", plane);
    const conditions = $(".pj-cx-plane-conditions", plane);
    const link = $(".pj-cx-plane-link", plane);
    plane.hidden = !o;
    if (!o) return;
    const planeKey = `${o.id}|${s.id}`;
    if (plane.dataset.key !== planeKey) {
      plane.dataset.key = planeKey;
      head.replaceChildren(
        make("span", "pj-n", reportTag(o.sourceId)),
        document.createTextNode(` ${source(o.sourceId)?.name || ""} · ${b?.name || ""} · `),
        make("b", "", m?.name || ""),
      );
      conditions.textContent = String(o.conditions || "").trim() || "No conditions recorded for this cell.";
      link.href = kit.route ? kit.route("models", { observation: o.id }) : `/dashboard?view=models&observation=${encodeURIComponent(o.id)}`;
      // Its name starts with its visible words and then names the cell, so
      // it never repeats the chapter link's name ("Open this cell in Model
      // scores") while both are on screen.
      link.setAttribute("aria-label", `Open this cell in Model scores: ${m?.name || ""} · ${b?.name || ""}`);
      fitPlaneSoon();
    }
  }

  // One row is one cohort with its own scale. Each numeric cell gets a quiet
  // track along its foot from the scale's zero (or its range's start) to the
  // value; a row whose cohort has fewer than two numbers has no scale, so it
  // draws no track and says why. No line or tint joins two rows.
  const decorated = new WeakSet();
  function decorateCell(button, scale, b) {
    if (decorated.has(button)) return;
    decorated.add(button);
    const o = observation(button.dataset.ob);
    if (!o) return;
    const state = C.cellState(o);
    const label = button.getAttribute("aria-label") || "";
    if (state === "numeric") {
      button.setAttribute("aria-label", `${label}; ${spoken(b)}`);
      if (scale.kind === "none") return;
      const at = C.positionOn(scale, o.value);
      const zero = scale.kind === "signed" ? C.positionOn(scale, 0) : 0;
      const track = own(make("span", "ev-track pj-cx-track"));
      track.setAttribute("aria-hidden", "true");
      track.dataset.kind = scale.kind;
      track.style.setProperty("--pj-x0", Math.min(zero, at).toFixed(5));
      track.style.setProperty("--pj-x1", Math.max(zero, at).toFixed(5));
      if (scale.kind === "signed") {
        track.dataset.sign = at < zero ? "negative" : "positive";
        const tick = own(make("i", "pj-cx-zero"));
        tick.setAttribute("aria-hidden", "true");
        tick.style.setProperty("--pj-zero", zero.toFixed(5));
        button.append(tick);
      }
      if (o.value === 0 && scale.kind !== "range") track.dataset.zero = "";
      button.append(track);
      return;
    }
    // Missing: the report's own text stays verbatim (a raw "null" too), with
    // its evidence mark and its words; never a track, never a zero.
    const words = C.cellStateLabel(state, o.displayValue);
    button.dataset.pjState = state;
    const lead = own(make("span", "pj-cx-mark"));
    lead.innerHTML = evidenceMark(state);
    button.prepend(lead);
    const tail = own(make("span", "pj-cx-words"));
    if (bareToken(o.displayValue)) {
      const said = make("span", "pj-cx-said", words);
      said.setAttribute("aria-hidden", "true");
      tail.append(said);
    }
    tail.append(make("span", "sr-only", `: ${words}`));
    button.append(tail);
    if (words && words !== o.displayValue) button.setAttribute("aria-label", `${label}; ${words}`);
  }

  function decorateMatrix() {
    const state = app.getState();
    paintContextFrame(state);
    const table = $("table", matrix);
    if (!table) return;
    // A narrow screen scrolls the table sideways under its fade.
    if (table.dataset.pjAxis !== "x") table.dataset.pjAxis = "x";
    const reportRows = index.bySource.get(state.report) || [];
    const byName = new Map();
    for (const o of reportRows) {
      const b = bench(o.benchmarkId);
      if (b && !byName.has(b.name)) byName.set(b.name, b.id);
    }
    // The selected cell's column head carries a 2 px rule.
    const selected = $("td > button.selected", table);
    const column = selected ? selected.parentElement.cellIndex : -1;
    $$("thead th", table).forEach((th, i) => {
      if (!i) return;
      if (th.hasAttribute("data-pj-selected") !== (i === column)) th.toggleAttribute("data-pj-selected", i === column);
      if (!$(":scope > .pj-logo", th)) {
        const m = modelByName.get(th.textContent.trim());
        if (m) th.prepend(logo(m.provider));
      }
    });
    for (const tr of $$("tbody tr", table)) {
      const head = tr.cells[0];
      if (!head) continue;
      const cells = $$("td > button[data-ob]", tr);
      const bid = (cells[0] && observation(cells[0].dataset.ob)?.benchmarkId) || byName.get(head.textContent.trim());
      const b = bid && bench(bid);
      if (!b) continue;
      if (!decorated.has(tr)) {
        decorated.add(tr);
        const scale = scaleOf(cohortOf(state.report, b.id), b);
        tr.dataset.pjKind = scale.kind;
        head.dataset.pjUnit = glyph(b);
        head.dataset.pjUnitWords = SPOKEN[b.unit] ?? b.unit;
        head.dataset.pjDirection = b.direction;
        if (scale.kind === "none") head.dataset.pjCaption = scale.caption;
        for (const button of cells) decorateCell(button, scale, b);
        // An absent combination keeps its dash (and its title, which the
        // essay's test selects by); its words sit beside it for a reader.
        for (const td of tr.cells) {
          const dash = $(':scope > span[title="No captured combination"]', td);
          if (dash && !dash.nextElementSibling) {
            const words = own(make("span", "sr-only", "Not captured in this report"));
            dash.after(words);
          }
        }
      }
      placeGlyph(head);
    }
  }
  // Hang the unit in the lane when it fits; otherwise it leads the row's
  // note line. Lower-is-better also says so in words, and a row without a
  // scale says why. The row head's own text stays exactly the evaluation's
  // name (the essay's test reads it), so these are drawn by CSS from data.
  function placeGlyph(head) {
    const hang = hangs(head.dataset.pjUnit || "");
    const lower = head.dataset.pjDirection === "lower";
    const caption = head.dataset.pjCaption || "";
    const note = [hang ? "" : head.dataset.pjUnit, lower ? "lower is better" : "", caption].filter(Boolean).join(" · ");
    const words = [
      hang ? (lower ? "lower is better" : "") : `${head.dataset.pjUnitWords}, ${better(head.dataset.pjDirection)}`,
      caption,
    ].filter(Boolean).join(" · ");
    if (head.hasAttribute("data-pj-hang") !== hang) head.toggleAttribute("data-pj-hang", hang);
    for (const [name, value] of [["pjNote", note], ["pjNoteWords", words]]) {
      if ((head.dataset[name] || "") === value) continue;
      if (value) head.dataset[name] = value;
      else delete head.dataset[name];
    }
  }

  // The protocol scanner in sentence case, with neutral state glyphs: same
  // is filled, different is a warning outline, unknown is hollow. Its pinned
  // words and classes stay; only capitals and bracket codes go.
  const SCAN_STATE = {
    same: ["numeric", "Same"],
    different: [null, "Different"],
    unknown: ["not-reported", "Unknown"],
  };
  function decorateScanner() {
    const heads = $$(".scan-head > span", scanner);
    if (heads[0] && /^\s*\[|[A-Z]{3}/.test(heads[0].textContent)) heads[0].textContent = "Protocol diff · recorded fields";
    if (heads[1] && /^[^a-z]+$/.test(heads[1].textContent)) heads[1].textContent = "Not a certification";
    for (const label of $$(".scan-choice > span", scanner)) {
      const side = /^\s*([AB])\b/.exec(label.textContent)?.[1];
      if (side && /[A-Z]{3}/.test(label.textContent)) label.textContent = `${side} · original observation`;
    }
    for (const span of $$(".scan-summary > span", scanner)) {
      if (decorated.has(span)) continue;
      decorated.add(span);
      const kind = span.classList.contains("same") ? "same" : span.classList.contains("different") ? "different" : "unknown";
      const words = span.textContent.trim().toLowerCase();
      const mark = own(make("span", "pj-scan-glyph"));
      mark.setAttribute("aria-hidden", "true");
      mark.dataset.state = kind;
      if (SCAN_STATE[kind][0]) mark.innerHTML = evidenceMark(SCAN_STATE[kind][0]);
      span.replaceChildren(mark, document.createTextNode(words));
    }
    // The table scrolls sideways on a phone: it is marked as a sideways
    // list, and fades at the far edge while more columns wait there.
    const wrap = $(".scan-table-wrap", scanner);
    if (wrap) {
      if (wrap.dataset.pjAxis !== "x") wrap.dataset.pjAxis = "x";
      markSideways(wrap);
    }
    for (const cell of $$(".scan-state", scanner)) {
      if (decorated.has(cell)) continue;
      decorated.add(cell);
      const row = cell.closest(".scan-row");
      const kind = row?.classList.contains("same") ? "same" : row?.classList.contains("different") ? "different" : "unknown";
      const [state, words] = SCAN_STATE[kind];
      const face = own(make("span", `pj-scan-state pj-scan-${kind}`));
      if (state) face.innerHTML = evidenceMark(state);
      face.append(document.createTextNode(words));
      cell.replaceChildren(face);
    }
  }

  // Sideways, a table fades at the edge that still has more to show (a
  // phone); its first column is sticky, so only the far edge fades. The
  // matrix and the scanner's table both scroll this way on a phone.
  const markSideways = (node) => {
    if (!node) return;
    const room = node.scrollWidth - node.clientWidth;
    const more = room > 2 && node.scrollLeft < room - 2;
    if (node.hasAttribute("data-pj-x") !== more) node.toggleAttribute("data-pj-x", more);
  };
  matrix.addEventListener("scroll", () => markSideways(matrix), { passive: true });
  if ("ResizeObserver" in window) new ResizeObserver(() => markSideways(matrix)).observe(matrix);
  // The scanner's table is redrawn with each pair, so its scroll is heard
  // at the scanner (scroll events do not bubble, but they can be captured).
  scanner?.addEventListener(
    "scroll",
    (event) => {
      if (event.target instanceof Element && event.target.matches(".scan-table-wrap")) markSideways(event.target);
    },
    { capture: true, passive: true },
  );

  kit.watch("#matrix", decorateMatrix);
  kit.watch("#protocol-inline", decorateScanner);

  // The frame's top rule is chapter 03's horizon (spec §3.6). When the
  // chapter scrolls (the scanner, or a phone) the rule goes with it, and once
  // it has passed under the masthead there is no horizon to show.
  kit.anchor(3, () => {
    if (!shell || !shell.getClientRects().length) return null;
    const y = restY(context, shell.getBoundingClientRect().top);
    const masthead = $(".masthead")?.getBoundingClientRect().bottom || 0;
    return y < masthead ? null : y;
  });

  /* ---- 04 Compare -------------------------------------------------------------
     The toolbar and the chart share one frame; the evaluation is its kicker
     and the report its chip. The chart keeps its id, its observers and its
     place in the reference's logic: the frame only wraps it. */
  const chart = $("#comparison-chart", compare);
  const toolbar = $(".chart-toolbar", compare);
  const bottom = $(".chart-bottom", compare);
  const caption = $("#chart-caption", compare);
  const frame = surface(make("div", "pj-cmp-frame"));
  frame.setAttribute("data-pj-quiet", "");
  toolbar.before(frame);
  frame.append(toolbar, chart);
  // The chart now has the frame's width. The core remembers each row's place
  // and the chart's width to glide the next sort; re-seat the chart's own
  // children so it measures them where they now are (otherwise the first
  // sort after arriving would find a stale width and skip its glide).
  chart.append(...chart.childNodes);
  const cmp = frameHead("pj-cmp");
  frame.prepend(cmp.head);
  if (bottom) {
    surface(bottom);
    bottom.setAttribute("data-pj-quiet", "");
  }

  // One template for the head and every row (and the spectrum), so the
  // ticks, the bars and the dots share one plot lane at every width.
  const spineOf = (positions) => {
    if (!positions.length) return "none";
    const ink = "var(--pj-cmp-spine-ink)";
    const stops = positions.map((p) => {
      const at = Math.min(Math.max(p * 100, 0), 100);
      const from = at <= 0.05 ? "0px" : at >= 99.95 ? "calc(100% - 1px)" : `calc(${at.toFixed(3)}% - 0.5px)`;
      const to = at <= 0.05 ? "1px" : at >= 99.95 ? "100%" : `calc(${at.toFixed(3)}% + 0.5px)`;
      return `transparent ${from}, ${ink} ${from}, ${ink} ${to}, transparent ${to}`;
    });
    return `linear-gradient(to right, ${stops.join(", ")})`;
  };

  // The dimension head (PB1): the unit and direction in words at the better
  // end, niceTicks labels, and a rule the extension lines drop from. It is the
  // chart's first child and module-owned, so the core's steady key ignores it.
  function buildHead(view, scale, b, extra = {}) {
    const head = own(make("p", "pj-ev-head"));
    head.setAttribute("aria-hidden", "true");
    head.dataset.view = view;
    head.dataset.kind = extra.kind || scale.kind;
    head.dataset.direction = b.direction;
    const unit = make("span", "pj-ev-unit ev-unit");
    unit.append(make("span", "ev-unit-name", b.unit), document.createTextNode(" "), make("span", "ev-unit-arrow", b.direction === "lower" ? "↓" : "↑"));
    unit.toggleAttribute("data-hang", hangs(glyph(b)));
    const words = make("span", "pj-ev-words", extra.words);
    head.append(unit, words);
    if (extra.note) head.append(make("span", "pj-ev-aside", extra.note));
    const ruler = make("span", "pj-ev-scale");
    for (const tick of extra.ticks || []) {
      const at = extra.at(tick);
      const mark = make("span", "pj-ev-tick");
      mark.style.setProperty("--at", `${(at * 100).toFixed(3)}%`);
      if (at <= 0.005) mark.dataset.edge = "start";
      else if (at >= 0.995) mark.dataset.edge = "end";
      if (scale.kind === "signed" && tick === 0) mark.dataset.zero = "";
      mark.append(make("span", "pj-ev-label", extra.label ? extra.label(tick) : tickLabel(tick)));
      ruler.append(mark);
    }
    head.append(ruler);
    return head;
  }
  function headWords(scale, b, view) {
    if (view === "distribution") return "cells per bin · count of numeric cells, not scores";
    if (scale.kind === "none") return `${b.unit} · ${better(b.direction)} · ${scale.caption}`;
    const qualifier = view === "spectrum" || scale.kind === "range" ? "this report’s range, not from zero" : scale.kind === "signed" ? "signed · zero line" : "";
    return [b.unit, qualifier, better(b.direction)].filter(Boolean).join(" · ");
  }

  // Integer ticks for counts, from niceTicks: 0…max when it is small, else
  // the first nice step that reaches the maximum in five steps or fewer.
  function countTicks(max) {
    if (max <= 5) return C.niceTicks(0, Math.max(1, max), Math.max(1, max));
    for (const step of [2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) {
      const top = Math.ceil(max / step) * step;
      if (top / step > 5) continue;
      const ticks = C.niceTicks(0, top, top / step);
      if (ticks.every(Number.isInteger) && ticks.at(-1) === top) return ticks;
    }
    return C.niceTicks(0, max);
  }
  // The reference's five equal-width bins (its histogram), recomputed so the
  // edges can be printed exactly; the counts are the reference's own.
  function binEdges(rows) {
    const values = rows.filter(numeric).map((o) => o.value);
    if (!values.length) return [];
    let lo = Math.min(...values), hi = Math.max(...values);
    if (lo === hi) {
      const d = Math.max(1, Math.abs(lo) * 0.05);
      lo -= d;
      hi += d;
    }
    return Array.from({ length: 6 }, (_, i) => lo + ((hi - lo) * i) / 5);
  }

  let headKey = "";
  function decorateChart() {
    const state = app.getState();
    const b = bench(state.metric);
    const s = source(state.report);
    const lead = [...chart.children].find((node) => !node.hasAttribute("data-pj-own"));
    const view = lead?.classList.contains("bars") ? "bars" : lead?.classList.contains("spectrum") ? "spectrum" : lead?.classList.contains("distribution") ? "distribution" : "empty";
    const rows = b && s ? cohortOf(s.id, b.id) : [];
    const scale = b ? scaleOf(rows, b) : null;
    paintCompareFrame(s, b, rows, scale, view);
    if (!b || !s) return;
    if (chart.dataset.pjView !== view) chart.dataset.pjView = view;
    if (chart.dataset.pjKind !== scale.kind) chart.dataset.pjKind = scale.kind;

    const current = chart.firstElementChild?.matches(".pj-ev-head") ? chart.firstElementChild : null;
    const key = `${view}|${scale.key}|${s.id}|${b.id}|${laneWidth}`;
    if (!current || current.dataset.key !== key) {
      for (const old of $$(":scope > .pj-ev-head", chart)) old.remove();
      let head;
      if (view === "spectrum") {
        const values = rows.filter(numeric).map((o) => o.value);
        // The spectrum spans this report's own padded range, never from zero.
        const range = values.length > 1 ? C.scaleFor("rating", b.direction, values) : null;
        chart.pjRange = range;
        head = buildHead(view, scale, b, {
          kind: range ? "range" : "none",
          words: range ? headWords(scale, b, view) : headWords(scale, b, "bars"),
          note: range ? "Original value · vertical offset = label separation" : "",
          ticks: range ? range.ticks : [],
          at: (t) => C.positionOn(range, t),
        });
        chart.style.setProperty("--pj-cmp-spine", range ? spineOf(range.ticks.map((t) => C.positionOn(range, t))) : "none");
      } else if (view === "distribution") {
        // Fewer than two numbers have no range to divide into bins: the head
        // says so, and the chart draws no bins (23-context-compare.css).
        const none = scale.kind === "none";
        head = buildHead(view, scale, b, { kind: none ? "none" : "count", words: headWords(scale, b, none ? "bars" : view), ticks: [] });
        chart.style.setProperty("--pj-cmp-spine", "none");
      } else {
        const none = scale.kind === "none";
        head = buildHead(view, scale, b, {
          words: headWords(scale, b, view),
          ticks: none ? [] : scale.ticks,
          at: (t) => C.positionOn(scale, t),
        });
        chart.style.setProperty("--pj-cmp-spine", none ? "none" : spineOf(scale.ticks.map((t) => C.positionOn(scale, t))));
      }
      head.dataset.key = key;
      chart.prepend(head);
    }
    if (view === "bars") decorateBars(rows, scale, b, s);
    else if (view === "spectrum") decorateSpectrum(rows, b);
    else if (view === "distribution") decorateDistribution(rows, b);
    if (headKey !== key) {
      headKey = key;
      kit.emit("anchors", { act: 4 });
    }
    // Thinning measures the labels, so it waits until the chapter is drawn:
    // a redraw of a chapter that is not on screen costs no layout.
    if (shown(compare)) requestAnimationFrame(thinTicks);
  }

  const rowDone = new WeakSet();
  // The story rebuilds every row on any redraw, a new order included. Only a
  // new selection is news: its row is marked so its outline and its stub
  // arrive, and a re-sorted selection stays as it was.
  let cursorWas = null;
  function decorateBars(rows, scale, b, s) {
    const list = $(":scope > .bars", chart);
    if (!list) return;
    const marks = $$(":scope > .bar-row[data-ob]", list);
    const cursor = app.getState().cell || null;
    if (cursor !== cursorWas) {
      cursorWas = cursor;
      const row = marks.find((mark) => mark.dataset.ob === cursor);
      if (row) row.dataset.pjNew = "";
    }
    // Cells without a number follow the numbers (keeping each group's order),
    // so a missing cell never sits between two ranked bars.
    const ordered = [...marks.filter((row) => numeric(observation(row.dataset.ob) || {})), ...marks.filter((row) => !numeric(observation(row.dataset.ob) || {}))];
    if (ordered.some((row, i) => row !== marks[i])) list.append(...ordered);
    // Below the last row the plot lane runs on to the frame's floor, so the
    // scale's extension lines end at the frame rather than in mid-air. It is
    // ground: no mark, no value, never a row.
    let rest = $(":scope > .pj-ev-rest", list);
    if (!rest) {
      rest = own(make("i", "pj-ev-rest"));
      rest.setAttribute("aria-hidden", "true");
      rest.append(make("i", "pj-ev-rest-plot"));
    }
    if (list.lastElementChild !== rest) list.append(rest);
    const none = scale.kind === "none";
    const values = rows.filter(numeric).map((o) => o.value);
    const zero = scale.kind === "signed" ? C.positionOn(scale, 0) : 0;
    const lo = values.length ? C.positionOn(scale, Math.min(...values)) : 0;
    const hi = values.length ? C.positionOn(scale, Math.max(...values)) : 0;
    const date = kit.fmtDate(s.publishedAt);
    for (const row of ordered) {
      if (rowDone.has(row)) continue;
      rowDone.add(row);
      const o = observation(row.dataset.ob);
      if (!o) continue;
      const label = $(".bar-label", row);
      const rail = $(".bar-rail", row);
      const m = model(o.modelId);
      if (label && m) label.prepend(logo(m.provider));
      row.dataset.pjKind = scale.kind;
      const pos = own(make("span", "pj-ev-pos"));
      const note = own(make("span", "pj-ev-note"));
      note.setAttribute("aria-hidden", "true");
      if (!numeric(o)) {
        // No number: a hollow mark and the words, no bar and no place.
        const state = C.cellState(o);
        row.dataset.pjState = state;
        const missing = own(make("span", "pj-ev-missing"));
        missing.innerHTML = evidenceMark(state);
        missing.append(make("span", "", C.cellStateLabel(state, o.displayValue)));
        rail?.append(missing);
        row.prepend(pos);
        row.append(note);
        continue;
      }
      if (none) {
        pos.append(make("span", "sr-only", "only result in this report, "));
      } else {
        const rank = C.competitionRank(o, rows, b, (id) => model(id)?.name || id);
        const place = make("span", "pj-ev-place", `${rank.tied ? "=" : ""}${rank.position}`);
        place.setAttribute("aria-hidden", "true");
        place.setAttribute("data-pj-meta", "");
        pos.append(place, make("span", "sr-only", `${rank.tied ? "tied " : ""}${nth(rank.position)}, `));
        const at = C.positionOn(scale, o.value);
        const from = scale.kind === "range" ? at : Math.min(zero, at);
        const to = scale.kind === "range" ? at : Math.max(zero, at);
        row.style.setProperty("--pj-from", from.toFixed(5));
        row.style.setProperty("--pj-at", to.toFixed(5));
        if (scale.kind === "signed") {
          row.dataset.pjSign = at < zero ? "negative" : "positive";
          const line = own(make("i", "ev-zero-line pj-ev-zero"));
          line.style.setProperty("--at", `${(zero * 100).toFixed(3)}%`);
          rail?.prepend(line);
        }
        if (scale.kind === "range") {
          const span = own(make("i", "ev-range pj-ev-range"));
          span.style.setProperty("--pj-lo", lo.toFixed(5));
          span.style.setProperty("--pj-hi", hi.toFixed(5));
          rail?.prepend(span);
        }
        if (o.value === 0 && scale.kind !== "range") row.dataset.pjZero = "";
      }
      // The source stub: a hairline from the value to the report's number
      // and date, drawn for the selected row only (one stub at a time).
      note.setAttribute("data-pj-meta", "");
      note.append(own(make("i", "pj-ev-stub")), make("span", "pj-ev-note-n", reportTag(s.id)), make("span", "pj-ev-note-date", date));
      row.prepend(pos);
      row.append(note);
    }
  }

  // Spectrum (PB2): every value on one line of this report's range; labels
  // take turns above and below, and ties step down at most 10 px (y carries
  // nothing).
  function decorateSpectrum(rows, b) {
    const spectrum = $(":scope > .spectrum", chart);
    if (!spectrum || decorated.has(spectrum)) return;
    decorated.add(spectrum);
    const range = chart.pjRange;
    const dots = $$(".spectrum-dot[data-ob]", spectrum)
      .map((dot) => ({ dot, o: observation(dot.dataset.ob) }))
      .filter((d) => d.o && numeric(d.o))
      .sort((a, z) => a.o.value - z.o.value);
    let previous = null;
    let step = 0;
    dots.forEach(({ dot, o }, i) => {
      const x = range ? C.positionOn(range, o.value) : 0;
      dot.style.setProperty("--pj-x", x.toFixed(5));
      dot.dataset.pjSide = i % 2 ? "below" : "above";
      // A tie (or near tie) steps the next dot 10 px down so both show.
      step = previous !== null && Math.abs(x - previous) < 0.012 ? (step ? 0 : 10) : 0;
      if (step) dot.style.setProperty("--pj-dy", `${step}px`);
      previous = x;
    });
    // The two ends of the line: the lowest and highest value this report
    // printed, in its own precision (never "0.1 … 0.1").
    const axis = $$(".spectrum-axis > span", spectrum);
    const values = rows.filter(numeric).map((o) => o.value);
    if (axis.length === 3 && values.length) {
      const places = distinctPlaces([Math.min(...values), Math.max(...values)], decimals(rows.filter(numeric)));
      axis[0].textContent = fixed(Math.min(...values), places);
      axis[2].textContent = fixed(Math.max(...values), places);
      axis[1].textContent = "";
    }
  }

  // Distribution (PB3): a y head of cells per bin with integer ticks, rods
  // from zero in neutral ink, bin edges in the report's precision.
  function decorateDistribution(rows, b) {
    const dist = $(":scope > .distribution", chart);
    if (!dist || decorated.has(dist)) return;
    decorated.add(dist);
    const columns = $$(".hist-column", dist);
    const counts = columns.map((column) => Number($(".hist-rod b", column)?.textContent) || 0);
    const ticks = countTicks(Math.max(0, ...counts));
    const top = ticks.at(-1) || 1;
    const edges = binEdges(rows);
    const places = distinctPlaces(edges, decimals(rows.filter(numeric)));
    columns.forEach((column, i) => {
      column.style.setProperty("--pj-h", (counts[i] / top).toFixed(5));
      const small = $("small", column);
      if (edges.length === 6 && small) {
        const range = `${fixed(edges[i], places)}–${fixed(edges[i + 1], places)}`;
        small.textContent = range;
        column.setAttribute("aria-label", `${plural(counts[i], "numeric cell")} from ${fixed(edges[i], places)} to ${fixed(edges[i + 1], places)}`);
      }
    });
    const axis = own(make("span", "pj-ev-yaxis"));
    axis.setAttribute("aria-hidden", "true");
    for (const tick of ticks) {
      const mark = make("span", "pj-ev-ytick", String(tick));
      mark.style.setProperty("--t", (tick / top).toFixed(5));
      axis.append(mark);
    }
    dist.prepend(axis);
    dist.style.setProperty(
      "--pj-cmp-grid",
      `linear-gradient(to top, ${ticks
        .map((t) => {
          const at = (t / top) * 100;
          return `transparent calc(${at.toFixed(3)}% - 0.5px), var(--pj-cmp-spine-ink) calc(${at.toFixed(3)}% - 0.5px), var(--pj-cmp-spine-ink) calc(${at.toFixed(3)}% + 0.5px), transparent calc(${at.toFixed(3)}% + 0.5px)`;
        })
        .join(", ")})`,
    );
    const cells = counts.reduce((a, n) => a + n, 0);
    if (caption) {
      const s = source(app.getState().report);
      const numbers = rows.filter(numeric).length;
      const missing = rows.length - numbers;
      const counted =
        numbers < 2
          ? `${numbers ? "1 cell" : "No cell"} with a number · ${plural(missing, "cell")} without one`
          : `${plural(cells, "cell")} in 5 equal-width bins · count of numeric cells, not scores · ${plural(missing, "nonnumeric cell")} excluded`;
      caption.replaceChildren(
        make("span", "pj-n", reportTag(s.id)),
        document.createTextNode(` ${s.name} · ${counted}.` + (numbers < 12 ? " Too few cells for a distribution; each cell is listed in Bars." : "")),
      );
    }
  }

  function paintCompareFrame(s, b, rows, scale, view) {
    if (!s) return;
    setText(cmp.text, b?.name || "No recovered evaluation");
    setChip(cmp.chip, [reportTag(s.id), s.name, kit.fmtDate(s.publishedAt)]);
    // The caption lane: which report, which evaluation's words, and what the
    // values are. It keeps the Journal's quoted run ("MiniMax M3 · score ·
    // higher is better · source-reported, not independently reproduced").
    if (!caption || !b || view === "distribution") return;
    const withNumber = rows.filter(numeric).length;
    const missing = rows.length - withNumber;
    const text =
      ` ${s.name} · ${b.unit} · ${better(b.direction)} · source-reported, not independently reproduced · ` +
      `${s.publishedAt ? `published ${kit.fmtDate(s.publishedAt)}` : "undated"} · ${plural(rows.length, "model")}` +
      (missing ? ` · ${missing} without a number` : "") +
      (scale?.kind === "none" ? ` · ${scale.caption.toLowerCase()}` : "") +
      ".";
    // The story rewrites its caption on every redraw; write ours over it.
    if (caption.dataset.key === text && caption.firstElementChild?.classList.contains("pj-n")) return;
    caption.dataset.key = text;
    caption.replaceChildren(make("span", "pj-n", reportTag(s.id)), document.createTextNode(text));
  }

  kit.watch("#comparison-chart", decorateChart);

  /* ---- The paired dialog ------------------------------------------------------
     Two evaluations of one report, one point per configuration that has a
     number in both. The axes are independent: each spans this pair's own
     values (the story places them from 8% to 92% of the plot), never from
     zero, so each axis says its evaluation, unit and direction in words, and
     its ticks are nice values at their true places on that span. Points are
     drawn in the provider's ink like the chart's bars, never in amber: a
     point is evidence, not the reader's cursor. */
  const pairedDone = new WeakSet();
  const PLOT_FROM = 0.08, PLOT_SPAN = 0.84;
  const extentOf = (values) => {
    if (!values.length) return [0, 1];
    const lo = Math.min(...values), hi = Math.max(...values);
    return lo === hi ? [lo - 1, hi + 1] : [lo, hi];
  };
  function pairAxis(axis, b, values) {
    const [lo, hi] = extentOf(values);
    const at = (v) => PLOT_FROM + ((v - lo) / (hi - lo)) * PLOT_SPAN;
    const ticks = values.length ? C.niceTicks(lo, hi, 4).filter((t) => t >= lo && t <= hi) : [];
    const scale = own(make("span", `pj-pair-ticks pj-pair-${axis}`));
    scale.setAttribute("aria-hidden", "true");
    for (const tick of ticks) {
      const label = make("span", "", tickLabel(tick));
      label.style.setProperty("--at", `${(at(tick) * 100).toFixed(3)}%`);
      scale.append(label);
    }
    const words = own(make("span", `pj-pair-words pj-pair-${axis}`));
    words.setAttribute("aria-hidden", "true");
    words.append(make("b", "", b?.name || ""), document.createTextNode(` · ${b?.unit || ""} · ${better(b?.direction)}`));
    return { scale, words, lines: ticks.map(at) };
  }
  const gridOf = (direction, positions) =>
    positions.length
      ? `linear-gradient(${direction}, ${positions
          .map((p) => {
            const at = (p * 100).toFixed(3);
            return `transparent calc(${at}% - 0.5px), var(--pj-cmp-spine-ink) calc(${at}% - 0.5px), var(--pj-cmp-spine-ink) calc(${at}% + 0.5px), transparent calc(${at}% + 0.5px)`;
          })
          .join(", ")})`
      : "none";
  function decoratePaired(content) {
    if ($("#dialog-kind")?.dataset.kind !== "paired") return;
    const plot = $(".paired-plot", content);
    if (!plot || pairedDone.has(plot)) return;
    pairedDone.add(plot);
    const bx = bench($("#lab-pair-x", content)?.value);
    const by = bench($("#lab-pair-y", content)?.value);
    // The menus' own words: which axis, its unit and which way is better.
    $$(".pair-choices > label", content).slice(0, 2).forEach((label, i) => {
      const b = i ? by : bx;
      const lead = label.firstChild;
      const text = `${i ? "Y" : "X"} axis · ${b?.unit || ""} · ${better(b?.direction)}`;
      if (b && lead?.nodeType === 3 && lead.nodeValue !== text) lead.nodeValue = text;
    });
    const points = $$(".paired-point[data-left][data-right]", plot).map((point) => ({ point, x: observation(point.dataset.left), y: observation(point.dataset.right) })).filter((p) => p.x && p.y);
    for (const { point, x, y } of points) {
      const m = model(x.modelId);
      if (m) point.style.setProperty("--pj-provider", kit.providerColor?.(m.provider) || "");
      point.setAttribute(
        "aria-label",
        `${m?.name || ""}; X ${bx?.name || ""} ${x.displayValue}${bx ? `, ${spoken(bx)}` : ""}; Y ${by?.name || ""} ${y.displayValue}${by ? `, ${spoken(by)}` : ""}`,
      );
    }
    const ax = pairAxis("x", bx, points.map((p) => p.x.value));
    const ay = pairAxis("y", by, points.map((p) => p.y.value));
    plot.append(ax.scale, ay.scale, ax.words, ay.words);
    plot.style.setProperty("--pj-pair-grid", [gridOf("to right", ax.lines), gridOf("to top", ay.lines)].filter((g) => g !== "none").join(", ") || "none");
  }
  kit.watch("#tool-content", decoratePaired);

  // Chapter 04's horizon is the dimension head's rule (spec §3.6).
  kit.anchor(4, () => {
    const head = $(":scope > .pj-ev-head", chart);
    if (!head || !head.getClientRects().length) return null;
    return restY(compare, head.getBoundingClientRect().bottom - 1);
  });

  /* ---- Arrivals ---------------------------------------------------------------
     The matrix and the chart are redrawn by the story whenever the evidence
     changes, and new marks read in as they come (a new page, a new cohort, a
     new view). On a chapter's arrival the marks already drawn read in again:
     their animations are released for one style pass and started anew. A
     steady redraw (a selection, a sort) never does. */
  let released = 0;
  kit.on(
    "arrive",
    ({ panel, pace } = {}) => {
      if (panel !== context && panel !== compare) return;
      clearTimeout(released);
      for (const p of [context, compare]) p.removeAttribute("data-pj-arriving");
      // A head rebuilt while the chapter was off screen is thinned as it
      // arrives, in every mode, before its first frame.
      if (panel === compare) thinTicks();
      if (kit.motionOff() || pace === "quick") return;
      if (panel === compare) chart.classList.remove("pj-steady");
      if (panel === context) matrix.removeAttribute("data-pj-steady");
      panel.setAttribute("data-pj-rearm", "");
      for (const node of $$(panel === context ? "#matrix td > button" : "#comparison-chart :is(.pj-ev-head, .bars, .spectrum, .distribution, .bar-fill, .hist-rod, .spectrum-dot)", panel))
        void getComputedStyle(node).animationName;
      panel.removeAttribute("data-pj-rearm");
      panel.setAttribute("data-pj-arriving", "");
      released = setTimeout(() => panel.removeAttribute("data-pj-arriving"), 800);
    },
    { replay: true },
  );

  // On a phone the two chapters scroll below the masthead and the chapter
  // strip rather than under them: the panels start where the chrome ends.
  const PHONE = matchMedia("(max-width: 760px)");
  const chromeEnd = () => {
    if (!PHONE.matches) return 0;
    let end = $(".masthead")?.getBoundingClientRect().bottom || 0;
    const strip = $(".side-index")?.getBoundingClientRect();
    if (strip && strip.height > 0 && strip.height < 90 && strip.top < 160) end = Math.max(end, strip.bottom);
    return Math.round(end);
  };
  // ... and they end where the transport begins, so no row ever passes under
  // it. Read from layout (its offset from the bottom plus its height), not
  // from its painted box, so a transport that is sliding in reads at rest.
  const chromeFloor = () => {
    const bar = PHONE.matches && $(".transport");
    if (!bar || !bar.offsetHeight) return 0;
    const style = getComputedStyle(bar);
    if (style.position !== "fixed" || style.display === "none") return 0;
    return Math.round((parseFloat(style.bottom) || 0) + bar.offsetHeight);
  };
  // Wider, a chapter that scrolls (the scanner) runs under the masthead: its
  // pinned table head and its top fade start where the masthead ends.
  const placePanels = () => {
    const end = `${chromeEnd()}px`;
    const floor = `${chromeFloor()}px`;
    const head = `${Math.round($(".masthead")?.getBoundingClientRect().bottom || 64)}px`;
    for (const panel of [context, compare]) {
      if (panel.style.getPropertyValue("--pj-cc-chrome") !== end) panel.style.setProperty("--pj-cc-chrome", end);
      if (panel.style.getPropertyValue("--pj-cc-floor") !== floor) panel.style.setProperty("--pj-cc-floor", floor);
      if (panel.style.getPropertyValue("--pj-cc-head") !== head) panel.style.setProperty("--pj-cc-head", head);
    }
  };
  if ("ResizeObserver" in window) {
    const chrome = new ResizeObserver(() => requestAnimationFrame(placePanels));
    for (const node of [$(".masthead"), $(".side-index"), $(".transport")].filter(Boolean)) chrome.observe(node);
  }
  addEventListener("resize", () => requestAnimationFrame(placePanels), { passive: true });
  kit.on("modules", placePanels, { replay: true });

  // Tick labels that would touch at this width are thinned (their lines
  // stay): the first and last always print, a signed scale's zero too, and
  // an inner label prints when it keeps 9 px clear of its printed
  // neighbours. Measured after layout, never mid-redraw, and only while the
  // chapter is drawn. (A declaration, so the arrival above can call it.)
  function thinTicks() {
    if (!shown(compare)) return;
    const head = $(":scope > .pj-ev-head", chart);
    const labels = head ? $$(".pj-ev-label", head) : [];
    if (labels.length < 3) return;
    for (const label of labels) label.removeAttribute("data-thin");
    const boxes = labels.map((label) => label.getBoundingClientRect());
    if (!boxes.some((box) => box.width)) return;
    const last = labels.length - 1;
    const kept = [0];
    for (let i = 1; i < last; i++) {
      const zero = labels[i].parentElement.hasAttribute("data-zero");
      if (zero || (boxes[i].left >= boxes[kept.at(-1)].right + 9 && boxes[i].right + 9 <= boxes[last].left)) kept.push(i);
    }
    labels.forEach((label, i) => {
      if (i !== last && !kept.includes(i)) label.setAttribute("data-thin", "");
    });
  }
  if ("ResizeObserver" in window) new ResizeObserver(() => requestAnimationFrame(thinTicks)).observe(chart);

  // Reading on: the lane and the phone layout change with the width.
  for (const query of ["(max-width: 1100px)", "(max-width: 760px)"])
    matchMedia(query).addEventListener?.("change", () => {
      laneWidth = readLane();
      for (const head of $$("#matrix tbody td:first-child[data-pj-unit]")) placeGlyph(head);
      const head = $(":scope > .pj-ev-head", chart);
      const unit = head && $(".pj-ev-unit", head);
      if (unit) unit.toggleAttribute("data-hang", hangs(unit.textContent));
      kit.emit("anchors", { act: 4 });
      kit.emit("anchors", { act: 3 });
      placePanels();
    });
  document.fonts?.ready.then(() => {
    widths.clear();
    for (const head of $$("#matrix tbody td:first-child[data-pj-unit]")) placeGlyph(head);
    kit.emit("anchors", { act: 3 });
    kit.emit("anchors", { act: 4 });
    fitPlaneSoon();
  });
})();
