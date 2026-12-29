import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  FocusEvent,
  MouseEvent,
  PointerEvent,
} from "react";
import { domains } from "../../data/ontology";
import { cellState, cellStateLabel } from "../../lib/cohort";
import {
  MISSING_KINDS,
  kindWords,
  reportCellIndex,
  reportMatrixGroups,
  reportModels,
  reportNumberTiers,
} from "../../lib/journal";
import type { ReportModel } from "../../lib/journal";
import type { CellState } from "../../lib/modelCard.types";
import { providerColor } from "../../lib/modelScores";
import type { ScoreBenchmark, ScoreObservation } from "../../lib/modelScores";
import type { SourceSummary } from "../../lib/overview";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { ModelCardLink, modelCardHref } from "../modelcard/ModelCardLink";
import type { OpenModelCardDetail } from "../modelcard/ModelCardLink";
import { inApp } from "./FigureChip";
import { useInlineSize } from "./ReleaseDateline";

/** Below this figure width the cells draw at 8px instead of 12px. */
const SMALL_BELOW = 560;
/**
 * Between the phone width and this one (a laptop's article column, or a
 * desk's beside the contents rail) the grid is set snug: a 4px gap between
 * cells, 6px between capabilities and a narrower name lane, so a 40-column
 * report shows every column whole instead of the last few behind the edge.
 */
const SNUG_BELOW = 1100;
/** A column's pitch over its cell: the gap between neighbouring cells. */
const PITCH_GAP = 5;
const SNUG_GAP = 4;

const domainInk = (id: string) =>
  domains.find((d) => d.id === id)?.color ?? "#847f7a";

/** "57.9%, higher is better" or "Not reported": a cell in words. */
function cellWords(o: ScoreObservation, benchmark: ScoreBenchmark) {
  const state = cellState(o);
  if (state !== "numeric") return cellStateLabel(state, o.displayValue);
  const unit =
    benchmark.unit && !o.displayValue.includes(benchmark.unit)
      ? ` ${benchmark.unit}`
      : "";
  return `${o.displayValue}${unit}, ${benchmark.direction === "lower" ? "lower" : "higher"} is better`;
}

/**
 * The report as a labelled matrix: a row per model in the digest's order,
 * names hanging in their own lane; a column per evaluation, gathered under
 * its capability and numbered over its cells, with a key under the grid
 * naming every number verbatim; one cell per reported cell, drawn by what the report
 * printed (filled for a number, hollow for not reported, dashed for a point
 * plotted without a number, slashed for not applicable) in the provider's
 * ink. A pair the report has no cell for stays blank. The grid is drawn at
 * its natural size and scrolls inside its own region when it is wider than
 * the page, names staying put. Cells are not tab stops; "Every cell as a
 * table" reaches each of them by keyboard as a link to its model card.
 */
