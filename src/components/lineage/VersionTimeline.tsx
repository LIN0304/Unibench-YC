import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { FrameLine } from "../../cosmic";
import {
  frontierMathNote,
  shelfWords,
  tierNotes,
  versionLanes,
  versionWords,
  type FamilySummary,
  type FamilyView,
  type LaneVersion,
  type LineageGraph,
  type Released,
  type VersionLane,
} from "../../lib/benchmarkGraph";
import { nextTarget, type Target } from "../../lib/lineageLayout";
import {
  dateName,
  frames,
  openItemsWords,
  outsideOrderWords,
  unplacedHead,
  versionsDeck,
} from "./words";

/*
 * Chapter 02, version families on the release timeline (rebuilt SPEC §3.2
 * item 2): one lane per family with more than one version, each version a
 * mark at its date on one shared axis (C-17: a day is a circle, a month a
 * bar across the month, hollow when the date rests on one source), linked
 * to the next in the curated version-number order by a --line-mark arc.
 * The axis drops the empty years between the first version and the rest
 * behind a marked scale break; versions with no date sit in an "Undated"
 * gutter after the axis end, still linked in order. A lane whose two
 * nearest marks would be closer than 24 px at the drawn width shows only
 * its ladder list, which every lane carries anyway: the version words, the
 * table equivalent and the narrow form. FrontierMath's card follows the
 * Terminal-Bench lane: v2 alone, the note, and its unconfirmed versions as
 * plates with no link and no axis place. Under the deck, one sentence says
 * what the history still leaves open about those two families (SPEC §0.2).
 */

const DAY = 86_400_000;
const days = (iso: string) =>
  Date.UTC(
    +iso.slice(0, 4),
    +(iso.slice(5, 7) || 1) - 1,
    +(iso.slice(8, 10) || 1),
  ) / DAY;
const nextMonth = (iso: string) => {
  const y = +iso.slice(0, 4),
    m = +iso.slice(5, 7);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};
