import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, PointerEvent } from "react";
import { TargetLock } from "../../cosmic";
import { providerColor } from "../../lib/modelScores";
import { FIRST_PARTY, formatAvailabilityDate } from "../../lib/availability";
import {
  dayIndex,
  daySpan,
  fillWord,
  markExtent,
  monthOnly,
  packLane,
  platformWords,
  type AxisMark,
  type AxisModel,
} from "./availabilityModel";

/*
 * The retirement axis (SPEC §3.4 item 4): one lane per provider and
 * platform, each entry's dates on one time scale in the C-17 dialect. Marks
 * are SVG in data space: the layout below is a pure function of the data,
 * the width and the day, so a resize lays the axis out again without
 * reading the DOM. Every mark is one focusable hit shape (24px or more) with
 * its facts in its accessible name; the table below the axis lists the same
 * entries, and Enter on a mark takes the reader to its row there.
 */

const LABEL_W = 176; // lane names, left of the plot
const PAD_L = 18; // plot start, past the label column
const PAD_R = 60; // room for a not-before band's open run at the end
const TODAY_ROW = 18; // the today label's baseline
const YEAR_ROW = 38; // year labels' baseline
const AXIS_H = 50; // the axis band above the first lane
const SUB_H = 28; // one sub-row: a 24px hit shape and its gap
const LANE_PAD = 4;
const MIN_W = 640; // narrower containers scroll the axis sideways
const CHAR = 7.23; // a 12px Plex Mono advance, for laying out labels

export interface PlacedMark {
  mark: AxisMark;
  x: number;
  y: number;
  /** A month-only date's width on the axis, in px (0 for a day). */
  monthPx: number;
  /** Hit box in chart px. */
  box: { x: number; y: number; width: number; height: number };
  lane: number;
}
export interface UnannouncedItem {
  provider: string;
  count: number;
  x: number;
  y: number;
  width: number;
  box: { x: number; y: number; width: number; height: number };
}
export interface AxisLayout {
  width: number;
  height: number;
  plot: [number, number];
  lanes: {
    key: string;
    provider: string;
    platform: string;
    top: number;
    height: number;
    marks: PlacedMark[];
  }[];
  ticks: { x: number; label: string }[];
  today: { x: number; end: boolean } | null;
  unannounced: { top: number; height: number; items: UnannouncedItem[] };
  bottom: number;
}