export function ReportMatrix({ summary }: { summary: SourceSummary }) {
  const sourceId = summary.source.id;
  const models = useMemo(() => reportModels(summary), [summary]);
  const groups = useMemo(() => reportMatrixGroups(sourceId), [sourceId]);
  const columns = useMemo(() => groups.flatMap((g) => g.evaluations), [groups]);
  const cells = useMemo(() => reportCellIndex(sourceId), [sourceId]);
  const figureRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const width = useInlineSize(figureRef);
  const small = width > 0 && width < SMALL_BELOW;
  const snug = width >= SMALL_BELOW && width < SNUG_BELOW;
  const size = small ? 8 : 12;
  const gap = snug ? SNUG_GAP : PITCH_GAP;
  const [overflow, setOverflow] = useState(false);
  // The readout lives in its own small component: pointing across cells
  // re-renders one line of text, never the grid or its table.
  const say = useRef<Say["current"]>(() => {});
  const [tableOpen, setTableOpen] = useState(false);

  // The grid scrolls only when it is wider than its frame; then, and only
  // then, it is a named, focusable region a keyboard can scroll.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setOverflow(el.scrollWidth > el.clientWidth + 1);
  }, [width, size, gap]);

  // The legend counts the cells drawn here, so not those of a model the
  // public cannot use, which the digest leaves out and says so.
  const drawn = useMemo(() => {
    const shown = new Set(models.map((m) => m.id));
    return [...cells.values()].flat().filter((o) => shown.has(o.modelId));
  }, [cells, models]);
  const present = (["numeric", ...MISSING_KINDS] as CellState[])
    .map((k) => [k, drawn.filter((o) => cellState(o) === k).length] as const)
    .filter(([, count]) => count > 0);

  return (
    <figure
      ref={figureRef}
      className="jr-matrix"
      data-small={small || undefined}
      data-snug={snug || undefined}
      data-cells={drawn.length}
      aria-labelledby={`jr-mx-cap-${sourceId}`}
    >
      <div
        ref={scrollRef}
        className="jr-matrix-scroll edge-fade-x"
        role={overflow ? "region" : undefined}
        aria-label={overflow ? "Report matrix" : undefined}
        tabIndex={overflow ? 0 : undefined}
      >
        <MatrixGrid
          models={models}
          groups={groups}
          cells={cells}
          size={size}
          gap={gap}
          say={say}
        />
      </div>
      <MatrixReadout
        say={say}
        rest={
          small
            ? "Tap a cell to open that result in its model card."
            : "Point at a cell to read it; select it to open that result in its model card."
        }
      />
      <MatrixKey groups={groups} open={!small} />
      <figcaption id={`jr-mx-cap-${sourceId}`} className="jr-mx-caption">
        <span className="jr-mx-legend">
          {present.map(([k, count]) => (
            <span key={k} data-kind={k}>
              <EvidenceMark state={k} size={12} />
              {count.toLocaleString("en")}{" "}
              {k === "numeric"
                ? "numeric"
                : kindWords[k as keyof typeof kindWords]}
            </span>
          ))}
        </span>
        <span className="jr-mx-note">
          Every cell this report publishes for these models: a row per model, a
          column per evaluation, numbered as in the key and gathered by
          capability. A blank is a pair the report has no cell for; nothing is
          inferred there.
        </span>
      </figcaption>
      {/* The table is built only while it is open: closed, a large report
          would otherwise hold hundreds of links nobody can reach. */}
      <details
        className="jr-matrix-more"
        onToggle={(event) => setTableOpen(event.currentTarget.open)}
      >
        <summary>Every cell as a table</summary>
        {tableOpen && (
          <MatrixTable
            summary={summary}
            models={models}
            columns={columns}
            cells={cells}
          />
        )}
      </details>
    </figure>
  );
}

const cellAt = (target: EventTarget | null) =>
  (target as Element | null)?.closest<HTMLElement>(".jr-mx-cell") ?? null;

/**
 * The grid itself, memoised: it changes only with the report and the cell
 * size, so opening the table or resizing within one size never redraws it.
 */
