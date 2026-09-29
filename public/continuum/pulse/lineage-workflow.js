/* Frontier Pulse · chapters 05-06, lineage and workflow. Owner: U6 lineage-workflow. Spec: .cache/pulse-design/PULSE-SPEC.md §6.5-§6.6.

   Lineage keeps the reference's four trace buttons as the four planes of one
   chain. This module adds what the reference does not print (the report's
   number, date and capture hash on the publication; the unit, the rank in
   its own cohort and the conditions on the claim), draws the joints between
   the planes, keeps one outline on the plane in hand, and rewrites the trace
   dialogs in words.

   Workflow keeps the reference's stage buttons. The reference redraws every
   stage on each change, so each redraw is decorated again before it paints;
   the ring and the fill live on the graph element itself, which survives the
   redraws, so they glide instead of starting over. */
(() => {
  "use strict";
  const kit = globalThis.__PULSE_KIT__;
  if (!kit) return;
  const { app, index, $, $$, make, on, watch, current, ordinal, fmtDate } = kit;
  const cohort = kit.cohort();
  const own = (el) => kit.own(el);
  const pad = (n) => String(n).padStart(2, "0");
  const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  const px = (value) => parseFloat(value) || 0;
  const cohorts = cohort ? cohort.cohortIndex(index.data.observations) : new Map();
  const nameOf = (modelId) => index.maps.models.get(modelId)?.name || modelId;

  /* ---- 05 Lineage ------------------------------------------------------ */
  const lineage = $(".panel.lineage");
  const chain = $("#lineage-graph");
  const planes = chain ? $$(":scope > .trace-node[data-trace]", chain) : [];
  if (lineage && chain && planes.length === 4) {
    const stage = Object.fromEntries(planes.map((plane) => [plane.dataset.trace, plane]));
    for (const [k, plane] of planes.entries()) {
      plane.style.setProperty("--pj-k", k);
      // "01 · Source": the chapter's numbering, not a path.
      const small = $(":scope > small", plane);
      const parts = small?.textContent.split("/").map((part) => part.trim());
      if (parts?.length === 2) small.textContent = `${parts[0]} · ${cap(parts[1])}`;
      $(":scope > i", plane)?.setAttribute("aria-hidden", "true");
    }
    for (const block of [$(".lineage-title", lineage), chain, $(".lineage-footer", lineage)]) block?.setAttribute("data-pj-quiet", "");
    // The chain and the footer are divs over the field: a click there must
    // not pick the nearest mark behind them.
    kit.surface(chain);
    const footer = $(".lineage-footer", lineage);
    if (footer) kit.surface(footer);

    // Each plane's foot names its record: the report's number, date and
    // capture hash; the configuration's provider and release; the
    // evaluation's unit and direction, in words.
    const foot = (id) => {
      const meta = own(make("span", "pj-lw-meta"));
      meta.dataset.pjMeta = "";
      $(`#${id}`)?.after(meta);
      return meta;
    };
    const sourceMeta = foot("lineage-source");
    const modelMeta = foot("lineage-model");
    const evaluationMeta = foot("lineage-evaluation");
    // Segments break only at their separators.
    const segments = (meta, parts) => {
      meta.replaceChildren();
      parts.filter(Boolean).forEach((part, i) => {
        if (i) meta.append(" · ");
        const piece = typeof part === "string" ? make("span", "", part) : part;
        piece.classList.add("pj-lw-seg");
        meta.append(piece);
      });
    };

    // Plane 4, the claim: the unit hung beside the value, the rank inside the
    // value's own cohort, and the conditions as the report printed them.
    const claim = stage.observation;
    const value = $("#lineage-value");
    const glyph = own(make("span", "ev-unit pj-lw-unit"));
    glyph.setAttribute("aria-hidden", "true");
    glyph.dataset.pjMeta = "";
    const rank = own(make("span", "ev-rank pj-lw-rank"));
    rank.dataset.pjMeta = "";
    const conditions = own(make("span", "pj-lw-cond"));
    conditions.dataset.pjMeta = "";
    conditions.id = "pj-lw-conditions";
    // The conditions are the claim's description, not part of its name: the
    // button reads its value and rank, then the conditions once.
    conditions.setAttribute("aria-hidden", "true");
    value?.after(glyph, rank, conditions);
    claim.setAttribute("aria-describedby", conditions.id);

    // Three joints, one per seam. The reference's two paths are the first
    // two; the third is this module's.
    const svg = $(":scope > svg", chain);
    const joints = svg ? $$(".trace-path", svg) : [];
    if (svg && joints.length < 3) {
      const third = own(document.createElementNS("http://www.w3.org/2000/svg", "path"));
      third.setAttribute("class", "trace-path pj-joint");
      svg.append(third);
      joints.push(third);
    }
    joints.forEach((path, k) => {
      path.setAttribute("pathLength", "100");
      path.style.setProperty("--pj-k", k);
    });

    // One outline marks the plane in hand: the original cell, or the plane
    // whose trace is open.
    const ring = own(make("i", "pj-lw-ring"));
    ring.setAttribute("aria-hidden", "true");
    chain.append(ring);

    const spokenUnit = (unit, direction) =>
      `${unit === "%" ? "percent" : unit}, ${direction === "lower" ? "lower" : "higher"} is better`;

    let drawn = "";
    function renderChain() {
      const { state } = current();
      const source = index.maps.sources.get(state.report);
      const o = index.maps.observations.get(state.cell) || null;
      const key = `${state.report}|${o?.id || ""}`;
      if (key === drawn) return false;
      drawn = key;
      // Plane 1: "[01] · 1 Jun 2026 · sha 3f0c…" from the report's own record.
      if (source) {
        const date = make("time", "", fmtDate(source.publishedAt));
        if (source.publishedAt) date.dateTime = source.publishedAt;
        const sha = make("span", "pj-lw-sha");
        if (source.sha256) {
          // The short hash is for the eye; a listener hears what it is.
          const seen = make("span", "", `sha ${source.sha256.slice(0, 4)}…`);
          seen.setAttribute("aria-hidden", "true");
          sha.append(seen, make("span", "sr-only", `capture hash beginning ${source.sha256.slice(0, 4)}`));
          sha.title = `SHA-256 ${source.sha256}`;
        } else sha.textContent = "no capture hash";
        segments(sourceMeta, [make("span", "pj-lw-n", `[${ordinal(source.id)}]`), date, sha]);
      } else segments(sourceMeta, []);
      // Plane 2: who made the configuration and when it was released. The
      // registry's own record only; nothing flows back from the cell.
      const model = o && index.maps.models.get(o.modelId);
      segments(modelMeta, model ? [model.provider || "Provider not recorded", model.releasedAt ? `released ${fmtDate(model.releasedAt)}` : "release date not recorded"] : []);
      // Plane 3: the unit and direction in words.
      const evaluation = o && index.maps.benchmarks.get(o.benchmarkId);
      segments(evaluationMeta, evaluation ? [evaluation.unit, evaluation.direction === "lower" ? "lower is better" : "higher is better"] : []);
      // Plane 4. Only a finite value in a cohort of two or more has a rank;
      // a lone number says so in words, and a missing one says which kind.
      rank.replaceChildren();
      glyph.replaceChildren();
      const benchmark = o && index.maps.benchmarks.get(o.benchmarkId);
      const kind = o && cohort ? cohort.cellState(o) : o ? (Number.isFinite(o.value) ? "numeric" : "not-reported") : "none";
      claim.dataset.pjState = kind;
      let spoken = "";
      if (!o) {
        rank.append(make("span", "", "No recovered observation in this report"));
      } else if (kind !== "numeric") {
        // The kind keeps its own words; they are said once, in the value
        // when the report printed them there, or here when it printed a dash.
        const words = cohort ? cohort.cellStateLabel(kind, o.displayValue) : "Not reported";
        const shown = (value?.textContent || "").trim();
        rank.append(make("span", "", words && words !== shown ? `${words} · no rank` : "No rank"));
      } else if (benchmark && cohort) {
        const peers = cohorts.get(cohort.cohortKey(o.sourceId, o.benchmarkId)) || [o];
        const entry = cohort.competitionRank(o, peers, benchmark, nameOf);
        glyph.append(make("span", "ev-unit-name", benchmark.unit), " ", make("span", "ev-unit-arrow", benchmark.direction === "lower" ? "↓" : "↑"));
        if (benchmark.direction === "lower") glyph.append(make("span", "ev-unit-note", " lower is better"));
        spoken = spokenUnit(benchmark.unit, benchmark.direction);
        if (entry && entry.rankable) {
          const label = make("span", "ev-rank-label", entry.label);
          if (entry.tied) label.setAttribute("aria-hidden", "true");
          rank.append(label, ` in [${ordinal(o.sourceId)}]`);
          if (entry.tied) rank.append(make("span", "sr-only", `tied, ${entry.position} of ${entry.cohortSize} in report ${ordinal(o.sourceId)}`));
          if (entry.cohortNonnumeric > 0) rank.append(make("span", "ev-rank-without", `· ${entry.cohortNonnumeric} without a number`));
          if (entry.conditionsNote) {
            const chip = make("span", "ev-chip ev-chip-conditions", "Conditions differ");
            chip.title = entry.conditionsNote;
            chip.append(make("span", "sr-only", `: ${entry.conditionsNote}`));
            rank.append(chip);
          }
        } else {
          rank.append(make("span", "ev-rank-label", "Only result in this report"));
        }
      }
      if (spoken) rank.prepend(make("span", "sr-only", `${spoken}. `));
      glyph.hidden = !spoken;
      breakable(conditions, o?.conditions || "");
      conditions.hidden = !o?.conditions;
      return true;
    }

    // The conditions print verbatim. A long run with no space in it
    // ("163840/context300000/maxout65536,6h") may break after its own
    // separators, or where letters meet digits, instead of mid-number:
    // <wbr> adds a break chance and no text.
    function breakable(el, text) {
      el.replaceChildren();
      for (const piece of text.split(/(\s+)/)) {
        if (piece.length < 14 || /\s/.test(piece)) {
          el.append(piece);
          continue;
        }
        const parts = piece.split(/(?<=[/,;:=+|])|(?<=[A-Za-z])(?=\d{3,})/);
        parts.forEach((part, i) => {
          if (i) el.append(make("wbr"));
          el.append(part);
        });
      }
    }

    // The glyph hangs in the seam left of the claim when it fits there, and
    // otherwise leads the rank line, as the dashboard's UnitGlyph does.
    function hangGlyph() {
      if (glyph.hidden) return glyph.remove();
      // Measure it where it would hang, then keep it there or lead with it.
      glyph.removeAttribute("data-lead");
      if (glyph.previousElementSibling !== value) value.after(glyph);
      const row = lineage.dataset.pjChain === "row";
      const seam = claim.offsetLeft - (stage.evaluation.offsetLeft + stage.evaluation.offsetWidth);
      // 7px from the claim's frame, at least 7px clear of the plane before.
      if (!row || glyph.getBoundingClientRect().width > seam - 14) {
        glyph.setAttribute("data-lead", "");
        rank.prepend(glyph);
      }
    }
    // Hung, the glyph sits on the horizon where it crosses the seam: the
    // unit labels the line the claim hangs on. A translate, so nothing moves
    // in the layout.
    function levelGlyph() {
      const y = bandY();
      if (glyph.hidden || glyph.hasAttribute("data-lead") || y === null) return glyph.style.removeProperty("--pj-lw-glyph-dy");
      const at = claim.offsetTop + glyph.offsetTop + glyph.offsetHeight / 2;
      glyph.style.setProperty("--pj-lw-glyph-dy", `${(y - at).toFixed(1)}px`);
    }

    // The chain is a row of four planes from 761px and a stack on phones.
    function layoutChain() {
      const row = getComputedStyle(chain).getPropertyValue("--pj-chain").trim() === "row";
      lineage.dataset.pjChain = row ? "row" : "stack";
    }

    // A plane keeps its longest word whole while the row can hold every
    // plane's. When it cannot (a narrow tablet, long names), a name may
    // break at its own seams first: "Banker·Tool·Bench", "Qwen·3.8-·Max".
    // Only when even that overflows do the planes share the row evenly and
    // a word break anywhere. Measured from the plain names each time, so
    // the choice never feeds on itself.
    const names = ["#lineage-source", "#lineage-model", "#lineage-evaluation"].map((id) => $(id)).filter(Boolean);
    const SEAMS = /(?<=[a-z])(?=[A-Z])|(?<=[-/])(?=\S)|(?<=[A-Za-z])(?=\d)/;
    let softened = false;
    function soften(on) {
      softened = on;
      chain.toggleAttribute("data-pj-soft", on);
      for (const name of names) {
        const soft = name.querySelector("wbr");
        if (!on) {
          if (soft) name.textContent = name.textContent;
          continue;
        }
        if (soft) continue;
        // <wbr> adds a break chance and no text: the name reads the same.
        const parts = name.textContent.split(SEAMS);
        if (parts.length < 2) continue;
        name.replaceChildren();
        parts.forEach((part, i) => {
          if (i) name.append(own(make("wbr")));
          name.append(part);
        });
      }
    }
    function fitChain() {
      chain.removeAttribute("data-pj-tight");
      soften(false);
      if (lineage.dataset.pjChain !== "row") return;
      const over = () => chain.scrollWidth > chain.clientWidth + 1;
      if (!over()) return;
      soften(true);
      if (over()) chain.setAttribute("data-pj-tight", "");
    }

    // The footer rises into the room the claim leaves under the first three
    // planes, and stops at the claim's seam, so it never crosses the claim.
    const lead = [stage.source, stage.model, stage.evaluation];
    function riseFooter() {
      if (!footer) return;
      if (lineage.dataset.pjChain !== "row" || document.body.classList.contains("read-mode")) {
        lineage.style.removeProperty("--pj-lw-rise");
        lineage.style.removeProperty("--pj-lw-foot");
        return;
      }
      const lower = Math.max(...lead.map((p) => p.offsetTop + p.offsetHeight));
      const edge = stage.evaluation.offsetLeft + stage.evaluation.offsetWidth;
      lineage.style.setProperty("--pj-lw-rise", `${Math.max(0, Math.floor(chain.clientHeight - lower))}px`);
      lineage.style.setProperty("--pj-lw-foot", `${Math.floor(edge)}px`);
    }

    // Joints: the Model Card's L, from one plane's edge across the seam into
    // the next one's corner. In a row the L turns on its side.
    const box = (plane) => ({
      l: plane.offsetLeft,
      t: plane.offsetTop,
      r: plane.offsetLeft + plane.offsetWidth,
      b: plane.offsetTop + plane.offsetHeight,
    });
    function drawJoints() {
      if (!svg || !chain.clientWidth) return;
      svg.setAttribute("viewBox", `0 0 ${chain.clientWidth} ${chain.clientHeight}`);
      svg.setAttribute("preserveAspectRatio", "none");
      const boxes = planes.map(box);
      const row = lineage.dataset.pjChain === "row";
      joints.forEach((path, k) => {
        const p = boxes[k], n = boxes[k + 1];
        if (!n) return path.setAttribute("d", "");
        path.setAttribute("d", row ? `M${p.r} ${n.t - 6}H${n.l}V${n.t + 6}` : `M${n.l - 6} ${p.b}V${n.t}H${n.l + 6}`);
      });
    }

    const dialogKind = () => {
      const kind = $("#dialog-kind");
      const match = /^CONTINUUM \/ (.+)$/.exec(kind?.textContent.trim() || "");
      return (match ? match[1].toLowerCase() : kind?.dataset.kind) || "";
    };
    const inHand = () => {
      const kind = $("#tool-dialog")?.open ? dialogKind() : "";
      return kind.startsWith("trace-") && stage[kind.slice(6)] ? kind.slice(6) : "observation";
    };
    let ringAt = "";
    function placeRing() {
      const plane = stage[inHand()];
      const b = box(plane);
      ring.style.setProperty("--x", `${b.l}px`);
      ring.style.setProperty("--y", `${b.t}px`);
      ring.style.setProperty("--w", `${b.r - b.l}px`);
      ring.style.setProperty("--h", `${b.b - b.t}px`);
      ring.dataset.at = plane.dataset.trace;
      // The first placement never travels.
      if (!ringAt) requestAnimationFrame(() => ring.setAttribute("data-pj-placed", ""));
      ringAt = plane.dataset.trace;
      for (const other of planes) other.toggleAttribute("data-pj-in-hand", other === plane);
    }

    // The horizon runs along the centre line of the plane row (spec §3.6):
    // the middle of the band all four planes share, so it passes through
    // every plane and every seam, and never under the footer.
    let anchored = null;
    // The band's centre in the chain's own coordinates.
    const bandY = () => {
      if (lineage.dataset.pjChain !== "row") return null;
      const top = Math.max(...planes.map((p) => p.offsetTop));
      const bottom = Math.min(...planes.map((p) => p.offsetTop + p.offsetHeight));
      return (top + bottom) / 2;
    };
    const anchorY = () => {
      if (document.body.classList.contains("read-mode") || innerWidth <= 760) return null;
      const y = bandY();
      // The horizon's owner removes the panel's handoff travel from this y.
      return y === null ? null : chain.getBoundingClientRect().top + y;
    };
    kit.anchor(5, anchorY);

    // A short window scrolls the chapter; its edges fade where there is more.
    function markMore() {
      const room = lineage.scrollHeight - lineage.clientHeight;
      const scrolls = room > 2 && /auto|scroll/.test(getComputedStyle(lineage).overflowY);
      const before = scrolls && lineage.scrollTop > 2;
      const after = scrolls && lineage.scrollTop < room - 2;
      const more = before && after ? "both" : after ? "end" : before ? "start" : "";
      if (more) lineage.dataset.pjMore = more;
      else delete lineage.dataset.pjMore;
    }
    lineage.addEventListener("scroll", markMore, { passive: true });

    function refresh() {
      layoutChain();
      fitChain();
      hangGlyph();
      levelGlyph();
      drawJoints();
      placeRing();
      riseFooter();
      markMore();
      if (current().act === 5) {
        const y = anchorY();
        if (y !== anchored && (y === null || anchored === null || Math.abs(y - anchored) > 0.5)) {
          anchored = y;
          kit.emit("anchors", { act: 5 });
        }
      }
    }
    // Layout is read only while the chapter can be seen: an inactive panel
    // is skipped by content-visibility, and its arrival places everything.
    const shown = () => lineage.classList.contains("active") || lineage.hasAttribute("data-pj-live") || document.body.classList.contains("read-mode");
    renderChain();
    if (shown()) refresh();
    // The story writes the four names on every render; only a new report or
    // cell changes the chain.
    watch("#lineage-graph", () => {
      const changed = renderChain();
      // The story rewrites each name's text on every render; its break
      // chances go back in before the frame paints.
      if (softened) soften(true);
      if (changed && shown()) refresh();
    }, { now: false });
    if ("ResizeObserver" in window) {
      const sizes = new ResizeObserver(() => {
        if (shown()) refresh();
      });
      sizes.observe(chain);
      planes.forEach((plane) => sizes.observe(plane));
    }
    document.fonts?.ready.then(() => shown() && refresh());
    on("arrive", ({ panel }) => {
      if (panel === lineage) refresh();
    }, { replay: true });

    // Trace dialogs: the four planes again as a list, then the record in words.
    const KEYS = {
      source: {
        id: "Report identity", name: "Name", url: "Address", publishedAt: "Published", retrievedAt: "Retrieved",
        kind: "Kind of report", notes: "Notes", status: "Capture status", rawPath: "Raw capture",
        sha256: "Capture hash (SHA-256)", observationCount: "Cells", numericObservationCount: "Numeric cells",
      },
      model: { id: "Registry identity", name: "Name", provider: "Provider", releasedAt: "Release date" },
      evaluation: { id: "Evaluation identity", name: "Name", unit: "Unit", direction: "Direction", domain: "Domain", protocol: "Protocol" },
      observation: {
        id: "Cell identity", modelId: "Configuration", benchmarkId: "Evaluation", sourceId: "Report", date: "Date",
        value: "Value", displayValue: "Printed value", conditions: "Conditions",
      },
    };
    const DATES = new Set(["publishedAt", "releasedAt", "date"]);
    // Values that are slugs in the record read as words: "official-model-
    // report" is an "Official model report". Identities stay as recorded.
    const SLUGS = new Set(["kind", "status", "domain"]);
    const SAID = { "retrieved-no-scores": "Retrieved, no scores" };
    const words = (key) => cap(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " "));
    const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
    function valueFor(stageName, key, raw, record) {
      // A cell without a number keeps its own kind's words, never a blank.
      if (stageName === "observation" && key === "value" && !Number.isFinite(record.value)) {
        return cohort ? cohort.cellStateLabel(cohort.cellState(record), record.displayValue) : "Not reported";
      }
      // An undated report is "Undated", as everywhere else on the page.
      if (raw === null || raw === undefined || raw === "") return key === "publishedAt" ? "Undated" : "Not recorded";
      if (DATES.has(key)) return fmtDate(raw);
      if (key === "retrievedAt") {
        const when = new Date(raw);
        return Number.isNaN(when.getTime()) ? String(raw) : `${fmtDate(raw)} · ${TIME.format(when)} UTC`;
      }
      if (key === "direction") return raw === "lower" ? "Lower is better" : "Higher is better";
      if (stageName === "observation" && key === "modelId") return nameOf(raw);
      if (stageName === "observation" && key === "benchmarkId") return index.maps.benchmarks.get(raw)?.name || String(raw);
      if (stageName === "observation" && key === "sourceId") return `[${ordinal(raw)}] ${index.maps.sources.get(raw)?.name || raw}`;
      // The protocol names the report (and variant) whose protocol the
      // evaluation follows; it reads as that report, not as its id.
      if (stageName === "evaluation" && key === "protocol") {
        const [head, ...variant] = String(raw).split(" / ");
        const report = index.maps.sources.get(head);
        if (report) return `As printed in [${ordinal(report.id)}] ${report.name}${variant.length ? ` · ${variant.join(" / ")}` : ""}`;
        return String(raw);
      }
      if (SLUGS.has(key) && typeof raw === "string") return SAID[raw] || cap(raw.replace(/[-_]+/g, " "));
      if (typeof raw === "boolean") return raw ? "Yes" : "No";
      if (typeof raw === "object") return Array.isArray(raw) && !raw.length ? "None" : JSON.stringify(raw);
      return String(raw);
    }
    const STAGES = [
      ["source", "01", "Source"],
      ["model", "02", "Configuration"],
      ["evaluation", "03", "Evaluation"],
      ["observation", "04", "Original cell"],
    ];
    function recordFor(stageName) {
      const { state } = current();
      const o = index.maps.observations.get(state.cell) || null;
      if (stageName === "source") return index.maps.sources.get(state.report) || null;
      if (!o) return null;
      if (stageName === "model") return index.maps.models.get(o.modelId) || null;
      if (stageName === "evaluation") return index.maps.benchmarks.get(o.benchmarkId) || null;
      return o;
    }
    function rewriteTrace(content) {
      const kind = dialogKind();
      if (!kind.startsWith("trace-") || content.querySelector(":scope > .pj-lw-chain")) return;
      const at = kind.slice(6);
      const title = $("#tool-title", content);
      const row = STAGES.find(([name]) => name === at);
      if (title && row) title.textContent = `${row[1]} · ${title.textContent.replace(/^\d+\s*\/\s*/, "")}`;
      // The chain, with the plane this dialog traces marked.
      const list = own(make("ol", "pj-lw-chain"));
      list.setAttribute("aria-label", "The chain behind the selected value");
      for (const [name, n, label] of STAGES) {
        const item = make("li");
        const plane = stage[name];
        const named = name === "observation" ? $("#lineage-value")?.textContent : $("span[id]", plane)?.textContent;
        const button = make("button", "pj-lw-step");
        button.type = "button";
        button.dataset.pjTrace = name;
        if (name === at) button.setAttribute("aria-current", "step");
        button.append(make("small", "", `${n} · ${label}`), make("b", "", named || "Not recorded"));
        item.append(button);
        list.append(item);
      }
      (content.querySelector(".dialog-intro") || title)?.after(list);
      // The record: sentence-case keys, "Not recorded" for anything missing.
      const record = recordFor(at);
      const grid = $("dl.detail-grid", content);
      if (grid && record) {
        const keys = KEYS[at] || {};
        const rows = [...grid.children];
        for (let i = 0; i + 1 < rows.length; i += 2) {
          const dt = rows[i], dd = rows[i + 1];
          const key = dt.textContent.trim();
          dt.textContent = keys[key] || words(key);
          const raw = Object.prototype.hasOwnProperty.call(record, key) ? record[key] : dd.textContent;
          const text = valueFor(at, key, raw, record);
          if (key === "url" && /^https?:\/\//.test(String(raw))) {
            const link = make("a", "", String(raw));
            link.href = String(raw);
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            dd.replaceChildren(link);
          } else if (dd.textContent !== text) dd.textContent = text;
          if (/^(sha256|id|rawPath|modelId|benchmarkId|sourceId)$/.test(key)) dd.classList.add("pj-lw-code");
          if (text === "Not recorded" || text === "Undated") dd.classList.add("pj-lw-missing");
        }
      }
    }
    watch("#tool-content", rewriteTrace, { now: false });
    // Steps in the dialog's chain open that plane's trace in place.
    $("#tool-dialog")?.addEventListener("click", (event) => {
      const step = event.target.closest?.(".pj-lw-step");
      if (!step || step.getAttribute("aria-current") === "step") return;
      app.open(`trace-${step.dataset.pjTrace}`);
      requestAnimationFrame(() => $(`.pj-lw-step[data-pj-trace="${step.dataset.pjTrace}"]`)?.focus({ preventScroll: true }));
    });
    // The outline follows the trace while its dialog is open and returns to
    // the cell when it closes.
    watch("#dialog-kind", () => placeRing(), { now: false });
    $("#tool-dialog")?.addEventListener("close", () => placeRing());
  }

  /* ---- 06 Workflow ----------------------------------------------------- */
  const workflow = $(".panel.workflow");
  const graph = $("#workflow-graph");
  if (workflow && graph) {
    const controls = $(".workflow-controls", workflow);
    const details = $(".workflow-details", workflow);
    // Reading order: the deck asks the reader to play, so the controls follow
    // it and the stages follow them. The DOM is moved, not only the picture,
    // so tab order and visual order stay one order.
    if (controls && controls.nextElementSibling !== graph) graph.before(controls);
    for (const block of [$(".compact-heading", workflow), controls, graph, details]) block?.setAttribute("data-pj-quiet", "");
    for (const block of [controls, graph, details]) if (block) kit.surface(block);
    // The simulation label is a neutral chip and says what it is not.
    const badge = $(".simulation-badge", workflow);
    if (badge) {
      badge.classList.add("ev-chip");
      if (!/nothing measured/i.test(badge.textContent)) badge.textContent = "Local simulation · no model calls · nothing measured";
    }
    // The folio carries that badge where it has room. Where the folio drops
    // it (laptops under 1280px, tablets, phones), the chapter still says what
    // it is, beside its controls.
    const disclosure = badge ? own(make("span", "ev-chip pj-lw-sim", badge.textContent)) : null;
    if (disclosure) {
      disclosure.dataset.pjMeta = "";
      disclosure.hidden = true;
      controls?.append(disclosure);
    }
    const disclose = () => {
      if (disclosure) disclosure.hidden = badge.getClientRects().length > 0;
    };
    const responsibility = details?.firstElementChild || null;
    responsibility?.classList.add("pj-lw-plane");

    const ROLES = ["Contract", "Contract", "Contract", "Contract", "Independent", "Contract"];
    const runState = () => app.stats().run || { cursor: -1, status: "idle", attempt: 1, events: [] };
    const readVar = (el, name) => px(getComputedStyle(el).getPropertyValue(name));

    // Each attempt at the gate keeps its own line: a retry never erases the
    // failure before it.
    function attempts(run) {
      const tries = new Map();
      for (const event of run.events || []) {
        if (event.step !== "Verify") continue;
        const now = tries.get(event.attempt) || "waiting";
        tries.set(event.attempt, event.status === "failed" ? "failed" : event.status === "simulated" ? "simulated" : now);
      }
      return [...tries.entries()].sort((a, b) => a[0] - b[0]);
    }

    let ringShown = false;
    function decorate() {
      const nodes = $$(":scope > .workflow-node", graph);
      if (nodes.length !== 6) return;
      const run = runState();
      const playing = /pause/i.test($("#run-play")?.textContent || "");
      nodes.forEach((node, i) => {
        node.dataset.pjRow = "";
        $(":scope > small", node)?.setAttribute("aria-hidden", "true");
        const name = $(":scope > b", node);
        // Idempotent: the story's redraw is decorated once, and a re-casing
        // of the same stages (integration.js) adds nothing.
        if (name && !$(":scope > .pj-lw-role", node)) {
          name.dataset.pjN = pad(i + 1);
          // The role reads under the name: "Contract", or "Independent".
          const role = own(make("span", "pj-lw-role", ROLES[i]));
          // On the stepper the verifier's lane has no label of its own, so
          // its role names the authority in full.
          if (i === 4) role.append(make("span", "pj-lw-authority", " authority"));
          name.after(role);
        }
      });
      const verifier = nodes[4];
      verifier.dataset.pjLane = "independent";
      // The attempts hang beside the verifier once there has been more than
      // one, or the first one failed. They are rebuilt only when they change:
      // any other childList change under the graph makes integration.js
      // re-mark what is fresh, and a failure's shake must survive the
      // re-casing that follows each redraw.
      const tries = attempts(run);
      const listed = tries.length > 1 || tries.some(([, status]) => status === "failed") ? tries : [];
      const key = listed.map(([attempt, status]) => `${attempt}:${status}`).join(" ");
      const existing = $(":scope > .pj-lw-tries", verifier);
      if ((existing?.dataset.pjKey || "") !== key) {
        existing?.remove();
        if (listed.length) {
          const list = own(make("span", "pj-lw-tries"));
          list.dataset.pjMeta = "";
          list.dataset.pjKey = key;
          for (const [attempt, status] of listed) {
            const line = make("span", "pj-lw-try", `try ${attempt} · ${status === "failed" ? "gate failed" : status}`);
            line.dataset.pjTry = status;
            list.append(line);
          }
          verifier.append(list);
        }
      }
      // The lane the verifier drops into, labelled with its authority.
      if (!$(":scope > .pj-lw-lane", graph)) {
        const lane = own(make("span", "pj-lw-lane"));
        lane.setAttribute("aria-hidden", "true");
        lane.append(make("span", "", "Independent authority"));
        graph.append(lane);
      }
      graph.toggleAttribute("data-pj-broken", run.status === "blocked");
      graph.toggleAttribute("data-pj-playing", playing && run.status === "running");
      recase();
      if (!visible()) return;
      place(nodes, run);
      placePlane(nodes);
    }
    const visible = () => workflow.classList.contains("active") || workflow.hasAttribute("data-pj-live") || document.body.classList.contains("read-mode");

    // Geometry: the glyphs sit on the track at each stage's start; the ring
    // and the fill are the graph's own ::before and ::after.
    function place(nodes = $$(":scope > .workflow-node", graph), run = runState()) {
      if (nodes.length !== 6 || !graph.clientWidth) return;
      const gx = readVar(nodes[0], "--pj-glyph-x");
      const gy = readVar(nodes[0], "--pj-glyph-y");
      // offsetLeft/Top include the verifier's relative drop (or indent), and
      // no arrival translate, so the ring lands where the stage rests.
      const at = (node) => ({ x: node.offsetLeft + gx, y: node.offsetTop + gy });
      // The lane's rule runs under the tallest contract label, and the
      // verifier drops just below it, so no rule ever crosses a word.
      const vertical = getComputedStyle(graph).getPropertyValue("--pj-wf-axis").trim() === "y";
      if (vertical) {
        graph.style.removeProperty("--pj-verifier-drop");
        graph.style.removeProperty("--pj-lane-y");
      } else {
        const labels = Math.max(...nodes.filter((_, i) => i !== 4).map((node) => node.offsetTop + node.offsetHeight));
        const lane = Math.ceil(labels + 12);
        graph.style.setProperty("--pj-lane-y", `${lane}px`);
        graph.style.setProperty("--pj-verifier-drop", `${Math.ceil(lane + 22 - nodes[0].offsetTop)}px`);
        // The lane's label ends just before the verifier it names.
        graph.style.setProperty("--pj-lane-label-x", `${Math.max(0, nodes[4].offsetLeft - 12)}px`);
      }
      // The attempts hang to the right of the verifier where the lane has
      // room for them, and to its left where it does not.
      const tries = $(":scope > .pj-lw-tries", nodes[4]);
      if (tries) {
        const room = graph.clientWidth - (nodes[4].offsetLeft + nodes[4].offsetWidth) - 14;
        if (!vertical && tries.offsetWidth > room) tries.dataset.pjSide = "left";
        else delete tries.dataset.pjSide;
      }
      const first = at(nodes[0]), last = at(nodes[5]);
      graph.style.setProperty("--pj-wf-x0", `${first.x}px`);
      graph.style.setProperty("--pj-wf-y0", `${first.y}px`);
      graph.style.setProperty("--pj-wf-x1", `${last.x}px`);
      graph.style.setProperty("--pj-wf-y1", `${last.y}px`);
      // The stage in hand: the furthest one the run has reached, while a run
      // is in hand (running, paused, blocked or complete). None before.
      const inHand = run.status === "idle" || run.cursor < 0 ? -1 : Math.min(5, run.cursor);
      if (inHand < 0) {
        graph.removeAttribute("data-pj-ring");
        ringShown = false;
        return;
      }
      const spot = at(nodes[inHand]);
      graph.style.setProperty("--pj-ring-x", `${spot.x}px`);
      graph.style.setProperty("--pj-ring-y", `${spot.y}px`);
      graph.dataset.pjRingAt = String(inHand);
      if (!ringShown) {
        // It appears where it belongs; it does not travel there.
        graph.dataset.pjRing = "jump";
        ringShown = true;
        requestAnimationFrame(() => {
          if (graph.dataset.pjRing === "jump") graph.dataset.pjRing = "on";
        });
      } else if (graph.dataset.pjRing !== "jump") graph.dataset.pjRing = "on";
    }

    // The responsibility being read hangs as a plane under its own tick.
    function placePlane(nodes = $$(":scope > .workflow-node", graph)) {
      if (!responsibility || !details) return;
      const active = nodes.find((node) => node.classList.contains("active")) || nodes[0];
      if (!active) return;
      const vertical = getComputedStyle(graph).getPropertyValue("--pj-wf-axis").trim() === "y";
      if (vertical) {
        details.style.setProperty("--pj-plane-x", "0px");
        return;
      }
      const left = graph.getBoundingClientRect().left + active.offsetLeft - details.getBoundingClientRect().left;
      const room = details.clientWidth - responsibility.offsetWidth;
      details.style.setProperty("--pj-plane-x", `${Math.max(0, Math.min(room, left))}px`);
      if (!details.hasAttribute("data-pj-placed")) requestAnimationFrame(() => details.setAttribute("data-pj-placed", ""));
    }

    // The trace reads "01 Intent · simulated · try 1".
    function recase() {
      for (const line of $$("#run-events > li")) {
        const parts = line.textContent.split(" / ");
        if (parts.length !== 4) continue;
        const [seq, step, status, attempt] = parts;
        const said = status === "retry-requested" ? "retry requested" : status;
        const next = `${seq} ${step} · ${said} · ${attempt}`;
        if (line.textContent !== next) line.textContent = next;
      }
    }

    decorate();
    watch("#workflow-graph", decorate, { now: false });
    // #run-play's label says whether the run is playing or paused.
    watch("#run-play", () => {
      const run = runState();
      graph.toggleAttribute("data-pj-playing", /pause/i.test($("#run-play").textContent) && run.status === "running");
    }, { now: false });
    watch("#run-events", recase, { now: false });
    if ("ResizeObserver" in window) new ResizeObserver(() => {
      if (!visible()) return;
      place();
      placePlane();
      disclose();
    }).observe(graph);
    document.fonts?.ready.then(() => {
      if (!visible()) return;
      place();
      placePlane();
    });

    // The horizon is the stage track (spec §3.6).
    kit.anchor(6, () => {
      if (document.body.classList.contains("read-mode") || innerWidth <= 760) return null;
      if (getComputedStyle(graph).getPropertyValue("--pj-wf-axis").trim() === "y") return null;
      const first = $(":scope > .workflow-node", graph);
      if (!first) return null;
      return graph.getBoundingClientRect().top + first.offsetTop + readVar(first, "--pj-glyph-y");
    });
    on("arrive", ({ panel }) => {
      if (panel !== workflow) return;
      place();
      placePlane();
      disclose();
    }, { replay: true });
  }

  // Every motion here is CSS written under body[data-pj-motion="on"], so
  // turning motion off from any of its four sources lands each element on
  // its final frame; nothing here runs a script animation of its own.
})();
