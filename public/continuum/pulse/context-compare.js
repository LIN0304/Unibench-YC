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
        .replace(/\sstyle="[^"]*"/, "")
        // A mark drawn without a fill would paint black, a black square on
        // the dark theme: it takes the text colour like every other mark.
        .replace(/^<svg(?![^>]*\sfill=)/, '<svg fill="currentColor"');
      const initials = provider.split(/\s+/).map((word) => word[0] || "").join("").slice(0, 2).toUpperCase();
      const mark = own(make("i", "pj-logo"));
      mark.setAttribute("aria-hidden", "true");
      // A provider without a mark gets its initials, set as metadata (12 px).
      mark.innerHTML = art || `<span class="pj-logo-initials" data-pj-meta>${initials.replace(/[^A-Z0-9.]/g, "")}</span>`;
      if (!art) mark.dataset.initials = "";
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
  // Beside the story's chapter rail the lane is used only where it starts
  // well clear of the rail: closer, a unit hung there reads as one of the
  // rail's own labels ("02  score ↑"), so every unit leads its line inside
  // the frame instead. The text edge is read from a hidden probe sized by
  // its token, so the rule follows the system layer wherever it moves.
  const RAIL_CLEAR = 48;
  const edgeProbe = own(make("i", "pj-edge-probe"));
  edgeProbe.hidden = true;
  edgeProbe.style.width = "var(--pj-edge)";
  const readLane = () => {
    const lane = parseFloat(kit.token("--hang-lane")) || 0;
    const rail = $(".side-index");
    if (!lane || !rail || document.body.dataset.pjChrome !== "home") return lane;
    const box = rail.getBoundingClientRect();
    // A rail that is not standing at the page's left (hidden, or a strip
    // along the top) leaves the lane free.
    if (!box.width || box.width > 160 || box.left > innerWidth / 3) return lane;
    const edge = parseFloat(getComputedStyle(edgeProbe).width) || 0;
    return edge - lane - box.right >= RAIL_CLEAR ? lane : 0;
  };
  let laneWidth = 0;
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

  // A printed value can carry words after its number ("58.9 Index score",
  // "0.1181 ± 0.0087", "63.8% with tools"). Compare sets them under the
  // number, in the value's own lane, so neither runs into the bar or the
  // name (law 2). The text stays exactly what the report printed.
  const valueParts = (text) => {
    const match = /^(\S+)\s+(\S.*)$/.exec(String(text).trim());
    return match ? [match[1], match[2]] : [String(text).trim(), ""];
  };
  // The lane is 6rem; a cohort whose number or words are wider widens it
  // for every view of that cohort (so the axis stays put between views).
  // Widths come from a canvas in the value's own fonts, no layout read.
  // A tall story screen sets values larger (1.5vh, 17 to 22 px, as
  // 23-context-compare.css does), so the lane is measured at that size.
  const TALL = matchMedia("(min-width: 761px) and (min-height: 1134px)");
  const valueFont = () => {
    const tall = TALL.matches && document.body.classList.contains("cinematic") && !document.body.classList.contains("read-mode");
    return `600 ${tall ? Math.min(22, Math.max(17, innerHeight * 0.015)).toFixed(2) : 17}px ${kit.token("--sans") || "sans-serif"}`;
  };
  const QUALIFIER_FONT = `500 13px ${kit.token("--sans") || "sans-serif"}`;
  const valueWidths = new Map();
  const textWidth = (text, font) => {
    const key = `${font}|${text}`;
    if (!valueWidths.has(key)) {
      if (pen) pen.font = font;
      valueWidths.set(key, pen ? pen.measureText(text).width : text.length * (font === QUALIFIER_FONT ? 7 : 10));
    }
    return valueWidths.get(key);
  };

  // A chapter is drawn while it is current or the handoff shows it (and
  // always in reading mode, where every chapter is in the article's flow);
  // the others skip rendering (content-visibility), so nothing measures them.
  const shown = (panel) =>
    panel.classList.contains("active") || panel.hasAttribute("data-pj-live") || document.body.classList.contains("read-mode");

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
  // The chip reads "[01] · …". A report's name (Compare's chip) is its own
  // span, which the chip sheds where the frame is too narrow to keep it
  // beside the kicker (fitChip); the caption under the chart names the
  // report in every width.
  function setChip(chip, tag, rest, name = "") {
    const key = [tag, name, ...rest].join("|");
    if (chip.dataset.key === key) return;
    chip.dataset.key = key;
    const n = make("span", "pj-n", tag);
    const named = name ? [make("span", "pj-chip-name", ` · ${name}`)] : [];
    chip.replaceChildren(n, ...named, document.createTextNode(` · ${rest.join(" · ")}`));
  }
  const setText = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  // A kicker such as "FinanceBench · Agentic loop" may wrap: each separator
  // is held to the word before it by a no-break space, so no line starts
  // with "·". The name stays one run of text, read as it is written.
  const setKicker = (node, text) => setText(node, text.replace(/ · /g, "\u00a0· "));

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
  cx.head.append(edgeProbe);
  laneWidth = readLane();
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
  // On a phone the key reads first, inside the frame just above the table.
  // At the chapter's foot it would stand between the table's last row and
  // the last action, and a short phone cannot show those two together
  // (pulse-experience). Wider, it keeps the foot beside "Save selected
  // evidence". It holds words only, so moving it moves no focus stop.
  const PHONE_KEY = matchMedia("(max-width: 760px)");
  const placeKey = () => {
    if (!key || !baseline || !matrix.parentElement) return;
    if (PHONE_KEY.matches) {
      if (key.nextElementSibling !== matrix) matrix.before(key);
    } else if (key.parentElement !== baseline) baseline.prepend(key);
  };
  placeKey();
  PHONE_KEY.addEventListener?.("change", placeKey);

  // The band under the matrix holds the selected cell's conditions, so the
  // numbers are read with the terms they were measured under.
  const plane = own(surface(make("section", "pj-cx-plane")));
  plane.setAttribute("data-pj-quiet", "");
  plane.setAttribute("aria-labelledby", "pj-cx-plane-head");
  plane.innerHTML =
    `<p class="pj-cx-plane-head" id="pj-cx-plane-head"></p><p class="pj-cx-plane-conditions"></p>` +
    `<p class="pj-cx-plane-go"><a class="pj-cx-plane-link" target="_top">Open in Model scores ↗</a></p>`;
  shell?.after(plane);
  // The plane is the first thing to give way when the chapter is short: it
  // shrinks before the table does. What no longer shows whole is hidden
  // rather than cut (law 1: crop only ground): first the conditions, which
  // leaves the cell's line and its link, then the whole plane. Hiding keeps
  // every box where it was, so the next measure reads the same room. It is
  // measured after layout (a resize, or the frame after new words), never
  // mid-redraw.
  // The chapter's own link ("Open this cell in Model scores") opens the same
  // cell. While it is on screen the plane's link would be a second way to
  // one place, so the plane gives way to it and keeps its words.
  const goesTo = (a) => {
    try {
      const url = new URL(a.getAttribute("href") || "", location.href);
      return `${url.pathname}|${url.searchParams.get("view")}|${url.searchParams.get("observation")}`;
    } catch {
      return "";
    }
  };
  const placeLink = () => {
    const go = $(".pj-cx-plane-go", plane);
    const link = $(".pj-cx-plane-link", plane);
    if (!go || !link) return;
    const target = link.getAttribute("href") ? goesTo(link) : "";
    const twin = Boolean(target) && $$("a.pj-open", context).some((a) => goesTo(a) === target && a.getClientRects().length > 0 && getComputedStyle(a).visibility !== "hidden");
    if (go.hidden !== twin) go.hidden = twin;
  };
  // Brief, the cell's line takes the plane's whole width beside its link
  // (23-context-compare.css), so it keeps one line where the band has room
  // for one: it is measured in that layout, after the whole plane is
  // measured in its own.
  const fitPlane = () => {
    placeLink();
    const set = (fit) => {
      if ((plane.dataset.pjFit || "") === fit) return;
      if (fit) plane.dataset.pjFit = fit;
      else delete plane.dataset.pjFit;
    };
    // "cut" hides the words but keeps the whole plane's layout.
    if (plane.dataset.pjFit === "brief") set("cut");
    const room = plane.clientHeight;
    if (room > 0 && plane.scrollHeight <= room + 1) return set("");
    set("brief");
    const lead = Math.max($(".pj-cx-plane-head", plane)?.offsetHeight || 0, $(".pj-cx-plane-go", plane)?.offsetHeight || 0);
    set(room > 0 && lead <= room + 1 ? "brief" : "cut");
  };
  // The rows are measured a frame later than the plane: growing them moves
  // the plane, and a layout change inside its own observer would be one
  // more pass than the frame allows.
  let fitting = 0;
  const fitPlaneSoon = () => {
    cancelAnimationFrame(fitting);
    fitting = requestAnimationFrame(() => {
      fitPlane();
      growRows();
    });
  };
  if ("ResizeObserver" in window)
    new ResizeObserver(() => {
      fitPlane();
      fitPlaneSoon();
    }).observe(plane);
  // A new width or height measures the spare height afresh, from rows of
  // their own height.
  addEventListener(
    "resize",
    () => {
      grownFor = "";
      ungrow();
      fitPlaneSoon();
    },
    { passive: true },
  );

  // A tall screen leaves height spare under the conditions. The page's rows
  // take it, at most 20 px each (up to 32 px on a screen taller than
  // 900 px, 2.2% of its height), and only where the plane would still show
  // every word of the longest conditions on this page (24 px stay between
  // the plane and the key). The growth is decided once per page and screen,
  // never per selection: choosing another cell of the page never moves a
  // row, so a row never jumps from under the pointer that chose it. It is
  // measured from the rows' own height and the layout's offsets (an arrival
  // that is still sliding in reads at rest), and the plane's words are the
  // page's longest only for the measure, in the same task, so no frame ever
  // shows them. Only the story's own layout on a wide screen, never a phone,
  // the article or the scanner.
  const WIDE = matchMedia("(min-width: 761px)");
  const growMax = () => Math.round(Math.min(32, Math.max(20, innerHeight * 0.022)));
  const GROW_KEEP = 24;
  // Rows at their tallest can still leave a band on a very tall screen
  // (2560×1440, a tablet held upright). The key then follows the plane
  // rather than standing at the chapter's foot with the band between them:
  // a key belongs beside what it keys, and the spare height is left at the
  // chapter's foot, as the end of the page. The plane keeps the height of
  // the page's longest conditions, so no selection ever moves the key.
  const CX_HUG_FROM = 40;
  const conditionsOf = (o) => String(o?.conditions || "").trim() || "No conditions recorded for this cell.";
  const planeHeadOf = (o) => `${reportTag(o.sourceId)} ${source(o.sourceId)?.name || ""} · ${bench(o.benchmarkId)?.name || ""} · ${model(o.modelId)?.name || ""}`;
  let grownFor = "";
  function growRows() {
    if (!shell || !baseline || !shown(context) || context.hasAttribute("data-pj-scan")) return;
    const cells = $$("tbody td > button[data-ob]", matrix);
    const rows = $$("tbody tr", matrix).length;
    if (!cells.length || !rows) return;
    const story = WIDE.matches && document.body.classList.contains("cinematic") && !document.body.classList.contains("read-mode");
    const key = `${cells.map((b) => b.dataset.ob).join(" ")}|${innerWidth}x${innerHeight}|${story}`;
    if (key === grownFor) return;
    grownFor = key;
    ungrow();
    if (!story) return;
    // Room is kept for the plane whether or not a cell is chosen yet, so
    // the first choice moves nothing either.
    const observations = cells.map((b) => observation(b.dataset.ob)).filter(Boolean);
    const longest = (pick) => observations.map(pick).reduce((a, t) => (t.length > a.length ? t : a), "");
    const head = $(".pj-cx-plane-head", plane);
    const conditions = $(".pj-cx-plane-conditions", plane);
    const kept = [[...head.childNodes], conditions.textContent, plane.hidden];
    plane.hidden = false;
    head.textContent = longest(planeHeadOf);
    conditions.textContent = longest(conditionsOf);
    const need = (parseFloat(getComputedStyle(plane).marginTop) || 0) + plane.scrollHeight;
    head.replaceChildren(...kept[0]);
    conditions.textContent = kept[1];
    plane.hidden = kept[2];
    // The chapter is a column of fixed height: the frame, the plane, then
    // the key at its foot. The rows may take what that column leaves over
    // with every part at its own height. A grown row sets its name level
    // with its values, so it gains more than its cells' growth: each growth
    // tried is measured as laid out, and the largest that fits is kept.
    const foot = context.clientHeight - (parseFloat(getComputedStyle(context).paddingBottom) || 0);
    const fits = () => foot - (shell.offsetTop + shell.offsetHeight) - need - GROW_KEEP - baseline.offsetHeight >= 0;
    if (!fits()) return;
    const natural = parseFloat(getComputedStyle(cells[0]).minHeight) || 0;
    const set = (grow) => {
      matrix.style.setProperty("--pj-cx-grow", `${grow}px`);
      matrix.style.setProperty("--pj-cx-cell", `${natural + grow}px`);
      matrix.setAttribute("data-pj-grow", "");
    };
    let lo = 0, hi = growMax();
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      set(mid);
      if (fits()) lo = mid;
      else hi = mid - 1;
    }
    if (lo) set(lo);
    else ungrow();
    const band = foot - (shell.offsetTop + shell.offsetHeight) - need - GROW_KEEP - baseline.offsetHeight;
    if (band <= CX_HUG_FROM) return;
    // Set on the chapter, so the key under the plane reads it too: a plane
    // with no cell on this page is out of the flow (the page's [hidden]
    // rule wins), and the key then keeps the plane's whole footprint.
    const gap = parseFloat(getComputedStyle(plane).marginTop) || 0;
    context.style.setProperty("--pj-cx-plane-room", `${Math.ceil(need - gap)}px`);
    context.style.setProperty("--pj-cx-plane-foot", `${Math.ceil(need)}px`);
    context.setAttribute("data-pj-hug", "");
  }
  function ungrow() {
    if (context.hasAttribute("data-pj-hug")) {
      context.removeAttribute("data-pj-hug");
      context.style.removeProperty("--pj-cx-plane-room");
      context.style.removeProperty("--pj-cx-plane-foot");
    }
    if (!matrix.hasAttribute("data-pj-grow")) return;
    matrix.removeAttribute("data-pj-grow");
    matrix.style.removeProperty("--pj-cx-grow");
    matrix.style.removeProperty("--pj-cx-cell");
  }

  function paintContextFrame(state) {
    const s = source(state.report);
    if (!s) return;
    const cells = (index.bySource.get(s.id) || []).length;
    setKicker(cx.text, s.name);
    setChip(cx.chip, reportTag(s.id), [kit.fmtDate(s.publishedAt), plural(cells, "cell")]);
    const o = observation(state.cell);
    const b = o && bench(o.benchmarkId);
    const m = o && model(o.modelId);
    const head = $(".pj-cx-plane-head", plane);
    const conditions = $(".pj-cx-plane-conditions", plane);
    const link = $(".pj-cx-plane-link", plane);
    // The plane annotates a cell on screen. Once the reader pages the
    // matrix past the chosen cell, the head above still names it, but the
    // band would describe a row that is not there: it steps aside (keeping
    // its room, so nothing moves) until that page, or a cell on this one, is
    // chosen again.
    const onPage = Boolean(o) && $$("tbody td > button[data-ob]", matrix).some((button) => button.dataset.ob === o.id);
    if (plane.hidden !== !onPage) plane.hidden = !onPage;
    if (!onPage) return;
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
      // The plane's head names the cell, so its link says only where it
      // goes: its words never repeat the chapter link's ("Open this cell in
      // Model scores") while both are on screen. Its name starts with those
      // words and then names the cell.
      link.setAttribute("aria-label", `Open in Model scores: ${m?.name || ""} · ${b?.name || ""}`);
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
      // Words printed after a number ("1,747.8 Elo", "58.9 Index score",
      // "60.1 ± 0.54") are set as Compare sets them: after the number, or
      // under it where the column is narrow, in the qualifier's quieter
      // type, so the number keeps its size and a row keeps two lines at
      // most. The cell's text stays exactly what the report printed. The
      // story's own text node keeps the number (an edit, not a new node),
      // so the core still reads a redraw of the same page as steady.
      const [number, words] = valueParts(o.displayValue);
      const text = [...button.childNodes].find((node) => node.nodeType === 3 && node.nodeValue.trim());
      if (words && text && text.nodeValue.trim() === String(o.displayValue).trim()) {
        text.nodeValue = number;
        text.after(own(make("span", "pj-cx-q", ` ${words}`)));
      }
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

  // Every value reads whole in its column. A column is never narrower than
  // the page's widest printed number (or the words after it, which may set
  // under it) and the longest word of a column head. Where the frame cannot
  // give every column that much (a tablet, a report with seven
  // configurations), the table scrolls sideways under a sticky evaluation
  // column and fades at the far edge, as it does on a phone (the dashboard's
  // Every score treatment), rather than setting values into one another
  // (law 2) or cutting the last head at the frame (law 1). Its unit glyphs
  // then lead their names' second line, as below 1101 px, so nothing hangs
  // where the rows scroll past. Widths come from a canvas in the cells' own
  // fonts; only the table's room is read, by a ResizeObserver.
  const HEAD_FONT = `540 13px ${kit.token("--sans") || "sans-serif"}`;
  const COL_MIN = 64;
  // A head's name, without its logo's initials (a provider with no mark
  // prints them inside the logo, which leads the name).
  const headName = (th) => {
    const mark = $(".pj-logo, .pj-dot", th);
    return mark ? th.textContent.slice(mark.textContent.length) : th.textContent;
  };
  let tableRoom = 0;
  let matrixWide = false;
  let fittedTable = null;
  function fitColumns(table) {
    const heads = $$("thead th", table).slice(1);
    const font = valueFont();
    const SIDES = 16 + 6; // the value's sides in its button, and the cell's
    // `part`: the wider of a number and the words after it, which may set
    // under it in the qualifier's type (decorateCell); `whole`: the widest
    // value on one line.
    let part = 0;
    let whole = 0;
    for (const button of $$("tbody td > button[data-ob]", table)) {
      const o = observation(button.dataset.ob);
      if (!o) continue;
      if (!numeric(o)) {
        // A missing cell's words ("Not reported" beside a raw "null" or a
        // dash) keep one line under its mark; the report's own longer text
        // ("Not numerically labeled") wraps a word at a time.
        const state = C.cellState(o);
        const said = bareToken(o.displayValue) ? [C.cellStateLabel(state, o.displayValue)] : String(o.displayValue).split(/\s+/);
        for (const words of said) part = Math.max(part, textWidth(words, QUALIFIER_FONT) + 8 + 6 - SIDES);
        continue;
      }
      const [number, words] = valueParts(o.displayValue);
      const n = textWidth(number, font);
      const q = words ? textWidth(words, QUALIFIER_FONT) : 0;
      part = Math.max(part, n, q);
      whole = Math.max(whole, n + (words ? 6 + q : 0));
    }
    // A head's narrowest width that sets its name in `lines` lines at most
    // (it breaks at spaces; its logo leads the first word).
    const SPACE = textWidth(" ", HEAD_FONT);
    const headFits = (th, lines) => {
      const name = headName(th);
      const sizes = name.trim().split(/\s+/).filter(Boolean).map((word, i) => textWidth(word, HEAD_FONT) + (i ? 0 : 23));
      if (!sizes.length) return COL_MIN;
      const all = sizes.reduce((sum, size) => sum + size, 0) + SPACE * (sizes.length - 1);
      const count = (w) => {
        let n = 1, at = 0;
        for (const size of sizes) {
          if (at && at + SPACE + size > w) (n += 1), (at = size);
          else at = at ? at + SPACE + size : size;
        }
        return n;
      };
      let w = Math.max(...sizes);
      while (w < all && count(w) > lines) w += 4;
      return Math.ceil(Math.min(w, all) + 12 + 4);
    };
    const value = (text) => Math.max(COL_MIN, Math.ceil(text + SIDES + 4));
    // A phone's held column is 132 px and the frame's 12 px padding, which
    // the table runs through to the border (23-context-compare.css).
    const ideal = PHONE_KEY.matches ? 132 + 12 : Math.round(Math.min(230, Math.max(150, tableRoom * 0.32)));
    // The table's width where it fits: its room (a phone keeps 520 px).
    const base = Math.max(tableRoom, PHONE_KEY.matches ? 520 : 0);
    const three = heads.map((th) => headFits(th, 3));
    // A table that scrolls keeps scrolling until it fits with 16 px to
    // spare: its rows' new height can take away or give back the matrix's
    // own scrollbar, which must not flip the layout back and forth. A new
    // page or report is decided afresh.
    const slack = matrixWide && table === fittedTable ? 16 : 0;
    fittedTable = table;
    // On a wide screen the evaluation column gives back up to a fifth of
    // its width (never below 150 px) before the table scrolls: a table a
    // few pixels too wide fits whole rather than fading a column out for
    // those pixels. The width it keeps for a value column, or 0 where even
    // its least leaves the table too wide.
    const floor = PHONE_KEY.matches ? ideal : Math.max(150, Math.round(ideal * 0.8));
    const firstFor = (column) => {
      if (!(tableRoom > 0)) return 0;
      const left = Math.floor(base - slack + 0.5 - three.reduce((sum, h) => sum + Math.max(column, h), 0));
      return left >= ideal ? ideal : left >= floor ? left : 0;
    };
    // Each value on one line where the frame holds that; else its words
    // under it where that fits; and where the table scrolls in any case,
    // each value on one line again, unless one would take a very wide column
    // ("58.9 Index score" sets "Index score" under its number).
    const one = value(Math.max(whole, part));
    const some = value(part);
    const column = firstFor(one) ? one : firstFor(some) || one > 128 ? some : one;
    const wide = tableRoom > 0 && !firstFor(column);
    const first = firstFor(column) || ideal;
    // Where it fits, the columns share the room equally, and only a column
    // whose head needs more than its share (three lines at most) keeps its
    // own width. A table that scrolls gives every column its own width, its
    // head in two lines at most: a long configuration name no longer sets
    // the whole head row five lines tall.
    const needs = heads.map((th, i) => Math.max(column, wide ? headFits(th, 2) : three[i]));
    const fixed = needs.map(() => wide);
    let share = 0;
    for (let free = needs.length; !wide && free; ) {
      const taken = needs.reduce((sum, n, i) => sum + (fixed[i] ? n : 0), 0);
      share = (base - first - taken) / free;
      const over = needs.findIndex((n, i) => !fixed[i] && n > share + 0.5);
      if (over < 0) break;
      fixed[over] = true;
      free--;
    }
    const widths = needs.map((n, i) => (fixed[i] ? n : share));
    heads.forEach((th, i) => {
      const w = fixed[i] ? `${needs[i]}px` : "";
      if (th.style.width !== w) th.style.width = w;
    });
    // Where a column cannot hold the page's widest value on one line, every
    // value's words set under it, so a row reads alike across its cells.
    const stack = Math.min(...widths) < one;
    if (matrix.hasAttribute("data-pj-stack") !== stack) matrix.toggleAttribute("data-pj-stack", stack);
    const least = `${first + needs.reduce((sum, w) => sum + w, 0)}px`;
    for (const [name, v] of [["--pj-cx-first", `${first}px`], ["--pj-cx-min", least]])
      if (matrix.style.getPropertyValue(name) !== v) matrix.style.setProperty(name, v);
    // A missing cell's words ("null · Not reported") stay on its mark's line
    // where the column holds them, and otherwise take their own line.
    for (const button of $$("tbody td > button[data-ob]", table)) {
      const o = observation(button.dataset.ob);
      if (!o || numeric(o) || !bareToken(o.displayValue)) continue;
      const token = String(o.displayValue).trim();
      const words = `· ${C.cellStateLabel(C.cellState(o), o.displayValue)}`;
      // The mark, the report's token and the words, 5 px apart, inside the
      // button's and the cell's sides.
      const need = 12 + 5 + (token ? textWidth(token, QUALIFIER_FONT) + 5 : 0) + textWidth(words, QUALIFIER_FONT) + 8 + 6 + 2;
      const split = need > (widths[button.parentElement.cellIndex - 1] || COL_MIN);
      if (button.hasAttribute("data-pj-split") !== split) button.toggleAttribute("data-pj-split", split);
    }
    if (wide !== matrixWide) {
      matrixWide = wide;
      matrix.toggleAttribute("data-pj-wide", wide);
      for (const head of $$("tbody td:first-child[data-pj-unit]", table)) placeGlyph(head);
    }
  }
  // The table's room: the matrix's content box (its reach into the hang lane
  // is padding), which neither the reach nor the table's own width changes.
  if ("ResizeObserver" in window)
    new ResizeObserver(([entry]) => {
      const room = Math.round(entry.contentRect.width);
      if (room === tableRoom || !room) return;
      tableRoom = room;
      const table = $("table", matrix);
      if (table) fitColumns(table);
    }).observe(matrix);

  function decorateMatrix() {
    const state = app.getState();
    paintContextFrame(state);
    const table = $("table", matrix);
    if (!table) return;
    // A narrow screen scrolls the table sideways under its fade.
    if (table.dataset.pjAxis !== "x") table.dataset.pjAxis = "x";
    fitColumns(table);
    watchTable(table);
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
      if (!decorated.has(th)) {
        decorated.add(th);
        const m = modelByName.get(th.textContent.trim());
        if (m) th.prepend(logo(m.provider));
        bindRuns(th);
      }
    });
    // The hung unit prints on every row; one that repeats the row above is
    // set back in the muted ink, so a run of six "score ↑" reads as one
    // column and a change of unit stands out.
    let above = "";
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
      const ditto = head.dataset.pjUnit === above;
      if (head.hasAttribute("data-pj-ditto") !== ditto) head.toggleAttribute("data-pj-ditto", ditto);
      above = head.dataset.pjUnit;
    }
    // A page of another length leaves another spare height (measured after
    // layout, never mid-redraw).
    if (shown(context)) fitPlaneSoon();
  }
  // A configuration's head breaks only at its spaces. Its logo and first
  // word keep one run, and so does a hyphenated word ("GPT-5.6",
  // "Flash-Lite"), which a balanced two-line head would otherwise break
  // after its hyphen ("GPT- / 5.6 Sol"). fitColumns already sizes every
  // column to its longest run, so a run never overflows its column. The
  // head's text stays exactly the configuration's name.
  function bindRuns(th) {
    const mark = $(":scope > :is(.pj-logo, .pj-dot)", th);
    const name = headName(th);
    let lead = Boolean(mark);
    const parts = name.split(/(\s+)/).filter(Boolean).map((piece) => {
      if (/^\s+$/.test(piece)) return document.createTextNode(piece);
      if (!lead && !piece.includes("-")) return document.createTextNode(piece);
      const run = make("span", "pj-cx-run");
      if (lead) run.append(mark);
      lead = false;
      run.append(piece);
      return run;
    });
    th.replaceChildren(...parts);
  }
  // Hang the unit in the lane when it fits; otherwise it leads the row's
  // note line. Lower-is-better also says so in words, and a row without a
  // scale says why. The row head's own text stays exactly the evaluation's
  // name (the essay's test reads it), so these are drawn by CSS from data.
  function placeGlyph(head) {
    const hang = !matrixWide && hangs(head.dataset.pjUnit || "");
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
  // Scrolled to its sideways end, the table rests on a column's edge: a
  // little ground after the last column brings the next column boundary
  // to the held column's hairline, so no sliver of a cut value ("d" of
  // "Not reported", a track's stub) is left standing beside it. The ground
  // is the table's own end margin, which moves no box (no observer hears
  // it) and is measured afresh with each layout.
  const END_GROUND = 10; // a cell's 3 px side and its button's 8 px, less a pixel
  const alignEnd = () => {
    const table = $("table", matrix);
    const row = table?.tHead?.rows[0];
    if (!row) return;
    const now = parseFloat(table.style.marginRight) || 0;
    const span = matrix.scrollWidth - now - matrix.clientWidth;
    let tail = 0;
    if (span > 2 && row.cells.length > 1) {
      // At no scroll the first configuration starts at the hairline, so a
      // column's distance from it is the scroll that brings it there
      // (measured between columns that never stick sideways). A column
      // whose cut would fall in its own side ground (its cell's and its
      // button's padding) passes under with no mark or word cut, so it
      // needs no tail.
      const from = row.cells[1].offsetLeft;
      const edges = [...row.cells].slice(1).map((th) => th.offsetLeft - from);
      const past = edges.filter((at) => at <= span + 0.5).pop() ?? 0;
      const next = edges.find((at) => at > span + 0.5);
      if (span - past > END_GROUND && next !== undefined) tail = Math.round(next - span);
    }
    const want = tail ? `${tail}px` : "";
    if (table.style.marginRight !== want) table.style.marginRight = want;
  };
  // Both of the matrix's fades (this sideways one and the core's foot fade,
  // kit markOverflow) are read on its scroll events. A new report or page
  // is a new table, laid out afresh here (fitColumns, the wide layout,
  // growRows) after the core has read the old one, and often in a matrix
  // box of the same size, so nothing would read them again: a table that
  // now scrolls would cut a column or a row flat at the frame with no cue
  // (law 1), and one that no longer scrolls would keep a fade over nothing.
  // So the table's own size is watched, as well as the box's, and a change
  // of either asks both readers again through the scroll listeners they
  // already have, in the frame the new layout lands (a resize observer runs
  // after layout and before paint). The event does not bubble, and no other
  // listener hears it.
  const remark = () => {
    alignEnd();
    matrix.dispatchEvent(new Event("scroll"));
  };
  const tableSize = "ResizeObserver" in window ? new ResizeObserver(remark) : null;
  let watchedTable = null;
  const watchTable = (table) => {
    if (!tableSize || table === watchedTable) return;
    if (watchedTable) tableSize.unobserve(watchedTable);
    watchedTable = table;
    if (table) tableSize.observe(table);
  };
  if ("ResizeObserver" in window) new ResizeObserver(remark).observe(matrix);
  // A cell the keyboard reaches lands clear of what covers the matrix's
  // edges: the held evaluation column and the sticky heads, and the fades
  // at the far edge and the foot while more waits there. Chromium's own
  // focus scroll leaves a cell that is already partly in view where it is
  // (and judges that without the scroll padding), so a value and its focus
  // ring could sit half under the fade or past the edge. The cell is
  // brought clear once the browser's scroll is done, with no glide: it is
  // the reader's own step, not an arrival. Only for the keyboard: a cell
  // the pointer chose never moves from under it.
  const RING = 4; // the focus ring's 2 px outline and its 2 px offset
  const FADE_Y = 36;
  const bringClear = (button) => {
    if (!matrix.contains(button) || document.activeElement !== button || !button.matches(":focus-visible")) return;
    const room = matrix.getBoundingClientRect();
    const left = room.left + matrix.clientLeft;
    const top = room.top + matrix.clientTop;
    const box = button.getBoundingClientRect();
    const held = $("tbody tr > td:first-child", matrix);
    const head = $("thead", matrix);
    // Sideways: only where the table scrolls that way (the evaluation
    // column is held only then).
    const spanX = matrix.scrollWidth - matrix.clientWidth;
    let dx = 0;
    if (spanX > 2) {
      const FADE_X = parseFloat(getComputedStyle(matrix).getPropertyValue("--pj-cx-fade")) || 40;
      const from = held && getComputedStyle(held).position === "sticky" ? held.getBoundingClientRect().right : left;
      const end = left + matrix.clientWidth;
      if (box.left - RING < from) dx = box.left - RING - from;
      else if (box.right + RING > end - (matrix.scrollLeft < spanX - 2 ? FADE_X : 0))
        // Scrolled to the table's end, no fade is drawn, so the end will do.
        dx = Math.min(box.right + RING - (end - FADE_X), spanX - matrix.scrollLeft);
    }
    const spanY = matrix.scrollHeight - matrix.clientHeight;
    let dy = 0;
    if (spanY > 2) {
      const from = head && getComputedStyle(head.rows[0]?.cells[0] || head).position === "sticky" ? head.getBoundingClientRect().bottom : top;
      const end = top + matrix.clientHeight;
      if (box.top - RING < from) dy = box.top - RING - from;
      else if (box.bottom + RING > end - (matrix.scrollTop < spanY - 2 ? FADE_Y : 0))
        dy = Math.min(box.bottom + RING - (end - FADE_Y), spanY - matrix.scrollTop);
    }
    if (dx || dy) matrix.scrollTo({ left: matrix.scrollLeft + dx, top: matrix.scrollTop + dy, behavior: "instant" });
  };
  matrix.addEventListener("focusin", (event) => {
    const button = event.target instanceof Element ? event.target.closest("td > button") : null;
    if (button) requestAnimationFrame(() => bringClear(button));
  });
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

  // Which view the frame shows, as an attribute on the chapter that its
  // rules read (the key, the pager and the plane step aside for the
  // scanner). A :has() over the whole chapter would be matched again on
  // every change inside it; this changes once per switch.
  const markView = () => {
    const scan = Boolean(scanner && !scanner.hidden);
    if (context.hasAttribute("data-pj-scan") !== scan) context.toggleAttribute("data-pj-scan", scan);
    if (!scan) fitPlaneSoon();
  };
  if (scanner) new MutationObserver(markView).observe(scanner, { attributes: true, attributeFilter: ["hidden"] });
  markView();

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
  // and the chart's width to glide the next sort; it reads them again here
  // (otherwise the first sort after arriving would find a stale width and
  // skip its glide).
  kit.remeasure?.(chart);
  const cmp = frameHead("pj-cmp");
  frame.prepend(cmp.head);
  // The unit and direction in words for every mark the chart draws. The
  // dimension head is aria-hidden (its glyphs and ticks are decoration), so
  // each row, dot and bin points here with aria-describedby (spec §1.7).
  const cmpWords = own(make("span", "sr-only"));
  cmpWords.id = "pj-cmp-words";
  cmp.head.append(cmpWords);
  const describe = (node) => {
    if (node.getAttribute("aria-describedby") !== cmpWords.id) node.setAttribute("aria-describedby", cmpWords.id);
  };
  if (bottom) {
    surface(bottom);
    bottom.setAttribute("data-pj-quiet", "");
  }

  // The frame's floor reads the selected row's conditions, as Context's
  // band does, so "Select a mark to inspect the conditions" is answered in
  // place. It lies on the ground under the last row (or the figure, or the
  // plot) and is shown only where it stands clear under every mark with
  // nothing scrolled: it never moves a row or makes the chart scroll, and
  // what does not fit whole is hidden, never cut (law 1). Only for a cell
  // of the cohort on screen, and only in the story's own layout on a wide
  // screen (a phone reads conditions in the inspector). Words only: the
  // links to this cohort are the chapter's and the transport's.
  const cmpPlane = own(surface(make("section", "pj-cmp-plane")));
  cmpPlane.setAttribute("data-pj-quiet", "");
  cmpPlane.setAttribute("aria-labelledby", "pj-cmp-plane-head");
  cmpPlane.innerHTML = `<p class="pj-cmp-plane-head" id="pj-cmp-plane-head"></p><p class="pj-cmp-plane-conditions"></p>`;
  cmpPlane.hidden = true;
  frame.append(cmpPlane);
  const PLANE_GAP = 20; // the last mark's foot to the plane's top
  const FEW_IN_BARS = " Too few cells for a distribution; each cell is listed in Bars.";
  const FEW_LISTED = " Too few cells for a distribution; each cell is named under its bin.";
  // The plane names a cell only where the view draws that cell: Bars draws
  // every row (a missing one as its words), and a cohort with no number
  // lists every cell. Spectrum and Distribution draw numbers only, so a
  // cell without one has no mark there, and its conditions would read as
  // belonging to a dot or a rod that is someone else's. Distribution names
  // a cell only in its bins' lists, so there the plane also waits for those
  // lists to show the cell (fitCompare).
  const drawnIn = (view, o) => view === "bars" || view === "empty" || numeric(o);
  const cmpPlaneHead = (s, b, o) => [
    make("span", "pj-n", reportTag(s.id)),
    document.createTextNode(` ${s.name} · ${b.name} · `),
    make("b", "", model(o.modelId)?.name || ""),
  ];
  function paintCmpPlane(s, b, rows, view) {
    const o = observation(app.getState().cell);
    const mine = s && b && o && rows.some((row) => row.id === o.id) && drawnIn(view, o) ? o : null;
    const key = mine ? `${mine.id}|${s.id}|${b.id}|${view}` : "";
    if ((cmpPlane.dataset.view || "") !== view) cmpPlane.dataset.view = view;
    if ((cmpPlane.dataset.key || "") === key) return;
    if (!mine) {
      delete cmpPlane.dataset.key;
      cmpPlane.hidden = true;
      return;
    }
    cmpPlane.dataset.key = key;
    $(".pj-cmp-plane-head", cmpPlane).replaceChildren(...cmpPlaneHead(s, b, mine));
    $(".pj-cmp-plane-conditions", cmpPlane).textContent = conditionsOf(mine);
  }
  // The plane's top at rest: from the frame's floor and the plane's own
  // height (layout, not its painted box, so a plane still printing in reads
  // where it will rest).
  const planeTop = () =>
    frame.getBoundingClientRect().bottom -
    (parseFloat(getComputedStyle(frame).borderBottomWidth) || 0) -
    (parseFloat(getComputedStyle(cmpPlane).bottom) || 0) -
    cmpPlane.offsetHeight;
  // Where the plane would stand with the longest words among these cells
  // (the longest model name and conditions): the room it is kept, so the
  // plane shows whole for any of them. Its own words are put back in the
  // same task, so no frame ever shows the measure. The plane lies over the
  // frame's floor, out of the rows' flow, so its words never move a row:
  // `during` reads the rows in the same layout as the plane, which saves
  // the page a forced layout per read.
  function longestPlaneTop(observations, during) {
    const s = source(app.getState().report);
    const b = bench(app.getState().metric);
    if (!s || !b || !observations.length) return NaN;
    const longest = (pick) => observations.map(pick).reduce((a, t) => (t.length > a.length ? t : a), "");
    const head = $(".pj-cmp-plane-head", cmpPlane);
    const conditions = $(".pj-cmp-plane-conditions", cmpPlane);
    const kept = [[...head.childNodes], conditions.textContent, cmpPlane.hidden];
    cmpPlane.hidden = false;
    const named = observations.reduce((a, o) => ((model(o.modelId)?.name || "").length > (model(a.modelId)?.name || "").length ? o : a));
    head.replaceChildren(...cmpPlaneHead(s, b, named));
    conditions.textContent = longest(conditionsOf);
    const top = planeTop();
    during?.();
    head.replaceChildren(...kept[0]);
    conditions.textContent = kept[1];
    cmpPlane.hidden = kept[2];
    return top;
  }
  // A spectrum is held in the middle of the frame, and so is a small
  // distribution (its rods with the lists of cells under them). Where the
  // frame has the height, the middle is taken above the plane's room (kept
  // for the cohort's longest conditions), so the figure and the plane both
  // show whole; a selection, whose plane may be shorter, never moves a dot
  // or a rod. The room is measured once per view, cohort and screen, and
  // given back wherever the figure would make the chart scroll with it. It
  // is settled in the task that draws (before the figure is measured, once
  // it is laid out, and as the plane is placed), so every pass decides
  // alike. A distribution whose lists do not show names no cell, so it
  // shows no plane and keeps no room.
  let roomFor = "";
  let roomPx = 0;
  // A box's content foot: where its last child may end.
  const contentFoot = (node) =>
    node.getBoundingClientRect().top + node.clientTop + node.clientHeight - (parseFloat(getComputedStyle(node).paddingBottom) || 0);
  function keepRoom(story) {
    const keep = (px) => {
      const value = px ? `${px}px` : "";
      if (chart.style.getPropertyValue("--pj-cmp-room") !== value) {
        if (value) chart.style.setProperty("--pj-cmp-room", value);
        else chart.style.removeProperty("--pj-cmp-room");
      }
      if (chart.hasAttribute("data-pj-room") !== Boolean(px)) chart.toggleAttribute("data-pj-room", Boolean(px));
    };
    // A small distribution is held in the middle of the frame in the
    // story's layout, its lists with it, only above a kept room: without
    // one it stays under its head, where the plane has the most room under
    // it. With no lists on screen it names no cell and shows no plane, so it
    // is held in the middle of the whole frame.
    const hold = (value) => {
      if ((chart.dataset.pjHold || "") === value) return;
      if (value) chart.dataset.pjHold = value;
      else delete chart.dataset.pjHold;
    };
    const spectrum = $(":scope > .spectrum", chart);
    const few = !spectrum && $(":scope > .distribution[data-pj-few]", chart);
    const lists = few && $(":scope > .pj-dist-cells", chart);
    if (!story || !(spectrum || few)) {
      hold("");
      return keep(0);
    }
    if (few && (!lists || lists.hidden)) {
      hold("plot");
      return keep(0);
    }
    const figure = spectrum || chart;
    const key = `${spectrum ? "spectrum" : "distribution"}|${cohortNow}|${innerWidth}x${innerHeight}`;
    if (key !== roomFor) {
      roomFor = key;
      keep(0);
      const numbers = cohortOf(...cohortNow.split("|")).filter(numeric);
      const top = longestPlaneTop(numbers);
      roomPx = Number.isFinite(top) ? Math.max(0, Math.ceil(contentFoot(figure) - top + PLANE_GAP)) : 0;
    }
    keep(roomPx);
    // Given back where the figure would make the chart scroll with it.
    if (roomPx && chart.scrollHeight > chart.clientHeight + 1) keep(0);
    if (few) hold(chart.hasAttribute("data-pj-room") ? "lists" : "");
  }
  // A short cohort on a tall screen: its rows share the height above the
  // frame's floor, up to about 9% of the screen's height each (96 px at
  // 1080, 112 px at most), so the frame fills rather than leaving a bare
  // lane under four rows. The floor keeps room for the cohort's longest
  // conditions, so the plane still shows whole for any of its cells. The
  // height is decided once per cohort and screen: choosing another row or
  // a new order never moves one. Where today's rows already fill the room,
  // nothing changes. The plane's words are the cohort's longest only for
  // the measure, in the same task, so no frame ever shows them.
  let rowsFor = "";
  let rowsN = 0;
  let cohortNow = "";
  const ROW_MAX = 112;
  // Rows at their tallest can still leave a band above the plane (four rows
  // on 2560×1440, a tablet held upright). The frame then ends under its
  // rows, as Context's key follows its plane: the plane keeps its place a
  // short rest under the last row, the caption follows the frame, and the
  // spare height is left at the chapter's foot rather than inside the
  // figure as an empty plot.
  const HUG_FROM = 48;
  const HUG_REST = 24;
  const unhug = () => {
    if (!compare.hasAttribute("data-pj-hug")) return;
    compare.removeAttribute("data-pj-hug");
    compare.style.removeProperty("--pj-cmp-hug");
  };
  const unsizeRows = () => {
    rowsFor = "";
    unhug();
    if (!chart.hasAttribute("data-pj-rows")) return;
    chart.removeAttribute("data-pj-rows");
    chart.style.removeProperty("--pj-cmp-row");
  };
  // A node's foot where layout puts it: a row gliding to a new order is
  // read where it rests, not where its glide has carried it.
  const layoutFoot = (node) => {
    const parent = node.offsetParent;
    if (!parent) return node.getBoundingClientRect().bottom;
    return parent.getBoundingClientRect().top + parent.clientTop - parent.scrollTop + node.offsetTop + node.offsetHeight;
  };
  // Says whether the rows took another height. With `remeasure`, the core
  // reads the rows' new places in the same layout as the last read here.
  function sizeRows(story, remeasure = false) {
    const was = chart.style.getPropertyValue("--pj-cmp-row");
    const moved = () => chart.style.getPropertyValue("--pj-cmp-row") !== was;
    // Rows given back their own height are read again by the core too.
    const settled = () => {
      const changed = moved();
      if (changed && remeasure) kit.remeasure?.(chart);
      return changed;
    };
    if (!story) {
      unsizeRows();
      return settled();
    }
    // Only Bars draws rows; the other views keep the height measured for
    // this cohort, so coming back to Bars finds its rows already in place.
    const list = $(":scope > .bars", chart);
    const rows = list ? $$(":scope > .bar-row[data-ob]", list) : [];
    if (!rows.length) return false;
    const key = `${cohortNow}|${rows.length}|${innerWidth}x${innerHeight}`;
    if (key === rowsFor) return false;
    // Measured from today's rows, then set, in one task (no frame between).
    unsizeRows();
    rowsFor = key;
    rowsN = rows.length;
    const observations = rows.map((row) => observation(row.dataset.ob)).filter(Boolean);
    let top = 0;
    let tallest = 0;
    let scrolls = false;
    const floor =
      longestPlaneTop(observations, () => {
        top = layoutFoot(rows[0]) - rows[0].offsetHeight;
        tallest = Math.max(...rows.map((row) => row.offsetHeight));
        scrolls = chart.scrollHeight > chart.clientHeight + 1;
      }) - PLANE_GAP;
    if (!Number.isFinite(floor)) return settled();
    const each = Math.floor(Math.min((floor - top) / rows.length, ROW_MAX, innerHeight * 0.09));
    // A cohort that scrolls, or whose rows already take the room, keeps
    // today's rows.
    if (scrolls || each <= tallest + 2) return settled();
    chart.style.setProperty("--pj-cmp-row", `${each}px`);
    chart.setAttribute("data-pj-rows", "");
    const spare = floor - layoutFoot(rows.at(-1));
    // The frame's height (below) never moves a row inside the chart, so the
    // core reads the rows' places now, before it is set.
    if (remeasure) kit.remeasure?.(chart);
    if (spare > HUG_FROM) {
      compare.style.setProperty("--pj-cmp-hug", `${Math.ceil(frame.offsetHeight - (spare - HUG_REST))}px`);
      compare.setAttribute("data-pj-hug", "");
    }
    return moved();
  }
  // The core remembers where each row is, to glide it from there on the
  // next new order. A row height set while the story redraws comes before
  // it measures (the module's watch runs first). One set later (on an
  // arrival, or a new screen size) is handed to the core's own re-measure:
  // it reads the rows' places again, draws nothing, starts no glide and
  // leaves the chart's steady state alone, so the next new order glides
  // from where the rows now stand.
  // A mark's foot where it will rest. A spectrum's dots open from 60%
  // (pj-cc-dot), so while they arrive a label's painted box is shy of its
  // place: its foot is read from layout offsets, which no transform moves
  // (a dot is centred on its place by translate, so half its height is
  // taken back). Everything else is read as painted.
  const restFoot = (node) => {
    if (!node.matches(".spectrum-dot > span")) return node.getBoundingClientRect().bottom;
    const dot = node.parentElement;
    return dot.parentElement.getBoundingClientRect().top + dot.offsetTop - dot.offsetHeight / 2 + node.offsetTop + node.offsetHeight;
  };
  const storyLayout = () => WIDE.matches && document.body.classList.contains("cinematic") && !document.body.classList.contains("read-mode");
  function fitCompare() {
    if (!shown(compare)) return;
    // The chip first: shedding a name can give the kicker a line back, and
    // everything under the head is measured after it.
    measureHead();
    fitChip();
    sizeRows(storyLayout(), true);
    // A small distribution's lists of cells come first: they are the
    // chart's own content, so they show whenever they fit without the chart
    // scrolling, and the plane then fits under them or gives way.
    // On a phone five bins leave each list too narrow to read a name in.
    const lists = $(":scope > .pj-dist-cells", chart);
    if (lists) {
      if (lists.hidden !== !WIDE.matches) lists.hidden = !WIDE.matches;
      // The plane's room is given back before the lists are (they are the
      // chart's own content; keepRoom keeps it only where both fit).
      const room = chart.hasAttribute("data-pj-room") ? roomPx : 0;
      if (!lists.hidden && chart.scrollHeight - room > chart.clientHeight + 1) lists.hidden = true;
    }
    // The caption says where a small distribution's cells are named: under
    // their bins while the lists show, and always in Bars. The two wordings
    // are near one length, so the caption keeps its lines; if it does not,
    // the frame is measured once more against the caption's new height.
    const few = caption && $(":scope > .pj-dist-few", caption);
    if (few) {
      const tall = caption.offsetHeight;
      setText(few, lists && !lists.hidden ? FEW_LISTED : FEW_IN_BARS);
      if (caption.offsetHeight !== tall && !fitCompare.again) {
        fitCompare.again = true;
        requestAnimationFrame(() => {
          fitCompare();
          fitCompare.again = false;
        });
      }
    }
    const story = WIDE.matches && document.body.classList.contains("cinematic") && !document.body.classList.contains("read-mode");
    keepRoom(story);
    // In Distribution a cell is drawn only as a count: the plane names it
    // only where its bin's list names it too, marked as the current cell.
    const named = cmpPlane.dataset.view !== "distribution" || Boolean(lists && !lists.hidden && $("[data-pj-current]", lists));
    const want = story && Boolean(cmpPlane.dataset.key) && named;
    if (cmpPlane.hidden !== !want) cmpPlane.hidden = !want;
    let fit = false;
    if (want) {
      // What this view draws: its rows, its figure (the dots' labels and the
      // ends) or its plot, or the cells listed when there is no number.
      const marks = $$(
        ":scope > .bars > .bar-row, :scope > .spectrum > .spectrum-axis, :scope > .spectrum > .spectrum-dot > span, :scope > .distribution, :scope > .pj-dist-cells:not([hidden]), :scope > .empty-state, :scope > .pj-ev-cells",
        chart,
      );
      const floor = Math.max(0, ...marks.map(restFoot));
      const top = planeTop();
      fit = floor > 0 && chart.scrollHeight <= chart.clientHeight + 1 && top >= floor + PLANE_GAP;
    }
    if (cmpPlane.hasAttribute("data-pj-fit") !== !fit) cmpPlane.toggleAttribute("data-pj-fit", !fit);
    // The extension lines fade out above the plane rather than end at it.
    const floorRoom = fit ? `${Math.ceil(cmpPlane.offsetHeight + PLANE_GAP / 2)}px` : "";
    if (chart.style.getPropertyValue("--pj-cmp-floor") !== floorRoom) {
      if (floorRoom) chart.style.setProperty("--pj-cmp-floor", floorRoom);
      else chart.style.removeProperty("--pj-cmp-floor");
    }
    if (chart.hasAttribute("data-pj-floor") !== fit) chart.toggleAttribute("data-pj-floor", fit);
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
    // The bins' edges are values, so the head says what they measure and
    // which way is better, as every other view does (spec §1.5 point 2).
    if (view === "distribution") return `cells per bin · count of numeric cells, not scores · bins along ${b.unit}, low to high · ${better(b.direction)}`;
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
  // Edges print in the report's precision (spec §1.5 point 3). A bin counts
  // from its lower edge up to, not including, its upper edge (the last
  // counts both), with the reference's own arithmetic. Rounding can print a
  // value and the edge just above it alike: a Brier score of 0.1179 counted
  // under an edge of 0.11792 would seem to start the next bin. Each such
  // value is named in words, with the edge as it is before rounding.
  function binWords(edges, rows, places) {
    const a = edges[0], z = edges[5];
    const binOf = (v) => Math.min(4, Math.floor(((v - a) / (z - a)) * 5));
    const p = distinctPlaces(edges, places);
    const labels = edges.map((e) => fixed(e, p));
    const notes = [];
    for (const o of rows) {
      const i = binOf(o.value);
      if (i === 4 || fixed(o.value, p) !== labels[i + 1]) continue;
      let more = p + 1;
      while (more < p + 6 && fixed(edges[i + 1], more) === fixed(o.value, more)) more++;
      const note = `${fixed(o.value, p)} counts in ${labels[i]}–${labels[i + 1]} (that edge is ${fixed(edges[i + 1], more)})`;
      if (!notes.some((n) => n.text === note)) notes.push({ bin: i, text: note });
    }
    return { labels, notes };
  }

  // The spectrum spans this report's own padded range, never from zero. Its
  // padding stops where the unit does: a cohort with no value below zero
  // (on a unit with a true zero) is never padded past 0, nor a cohort of
  // percentages past 100, so no band of the line is one no value can reach.
  function spectrumRange(b, values) {
    if (values.length < 2) return null;
    const range = C.scaleFor("rating", b.direction, values);
    const floor = Math.min(...values) >= 0 && C.scaleFor(b.unit, b.direction, values).kind !== "range" ? 0 : -Infinity;
    const ceiling = b.unit === "%" && Math.max(...values) <= 100 ? 100 : Infinity;
    const min = Math.max(range.min, floor);
    const max = Math.min(range.max, ceiling);
    if (min === range.min && max === range.max) return range;
    return { ...range, min, max, ticks: range.ticks.filter((t) => t >= min && t <= max), key: `range:${min}:${max}:${b.unit}:${b.direction}` };
  }

  // The value lane holds the cohort's widest number, or its widest words
  // under a number, whichever is wider; the stylesheet never lets it be
  // narrower than its rem width. Set on the chapter, where the lane
  // template is declared, so the head, the rows and the spectrum share it.
  let laneRows = [];
  function fitValueLane(rows) {
    laneRows = rows;
    let need = 0;
    const font = valueFont();
    for (const o of rows) {
      if (!numeric(o)) continue;
      const [number, words] = valueParts(o.displayValue);
      need = Math.max(need, textWidth(number, font), words ? textWidth(words, QUALIFIER_FONT) : 0);
    }
    const lane = `${Math.ceil(need + 2)}px`;
    if (compare.style.getPropertyValue("--pj-cmp-value") !== lane) compare.style.setProperty("--pj-cmp-value", lane);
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
    paintCmpPlane(s, b, rows, view);
    if (!b || !s) return;
    // Another cohort's own row height is measured after layout (sizeRows),
    // never mid-redraw. Until then it keeps the last one where it has as
    // many rows (the same report's configurations, as a rule), and today's
    // rows otherwise, so its rows never overrun the frame meanwhile.
    if (cohortNow !== `${s.id}|${b.id}`) {
      cohortNow = `${s.id}|${b.id}`;
      if (rows.length !== rowsN) unsizeRows();
    }
    if (chart.dataset.pjView !== view) chart.dataset.pjView = view;
    if (chart.dataset.pjKind !== scale.kind) chart.dataset.pjKind = scale.kind;
    fitValueLane(rows);
    setText(
      cmpWords,
      view === "distribution"
        ? `Count of numeric cells per bin, not scores; the bins run along ${SPOKEN[b.unit] ?? b.unit}, low to high; ${better(b.direction)}.`
        : `${spoken(b)}${view === "spectrum" || scale.kind === "range" ? "; this report’s range, not from zero" : ""}${scale.kind === "none" ? `; ${scale.caption.toLowerCase()}` : ""}.`,
    );

    const current = chart.firstElementChild?.matches(".pj-ev-head") ? chart.firstElementChild : null;
    const key = `${view}|${scale.key}|${s.id}|${b.id}|${laneWidth}`;
    if (!current || current.dataset.key !== key) {
      for (const old of $$(":scope > .pj-ev-head", chart)) old.remove();
      let head;
      if (view === "spectrum") {
        const values = rows.filter(numeric).map((o) => o.value);
        const range = spectrumRange(b, values);
        chart.pjRange = range;
        head = buildHead(view, scale, b, {
          kind: range ? "range" : "none",
          words: range ? headWords(scale, b, view) : headWords(scale, b, "bars"),
          note: range ? "Original values · height only keeps dots and labels apart" : "",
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
    if (view === "bars") {
      decorateBars(rows, scale, b, s);
      // A new cohort on screen takes its rows' height now, while the story
      // redraws: this watch runs before the core measures the rows for its
      // next glide, so it measures them at the height they keep.
      if (shown(compare)) sizeRows(storyLayout());
    } else if (view === "spectrum") decorateSpectrum(rows, b);
    else if (view === "distribution") decorateDistribution(rows, b);
    else listCells(rows);
    if (headKey !== key) {
      headKey = key;
      kit.emit("anchors", { act: 4 });
    }
    // Thinning and the plane's fit measure, so they wait until the chapter
    // is drawn: a redraw of a chapter that is not on screen costs no layout.
    if (shown(compare))
      requestAnimationFrame(() => {
        thinTicks();
        fitCompare();
      });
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
      describe(row);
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
      const value = $(".bar-value", row);
      const [number, words] = valueParts(o.displayValue);
      if (value && words && !value.firstElementChild && value.textContent.trim() === String(o.displayValue).trim()) {
        // The words keep their leading space, so the row's text (and its
        // accessible name) reads exactly as printed.
        value.replaceChildren(own(make("span", "pj-ev-v", number)), own(make("span", "pj-ev-q", ` ${words}`)));
        value.dataset.pjSplit = "";
      }
      // The source stub: a hairline from the value to the report's number
      // and date, drawn for the selected row only (one stub at a time).
      note.setAttribute("data-pj-meta", "");
      note.append(own(make("i", "pj-ev-stub")), make("span", "pj-ev-note-n", reportTag(s.id)), make("span", "pj-ev-note-date", date));
      row.prepend(pos);
      row.append(note);
    }
  }

  // A cohort with no number at all has nothing to draw, and the story says
  // so in one sentence. Under it, each configuration is listed with what the
  // report printed for it (its evidence mark and its words), so the frame
  // shows the cohort rather than an empty plot. Words only: no bar, no
  // place, no scale, and nothing to pick.
  function listCells(rows) {
    const empty = $(":scope > .empty-state", chart);
    if (!empty || decorated.has(empty) || !rows.length || rows.some(numeric)) return;
    decorated.add(empty);
    const list = own(make("ul", "pj-ev-cells"));
    list.setAttribute("aria-label", "Cells in this cohort, as the report printed them");
    for (const o of rows) {
      const m = model(o.modelId);
      const state = C.cellState(o);
      const item = make("li", "pj-ev-cell");
      const name = make("span", "pj-ev-cell-name", m?.name || "");
      if (m) name.prepend(logo(m.provider));
      const said = make("span", "pj-ev-cell-said");
      said.innerHTML = evidenceMark(state);
      said.append(document.createTextNode(C.cellStateLabel(state, o.displayValue)));
      item.append(name, said);
      list.append(item);
    }
    empty.after(list);
  }

  // Spectrum (PB2): every value on one line, this report's own range.
  // - A dot sits at its value. Where two values are closer than two dots,
  //   the later one steps off the line just far enough for both to show
  //   whole, and each crowded run is centred on the line, so a pair steps
  //   apart evenly: height carries nothing.
  // - Labels take turns above and below. On each side they keep the dots'
  //   order and move sideways as little as they must to stand clear of one
  //   another (a second tier only when a side is fuller than the lane), each
  //   joined to its dot by a hairline. Equal values printed alike share one
  //   label.
  // - The line runs from the lowest value to the highest, and the two ends
  //   print under those two values, never under a padded tick.
  // No label lies over a label or a dot, and no dot's target over another
  // dot's centre (law 2). The leaders are ground, drawn under everything.
  const DOT_REACH = 15; // centre to centre: 10 px dots 5 px apart, so a 24 px target never reaches a neighbour's centre and the selected ring never touches a neighbour
  const DOT_R = 5;
  const LABEL_GAP = 6; // a dot's edge to the first tier, and label to label
  const PASS_GAP = 14; // label to label in a tier that leaders from the tier beyond pass through
  const TIER_GAP = 5;
  const END_GAP = DOT_R + 8; // a dot's centre to the near edge of an end set on the line
  const LABEL_REACH = 40; // how far along the line a label may stand from its dot before a further tier is worth its height
  function decorateSpectrum(rows, b) {
    const spectrum = $(":scope > .spectrum", chart);
    if (!spectrum || decorated.has(spectrum)) return;
    decorated.add(spectrum);
    const range = chart.pjRange;
    const numbers = rows.filter(numeric);
    const values = numbers.map((o) => o.value);
    $$(".spectrum-dot[data-ob]", spectrum)
      .map((dot) => ({ dot, o: observation(dot.dataset.ob) }))
      .filter((d) => d.o)
      .sort((a, z) => (a.o.value ?? 0) - (z.o.value ?? 0))
      .forEach(({ dot, o }, i) => {
        describe(dot);
        // Before the lane is measured (a chapter not yet drawn), labels
        // simply take turns; the layout replaces this once it is.
        dot.dataset.pjSide = i % 2 ? "below" : "above";
        if (range && numeric(o)) dot.style.setProperty("--pj-x", C.positionOn(range, o.value).toFixed(5));
        // "0.1155 ± 0.0084" can set its spread under its value where the
        // lane is narrow (a phone), so a side's labels stand in one tier;
        // the label's text stays exactly the printed value.
        const label = $(":scope > span:not(.pj-spec-name)", dot);
        const spread = /^(.*\S)\s+(±.*)$/.exec(label?.textContent || "");
        if (spread && label.childElementCount === 0) {
          const value = own(make("span", "pj-spec-v", spread[1]));
          const plus = own(make("span", "pj-spec-pm", ` ${spread[2]}`));
          label.replaceChildren(value, plus);
        }
        // With no scale the lone value also names its configuration: there
        // is no line or neighbour to read it against.
        if (!range && !$(":scope > .pj-spec-name", dot)) {
          const name = own(make("span", "pj-spec-name", model(o.modelId)?.name || ""));
          name.setAttribute("aria-hidden", "true");
          dot.prepend(name);
        }
      });
    // On a line, each label also names its configuration under its value,
    // so the figure reads without the inspector: a value printed alike by
    // several configurations names them all on the one label they share.
    // The layout prints names only where they fit (layoutSpectrum); the dot
    // keeps its own name ("model value") for a reader either way.
    if (range) {
      const placed = $$(".spectrum-dot[data-ob]", spectrum)
        .map((dot) => ({ dot, o: observation(dot.dataset.ob) }))
        .filter((d) => d.o && numeric(d.o))
        .sort((a, z) => a.o.value - z.o.value);
      for (let i = 0; i < placed.length; ) {
        let j = i;
        while (j + 1 < placed.length && placed[j + 1].o.value === placed[i].o.value && String(placed[j + 1].o.displayValue) === String(placed[i].o.displayValue)) j++;
        const names = placed.slice(i, j + 1).map((d) => model(d.o.modelId)?.name || "").filter(Boolean);
        placed.slice(i, j + 1).forEach((d, k) => {
          const label = $(":scope > span:not(.pj-spec-name)", d.dot);
          if (!label || $(":scope > .pj-spec-who", label)) return;
          const who = own(make("span", "pj-spec-who", k ? names[k] : names.join(" · ")));
          who.setAttribute("aria-hidden", "true");
          label.append(who);
        });
        i = j + 1;
      }
    }
    const ends = $$(".spectrum-axis > span", spectrum);
    if (range && values.length) {
      const lo = Math.min(...values), hi = Math.max(...values);
      spectrum.style.setProperty("--pj-lo", C.positionOn(range, lo).toFixed(5));
      spectrum.style.setProperty("--pj-hi", C.positionOn(range, hi).toFixed(5));
      // The lowest and highest value this report printed, in its own
      // precision (never "0.1 … 0.1").
      // The word is text, not decoration, so a screen reader hears "lowest
      // 67.0" rather than two bare numbers.
      if (ends.length === 3) {
        const places = distinctPlaces([lo, hi], decimals(numbers));
        ends[0].replaceChildren(make("span", "pj-spec-end-word", "lowest "), document.createTextNode(fixed(lo, places)));
        ends[2].replaceChildren(make("span", "pj-spec-end-word", "highest "), document.createTextNode(fixed(hi, places)));
        ends[1].textContent = "";
      }
      const leads = own(make("i", "pj-spec-leads"));
      leads.setAttribute("aria-hidden", "true");
      leads.innerHTML = '<svg focusable="false" aria-hidden="true"></svg>';
      spectrum.prepend(leads);
    }
    layoutSpectrum();
  }

  // Boxes of width w wanting their centre at c (in order), placed gap apart
  // inside [min, max], each moved as little as possible and none past its
  // neighbour: overlapping runs merge into blocks centred on their wishes.
  function dodge(list, min, max, gap) {
    const blocks = [];
    const settle = (block) => {
      let offset = 0, sum = 0;
      for (const item of block.list) {
        sum += item.c - item.w / 2 - offset;
        offset += item.w + gap;
      }
      block.w = offset - gap;
      block.l = Math.max(min, Math.min(sum / block.list.length, max - block.w));
      return block;
    };
    for (const item of list) {
      blocks.push(settle({ list: [item] }));
      while (blocks.length > 1 && blocks.at(-2).l + blocks.at(-2).w + gap > blocks.at(-1).l) {
        const last = blocks.pop();
        blocks.push(settle({ list: [...blocks.pop().list, ...last.list] }));
      }
    }
    for (const block of blocks) {
      let at = block.l;
      for (const item of block.list) {
        item.l = at;
        at += item.w + gap;
      }
    }
  }

  // Measured, so only while the chapter is drawn: on each new spectrum, on
  // arrival and when the chart changes size. All reads come first.
  function layoutSpectrum() {
    const spectrum = $(":scope > .spectrum", chart);
    const range = chart.pjRange;
    if (!spectrum || !range || !shown(compare)) return;
    keepRoom(storyLayout());
    const lane = $(":scope > .pj-ev-head .pj-ev-scale", chart)?.getBoundingClientRect();
    const box = spectrum.getBoundingClientRect();
    if (!lane?.width || !box.width) return;
    const W = lane.width;
    const min = box.left - lane.left, max = box.right - lane.left;
    // Labels are measured with their names first; the plan below drops the
    // names where they do not fit.
    const nameable = Boolean($(".pj-spec-who", spectrum));
    if (spectrum.hasAttribute("data-pj-named") !== nameable) spectrum.toggleAttribute("data-pj-named", nameable);
    const items = $$(":scope > .spectrum-dot[data-ob]", spectrum)
      .map((dot, order) => {
        const o = observation(dot.dataset.ob);
        const label = $(":scope > span:not(.pj-spec-name)", dot);
        return o && numeric(o) && label ? { dot, o, label, order, x: C.positionOn(range, o.value) * W, w: label.offsetWidth, h: label.offsetHeight } : null;
      })
      .filter(Boolean)
      .sort((a, z) => a.x - z.x || a.order - z.order);
    const ends = $$(".spectrum-axis > span", spectrum);
    const endWidth = ends.map((span) => span.offsetWidth);
    if (!items.length) return;
    // The height the figure may take without the chart scrolling: the
    // chart's box under its head, less its foot and the ends' row.
    const head = $(":scope > .pj-ev-head", chart);
    const room =
      chart.clientHeight - (head?.offsetHeight || 0) - (parseFloat(getComputedStyle(chart).paddingBottom) || 0) - ($(".spectrum-axis", spectrum)?.offsetHeight || 0);

    // Dots: the smallest step off the line that keeps DOT_REACH from every
    // dot placed before, then each crowded run centred on the line.
    for (const [i, it] of items.entries()) {
      const near = items.slice(0, i).filter((p) => it.x - p.x < DOT_REACH);
      const fits = (dy) => near.every((p) => (p.x - it.x) ** 2 + (p.dy - dy) ** 2 >= DOT_REACH ** 2 - 0.01);
      const steps = [0, ...near.flatMap((p) => { const d = Math.sqrt(DOT_REACH ** 2 - (p.x - it.x) ** 2); return [p.dy - d, p.dy + d]; })];
      it.dy = steps.filter(fits).sort((a, z) => Math.abs(a) - Math.abs(z) || a - z)[0] ?? 0;
    }
    for (let i = 0; i < items.length; ) {
      let j = i;
      while (j + 1 < items.length && items[j + 1].x - items[j].x < DOT_REACH) j++;
      const run = items.slice(i, j + 1);
      const mid = (Math.min(...run.map((d) => d.dy)) + Math.max(...run.map((d) => d.dy))) / 2;
      for (const d of run) d.dy = Math.round((d.dy - mid) * 2) / 2;
      i = j + 1;
    }

    // Labels: equal values printed alike share one. A label stands on the
    // side its dot stepped to, so a crowded run fans out from its own two
    // faces and no leader crosses the line of dots; dots on the line take
    // turns above and below. Each side is dodged in the dots' order.
    const groups = [];
    for (const it of items) {
      const last = groups.at(-1);
      if (last && last.value === it.o.value && last.text === String(it.o.displayValue)) last.members.push(it);
      else groups.push({ value: it.o.value, text: String(it.o.displayValue), members: [it], c: it.x, w: it.w, h: it.h });
    }
    let turn = -1;
    for (const g of groups) {
      const dy = g.members.reduce((sum, d) => sum + d.dy, 0);
      if (dy) g.want = dy < 0 ? -1 : 1;
      else (g.want = turn), (turn = -turn);
    }
    // Names print where each side still holds its labels in one tier and
    // the figure stands in the frame without it scrolling; a crowded
    // cohort's labels print their values only, as before, so a name never
    // costs a value its place near its dot.
    if (nameable) {
      const width = Math.max(1, max - min);
      const oneTier = [-1, 1].every((side) => {
        const mine = groups.filter((g) => g.want === side);
        return mine.reduce((sum, g) => sum + g.w, 0) + LABEL_GAP * Math.max(0, mine.length - 1) <= width;
      });
      const tall = Math.max(...items.map((d) => d.h));
      const figure = Math.max(...items.map((d) => d.dy)) - Math.min(...items.map((d) => d.dy)) + 2 * (DOT_R + LABEL_GAP + tall) + 28;
      if (!oneTier || figure > room) {
        spectrum.removeAttribute("data-pj-named");
        for (const it of items) (it.w = it.label.offsetWidth), (it.h = it.label.offsetHeight);
        for (const g of groups) (g.w = g.members[0].w), (g.h = g.members[0].h);
      }
    }
    const h = Math.max(...items.map((d) => d.h));
    const pitch = h + TIER_GAP;
    const up0 = Math.min(...items.map((d) => d.dy)) - DOT_R - LABEL_GAP;
    const down0 = Math.max(...items.map((d) => d.dy)) + DOT_R + LABEL_GAP;
    const tierRows = { [-1]: [], [1]: [] };
    const span = Math.max(1, max - min);
    const fitsIn = (row, gap) => row.reduce((sum, g) => sum + g.w, 0) + gap * (row.length - 1) <= span;
    // Each side: the fewest tiers whose labels fit the lane, dealt in turn;
    // every tier but the last keeps wider gaps for the leaders to pass
    // through.
    const sides = [-1, 1].map((side) => {
      const mine = groups.filter((g) => g.want === side);
      const deal = (t) => Array.from({ length: t }, (_, k) => mine.filter((g, i) => i % t === k));
      let tiers = mine.length ? 1 : 0;
      if (mine.length && !fitsIn(mine, LABEL_GAP)) {
        tiers = 2;
        while (tiers < mine.length && !deal(tiers).every((row, k) => fitsIn(row, k < tiers - 1 ? PASS_GAP : LABEL_GAP))) tiers++;
      }
      return { side, mine, deal, tiers, rows: [], reach: 0 };
    });
    const place = (s) => {
      s.rows = s.tiers ? s.deal(s.tiers) : [];
      s.rows.forEach((row, k) => dodge(row, min, max, k < s.tiers - 1 ? PASS_GAP : LABEL_GAP));
      // How far a leader must run along the line: from the dot to the
      // nearest point of its label's foot (a wide label can sit off centre
      // and still stand right over its dot).
      s.reach = Math.max(0, ...s.mine.map((g) => Math.max(g.l + 4 - g.c, g.c - (g.l + g.w - 4), 0)));
    };
    sides.forEach(place);
    const extent = (t, edge) => Math.max(edge + t * pitch - TIER_GAP, 0);
    const figure = () => extent(sides[0].tiers, -up0) + extent(sides[1].tiers, down0) + 28;
    // A crowded side pushes labels far along the line from their dots, on
    // long leaders. Where the frame has height to spare (nothing scrolls),
    // that side takes a further tier, up to three: each tier then holds
    // fewer labels, each nearer its dot. A tier that brings them no nearer
    // is given back.
    for (const s of [...sides].sort((a, z) => z.reach - a.reach)) {
      while (s.reach > LABEL_REACH && s.tiers < Math.min(3, s.mine.length) && figure() + pitch <= room) {
        const before = s.reach;
        s.tiers++;
        place(s);
        if (s.reach > before - 8) {
          s.tiers--;
          place(s);
          break;
        }
      }
    }
    for (const s of sides)
      s.rows.forEach((row, k) => {
        for (const g of row) {
          g.side = s.side;
          g.k = k;
          g.top = s.side < 0 ? up0 - k * pitch - g.h : down0 + k * pitch;
        }
        tierRows[s.side].push(row);
      });
    const above = extent(sides[0].tiers, -up0);
    const below = extent(sides[1].tiers, down0);

    // The ends: under their values, reading inward; outward when the range
    // is too short for both; on two lines when neither fits.
    let mode = "in";
    const xLo = C.positionOn(range, Math.min(...items.map((d) => d.o.value))) * W;
    const xHi = C.positionOn(range, Math.max(...items.map((d) => d.o.value))) * W;
    if (ends.length === 3 && xLo + endWidth[0] + 12 > xHi - endWidth[2]) mode = xLo - endWidth[0] >= min && xHi + endWidth[2] <= max ? "out" : "stack";

    // Writes.
    spectrum.style.setProperty("--pj-spec-h", `${Math.ceil(above + below + 28)}px`);
    spectrum.style.setProperty("--pj-shift", `${((above - below) / 2).toFixed(1)}px`);
    spectrum.dataset.pjEnds = mode;
    const paths = [];
    for (const g of groups) {
      const lead = g.members[0];
      for (const d of g.members) {
        d.dot.style.setProperty("--pj-dy", `${d.dy}px`);
        d.label.toggleAttribute("data-pj-tied", d !== lead);
      }
      const edge = g.side < 0 ? Math.min(...g.members.map((d) => d.dy)) : Math.max(...g.members.map((d) => d.dy));
      const from = g.members.find((d) => d.dy === edge) || lead;
      lead.label.style.setProperty("--pj-lx", `${(g.l - lead.x).toFixed(1)}px`);
      lead.label.style.setProperty("--pj-ly", `${(g.top - lead.dy).toFixed(1)}px`);
      // The leader: from the dot's edge to the label's near edge; one bound
      // for a tier beyond the first passes through the gaps of the tiers
      // below it, so it never runs behind another value's label.
      const points = [];
      let px = from.x;
      const target = g.l + g.w / 2;
      for (let j = 0; j < g.k; j++) {
        const row = tierRows[g.side][j];
        const near = g.side < 0 ? up0 - j * pitch : down0 + j * pitch;
        const edges = [min - 1e4, ...row.flatMap((r) => [r.l, r.l + r.w]), max + 1e4];
        let gx = px;
        let best = Infinity;
        for (let q = 0; q + 1 < edges.length; q += 2) {
          if (edges[q + 1] - edges[q] < 7) continue;
          const at = Math.max(edges[q] + 3.5, Math.min(px, edges[q + 1] - 3.5));
          const cost = Math.abs(at - px) + Math.abs(at - target);
          if (cost < best) (best = cost), (gx = at);
        }
        points.push([gx, near], [gx, g.side < 0 ? near - h : near + h]);
        px = gx;
      }
      const ax = Math.max(g.l + 4, Math.min(px, g.l + g.w - 4));
      points.push([ax, g.side < 0 ? g.top + g.h : g.top]);
      const [fx, fy] = points[0];
      const dx = fx - from.x, dy = fy - from.dy, length = Math.hypot(dx, dy);
      if (length > DOT_R + 2) {
        points.unshift([from.x + (dx / length) * (DOT_R + 1), from.dy + (dy / length) * (DOT_R + 1)]);
        paths.push(points);
      }
    }
    const svg = $(".pj-spec-leads > svg", spectrum);
    if (svg) svg.innerHTML = paths.map((points) => `<polyline points="${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}"/>`).join("");
    spectrum.toggleAttribute("data-pj-laid", true);
    // The figure at its height: the plane's room stays only if it still
    // stands in the frame with it.
    keepRoom(storyLayout());

    // Where the figure is taller than the frame holds (a dense cohort on a
    // short screen), the ends move onto the line itself, beside its first
    // and last dot ("lowest 4.8 ●", "● highest 60.1"), rather than below the
    // frame's floor under the chart's own scroll. Only where both stand
    // clear of every dot, label and leader (law 2).
    if (ends.length !== 3 || chart.scrollHeight <= chart.clientHeight + 1) return;
    const half = Math.max(...ends.map((span) => span.offsetHeight)) / 2 + 2;
    const boxes = [
      { l: xLo - END_GAP - endWidth[0] - 2, r: xLo - END_GAP + 2 },
      { l: xHi + END_GAP - 2, r: xHi + END_GAP + endWidth[2] + 2 },
    ];
    const inside = (x, y, b) => x >= b.l && x <= b.r && y >= -half && y <= half;
    const crosses = (a, z, b) => {
      // A segment meets a box if either end is inside, or it cuts an edge.
      if (inside(...a, b) || inside(...z, b)) return true;
      const cut = (p, q, r, s) => {
        const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
        if (!d) return false;
        const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d;
        const u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
        return t >= 0 && t <= 1 && u >= 0 && u <= 1;
      };
      const c = [[b.l, -half], [b.r, -half], [b.r, half], [b.l, half]];
      return c.some((corner, i) => cut(a, z, corner, c[(i + 1) % 4]));
    };
    const clear = boxes.every(
      (b) =>
        b.l >= min &&
        b.r <= max &&
        items.every((d) => d.x + DOT_R < b.l || d.x - DOT_R > b.r || Math.abs(d.dy) - DOT_R > half) &&
        groups.every((g) => g.l + g.w < b.l || g.l > b.r || g.top > half || g.top + g.h < -half) &&
        paths.every((points) => points.every((p, i) => !i || !crosses(points[i - 1], p, b))),
    );
    if (clear) spectrum.dataset.pjEnds = "line";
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
    // A handful of cells (the y head tops out at 3 or less) would stretch a
    // count of 1 to the frame's whole height: each count then takes 56 to
    // 120 px, so one cell looks like one cell (23-context-compare.css).
    dist.style.setProperty("--pj-y-top", String(top));
    dist.toggleAttribute("data-pj-few", top <= 3);
    const edges = binEdges(rows);
    const { labels, notes } = edges.length === 6 ? binWords(edges, rows.filter(numeric), decimals(rows.filter(numeric))) : { labels: [], notes: [] };
    columns.forEach((column, i) => {
      column.style.setProperty("--pj-h", (counts[i] / top).toFixed(5));
      describe(column);
      const small = $("small", column);
      if (edges.length === 6 && small) {
        const [from, to] = [labels[i], labels[i + 1]];
        small.textContent = `${from}–${to}`;
        const said = notes.filter((n) => n.bin === i).map((n) => `; ${n.text}`).join("");
        column.setAttribute("aria-label", `${plural(counts[i], "numeric cell")} from ${from} ${i === 4 ? "to" : "up to, not including,"} ${to}${said}`);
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
    // Fewer than 12 cells are too few for a shape (the caption says so), so
    // each bin also names its cells under its edges: the configuration and
    // its value as the report printed it, low to high, nothing computed.
    // They are listed only where every bin's list matches its rod's count,
    // and shown only where they fit whole (fitCompare).
    const numbers = rows.filter(numeric);
    if (numbers.length < 12 && edges.length === 6) {
      const binOf = (v) => Math.min(4, Math.floor(((v - edges[0]) / (edges[5] - edges[0])) * 5));
      const members = Array.from({ length: 5 }, (_, i) => numbers.filter((o) => binOf(o.value) === i).sort((p, q) => p.value - q.value));
      if (members.every((list, i) => list.length === counts[i])) {
        const cursor = app.getState().cell;
        const lists = own(make("div", "pj-dist-cells"));
        members.forEach((list, i) => {
          const bin = make("ul", "pj-dist-bin");
          bin.style.gridColumn = String(i + 2);
          bin.setAttribute("aria-label", `${labels[i]}–${labels[i + 1]}: ${plural(list.length, "cell")}`);
          for (const o of list) {
            const m = model(o.modelId);
            const item = make("li", "pj-dist-cell");
            if (o.id === cursor) item.dataset.pjCurrent = "";
            const name = make("span", "pj-dist-name", m?.name || "");
            if (m) name.prepend(logo(m.provider));
            // "0.1264 ± 0.0089" may set its spread under its value in a
            // narrow bin, never past the bin's column (the text stays as
            // printed).
            const [number, words] = valueParts(o.displayValue);
            const said = make("span", "pj-dist-value");
            if (words) said.append(make("span", "", number), document.createTextNode(" "), make("span", "", words));
            else said.textContent = String(o.displayValue);
            item.append(name, said);
            bin.append(item);
          }
          lists.append(bin);
        });
        dist.after(lists);
      }
    }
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
          ? `${numbers ? "1 cell" : "No cell"} with a number · ${plural(missing, "cell")} without one · ${b.unit} · ${better(b.direction)}.`
          : `${plural(cells, "cell")} in 5 equal-width bins of ${b.unit}, ${better(b.direction)}` +
            (missing ? ` · ${plural(missing, "cell")} without a number left out` : "") +
            ". A bin holds its lower edge, not its upper (the last holds both)" +
            (notes.length ? `; ${notes.map((n) => n.text).join("; ")}.` : ".");
      // The last sentence is fitCompare's: it names where the cells are
      // listed, which depends on whether the bins' lists fit on screen.
      caption.replaceChildren(make("span", "pj-n", reportTag(s.id)), document.createTextNode(` ${s.name} · ${counted}`));
      if (numbers < 12) caption.append(own(make("span", "pj-dist-few", FEW_IN_BARS)));
    }
  }

  // Compare's chip keeps the report's name only where it stands beside the
  // kicker and still leaves the kicker its whole line, or, for a long name,
  // half of it (two balanced lines) and never under nine of its letters.
  // Otherwise it sheds the name, which the caption carries. Text is measured
  // with a canvas; the head's width and the kicker's size are read with the
  // rest of the frame's layout (fitCompare), never mid-redraw.
  let headWidth = 0;
  let kickerPx = 0;
  const KICK_GAP = 28;
  const measureHead = () => {
    headWidth = cmp.head.clientWidth;
    kickerPx = parseFloat(getComputedStyle(cmp.text).fontSize) || 0;
  };
  function fitChip() {
    const chip = cmp.chip;
    const name = $(".pj-chip-name", chip);
    let brief = false;
    if (name && headWidth > 0 && kickerPx > 0) {
      const full = textWidth(chip.textContent, GLYPH_FONT) + 27;
      const text = cmp.text.textContent;
      // The kicker's tracking is -0.04em a letter.
      const line = textWidth(text, `600 ${kickerPx}px ${kit.token("--sans") || "sans-serif"}`) - 0.04 * kickerPx * text.length + 20;
      const want = Math.min(line, Math.max(9 * kickerPx, line / 2 + 24));
      brief = headWidth - KICK_GAP - full < want;
    }
    if (chip.hasAttribute("data-pj-brief") !== brief) chip.toggleAttribute("data-pj-brief", brief);
  }

  function paintCompareFrame(s, b, rows, scale, view) {
    if (!s) return;
    setKicker(cmp.text, b?.name || "No recovered evaluation");
    setChip(cmp.chip, reportTag(s.id), [kit.fmtDate(s.publishedAt)], s.name);
    fitChip();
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
  /* Every read-in runs on the document's clock and ends at its designed
     time: a slow device that draws fewer frames sees fewer steps, never a
     later end, and no run is ever held or re-timed while it plays. */
  const READ_IN = new Set(["pj-wipe", "pj-lock", "pj-grow-x", "pj-grow-y", "pj-cc-dot", "pj-cc-print", "pj-cc-fade", "pj-cc-stub"]);
  const readIn = (run) => run instanceof CSSAnimation && READ_IN.has(run.animationName);

  /* On Compare's arrival the head and the marks start a little later (the
     contract's +120 and +160 ms; data-pj-arriving sets their delays), so
     the arrival lands at 500 ms. Context's read starts at once and lands at
     760 ms, arrival or not. The flag stays until every read-in under its
     panel has ended: a delay changed under a running read-in would move it
     mid-course, so it is only cleared when nothing it times is moving,
     never by a clock and never by the other chapter's arrival. Each panel's
     latest arrival wins. */
  const arrivals = new Map();
  function endArrival(panel, id) {
    if (arrivals.get(panel) !== id || !panel.hasAttribute("data-pj-arriving")) return;
    const busy = panel.getAnimations({ subtree: true }).filter((run) => readIn(run) && (run.playState === "running" || run.playState === "paused"));
    if (!busy.length) return panel.removeAttribute("data-pj-arriving");
    let timer = 0;
    Promise.race([
      Promise.allSettled(busy.map((run) => run.finished)),
      new Promise((done) => { timer = setTimeout(done, 1000); }),
    ]).then(() => {
      clearTimeout(timer);
      endArrival(panel, id);
    });
  }
  kit.on(
    "arrive",
    ({ panel, pace } = {}) => {
      if (panel !== context && panel !== compare) return;
      const id = (arrivals.get(panel) || 0) + 1;
      arrivals.set(panel, id);
      // A head rebuilt while the chapter was off screen is thinned, and a
      // spectrum laid out, as it arrives, in every mode, before its first frame.
      if (panel === compare) {
        thinTicks();
        layoutSpectrum();
        fitCompare();
      }
      // The rows take the spare height before the chapter's first frame.
      if (panel === context) growRows();
      if (kit.motionOff() || pace === "quick") return endArrival(panel, id);
      if (panel === compare) chart.classList.remove("pj-steady");
      if (panel === context) matrix.removeAttribute("data-pj-steady");
      panel.setAttribute("data-pj-rearm", "");
      for (const node of $$(panel === context ? "#matrix td > button" : "#comparison-chart :is(.pj-ev-head, .bars, .spectrum, .distribution, .bar-fill, .hist-rod, .spectrum-dot, .pj-spec-leads)", panel))
        void getComputedStyle(node).animationName;
      panel.removeAttribute("data-pj-rearm");
      if (panel !== compare) return;
      panel.setAttribute("data-pj-arriving", "");
      requestAnimationFrame(() => endArrival(panel, id));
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
  // A new width thins the ticks again and lays the spectrum out again
  // (its own height changing is not a reason to).
  let chartWidth = 0;
  if ("ResizeObserver" in window)
    new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      if (width === chartWidth) return;
      chartWidth = width;
      requestAnimationFrame(() => {
        thinTicks();
        layoutSpectrum();
        fitCompare();
      });
    }).observe(chart);
  // A new height leaves another floor under the rows (and, on a tall
  // screen, sets values at another size, so their lane is measured again).
  addEventListener(
    "resize",
    () =>
      requestAnimationFrame(() => {
        fitValueLane(laneRows);
        fitCompare();
      }),
    { passive: true },
  );

  // The lane is read again when the width or the reading mode changes (the
  // text edge moves with the width, and reading mode hides the rail); a new
  // answer places every unit glyph again and moves the anchors with them.
  function relane() {
    const lane = readLane();
    if (lane === laneWidth) return;
    laneWidth = lane;
    for (const head of $$("#matrix tbody td:first-child[data-pj-unit]")) placeGlyph(head);
    const unit = $(":scope > .pj-ev-head .pj-ev-unit", chart);
    if (unit) unit.toggleAttribute("data-hang", hangs(unit.textContent));
    kit.emit("anchors", { act: 3 });
    kit.emit("anchors", { act: 4 });
  }
  addEventListener("resize", () => requestAnimationFrame(relane), { passive: true });
  let reading = document.body.classList.contains("read-mode");
  kit.on("sync", () => {
    if (document.body.classList.contains("read-mode") === reading) return;
    reading = !reading;
    relane();
  });
  // Reading on: the lane and the phone layout change with the width.
  for (const query of ["(max-width: 1100px)", "(max-width: 760px)"])
    matchMedia(query).addEventListener?.("change", () => {
      relane();
      kit.emit("anchors", { act: 4 });
      kit.emit("anchors", { act: 3 });
      placePanels();
    });
  document.fonts?.ready.then(() => {
    grownFor = "";
    widths.clear();
    valueWidths.clear();
    fitValueLane(laneRows);
    for (const head of $$("#matrix tbody td:first-child[data-pj-unit]")) placeGlyph(head);
    kit.emit("anchors", { act: 3 });
    kit.emit("anchors", { act: 4 });
    fitPlaneSoon();
    layoutSpectrum();
    fitCompare();
  });
})();