const MatrixGrid = memo(function MatrixGrid({
  models,
  groups,
  cells,
  size,
  gap,
  say,
}: {
  models: ReportModel[];
  groups: ReturnType<typeof reportMatrixGroups>;
  cells: Map<string, ScoreObservation[]>;
  size: 8 | 12;
  /** The gap between neighbouring cells: a column's pitch is size + gap. */
  gap: number;
  say: Say;
}) {
  const columns = groups.flatMap((g) => g.evaluations);
  const benchmarkOf = new Map(columns.map((b) => [b.id, b]));
  // Each column's number, as the key under the grid and the table name it.
  const numberOf = new Map(columns.map((b, i) => [b.id, i + 1]));
  const tiers = reportNumberTiers(columns.length, size + gap);
  const observationOf = new Map(
    [...cells.values()].flat().map((o) => [o.id, o]),
  );
  const nameOf = (id: string) =>
    models.find((m) => m.id === id)?.model?.name || id;

  // Tracks: the name lane, then each group's columns and a spacer that
  // grows only as far as the group's label needs (an intrinsic track takes
  // a spanning item's extra width), so every label sits over its own
  // columns and never runs into the next group's.
  const template = [
    "[names] fit-content(var(--mx-lane))",
    ...groups.map(
      (g) =>
        `repeat(${g.evaluations.length}, var(--mx-pitch)) minmax(var(--mx-group-gap), auto)`,
    ),
  ].join(" ");
  const starts: number[] = [];
  let track = 2;
  for (const g of groups) {
    starts.push(track);
    track += g.evaluations.length + 1;
  }
  const columnOf = new Map<string, number>();
  groups.forEach((g, gi) =>
    g.evaluations.forEach((b, i) => columnOf.set(b.id, starts[gi] + i)),
  );

  // One delegated handler: a pointer on a cell opens its model card on
  // that very result, like the name links do for the model.
  const open = (event: MouseEvent) => {
    const cell = cellAt(event.target);
    if (!cell) return;
    const modelId = cell.dataset.model!;
    const observationId = cell.dataset.obs!;
    if (!inApp(event)) {
      window.open(modelCardHref(modelId, observationId), "_blank", "noopener");
      return;
    }
    window.dispatchEvent(
      new CustomEvent<OpenModelCardDetail>("unibench:open-model-card", {
        detail: { modelId, observationId },
      }),
    );
  };
  const hover = (event: PointerEvent) => {
    const cell = cellAt(event.target);
    const grid = event.currentTarget as HTMLElement;
    const row =
      cell?.dataset.row ??
      (event.target as Element | null)?.closest<HTMLElement>("[data-row]")
        ?.dataset.row;
    for (const band of grid.querySelectorAll<HTMLElement>(".jr-mx-band"))
      band.toggleAttribute("data-hot", band.dataset.row === row);
    const o = cell ? observationOf.get(cell.dataset.obs!) : undefined;
    const b = o && benchmarkOf.get(o.benchmarkId);
    // The pointed cell's column number stands out, so the key and the
    // table can be read from it.
    const number = b ? String(numberOf.get(b.id)) : "";
    for (const head of grid.querySelectorAll<HTMLElement>(".jr-mx-num"))
      head.toggleAttribute("data-hot", head.dataset.number === number);
    say.current(
      o && b
        ? {
            model: nameOf(o.modelId),
            number: numberOf.get(b.id)!,
            evaluation: b.name,
            words: cellWords(o, b),
          }
        : null,
    );
  };
  const leave = (event: PointerEvent) => {
    for (const hot of (
      event.currentTarget as HTMLElement
    ).querySelectorAll<HTMLElement>(
      ".jr-mx-band[data-hot], .jr-mx-num[data-hot]",
    ))
      hot.removeAttribute("data-hot");
    say.current(null);
  };

  return (
    <div
      className="jr-mx-grid"
      style={
        {
          gridTemplateColumns: template,
          "--mx-cell": `${size}px`,
          "--mx-gap": `${gap}px`,
          "--mx-tiers": tiers,
        } as CSSProperties
      }
      data-tiers={tiers}
      onClick={open}
      onPointerOver={hover}
      onPointerLeave={leave}
    >
      {/* The name lane's corner: capability labels and column numbers
          scroll under it. */}
      <span
        className="jr-mx-corner"
        aria-hidden="true"
        style={{ gridRow: "1 / span 2", gridColumn: 1 }}
      />
      {groups.map((g, gi) => (
        <span
          key={g.domain}
          className="jr-mx-group ev-ink"
          aria-hidden="true"
          style={
            {
              gridRow: 1,
              gridColumn: `${starts[gi]} / span ${g.evaluations.length + 1}`,
              "--ev-ink": domainInk(g.domain),
              "--mx-span": g.evaluations.length,
            } as CSSProperties
          }
        >
          {g.label}
        </span>
      ))}
      {/* Every column's number over it, staggered on as many rows as the
          numbers need to stay apart; a number above the nearest row drops
          an extension line to its column. The key below names each one. */}
      {columns.map((b, i) => (
        <span
          key={`n-${b.id}`}
          className="jr-mx-num"
          data-number={i + 1}
          aria-hidden="true"
          title={b.name}
          data-tier={i % tiers}
          style={
            {
              gridRow: 2,
              gridColumn: columnOf.get(b.id),
              "--mx-tier": i % tiers,
            } as CSSProperties
          }
        >
          {i + 1}
        </span>
      ))}
      {models.map((m, ri) => {
        const row = ri + 3;
        const ink = providerColor(m.model?.provider || "");
        return [
          <span
            key={`band-${m.id}`}
            className="jr-mx-band"
            data-row={row}
            aria-hidden="true"
            style={{ gridRow: row, gridColumn: "1 / -1" }}
          />,
          <span
            key={`name-${m.id}`}
            className="jr-mx-name"
            data-row={row}
            style={{ gridRow: row, gridColumn: 1 }}
          >
            <ModelCardLink modelId={m.id} className="jr-mx-name-link">
              {m.model?.name || m.id}
            </ModelCardLink>
          </span>,
          ...columns.flatMap((b) =>
            (cells.get(`${m.id}|${b.id}`) ?? []).map((o) => (
              <span
                key={o.id}
                className="jr-mx-cell"
                data-obs={o.id}
                data-model={m.id}
                data-number={numberOf.get(b.id)}
                data-state={cellState(o)}
                data-row={row}
                aria-hidden="true"
                title={`${nameOf(m.id)} · ${numberOf.get(b.id)} ${b.name}: ${cellWords(o, b)}`}
                style={{ gridRow: row, gridColumn: columnOf.get(b.id) }}
              >
                <EvidenceMark state={cellState(o)} size={size} ink={ink} />
              </span>
            )),
          ),
        ];
      })}
    </div>
  );
});

