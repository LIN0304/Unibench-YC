import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { CoverageStrip, FrameLine } from "../../cosmic";
import { atlas } from "../../lib/catalog";
import {
  candidateDates,
  datedByKindYear,
  datedEntries,
  dateKindWords,
  disputedWords,
  familiesByFirstYear,
  familiesDocument,
  orderVersions,
  statusWords,
  type DatedEntry,
  type FamilySummary,
} from "../../lib/benchmarkGraph";
import { nextTarget, type Target } from "../../lib/lineageLayout";
import { planTween, tweenStyle, type Placed, type TweenPlan } from "./tween";
import {
  chartNote,
  KIND_ROW_WORDS,
  dateName,
  datesDeck,
  dayWords,
  entryName,
  entryWords,
  familiesWord,
  firstYearWords,
  frames,
  undatedShelfWords,
} from "./words";

/*
 * Chapter 03, release dates (rebuilt SPEC §3.2 item 3): every dated
 * family, version, track and port on one axis, linear by month, in rows by
 * kind or by domain. Each date keeps its own status in the C-17 marks
 * (filled confirmed, hollow from one source, a bar for a month, ticks
 * joined by a bracket for a dispute, never one point); the date's kind
 * (paper, announcement, leaderboard launch) is a short stroke beside the
 * mark. The 149 families with no date are listed apart, never placed at
 * the start of the axis. Then the families by first dated appearance per
 * year (a count, not a release rate), the entries per year by kind under
 * the disputed-year rule, and every dated entry as a table.
 */

// The catalog snapshot the per-year chart's note names the year of.
const SNAPSHOT = String(atlas.stats.snapshot_date ?? "") || null;
const PAD = 12;
const LANE = 18;
const HEAD = 20;
const MIN_WIDTH = 900;
type Mode = "kind" | "domain";

const DAY = 86_400_000;
const days = (iso: string) =>
  Date.UTC(
    +iso.slice(0, 4),
    +(iso.slice(5, 7) || 1) - 1,
    +(iso.slice(8, 10) || 1),
  ) / DAY;
const monthAfter = (iso: string) => {
  const y = +iso.slice(0, 4),
    m = +iso.slice(5, 7);
  return m === 12
    ? `${y + 1}-01-01`
    : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};
const host = (url: string | null) => {
  if (!url) return "no source recorded";
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
};

interface Placed3 {
  entry: DatedEntry;
  x0: number;
  x1: number;
  cx: number;
  xs: number[];
  row: number;
  y: number;
}

/** First-fit stacking: each mark takes the first sub-lane its extent fits in. */
function place(
  entries: DatedEntry[],
  rowOf: (e: DatedEntry) => number,
  rows: number,
  xOf: (iso: string) => number,
) {
  const extent = (e: DatedEntry) => {
    const r = e.released;
    if (r.dateStatus === "disputed" || r.check === "rejected") {
      const xs = candidateDates(r).map((d) =>
        d.length === 7 ? (xOf(`${d}-01`) + xOf(monthAfter(d))) / 2 : xOf(d),
      );
      return {
        x0: Math.min(...xs) - 6,
        x1: Math.max(...xs) + 6,
        cx: (Math.min(...xs) + Math.max(...xs)) / 2,
        xs,
      };
    }
    if (r.precision === "month" || r.date.length === 7) {
      const month = r.date.slice(0, 7);
      const a = xOf(`${month}-01`),
        b = xOf(monthAfter(month));
      return { x0: a - 1, x1: b + 1, cx: (a + b) / 2, xs: [] };
    }
    const x = xOf(r.date);
    return { x0: x - 5, x1: x + 5, cx: x, xs: [] };
  };
  const lanes: number[][] = Array.from({ length: rows }, () => []);
  const placed: (Placed3 & { lane: number })[] = [];
  const sorted = [...entries]
    .map((e) => ({ e, ...extent(e) }))
    .sort((a, b) => a.x0 - b.x0 || (a.e.id < b.e.id ? -1 : 1));
  for (const item of sorted) {
    const row = rowOf(item.e);
    const ends = lanes[row];
    let lane = ends.findIndex((end) => end + 3 <= item.x0);
    if (lane < 0) {
      lane = ends.length;
      ends.push(item.x1);
    } else ends[lane] = item.x1;
    placed.push({
      entry: item.e,
      x0: item.x0,
      x1: item.x1,
      cx: item.cx,
      xs: item.xs,
      row,
      y: 0,
      lane,
    });
  }
  const heights = lanes.map(
    (ends) => HEAD + Math.max(1, ends.length) * LANE + 6,
  );
  const tops: number[] = [];
  heights.reduce((top, h, i) => {
    tops[i] = top;
    return top + h;
  }, 4);
  for (const p of placed) p.y = tops[p.row] + HEAD + p.lane * LANE + LANE / 2;
  return { placed, tops, heights, total: tops.at(-1)! + heights.at(-1)! + 26 };
}