/** The whole axis in chart px: pure, so tests and a resize get the same answer. */
export function axisLayout(
  model: AxisModel,
  width: number,
  today: string,
  todayLabel = "",
): AxisLayout {
  const W = Math.max(MIN_W, Math.floor(width));
  const plotL = LABEL_W + PAD_L;
  const plotR = W - PAD_R;
  const days = [
    daySpan(model.from)?.[0],
    daySpan(model.to)?.[1],
    dayIndex(today),
  ].filter((d): d is number => Number.isFinite(d));
  const d0 = Math.min(...days) - 14;
  const d1 = Math.max(...days) + 14;
  const xAt = (day: number) =>
    plotL + ((day - d0) / (d1 - d0)) * (plotR - plotL);
  // A day sits at its own x; a month-only date spans its month, centred.
  const spanOf = (date: string) => daySpan(date) ?? [d0, d0];
  const xOf = (date: string) => {
    const [a, b] = spanOf(date);
    return a === b ? xAt(a) : (xAt(a) + xAt(b + 1)) / 2;
  };
  const monthPx = (mark: AxisMark) => {
    if (!monthOnly(mark.date)) return 0;
    const [a, b] = spanOf(mark.date);
    return Math.max(2, xAt(b + 1) - xAt(a));
  };
  let y = AXIS_H;
  const lanes = model.lanes.map((lane, laneIndex) => {
    const placed = packLane(lane.marks, xOf, (mark) =>
      markExtent(mark, monthPx(mark)),
    );
    const rows = Math.max(1, ...placed.map((p) => p.row + 1));
    const top = y;
    // Room for the lane's name: two lines when it names a platform.
    const height = Math.max(
      LANE_PAD * 2 + rows * SUB_H,
      lane.platform === FIRST_PARTY ? 0 : 44,
    );
    y += height;
    return {
      key: lane.key,
      provider: lane.provider,
      platform: lane.platform,
      top,
      height,
      marks: placed.map(({ mark, x, row }) => {
        const my = top + LANE_PAD + row * SUB_H + SUB_H / 2;
        const px = monthPx(mark);
        const [left, right] = markExtent(mark, px);
        return {
          mark,
          x,
          y: my,
          monthPx: px,
          lane: laneIndex,
          box: { x: x - left, y: my - 12, width: left + right, height: 24 },
        };
      }),
    };
  });
  // "No retirement date announced": one plate per provider, in rows.
  const unTop = y;
  const items: UnannouncedItem[] = [];
  let ux = plotL;
  let uy = unTop + LANE_PAD + SUB_H / 2;
  for (const group of model.notAnnounced) {
    const width = 32 + 8 + Math.ceil(group.provider.length * CHAR);
    if (ux + width > plotR + PAD_R - 8 && ux > plotL) {
      ux = plotL;
      uy += SUB_H;
    }
    items.push({
      provider: group.provider,
      count: group.rows.length,
      x: ux,
      y: uy,
      width,
      box: { x: ux, y: uy - 12, width, height: 24 },
    });
    ux += width + 16;
  }
  const unHeight = items.length ? uy - unTop + SUB_H / 2 + LANE_PAD : 0;
  const ticks: AxisLayout["ticks"] = [];
  const first = new Date(d0 * 86_400_000).getUTCFullYear() + 1;
  const last = new Date(d1 * 86_400_000).getUTCFullYear();
  for (let year = first; year <= last; year++)
    ticks.push({ x: xAt(dayIndex(`${year}-01-01`)), label: String(year) });
  const todayDay = dayIndex(today);
  const todayX = xAt(todayDay);
  return {
    width: W,
    height: unTop + unHeight + 8,
    plot: [plotL, plotR],
    lanes,
    ticks,
    // The label reads leftwards from the rule when it would run off the end.
    today: Number.isFinite(todayDay)
      ? { x: todayX, end: todayX + 6 + todayLabel.length * CHAR > W }
      : null,
    unannounced: { top: unTop, height: unHeight, items },
    bottom: unTop,
  };
}

/**
 * The glyph a plate prints before its count: ⊘ for retirement dates, ◐ for
 * deprecation dates, and ≥ for not-before dates, which the status key's ⊘
 * ("unavailable (retired)") would misname when the entries are available.
 */
const PLATE_GLYPH: Record<AxisMark["kind"], string> = {
  retired: "⊘",
  scheduled: "⊘",
  "last-supported": "⊘",
  deprecation: "◐",
  "not-before": "≥",
};

/** What C-17 calls each drawn mark (data-mark), for the geometry checks. */
function dataMark(mark: AxisMark): string {
  if (mark.entries.length > 1) return "plate";
  const hollow = mark.firstHand !== true;
  if (mark.kind === "deprecation")
    return hollow ? "hollow-deprecation" : "deprecation";
  if (mark.kind === "not-before")
    return hollow ? "hollow-not-before" : "not-before";
  if (mark.kind === "last-supported")
    return hollow ? "hollow-last-supported" : "last-supported";
  return hollow ? "hollow-day" : "confirmed-day";
}

/**
 * One mark's drawing. Every kind shows how its date's source was read (R-6):
 * established first-hand is filled or solid; anything else (unverified, or
 * a read mode not loaded) is hollow, an outlined half, or a dashed edge, and
 * `data-fill` says which for the checks.
 */