/** A pointed cell in words: its model, its evaluation (verbatim) and the cell. */
interface Readout {
  model: string;
  /** The column's number in the key. */
  number: number;
  evaluation: string;
  words: string;
}
type Say = { current: (readout: Readout | null) => void };

/** The readout under the grid: the pointed cell in words, or how to use it. */
function MatrixReadout({ say, rest }: { say: Say; rest: string }) {
  const [readout, setReadout] = useState<Readout | null>(null);
  useLayoutEffect(() => {
    say.current = setReadout;
    return () => {
      say.current = () => {};
    };
  }, [say]);
  return (
    <p className="jr-mx-readout" aria-hidden="true">
      {readout ? (
        <>
          {readout.model} ·{" "}
          <span className="jr-mx-readout-n">{readout.number}</span>{" "}
          <span data-verbatim="">{readout.evaluation}</span>: {readout.words}
        </>
      ) : (
        rest
      )}
    </p>
  );
}

/**
 * The columns named: each capability in its ink, then its evaluations by
 * column number, verbatim. What every mark compares is printed under the
 * grid, so nothing has to be pointed at to be identified. Open on wide
 * frames; on a phone, where it would run a screen or more, it starts
 * closed.
 */
const MatrixKey = memo(function MatrixKey({
  groups,
  open,
}: {
  groups: ReturnType<typeof reportMatrixGroups>;
  open: boolean;
}) {
  const total = groups.reduce((n, g) => n + g.evaluations.length, 0);
  let number = 0;
  return (
    <details className="jr-mx-key" open={open}>
      <summary>
        Columns · {total} {total === 1 ? "evaluation" : "evaluations"}
      </summary>
      <ul className="jr-mx-key-groups">
        {groups.map((g) => {
          const start = number + 1;
          number += g.evaluations.length;
          return (
            <li
              key={g.domain}
              className="jr-mx-key-group ev-ink"
              style={{ "--ev-ink": domainInk(g.domain) } as CSSProperties}
            >
              <span className="jr-mx-key-label">{g.label}</span>
              <ol start={start}>
                {g.evaluations.map((b, i) => (
                  <li key={b.id}>
                    <span className="jr-mx-key-n">{start + i}</span>{" "}
                    <span data-verbatim="">{b.name}</span>
                  </li>
                ))}
              </ol>
            </li>
          );
        })}
      </ul>
    </details>
  );
});

/** Room left for the focus ring around a focused control. */
const RING = 6;

/**
 * Keeps a focused control in a scrolling table wholly in view and clear of
 * the table's sticky first column and sticky header row. The browser's own
 * focus scroll leaves a control that was already partly in view where it
 * is, which can be a sliver at the far edge or a link under the sticky
 * column, so the keyboard could land on a cell nobody can see. One instant
 * scroll of the table's own scroller (never the page) brings it whole into
 * the clear area. Used by the report matrix's table and the best results.
 */