const markOf = (e: DatedEntry) => {
  const r = e.released;
  if (r.dateStatus === "disputed" || r.check === "rejected") return "disputed";
  const hollow = r.check !== "confirmed";
  const month = r.precision === "month" || r.date.length === 7;
  return `${hollow ? "hollow" : "confirmed"}-${month ? "month" : "day"}`;
};

export const ReleaseDates = memo(function ReleaseDates({
  summary,
  colors,
  domainLabel,
  ready,
  lists,
  onOpenFamily,
  onSettled,
}: {
  summary: FamilySummary;
  colors: Map<string, string>;
  domainLabel: Map<string, string>;
  /** The chapter's slice has run: draw its marks and tables. */
  ready: boolean;
  /**
   * A later slice has run: the timeline's table of every dated entry and the
   * undated lists are in the DOM, inside their closed disclosures (SPEC R-15).
   */
  lists: boolean;
  onOpenFamily: (familyId: string) => void;
  onSettled: () => void;
}) {
  const entries = useMemo(() => (ready ? datedEntries() : []), [ready]);
  const sourcedOnly = useMemo(() => {
    const ids = new Set<string>();
    if (!ready) return ids;
    for (const f of familiesDocument().families)
      for (const v of f.versions ?? [])
        if (v.sourcedOnly) ids.add(`${f.id}@${v.id}`);
    return ids;
  }, [ready]);
  const [mode, setMode] = useState<Mode>("kind");
  // The two long lists are the timeline's table equivalent, so they are in
  // the DOM; they render in a later slice than the marks (268 table rows and
  // some 170 names inside closed disclosures would only slow the arrival),
  // or at once when a reader opens one first.
  const [opened, setOpened] = useState({ every: false, undated: false });
  const showEvery = ready && (lists || opened.every);
  const showUndated = ready && (lists || opened.undated);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(MIN_WIDTH);
  // The axis width, from the observer's reports (its first comes after the
  // browser's own layout: no forced layout at mount).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver((items) => {
      const w = items[0]?.contentRect.width;
      if (w) setWidth(Math.max(MIN_WIDTH, Math.round(w)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Settled once the marks, the counts and the lists have committed.
  useEffect(() => {
    if (ready && lists) onSettled();
  }, [ready, lists, onSettled]);
  // The axis spans the years the dates fall in; with no date at all there is
  // no axis, and no years are made up for one.
  const years = useMemo((): [number, number] | null => {
    const ys = entries.flatMap((e) =>
      candidateDates(e.released).map((d) => +d.slice(0, 4)),
    );
    return ys.length ? [Math.min(...ys), Math.max(...ys) + 1] : null;
  }, [entries]);
  const xOf = useMemo(() => {
    if (!years) return () => PAD;
    const from = days(`${years[0]}-01-01`),
      to = days(`${years[1]}-01-01`);
    return (iso: string) =>
      PAD + ((days(iso) - from) / (to - from)) * (width - 2 * PAD);
  }, [years, width]);
  const yearTicks = years
    ? Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[0] + i)
    : [];
  const axisEnd = years ? days(`${years[1]}-01-01`) : null;
  const rows = useMemo(
    () =>
      mode === "kind"
        ? (["family", "family-port", "version", "track", "port"] as const).map(
            (k) => ({ id: k, label: KIND_ROW_WORDS[k] }),
          )
        : summary.domains
            .filter((d) => entries.some((e) => e.domain === d.id))
            .map((d) => ({ id: d.id, label: d.label })),
    [mode, summary, entries],
  );
  const layout = useMemo(() => {
    const index = new Map(rows.map((r, i) => [r.id, i]));
    return place(
      entries,
      (e) => index.get(mode === "kind" ? e.kind : e.domain) ?? 0,
      rows.length,
      xOf,
    );
  }, [entries, rows, mode, xOf]);
  // A regroup tweens marks in data space, or swaps at once past 100 marks.
  const previous = useRef<Map<string, Placed> | null>(null);
  const [plan, setPlan] = useState<TweenPlan | null>(null);
  useLayoutEffect(() => {
    const now = new Map(
      layout.placed.map((p) => [p.entry.id, { x: p.cx, y: p.y }]),
    );
    if (previous.current && previous.current.size)
      setPlan(planTween(previous.current, now));
    previous.current = now;
  }, [layout]);
  const targets: (Target & { words: string })[] = useMemo(
    () =>
      layout.placed.map((p) => ({
        id: p.entry.id,
        x: p.cx,
        y: p.y,
        words: entryWords(p.entry),
      })),
    [layout],
  );
  const targetsRef = useRef(targets);
  useLayoutEffect(() => {
    targetsRef.current = targets;
  }, [targets]);
  const [active, setActive] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const activeId = targets.some((t) => t.id === active)
    ? active
    : (targets[0]?.id ?? "");
  const svg = useRef<SVGSVGElement>(null);
  const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
    const id = (event.target as Element)
      .closest("[data-entry]")
      ?.getAttribute("data-entry");
    if (!id) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const entry = entries.find((e) => e.id === id);
      if (entry) onOpenFamily(entry.familyId);
      return;
    }
    const next = nextTarget(event.key, id, targetsRef.current);
    if (next === undefined) return;
    event.preventDefault();
    if (!next) return;
    setActive(next.id);
    svg.current
      ?.querySelector<SVGGElement>(`[data-entry="${CSS.escape(next.id)}"]`)
      ?.focus();
  };
  const byYear = useMemo(
    () => familiesByFirstYear(entries, summary.families),
    [entries, summary.families],
  );
  const table = useMemo(() => datedByKindYear(entries), [entries]);
  const tallest = Math.max(
    1,
    ...byYear.years.map((y) => y.families),
    byYear.undated,
  );
  const imported = summary.historyImportedAt;
  const lastYear = byYear.years.at(-1)?.year;
  const partial =
    imported && lastYear === imported.slice(0, 4) ? imported : null;
  // The kinds of the port-only families' own dates, the commonest first.
  const portKinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries)
      if (e.kind === "family-port") {
        const words = dateKindWords(e.released.dateKind);
        counts.set(words, (counts.get(words) ?? 0) + 1);
      }
    return [...counts]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([words]) => words);
  }, [entries]);
  const undatedFamilies = useMemo(() => {
    if (!showUndated) return [];
    const dated = new Set(entries.map((e) => e.familyId));
    return summary.rows.filter((r) => !dated.has(r.id));
  }, [showUndated, entries, summary.rows]);
  // The drawn versions with no date: the same set the shelf's count is of.
  const undatedVersions = useMemo(() => {
    if (!showUndated) return [];
    const listed = new Set(summary.rows.map((r) => r.id));
    return familiesDocument()
      .families.filter((f) => listed.has(f.id))
      .flatMap((f) =>
        orderVersions(f)
          .order.filter((v) => !v.released?.date)
          .map((v) => `${f.label} ${v.label}`),
      );
  }, [showUndated, summary.rows]);
  const shownPlace = layout.placed.find((p) => p.entry.id === shown);
  const d = summary.dated;
  return (
    <section
      className="lg-chapter cs-dither"
      id="lg-ch-dates"
      aria-labelledby="lg-dates-title"
    >
      <header className="lg-chapter-head">
        <FrameLine
          className="lg-frame-long"
          label={frames.dates(d.entries, d.undatedFamilies)}
        />
        <FrameLine
          className="lg-frame-short"
          label={frames.datesShort(d.entries)}
        />
        <h2 id="lg-dates-title" className="cs-display cs-h2" data-cs-heading="">
          Release dates
        </h2>
        <CoverageStrip
          label="Dated"
          count={d.families}
          total={summary.families}
          words="families have at least one date"
          window={`${d.confirmedFamilies} with a confirmed date`}
        />
        <p className="lg-deck">
          {datesDeck({
            entries: d.entries,
            confirmed: d.confirmed,
            unverified: d.unverified,
            disputed: d.disputed,
            month: d.month,
            undatedFamilies: d.undatedFamilies,
            families: summary.families,
            portDates: d.byKind["family-port"],
            portKinds: portKinds.length ? portKinds : ["paper", "announcement"],
            first: d.first,
            last: d.last,
          })}
        </p>
      </header>
      <div
        className="lg-dates-controls"
        role="group"
        aria-label="Rows of the release-date timeline"
      >
        {(["kind", "domain"] as const).map((m) => (
          <button
            key={m}
            type="button"
            className="lg-toggle"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
          >
            {m === "kind" ? "Rows by kind" : "Rows by domain"}
          </button>
        ))}
      </div>
      <div
        className="lg-dates-scroll table-scroll"
        ref={scroller}
        role="region"
        aria-label="Release-date timeline (scrolls sideways on a narrow screen)"
        tabIndex={0}
      >
        {ready && (
          <svg
            ref={svg}
            className="lg-dates-svg"
            width={width}
            height={layout.total}
            viewBox={`0 0 ${width} ${layout.total}`}
            role="group"
            aria-label={`Release dates: ${d.entries} dated entries in rows by ${mode}`}
            data-graph-ready=""
            data-swap={plan?.swap ? "" : undefined}
            onKeyDown={onKey}
          >
            <g aria-hidden="true">
              {yearTicks.map((y) => (
                <g key={y}>
                  <line
                    className="lg-grid"
                    x1={xOf(`${y}-01-01`)}
                    x2={xOf(`${y}-01-01`)}
                    y1="4"
                    y2={layout.total - 22}
                  />
                  {y < yearTicks[yearTicks.length - 1] && (
                    <text
                      className="lg-axis-label"
                      x={xOf(`${y}-07-01`)}
                      y={layout.total - 6}
                    >
                      {y}
                    </text>
                  )}
                </g>
              ))}
              <line
                className="lg-axis-base"
                x1={PAD}
                x2={width - PAD}
                y1={layout.total - 22}
                y2={layout.total - 22}
              />
              {imported && axisEnd !== null && days(imported) < axisEnd && (
                <g className="lg-rule">
                  <line
                    x1={xOf(imported)}
                    x2={xOf(imported)}
                    y1="4"
                    y2={layout.total - 22}
                  />
                  <text
                    className="lg-axis-label is-end"
                    x={xOf(imported) - 4}
                    y="14"
                  >
                    history import, {dayWords(imported)}
                  </text>
                </g>
              )}
              {rows.map((row, i) => (
                <text
                  key={row.id}
                  className="lg-row-label"
                  x={PAD}
                  y={layout.tops[i] + 13}
                >
                  {row.label}
                </text>
              ))}
            </g>
            <g
              className={`lg-dates-marks${plan && !plan.swap ? " is-tween" : ""}`}
              aria-hidden="true"
            >
              {layout.placed.map((p) => {
                const e = p.entry;
                const mark = markOf(e);
                const ink = colors.get(e.domain);
                const y = p.y;
                const kind = e.released.dateKind;
                return (
                  <g
                    key={e.id}
                    className="lg-entry"
                    data-series={e.domain}
                    style={
                      { color: ink, ...tweenStyle(plan, e.id) } as CSSProperties
                    }
                  >
                    {mark === "disputed" ? (
                      <>
                        <path
                          className="lg-bracket"
                          d={`M${Math.min(...p.xs)} ${y + 5}H${Math.max(...p.xs)}`}
                          data-mark="disputed-bracket"
                        />
                        {p.xs.map((x, k) => (
                          <path
                            key={k}
                            className="lg-tick"
                            d={`M${x} ${y - 5}V${y + 5}`}
                            data-mark="disputed"
                          />
                        ))}
                      </>
                    ) : mark.endsWith("month") ? (
                      <rect
                        className={`lg-mark is-${mark}`}
                        x={p.x0 + 1.75}
                        y={y - 3}
                        width={Math.max(2, p.x1 - p.x0 - 3.5)}
                        height="6"
                        data-mark={mark}
                      />
                    ) : (
                      <circle
                        className={`lg-mark is-${mark}`}
                        cx={p.cx}
                        cy={y}
                        r="4"
                        data-mark={mark}
                      />
                    )}
                    {sourcedOnly.has(e.id) && (
                      <circle
                        className="lg-mark-ring"
                        cx={p.cx}
                        cy={y}
                        r="7.5"
                        data-mark="sourced-only"
                      />
                    )}
                    {kind === "announcement" && (
                      <path
                        className="lg-kind-tick"
                        d={`M${p.cx} ${y - 6}V${y - 9}`}
                      />
                    )}
                    {kind === "leaderboard-launch" && (
                      <path
                        className="lg-kind-tick"
                        d={`M${p.cx} ${y + 6}V${y + 9}`}
                      />
                    )}
                  </g>
                );
              })}
            </g>
            <g className="lg-targets">
              {layout.placed.map((p) => {
                const w = Math.max(24, p.x1 - p.x0);
                return (
                  <g
                    key={p.entry.id}
                    role="button"
                    className="lg-target"
                    tabIndex={p.entry.id === activeId ? 0 : -1}
                    aria-label={entryWords(p.entry)}
                    data-entry={p.entry.id}
                    onFocus={() => {
                      setActive(p.entry.id);
                      setShown(p.entry.id);
                    }}
                    onBlur={() => setShown(null)}
                    onPointerEnter={() => setShown(p.entry.id)}
                    onPointerLeave={() => setShown(null)}
                    onClick={() => onOpenFamily(p.entry.familyId)}
                  >
                    <rect
                      className="lg-hit"
                      x={p.cx - w / 2}
                      y={p.y - 12}
                      width={w}
                      height="24"
                    />
                  </g>
                );
              })}
            </g>
          </svg>
        )}
        {shownPlace && (
          <p
            className="cs-tip lg-tip"
            aria-hidden="true"
            style={{
              left: Math.max(0, Math.min(shownPlace.cx - 150, width - 310)),
              top: shownPlace.y + 16,
            }}
          >
            {entryWords(shownPlace.entry)}
          </p>
        )}
      </div>
      <ul className="lg-dates-key" aria-label="Date kinds and marks">
        <li>A stroke above a mark: an announcement</li>
        <li>A stroke below: a leaderboard launch</li>
        <li>No stroke: a paper</li>
        <li>
          Filled: confirmed · hollow: one source · a bar: month only · ticks
          joined by a bracket: sources disagree
        </li>
      </ul>
      {ready && (
        <figure className="lg-years" aria-labelledby="lg-years-title">
          <figcaption id="lg-years-title" className="lg-figure-title">
            Benchmark families by first dated appearance, per year
          </figcaption>
          <div className="lg-years-body">
            <div
              className="lg-years-cols table-scroll"
              role="region"
              aria-label="Families by first dated appearance, per year (the same counts are listed below)"
              tabIndex={0}
            >
              <div
                className="lg-cols"
                data-single-series=""
                data-count=""
                aria-hidden="true"
              >
                {byYear.years.map((y) => (
                  <div
                    key={y.year}
                    className={`lg-col${y.year === partial?.slice(0, 4) ? " is-partial" : ""}`}
                    style={
                      {
                        "--h": y.families / tallest,
                        "--c": y.families ? y.confirmed / y.families : 0,
                      } as CSSProperties
                    }
                  >
                    <span className="lg-col-stack">
                      {y.families === 0 ? (
                        <i className="lg-col-zero" />
                      ) : (
                        <>
                          <i className="lg-col-open" />
                          <i className="lg-col-lit" />
                        </>
                      )}
                    </span>
                    <span className="lg-col-label">{y.year}</span>
                    {y.year === partial?.slice(0, 4) && (
                      <span className="lg-col-note">
                        to the {dayWords(partial).replace(/ \d{4}$/, "")} import
                      </span>
                    )}
                  </div>
                ))}
                <span className="lg-col-divider" />
                <div
                  className="lg-col is-undated"
                  style={{ "--h": byYear.undated / tallest } as CSSProperties}
                >
                  <span className="lg-col-stack">
                    <i className="lg-col-missing" />
                  </span>
                  <span className="lg-col-label">Undated</span>
                </div>
              </div>
            </div>
            <div className="lg-years-disagree">
              <p className="lg-figure-subtitle">Years disagree</p>
              <p>
                {familiesWord(byYear.disagree.length)} whose first date is
                disputed across years:
              </p>
              <ul>
                {byYear.disagree.map((item) => (
                  <li key={item.familyId}>
                    {item.label}: {disputedWords(item.released)}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <dl className="lg-years-dl">
            {byYear.years.map((y) => (
              <div key={y.year}>
                <dt>{y.year}</dt>
                <dd>
                  {firstYearWords(y.families, y.year)}
                  {y.families
                    ? ` (${y.confirmed} confirmed, ${y.unconfirmed} from one source or disputed within the year)`
                    : ""}
                  {y.year === partial?.slice(0, 4)
                    ? `, to the ${dayWords(partial)} import`
                    : ""}
                </dd>
              </div>
            ))}
            <div>
              <dt>Years disagree</dt>
              <dd>
                {familiesWord(byYear.disagree.length)}:{" "}
                {byYear.disagree.map((x) => x.label).join(", ")}
              </dd>
            </div>
            <div>
              <dt>Undated</dt>
              <dd className="cs-missing">
                {familiesWord(byYear.undated)} undated
              </dd>
            </div>
          </dl>
          <p className="lg-chart-note">{chartNote(SNAPSHOT)}</p>
        </figure>
      )}
      {ready && (
        <div
          className="table-scroll lg-table-frame"
          role="region"
          aria-label="Dated entries per year, by kind"
          tabIndex={0}
        >
          <table className="cs-table lg-kind-table">
            <caption>
              Dated entries per year, by kind (a disputed date counts in a year
              only when all its candidates fall in that year)
            </caption>
            <thead>
              <tr>
                <th scope="col">Kind</th>
                {table.years.map((y) => (
                  <th key={y} scope="col">
                    {y}
                  </th>
                ))}
                <th scope="col">Years disagree</th>
                <th scope="col">Dated entries</th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.kind}>
                  <th scope="row">{KIND_ROW_WORDS[row.kind]}</th>
                  {table.years.map((y) => (
                    <td key={y} data-num="">
                      {row.byYear[y]}
                    </td>
                  ))}
                  <td data-num="">{row.disagree}</td>
                  <td data-num="">{row.total}</td>
                </tr>
              ))}
              <tr className="lg-total-row">
                <th scope="row">All kinds</th>
                {table.years.map((y) => (
                  <td key={y} data-num="">
                    {table.totals.byYear[y]}
                  </td>
                ))}
                <td data-num="">{table.totals.disagree}</td>
                <td data-num="">{table.totals.total}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {ready && (
        <details
          className="lg-details"
          onToggle={(event) => {
            const open = event.currentTarget.open;
            setOpened((o) => ({ ...o, every: open }));
          }}
        >
          <summary>Every dated entry: {d.entries} dated entries</summary>
          {showEvery && (
            <div
              className="table-scroll lg-table-frame lg-table-tall"
              role="region"
              aria-label="Every dated entry"
              tabIndex={0}
            >
              <table className="cs-table lg-every-dated">
                <thead>
                  <tr>
                    <th scope="col">Entry</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Family</th>
                    <th scope="col">Date</th>
                    <th scope="col">Precision</th>
                    <th scope="col">Status</th>
                    <th scope="col">Date kind</th>
                    <th scope="col">Source host</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id} data-entry-row={e.id}>
                      <td>{entryName(e)}</td>
                      <td>{KIND_ROW_WORDS[e.kind]}</td>
                      <td>{e.familyLabel}</td>
                      <td>{dateName(e.released)}</td>
                      <td>{e.released.precision}</td>
                      <td>{statusWords(e.released)}</td>
                      <td>{dateKindWords(e.released.dateKind)}</td>
                      <td>{host(e.released.sourceUrl)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      )}
      {ready && (
        <details
          className="lg-details"
          onToggle={(event) => {
            const open = event.currentTarget.open;
            setOpened((o) => ({ ...o, undated: open }));
          }}
        >
          <summary>
            {undatedShelfWords(d.undatedFamilies, summary.undatedVersions)}
          </summary>
          {showUndated && (
            <div className="lg-undated">
              <p className="lg-figure-subtitle">
                Families with no date ({undatedFamilies.length})
              </p>
              <ul className="lg-undated-list">
                {undatedFamilies.map((row) => (
                  <li key={row.id}>
                    {row.family} · {domainLabel.get(row.domain) ?? row.domain}
                  </li>
                ))}
              </ul>
              <p className="lg-figure-subtitle">
                Drawn versions with no date ({undatedVersions.length})
              </p>
              <ul className="lg-undated-list">
                {undatedVersions.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
            </div>
          )}
        </details>
      )}
    </section>
  );
});