function MarkShape({
  mark,
  ink,
  monthPx,
}: {
  mark: AxisMark;
  ink: string;
  monthPx: number;
}) {
  const kind = dataMark(mark);
  const fill = fillWord(mark.firstHand);
  const filled = mark.firstHand === true;
  // A date known only to the month: a bar across the month (C-17), solid
  // when established first-hand, outlined when not.
  if (monthPx > 0 && kind !== "plate")
    return (
      <rect
        data-mark={filled ? "confirmed-month" : "hollow-month"}
        data-fill={fill}
        className="av-month"
        x={-monthPx / 2}
        y={-3}
        width={monthPx}
        height={6}
        fill={filled ? ink : "var(--bg)"}
        stroke={filled ? "none" : ink}
      />
    );
  if (kind === "plate")
    return (
      <g data-mark="plate" data-fill={fill} className="av-plate">
        <rect x={-16} y={-10} width={32} height={20} stroke={ink} />
        <text x={0} y={4.5} textAnchor="middle">
          {PLATE_GLYPH[mark.kind]}
          {mark.entries.length}
        </text>
      </g>
    );
  if (kind === "deprecation" || kind === "hollow-deprecation")
    return (
      // A half circle; unverified, the half is outlined instead of filled.
      <g data-mark={kind} data-fill={fill} className="av-tick">
        <circle r={4} fill="none" stroke={ink} />
        <path
          d="M0 -4 A4 4 0 0 0 0 4 Z"
          fill={filled ? ink : "var(--bg)"}
          stroke={filled ? "none" : ink}
        />
      </g>
    );
  if (kind === "not-before" || kind === "hollow-not-before")
    return (
      <path
        data-mark={kind}
        data-fill={fill}
        className="av-band"
        d={`M${44} -3 H0 V3 H${44}`}
        stroke={ink}
      />
    );
  if (kind === "last-supported" || kind === "hollow-last-supported")
    return (
      <path
        data-mark={kind}
        data-fill={fill}
        className="av-diamond"
        d="M0 -5 L5 0 L0 5 L-5 0 Z"
        stroke={ink}
        fill={filled ? ink : "var(--bg)"}
      />
    );
  return (
    <circle
      data-mark={kind}
      data-fill={fill}
      className="av-dot"
      r={4}
      fill={filled ? ink : "var(--bg)"}
      stroke={filled ? "none" : ink}
    />
  );
}

/** The id of the axis mark an event came from, if any. */
const markIdOf = (target: EventTarget | null) =>
  target instanceof Element
    ? (target.closest("[data-mark-id]")?.getAttribute("data-mark-id") ?? null)
    : null;

/**
 * One dated mark: its hit shape and its drawing. Memoised, and its events
 * are handled on the SVG, so moving focus or the pointer re-renders only
 * the marks whose Tab stop changed, never the whole axis.
 */
const DatedMark = memo(function DatedMark({
  placed,
  provider,
  name,
  tabStop,
  keyId,
}: {
  placed: PlacedMark;
  provider: string;
  name: string;
  tabStop: boolean;
  keyId: string;
}) {
  return (
    <g
      className="av-mark"
      role="button"
      tabIndex={tabStop ? 0 : -1}
      aria-describedby={keyId}
      aria-label={name}
      data-mark-id={placed.mark.id}
      data-kind={placed.mark.kind}
      data-entries={placed.mark.entries.map((e) => e.row.key).join(" ")}
      data-series={provider}
      transform={`translate(${placed.x.toFixed(1)} ${placed.y})`}
    >
      <rect
        className="av-hit"
        x={placed.box.x - placed.x}
        y={-12}
        width={placed.box.width}
        height={24}
      />
      <MarkShape
        mark={placed.mark}
        ink={providerColor(provider)}
        monthPx={placed.monthPx}
      />
    </g>
  );
});

/** One provider's "no retirement date announced" plate, memoised likewise. */
const UnannouncedMark = memo(function UnannouncedMark({
  item,
  entries,
  name,
  tabStop,
  dimmed,
  keyId,
}: {
  item: UnannouncedItem;
  entries: string;
  name: string;
  tabStop: boolean;
  dimmed: boolean;
  keyId: string;
}) {
  return (
    <g
      className="av-mark"
      role="button"
      tabIndex={tabStop ? 0 : -1}
      aria-describedby={keyId}
      aria-label={name}
      data-mark-id={`unannounced|${item.provider}`}
      data-kind="not-announced"
      data-entries={entries}
      data-series={item.provider}
      data-dimmed={dimmed ? "" : undefined}
      transform={`translate(${item.x.toFixed(1)} ${item.y})`}
    >
      <rect className="av-hit" x={0} y={-12} width={item.width} height={24} />
      <g data-mark="plate" className="av-plate">
        <rect
          x={0}
          y={-10}
          width={32}
          height={20}
          stroke={providerColor(item.provider)}
        />
        <text x={16} y={4.5} textAnchor="middle">
          ?{item.count}
        </text>
      </g>
      <text className="av-plate-name" x={40} y={4.5} aria-hidden="true">
        {item.provider}
      </text>
    </g>
  );
});