const quarterStart = (iso: string) => {
  const y = +iso.slice(0, 4),
    q = Math.floor((+(iso.slice(5, 7) || 1) - 1) / 3);
  return `${y}-${String(q * 3 + 1).padStart(2, "0")}-01`;
};
const addMonths = (iso: string, n: number) => {
  let y = +iso.slice(0, 4),
    m = +iso.slice(5, 7) + n;
  while (m > 12) {
    m -= 12;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, "0")}-01`;
};
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Lane geometry (px): the shared axis for one drawn width. */
interface Axis {
  width: number;
  /** A date's place: a day is a point; a month spans its month. */
  place: (released: Released) => { x0: number; x1: number; cx: number } | null;
  ticks: { x: number; label: string }[];
  stub: { x0: number; x1: number; label: string } | null;
  breakX: number | null;
  gutter: { x0: number; x1: number } | null;
  slot: (i: number) => number;
}

const PAD = 8;
const STUB = 56;
const BREAK = 22;
const SLOT = 26;
const MIN_GAP = 24;
const BASE = 30;
/** FrontierMath's card padding (var(--s-3) in lineage-view.css). */
const FM_INSET = 12;

function buildAxis(
  lanes: VersionLane[],
  extra: Released[],
  width: number,
): Axis {
  const dated = [
    ...lanes.flatMap((l) =>
      l.versions.map((v) => v.released).filter((r): r is Released => !!r?.date),
    ),
    ...extra,
  ];
  const starts = dated.map((r) => r.date as string).sort();
  const undatedMost = Math.max(
    0,
    ...lanes.map((l) => l.versions.filter((v) => !v.released?.date).length),
  );
  // The widest gap between consecutive dates: over two years, the axis
  // breaks there and the early dates get a stub of their own years.
  let split = -1;
  let widest = 0;
  for (let i = 1; i < starts.length; i += 1) {
    const gap = days(starts[i]) - days(starts[i - 1]);
    if (gap > widest) {
      widest = gap;
      split = i;
    }
  }
  const broken = widest > 730 && split > 0;
  const early = broken ? starts.slice(0, split) : [];
  const late = broken ? starts.slice(split) : starts;
  const gutterW = undatedMost ? 18 + (undatedMost - 1) * SLOT + 18 : 0;
  const left = PAD + (broken ? STUB + BREAK : 0);
  const mainW = Math.max(40, width - left - PAD - (gutterW ? gutterW + 12 : 0));
  const gutterX0 = left + mainW + 12;
  const gutter = gutterW ? { x0: gutterX0, x1: gutterX0 + gutterW } : null;
  const slot = (i: number) => gutterX0 + 18 + i * SLOT;
  // No dated version at all: no ticks and no places, and no range made up
  // for the axis; every version waits in the gutter.
  if (!late.length)
    return {
      width,
      place: () => null,
      ticks: [],
      stub: null,
      breakX: null,
      gutter,
      slot,
    };
  const mainStart = quarterStart(late[0]);
  const lastQuarter = quarterStart(late[late.length - 1]);
  const mainEnd = addMonths(lastQuarter, 3);
  const span = days(mainEnd) - days(mainStart);
  const mainX = (iso: string) =>
    left + ((days(iso) - days(mainStart)) / span) * mainW;
  const stubFrom = early.length ? `${early[0].slice(0, 4)}-01-01` : "";
  const stubTo = early.length ? `${+early.at(-1)!.slice(0, 4) + 1}-01-01` : "";
  const stubX = (iso: string) =>
    PAD +
    ((days(iso) - days(stubFrom)) / (days(stubTo) - days(stubFrom))) * STUB;
  const xOf = (iso: string) =>
    broken && days(iso) < days(mainStart) ? stubX(iso) : mainX(iso);
  const ticks: Axis["ticks"] = [];
  for (let q = mainStart; days(q) <= days(mainEnd); q = addMonths(q, 3)) {
    const m = +q.slice(5, 7);
    const yearTick = m === 1;
    const roomy = mainW / (span / 91) >= 64;
    // The closing tick marks where the axis ends (the end of its last
    // quarter); a month name there would read as a date the data reaches.
    const end = days(q) === days(mainEnd);
    ticks.push({
      x: mainX(q),
      label:
        !end && (yearTick || roomy)
          ? `${MONTH_NAMES[m - 1]} ${q.slice(0, 4)}`
          : "",
    });
  }
  return {
    width,
    place: (released) => {
      if (!released.date) return null;
      if (released.precision === "month" || released.date.length === 7) {
        const month = released.date.slice(0, 7);
        const x0 = xOf(`${month}-01`),
          x1 = xOf(`${nextMonth(month)}-01`);
        return { x0, x1, cx: (x0 + x1) / 2 };
      }
      const x = xOf(released.date);
      return { x0: x, x1: x, cx: x };
    },
    ticks,
    stub: broken
      ? { x0: PAD, x1: PAD + STUB, label: early[0].slice(0, 4) }
      : null,
    breakX: broken ? PAD + STUB + BREAK / 2 : null,
    gutter,
    slot,
  };
}

interface Mark {
  version: LaneVersion;
  x0: number;
  x1: number;
  cx: number;
  undated: boolean;
}

function laneMarks(lane: { versions: LaneVersion[] }, axis: Axis): Mark[] {
  let undated = 0;
  return lane.versions.map((version) => {
    const placed = version.released?.date ? axis.place(version.released) : null;
    if (placed) return { version, ...placed, undated: false };
    const cx = axis.slot(undated);
    undated += 1;
    return { version, x0: cx, x1: cx, cx, undated: true };
  });
}

/** Whether every pair of marks keeps 24 px between centres. */
const fits = (marks: Mark[]) => {
  const xs = marks.map((m) => m.cx).sort((a, b) => a - b);
  return xs.every((x, i) => i === 0 || x - xs[i - 1] >= MIN_GAP);
};

const markOf = (version: LaneVersion) => {
  const r = version.released;
  if (!r?.date) return "undated";
  const hollow = r.check !== "confirmed";
  if (r.check === "rejected") return "disputed";
  const month = r.precision === "month" || r.date.length === 7;
  return `${hollow ? "hollow" : "confirmed"}-${month ? "month" : "day"}`;
};

function LaneMarks({
  marks,
  links,
  ink,
  series,
}: {
  marks: Mark[];
  links: [string, string][];
  ink?: string;
  series: string;
}) {
  const at = new Map(marks.map((m) => [m.version.nodeId, m]));
  return (
    <g style={{ color: ink }}>
      {links.map(([from, to]) => {
        const a = at.get(from),
          b = at.get(to);
        if (!a || !b) return null;
        const x1 = a.cx,
          x2 = b.cx;
        const lift = Math.min(18, Math.max(8, (x2 - x1) / 6));
        const mid = (x1 + x2) / 2;
        const y = BASE - 7;
        return (
          <g key={`${from}>${to}`} className="lg-lane-link">
            <path
              d={`M${x1.toFixed(1)} ${y}Q${mid.toFixed(1)} ${y - lift * 2} ${x2.toFixed(1)} ${y}`}
            />
            <path
              className="lg-lane-head"
              d={`M${(x2 - 5).toFixed(1)} ${y - 5}L${x2.toFixed(1)} ${y}L${(x2 - 1).toFixed(1)} ${y - 7}`}
            />
          </g>
        );
      })}
      {marks.map((m) => {
        const mark = markOf(m.version);
        const month = mark.endsWith("month");
        return (
          <g
            key={m.version.nodeId}
            data-series={m.undated ? undefined : series}
          >
            {month ? (
              <rect
                className={`lg-mark is-${mark}`}
                x={m.x0 + 0.75}
                y={BASE - 3}
                width={Math.max(2, m.x1 - m.x0 - 1.5)}
                height="6"
                data-mark={mark}
              />
            ) : (
              <circle
                className={`lg-mark is-${mark}`}
                cx={m.cx}
                cy={BASE}
                r="4"
                data-mark={mark}
              />
            )}
            {m.version.sourcedOnly && (
              <circle
                className="lg-mark-ring"
                cx={m.cx}
                cy={BASE}
                r="7.5"
                data-mark="sourced-only"
              />
            )}
          </g>
        );
      })}
    </g>
  );
}

const LABEL_ROWS = 2;
/** A second row clears the first by a whole line box (15px at 12px type). */
const LABEL_STEP = 17;

/**
 * Every mark's version label under it, in the first of two rows where it
 * touches no other label; null when some label fits in neither, and the
 * lane then shows only its ladder list (a drawn version is never left
 * unlabelled).
 */
function laneLabels(
  marks: Mark[],
): { id: string; x: number; text: string; row: number }[] | null {
  const rows: { x0: number; x1: number }[][] = Array.from(
    { length: LABEL_ROWS },
    () => [],
  );
  const out: { id: string; x: number; text: string; row: number }[] = [];
  for (const m of marks.slice().sort((a, b) => a.cx - b.cx)) {
    const w = m.version.label.length * 7.2;
    const box = { x0: m.cx - w / 2 - 3, x1: m.cx + w / 2 + 3 };
    const row = rows.findIndex(
      (placed) => !placed.some((p) => box.x0 < p.x1 && p.x0 < box.x1),
    );
    if (row < 0) return null;
    rows[row].push(box);
    out.push({ id: m.version.nodeId, x: m.cx, text: m.version.label, row });
  }
  return out;
}

export const VersionTimeline = memo(function VersionTimeline({
  graph,
  summary,
  onOpenFamily,
  colors,
  onSettled,
}: {
  graph: LineageGraph | null;
  summary: FamilySummary;
  onOpenFamily: (familyId: string) => void;
  colors: Map<string, string>;
  onSettled: () => void;
}) {
  const lanes = useMemo(() => (graph ? versionLanes(graph) : []), [graph]);
  // From families.json alone, so it is in the chapter's first paint.
  const openItems = openItemsWords(summary.openVersions);
  const frontier = useMemo(
    () => graph?.families.find((f) => f.id === "frontiermath") ?? null,
    [graph],
  );
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // The lanes' width, from the observer's reports (its first comes after the
  // browser's own layout: no forced layout at mount).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(Math.round(w));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const axis = useMemo(
    () =>
      width >= 520 && lanes.length
        ? buildAxis(
            lanes,
            frontier?.versions
              .map((v) => v.released)
              .filter((r): r is Released => !!r?.date) ?? [],
            width,
          )
        : null,
    [lanes, frontier, width],
  );
  const drawn = useMemo(() => {
    const result = new Map<string, Mark[]>();
    if (!axis) return result;
    for (const lane of lanes) {
      const marks = laneMarks(lane, axis);
      if (fits(marks) && laneLabels(marks)) result.set(lane.family.id, marks);
    }
    if (frontier) {
      const marks = laneMarks(
        {
          versions: frontier.versions.map((v) => ({
            id: v.id,
            nodeId: v.nodeId,
            label: v.label,
            released: v.released,
            formerly: v.formerly,
            sourcedOnly: v.sourcedOnly,
            onChain: true,
          })),
        },
        axis,
      );
      if (fits(marks) && laneLabels(marks)) result.set(frontier.id, marks);
    }
    return result;
  }, [axis, lanes, frontier]);
  // One roving group over every drawn mark: Left/Right along a lane,
  // Up/Down across lanes, Enter opens the family's dossier.
  const order = useMemo(() => {
    const ids = lanes.map((l) => l.family.id);
    const at = ids.indexOf("terminal-bench");
    if (frontier) ids.splice(at + 1, 0, frontier.id);
    return ids;
  }, [lanes, frontier]);
  const targets: (Target & { family: string; name: string })[] = useMemo(() => {
    const list: (Target & { family: string; name: string })[] = [];
    order.forEach((familyId, row) => {
      const marks = drawn.get(familyId);
      const family = graph?.families.find((f) => f.id === familyId);
      if (!marks || !family) return;
      for (const m of marks)
        list.push({
          id: `${familyId}|${m.version.id}`,
          x: m.cx,
          y: row * 100,
          family: familyId,
          name: `${family.label} ${m.version.label}: ${dateName(m.version.released)}${m.version.formerly ? `, formerly ${m.version.formerly}` : ""}${m.version.onChain ? "" : ", outside the curated order"}${m.version.sourcedOnly ? ", known only from a sourced check" : ""}`,
        });
    });
    return list;
  }, [order, drawn, graph]);
  const [active, setActive] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const activeId = targets.some((t) => t.id === active)
    ? active
    : (targets[0]?.id ?? "");
  const targetsRef = useRef(targets);
  useLayoutEffect(() => {
    targetsRef.current = targets;
  }, [targets]);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const id = (event.target as Element)
      .closest("[data-lane-target]")
      ?.getAttribute("data-lane-target");
    if (!id) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpenFamily(id.split("|")[0]);
      return;
    }
    const next = nextTarget(event.key, id, targetsRef.current);
    if (next === undefined) return;
    event.preventDefault();
    if (!next) return;
    setActive(next.id);
    box.current
      ?.querySelector<SVGGElement>(
        `[data-lane-target="${CSS.escape(next.id)}"]`,
      )
      ?.focus();
  };
  const shownTarget = targets.find((t) => t.id === shown);
  // Settled once its lanes are drawn (or laid out as ladders) at a measured width.
  useEffect(() => {
    if (graph && width) onSettled();
  }, [graph, width, onSettled]);

  // `inset` is how far the lane sits inside a card (FrontierMath's): its
  // track keeps the shared axis by starting its view box that far in.
  const renderLane = (
    family: FamilyView,
    lane: VersionLane | null,
    words: string[],
    links: [string, string][],
    inset = 0,
  ) => {
    const marks = drawn.get(family.id);
    const loose = lane
      ? lane.versions
          .filter((v) => !v.onChain && lane.links.length > 0)
          .map((v) => v.label)
      : [];
    const ink = colors.get(family.domain);
    const labels = marks ? (laneLabels(marks) ?? []) : [];
    const height =
      56 + (labels.some((label) => label.row > 0) ? LABEL_STEP : 0);
    return (
      <div
        key={family.id}
        className={`lg-lane${marks ? "" : " is-ladder"}`}
        data-lane={family.id}
      >
        <h3 className="lg-lane-name">
          <i
            className="lg-ink-square"
            data-series={family.domain}
            style={{ background: ink }}
            aria-hidden="true"
          />
          {family.label}
          {loose.length > 0 && (
            <span className="lg-lane-aside"> · {outsideOrderWords(loose)}</span>
          )}
        </h3>
        {marks && axis && (
          <svg
            className="lg-lane-track"
            width={axis.width - 2 * inset}
            height={height}
            viewBox={`${inset} 0 ${axis.width - 2 * inset} ${height}`}
          >
            <line
              className="lg-lane-spine"
              x1={inset + PAD}
              x2={axis.width - inset - PAD}
              y1={BASE}
              y2={BASE}
              aria-hidden="true"
            />
            <g aria-hidden="true">
              <LaneMarks
                marks={marks}
                links={links}
                ink={ink}
                series={family.domain}
              />
              {labels.map((label) => (
                <text
                  key={label.id}
                  className="lg-lane-label"
                  x={label.x}
                  y={BASE + 18 + label.row * LABEL_STEP}
                >
                  {label.text}
                </text>
              ))}
            </g>
            {marks.map((m) => {
              const id = `${family.id}|${m.version.id}`;
              const target = targets.find((t) => t.id === id);
              return (
                <g
                  key={id}
                  role="button"
                  className="lg-target"
                  tabIndex={id === activeId ? 0 : -1}
                  aria-label={target?.name}
                  data-lane-target={id}
                  onFocus={() => {
                    setActive(id);
                    setShown(id);
                  }}
                  onBlur={() => setShown(null)}
                  onPointerEnter={() => setShown(id)}
                  onPointerLeave={() => setShown(null)}
                  onClick={() => onOpenFamily(family.id)}
                >
                  <rect
                    className="lg-hit"
                    x={m.cx - 12}
                    y={BASE - 12}
                    width="24"
                    height="24"
                  />
                </g>
              );
            })}
          </svg>
        )}
        {shownTarget && shownTarget.family === family.id && marks && (
          <p
            className="cs-tip lg-tip lg-lane-tip"
            aria-hidden="true"
            style={
              {
                left: Math.min(
                  Math.max(shownTarget.x - inset - 140, 0),
                  Math.max((axis?.width ?? 300) - 2 * inset - 300, 0),
                ),
              } as CSSProperties
            }
          >
            {shownTarget.name}
          </p>
        )}
        <ol className="lg-ladder">
          {words.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ol>
      </div>
    );
  };

  return (
    <section
      className="lg-chapter cs-dither"
      id="lg-ch-versions"
      aria-labelledby="lg-versions-title"
    >
      <header className="lg-chapter-head">
        <FrameLine
          className="lg-frame-long"
          label={frames.versions(
            summary.versionFamilies,
            summary.chainVersions,
          )}
        />
        <FrameLine
          className="lg-frame-short"
          label={frames.versionsShort(summary.versionFamilies)}
        />
        <h2
          id="lg-versions-title"
          className="cs-display cs-h2"
          data-cs-heading=""
        >
          Version families on the release timeline
        </h2>
        <p className="lg-deck">{lanes.length ? versionsDeck(lanes) : ""}</p>
        {openItems && <p className="lg-open-items">{openItems}</p>}
      </header>
      <div
        className="lg-lanes"
        ref={box}
        role="group"
        aria-label={`Version families on the release timeline: ${lanes.length} lanes`}
        data-graph-ready={graph && width ? "" : undefined}
        onKeyDown={onKey}
      >
        {axis && drawn.size > 0 && (
          <svg
            className="lg-lane-axis"
            width={axis.width}
            height="34"
            viewBox={`0 0 ${axis.width} 34`}
            aria-hidden="true"
          >
            <line
              className="lg-axis-base"
              x1={PAD}
              x2={axis.gutter ? axis.gutter.x0 - 12 : axis.width - PAD}
              y1="22"
              y2="22"
            />
            {axis.stub && (
              <>
                <line
                  className="lg-axis-tick"
                  x1={axis.stub.x0}
                  x2={axis.stub.x0}
                  y1="22"
                  y2="26"
                />
                <text
                  className="lg-axis-label is-start"
                  x={axis.stub.x0}
                  y="14"
                >
                  {axis.stub.label}
                </text>
              </>
            )}
            {axis.breakX !== null && (
              <>
                <path
                  className="lg-axis-break"
                  d={`M${axis.breakX - 6} 27L${axis.breakX - 1} 17M${axis.breakX + 1} 27L${axis.breakX + 6} 17`}
                />
              </>
            )}
            {axis.ticks.map((tick, i) => (
              <g key={i}>
                <line
                  className="lg-axis-tick"
                  x1={tick.x}
                  x2={tick.x}
                  y1="22"
                  y2="26"
                />
                {tick.label && (
                  <text className="lg-axis-label" x={tick.x} y="14">
                    {tick.label}
                  </text>
                )}
              </g>
            ))}
            {axis.gutter && (
              <text
                className="lg-axis-label is-missing is-start"
                x={axis.gutter.x0}
                y="14"
              >
                Undated
              </text>
            )}
          </svg>
        )}
        {axis?.breakX !== null && axis && drawn.size > 0 && (
          <p className="lg-axis-note">
            {axis.stub?.label} on the left, then a scale break, then{" "}
            {axis.ticks[0]?.label || "the later years"} onward; undated versions
            sit after the axis end.
          </p>
        )}
        {lanes.map((lane) => (
          <div key={lane.family.id} className="lg-lane-wrap">
            {renderLane(
              lane.family,
              lane,
              lane.family.versions.map(versionWords),
              lane.links,
            )}
            {lane.family.unplacedVersions.length > 0 && (
              <div className="lg-shelf lg-lane-shelf">
                <p className="lg-shelf-head">{unplacedHead}</p>
                <ul className="lg-plates">
                  {lane.family.unplacedVersions.map((v) => (
                    <li key={v.label} className="lg-plate-word">
                      {shelfWords(v)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {lane.family.id === "terminal-bench" && frontier && (
              <div className="lg-fm-card" data-family-card={frontier.id}>
                {renderLane(
                  frontier,
                  null,
                  frontier.versions.map(versionWords),
                  [],
                  FM_INSET,
                )}
                {frontierMathNote(graph!) && (
                  <p className="lg-shelf-note">{frontierMathNote(graph!)}</p>
                )}
                <div className="lg-shelf">
                  <p className="lg-shelf-head">{unplacedHead}</p>
                  <ul className="lg-plates">
                    {frontier.unplacedVersions.map((v) => (
                      <li key={v.label} className="lg-plate-word">
                        {shelfWords(v)}
                      </li>
                    ))}
                  </ul>
                  {tierNotes(frontier).map((words) => (
                    <p key={words} className="lg-shelf-note">
                      {words}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
});