export function keepFocusClear(event: FocusEvent<HTMLElement>) {
  const scroller = event.currentTarget;
  const target = event.target as HTMLElement;
  const cell = target.closest("td, th");
  const row = target.closest("tr");
  if (target === scroller || !cell || !row) return;
  const sticky = row.firstElementChild as HTMLElement | null;
  const head = scroller.querySelector("thead");
  // The header row only counts when it sticks to the top as cells pass.
  const headCell = head?.querySelector("th");
  const headSticks =
    !!headCell &&
    getComputedStyle(headCell).position === "sticky" &&
    getComputedStyle(headCell).top !== "auto";
  const frame = scroller.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  const right = frame.left + scroller.clientLeft + scroller.clientWidth - RING;
  const bottom = frame.top + scroller.clientTop + scroller.clientHeight - RING;
  const top =
    (headSticks && cell.closest("tbody")
      ? head!.getBoundingClientRect().bottom
      : frame.top + scroller.clientTop) + RING;
  // A control in the sticky column never moves sideways; any other keeps
  // clear of that column's right edge.
  const inSticky = cell === sticky;
  const left =
    (sticky && !inSticky
      ? sticky.getBoundingClientRect().right
      : frame.left + scroller.clientLeft) + RING;
  // Overshooting on one side is fixed first; a control wider than the
  // clear area keeps its start in view.
  const dx = inSticky
    ? 0
    : r.left < left
      ? r.left - left
      : r.right > right
        ? Math.min(r.right - right, r.left - left)
        : 0;
  const dy =
    r.top < top
      ? r.top - top
      : r.bottom > bottom
        ? Math.min(r.bottom - bottom, r.top - top)
        : 0;
  if (dx || dy) scroller.scrollBy({ left: dx, top: dy, behavior: "instant" });
}

/**
 * Every cell as a table: a row per evaluation, a column per model, and in
 * each data cell a link to that very result in its model card, named
 * model, evaluation and the cell as reported.
 */
const MatrixTable = memo(function MatrixTable({
  summary,
  models,
  columns,
  cells,
}: {
  summary: SourceSummary;
  models: ReportModel[];
  columns: ScoreBenchmark[];
  cells: Map<string, ScoreObservation[]>;
}) {
  // The sticky model row's height, so the scroller's scroll-padding keeps a
  // focused cell clear of it (model names may wrap to two or three lines).
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const head = headRef.current;
    if (!scroller || !head) return;
    const measure = () =>
      scroller.style.setProperty("--jr-mx-head", `${head.offsetHeight}px`);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={scrollRef}
      className="jr-matrix-table-scroll table-scroll"
      role="region"
      aria-label="Every cell as a table"
      tabIndex={0}
      onFocus={keepFocusClear}
    >
      <table className="jr-matrix-table">
        <caption className="sr-only">
          Every cell of {summary.source.name}: evaluations by model. Each value
          opens that result in its model card.
        </caption>
        <thead ref={headRef}>
          <tr>
            <th scope="col">Evaluation</th>
            {models.map((m) => (
              <th key={m.id} scope="col">
                {m.model?.name || m.id}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {columns.map((b, i) => (
            <tr key={b.id}>
              <th scope="row">
                <span className="jr-mx-row-n" aria-hidden="true">
                  {i + 1}
                </span>
                <span data-verbatim="">{b.name}</span>
                <small>
                  {b.unit} ·{" "}
                  {b.direction === "lower"
                    ? "lower is better"
                    : "higher is better"}
                </small>
              </th>
              {models.map((m) => {
                const found = cells.get(`${m.id}|${b.id}`) ?? [];
                if (!found.length)
                  return (
                    // A stated blank, in words: the report has no cell for
                    // this pair, which is not a cell it left unreported.
                    <td key={m.id} className="jr-mx-none">
                      No cell<span className="sr-only"> in this report</span>
                    </td>
                  );
                return (
                  <td key={m.id} data-state={cellState(found[0])}>
                    {found.map((o) => (
                      <ModelCardLink
                        key={o.id}
                        modelId={m.id}
                        observationId={o.id}
                        className="jr-mx-link"
                      >
                        <span className="sr-only">
                          {m.model?.name || m.id},{" "}
                          <span data-verbatim="">{b.name}</span>:{" "}
                        </span>
                        <span aria-hidden="true">
                          {cellState(o) === "numeric"
                            ? o.displayValue
                            : cellStateLabel(cellState(o), o.displayValue)}
                        </span>
                        <span className="sr-only">
                          {cellWords(o, b)}. Open in the
                        </span>
                      </ModelCardLink>
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});