export interface AxisTarget {
  id: string;
  box: { x: number; y: number; width: number; height: number };
  lane: number;
  x: number;
}

/**
 * The axis. `describe` gives each mark its accessible name and tip (every
 * fact it encodes, in words); `onActivate` runs on Enter, Space or a click;
 * `dim` dims the lanes a filter leaves out to .55 (R-12), never removing
 * them; `onEscape` lets Escape go up a level (clear the table filter).
 * `describe`, `describeUnannounced` and `dim` should keep their identity
 * between renders (useCallback): the marks' names are computed once per
 * change of them, not on every focus move. `shown` is false while the tab
 * holding the axis is hidden.
 */
export function RetirementAxis({
  model,
  today,
  todayLabel,
  describe,
  describeUnannounced,
  onActivate,
  onActivateUnannounced,
  onEscape,
  dim,
  keyId,
  shown = true,
}: {
  model: AxisModel;
  today: string;
  todayLabel: string;
  describe: (mark: AxisMark) => { name: string; tip: string[] };
  describeUnannounced: (provider: string) => { name: string; tip: string[] };
  onActivate: (mark: AxisMark) => void;
  onActivateUnannounced: (provider: string) => void;
  onEscape: () => void;
  dim: (provider: string) => boolean;
  keyId: string;
  shown?: boolean;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // The width the axis is drawn at: measured before the first paint, then
  // followed (whole px), so marks never jump after they appear. A hidden
  // tab measures 0; the axis keeps its last width then, so a return to the
  // tab finds it drawn as it was left. It is read again on each show: an
  // observer hears nothing from a section the page is not drawing yet
  // (content-visibility), and the window may have changed meanwhile.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || !shown) return;
    const read = () => {
      const next = Math.floor(frame.clientWidth);
      if (next > 0) setWidth(next);
    };
    read();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(frame);
    return () => observer?.disconnect();
  }, [shown]);
  const layout = useMemo(
    () => (width ? axisLayout(model, width, today, todayLabel) : null),
    [model, width, today, todayLabel],
  );
  // The focus order: lanes top to bottom, marks left to right within each,
  // then the not-announced plates. Read by the key handler from a ref
  // updated in the same commit as the DOM (C-12.4).
  const targets = useMemo(() => {
    if (!layout) return [] as AxisTarget[][];
    const rows: AxisTarget[][] = layout.lanes.map((lane) =>
      [...lane.marks]
        .sort((a, b) => a.x - b.x || a.y - b.y)
        .map((m) => ({ id: m.mark.id, box: m.box, lane: m.lane, x: m.x })),
    );
    if (layout.unannounced.items.length)
      rows.push(
        layout.unannounced.items.map((item) => ({
          id: `unannounced|${item.provider}`,
          box: item.box,
          lane: rows.length,
          x: item.x,
        })),
      );
    return rows;
  }, [layout]);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;
  const svgRef = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const current =
    active && targets.some((row) => row.some((t) => t.id === active))
      ? active
      : (targets[0]?.[0]?.id ?? null);

  const byId = useMemo(() => {
    const map = new Map<string, PlacedMark>();
    for (const lane of layout?.lanes ?? [])
      for (const m of lane.marks) map.set(m.mark.id, m);
    return map;
  }, [layout]);
  // Every mark's accessible name, once per layout and wording.
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const lane of layout?.lanes ?? [])
      for (const m of lane.marks) map.set(m.mark.id, describe(m.mark).name);
    for (const item of layout?.unannounced.items ?? [])
      map.set(
        `unannounced|${item.provider}`,
        describeUnannounced(item.provider).name,
      );
    return map;
  }, [layout, describe, describeUnannounced]);
  const unannouncedEntries = useMemo(
    () =>
      new Map(
        model.notAnnounced.map((g) => [
          g.provider,
          g.rows.map((r) => r.key).join(" "),
        ]),
      ),
    [model],
  );
  const activate = (id: string) => {
    if (id.startsWith("unannounced|"))
      onActivateUnannounced(id.slice("unannounced|".length));
    else {
      const placed = byId.get(id);
      if (placed) onActivate(placed.mark);
    }
  };
  const move = (event: KeyboardEvent<SVGSVGElement>) => {
    const rows = targetsRef.current;
    const id = (event.target as Element)
      .closest("[data-mark-id]")
      ?.getAttribute("data-mark-id");
    if (!id) return;
    let r = rows.findIndex((row) => row.some((t) => t.id === id));
    if (r < 0) return;
    let i = rows[r].findIndex((t) => t.id === id);
    const nearest = (row: AxisTarget[], x: number) =>
      row.reduce(
        (best, t, k) =>
          Math.abs(t.x - x) < Math.abs(row[best].x - x) ? k : best,
        0,
      );
    switch (event.key) {
      case "ArrowRight":
        i = Math.min(rows[r].length - 1, i + 1);
        break;
      case "ArrowLeft":
        i = Math.max(0, i - 1);
        break;
      case "ArrowDown":
      case "ArrowUp": {
        const next = r + (event.key === "ArrowDown" ? 1 : -1);
        if (next < 0 || next >= rows.length) break;
        i = nearest(rows[next], rows[r][i].x);
        r = next;
        break;
      }
      case "Home":
        i = 0;
        break;
      case "End":
        i = rows[r].length - 1;
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        activate(id);
        return;
      case "Escape":
        onEscape();
        return;
      default:
        return;
    }
    event.preventDefault();
    const target = rows[r][i];
    setActive(target.id);
    svgRef.current
      ?.querySelector<SVGGElement>(`[data-mark-id="${CSS.escape(target.id)}"]`)
      ?.focus();
  };
  // Focus, hover and click arrive here from the marks (delegated).
  const onFocus = (event: FocusEvent<SVGSVGElement>) => {
    const id = markIdOf(event.target);
    if (!id) return;
    setActive(id);
    setLit(id);
  };
  const onBlur = (event: FocusEvent<SVGSVGElement>) => {
    const id = markIdOf(event.target);
    if (id) setLit((l) => (l === id ? null : l));
  };
  const onPointerOver = (event: PointerEvent<SVGSVGElement>) => {
    const id = markIdOf(event.target);
    if (id) setLit(id);
  };
  const onPointerOut = (event: PointerEvent<SVGSVGElement>) => {
    const id = markIdOf(event.target);
    if (id && markIdOf(event.relatedTarget) !== id)
      setLit((l) => (l === id ? null : l));
  };

  const litBox = (() => {
    if (!lit || !layout) return null;
    const mark = byId.get(lit);
    if (mark) return mark.box;
    const item = layout.unannounced.items.find(
      (u) => `unannounced|${u.provider}` === lit,
    );
    return item?.box ?? null;
  })();
  const tip = (() => {
    if (!lit || !layout) return null;
    const mark = byId.get(lit);
    if (mark) return { lines: describe(mark.mark).tip, box: mark.box };
    const item = layout.unannounced.items.find(
      (u) => `unannounced|${u.provider}` === lit,
    );
    return item
      ? { lines: describeUnannounced(item.provider).tip, box: item.box }
      : null;
  })();

  return (
    <div
      className="av-axis-frame table-scroll"
      ref={frameRef}
      // Scrolls sideways only where the axis is wider than its column.
      tabIndex={layout && layout.width > width ? 0 : undefined}
      role={layout && layout.width > width ? "region" : undefined}
      aria-label={
        layout && layout.width > width
          ? "Retirement dates by provider (scrolls sideways)"
          : undefined
      }
    >
      {!layout ? (
        // Measured before the first paint, so this shows only while the
        // panel is hidden (a zero width) and is never announced.
        <p className="av-preparing" aria-hidden="true">
          Preparing the retirement axis
        </p>
      ) : (
        <div
          className="av-axis-canvas"
          style={{ width: layout.width, height: layout.height }}
        >
          <svg
            className="av-axis"
            width={layout.width}
            height={layout.height}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            role="group"
            aria-label="Retirement dates by provider"
            data-graph-ready=""
            ref={svgRef}
            onKeyDown={move}
            onFocus={onFocus}
            onBlur={onBlur}
            onPointerOver={onPointerOver}
            onPointerOut={onPointerOut}
            onClick={(event) => {
              const id = markIdOf(event.target);
              if (id) activate(id);
            }}
          >
            <g className="av-grid" aria-hidden="true">
              {layout.ticks.map((tick) => (
                <g key={tick.label}>
                  <line
                    x1={tick.x}
                    x2={tick.x}
                    y1={AXIS_H}
                    y2={layout.bottom}
                    className="av-gridline"
                  />
                  <line
                    x1={tick.x}
                    x2={tick.x}
                    y1={AXIS_H - 4}
                    y2={AXIS_H}
                    className="av-tickline"
                  />
                  <text x={tick.x} y={YEAR_ROW} textAnchor="middle">
                    {tick.label}
                  </text>
                </g>
              ))}
              <line
                className="av-baseline"
                x1={layout.plot[0]}
                x2={layout.plot[1]}
                y1={AXIS_H}
                y2={AXIS_H}
              />
            </g>
            {layout.lanes.map((lane) => (
              <g
                key={lane.key}
                className="av-lane"
                data-lane={lane.key}
                data-dimmed={dim(lane.provider) ? "" : undefined}
              >
                <line
                  className="av-lane-rule"
                  aria-hidden="true"
                  x1={0}
                  x2={layout.width}
                  y1={lane.top + lane.height}
                  y2={lane.top + lane.height}
                />
                <text
                  className="av-lane-label"
                  aria-hidden="true"
                  x={0}
                  y={lane.top + LANE_PAD + 18}
                >
                  {lane.provider}
                  {lane.platform !== FIRST_PARTY ? (
                    <tspan x={0} dy={16}>
                      {platformWords(lane.platform)}
                    </tspan>
                  ) : null}
                </text>
                <g className="av-axis-sweep">
                  {lane.marks.map((placed) => (
                    <DatedMark
                      key={placed.mark.id}
                      placed={placed}
                      provider={lane.provider}
                      name={names.get(placed.mark.id) ?? ""}
                      tabStop={placed.mark.id === current}
                      keyId={keyId}
                    />
                  ))}
                </g>
              </g>
            ))}
            {layout.unannounced.items.length ? (
              <g className="av-lane av-unannounced">
                <text
                  className="av-lane-label"
                  aria-hidden="true"
                  x={0}
                  y={layout.unannounced.top + LANE_PAD + 18}
                >
                  No retirement date
                  <tspan x={0} dy={16}>
                    announced
                  </tspan>
                </text>
                {layout.unannounced.items.map((item) => {
                  const id = `unannounced|${item.provider}`;
                  return (
                    <UnannouncedMark
                      key={id}
                      item={item}
                      entries={unannouncedEntries.get(item.provider) ?? ""}
                      name={names.get(id) ?? ""}
                      tabStop={id === current}
                      dimmed={dim(item.provider)}
                      keyId={keyId}
                    />
                  );
                })}
              </g>
            ) : null}
            {layout.today ? (
              <g className="av-today" aria-hidden="true">
                <line
                  x1={layout.today.x}
                  x2={layout.today.x}
                  y1={TODAY_ROW + 6}
                  y2={layout.bottom}
                />
                <text
                  x={layout.today.x + (layout.today.end ? -6 : 6)}
                  y={TODAY_ROW}
                  textAnchor={layout.today.end ? "end" : "start"}
                >
                  {todayLabel}
                </text>
              </g>
            ) : null}
          </svg>
          <TargetLock box={litBox} pad={4} />
          {tip ? (
            <div
              className="cs-tip av-tip"
              aria-hidden="true"
              style={{
                left: Math.max(
                  0,
                  Math.min(
                    layout.width - 300,
                    tip.box.x + tip.box.width / 2 - 150,
                  ),
                ),
                top:
                  tip.box.y + tip.box.height + 8 + 18 * tip.lines.length >
                  layout.height
                    ? undefined
                    : tip.box.y + tip.box.height + 8,
                bottom:
                  tip.box.y + tip.box.height + 8 + 18 * tip.lines.length >
                  layout.height
                    ? layout.height - tip.box.y + 8
                    : undefined,
              }}
            >
              {tip.lines.map((line, i) => (
                <span key={i}>{line}</span>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** "as of 28 Oct 2026 (build date)": the today rule's label names what the date is. */
export function todayWords(today: string, dev: boolean): string {
  return `as of ${formatAvailabilityDate(today)} (${dev ? "this browser's date" : "build date"})`;
}
