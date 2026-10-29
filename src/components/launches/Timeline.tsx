import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
} from "react";
import { CompanyMark } from "../CompanyMark";
import { TargetLock } from "../../cosmic/TargetLock";
import { providerColor } from "../../lib/modelScores";
import { prefersReducedMotion } from "../../lib/motion";
import {
  BAR_H,
  HALO_OFFSET,
  HIT,
  R,
  STROKE,
  TIER,
  isPlate,
  type Item,
  type LaidMark,
  type Lane,
  type Plate,
  type TimelineLayout,
} from "./layout";
import {
  markLabel,
  markWords,
  plateWords,
  type Tally,
  type Toggles,
} from "./ledgerModel";
import { FADE_MS, MAX_MOVING, planTween, playTween } from "./tween";

/** Width of the lane names and of the three tally columns, in px. */
export const NAMES_W = 156;
export const TALLY_W = 216;
/** The header row shared by the names, the plot and the tallies. */
export const HEAD_H = 48;

const keyOf = (target: EventTarget | null) =>
  target instanceof Element
    ? (target.closest("[data-key]")?.getAttribute("data-key") ?? null)
    : null;
const idsOf = (item: Item) =>
  isPlate(item) ? item.members.flatMap((m) => m.ids) : item.ids;

/**
 * The release timeline (SPEC §3.3 chapter 02): one lane per provider, its
 * name, ink and mark at the start, the day axis over the window, and the
 * tallies of what has no place on it after the end. One Tab stop: the
 * arrows walk a lane, Up and Down cross lanes, Home and End go to a lane's
 * ends; Enter on a mark focuses its row in Every entry, Enter on a plate the
 * first of its models. The tip and the reticle follow the pointer or focus.
 */
export const Timeline = memo(function Timeline({
  layout,
  toggles,
  dim,
  tallies,
  label,
  onOpen,
}: {
  layout: TimelineLayout;
  toggles: Toggles;
  /** The provider filter: every other lane's marks dim (R-12). */
  dim: string | null;
  tallies: Map<string, Tally>;
  label: string;
  onOpen: (ids: string[]) => void;
}) {
  const place = useMemo(() => {
    const map = new Map<string, { lane: number; index: number }>();
    layout.lanes.forEach((lane, l) =>
      lane.order.forEach((item, index) =>
        map.set(item.key, { lane: l, index }),
      ),
    );
    return map;
  }, [layout]);
  const itemOf = (key: string | null) => {
    const at = key ? place.get(key) : undefined;
    return at ? layout.lanes[at.lane].order[at.index] : null;
  };
  const first =
    layout.lanes.find((lane) => lane.order.length)?.order[0] ?? null;
  const [roving, setRoving] = useState<string | null>(null);
  const current = roving && place.has(roving) ? roving : (first?.key ?? null);
  const [hover, setHover] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const targets = useRef(new Map<string, SVGGElement>());
  const bodies = useRef(new Map<string, SVGGElement>());

  // Toggling a unit or unverified dates moves marks in data space: from the
  // last layout's anchors to this one's (tween.ts). Marks that left fade out
  // where they were; a resize or a regroup of more than 100 marks swaps.
  const before = useRef<TimelineLayout | null>(null);
  const [ghosts, setGhosts] = useState<LaidMark[]>([]);
  useLayoutEffect(() => {
    const last = before.current;
    before.current = layout;
    if (!last || last === layout || last.width !== layout.width) return;
    if (prefersReducedMotion()) return;
    if (planTween(last.positions, layout.positions).moving.length > MAX_MOVING)
      return;
    const cancel = playTween(last.positions, layout.positions, bodies.current);
    const gone = last.lanes
      .flatMap((lane) => lane.marks)
      .filter((mark) => !layout.positions.has(mark.key));
    setGhosts(gone);
    const timer = gone.length
      ? window.setTimeout(() => setGhosts([]), FADE_MS)
      : 0;
    return () => {
      cancel();
      window.clearTimeout(timer);
    };
  }, [layout]);

  const move = (item: Item | null) => {
    if (!item) return;
    setRoving(item.key);
    targets.current.get(item.key)?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const at = current ? place.get(current) : undefined;
    if (!at) return;
    const lane = layout.lanes[at.lane];
    const item = lane.order[at.index];
    const across = (step: number) => {
      const centre = item.box.x + item.box.width / 2;
      for (
        let l = at.lane + step;
        l >= 0 && l < layout.lanes.length;
        l += step
      ) {
        const order = layout.lanes[l].order;
        if (!order.length) continue;
        return order.reduce((best, next) =>
          Math.abs(next.box.x + next.box.width / 2 - centre) <
          Math.abs(best.box.x + best.box.width / 2 - centre)
            ? next
            : best,
        );
      }
      return null;
    };
    const moves: Record<string, () => Item | null> = {
      ArrowRight: () => lane.order[at.index + 1] ?? null,
      ArrowLeft: () => lane.order[at.index - 1] ?? null,
      ArrowDown: () => across(1),
      ArrowUp: () => across(-1),
      Home: () => lane.order[0],
      End: () => lane.order[lane.order.length - 1],
    };
    if (event.key in moves) {
      event.preventDefault();
      move(moves[event.key]());
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(idsOf(item));
    }
  };
  const handlers = {
    onPointerOver: (event: PointerEvent<SVGSVGElement>) => {
      const key = keyOf(event.target);
      if (key !== hover) setHover(key);
    },
    onPointerLeave: () => setHover(null),
    onFocus: (event: FocusEvent<SVGSVGElement>) => {
      const key = keyOf(event.target);
      setFocused(key);
      if (key) setRoving(key);
    },
    onBlur: (event: FocusEvent<SVGSVGElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null))
        setFocused(null);
    },
    onClick: (event: MouseEvent<SVGSVGElement>) => {
      const item = itemOf(keyOf(event.target));
      if (item) {
        setRoving(item.key);
        onOpen(idsOf(item));
      }
    },
  };

  const shown = itemOf(hover ?? focused);
  const plotH = layout.height;
  const lanes = (
    <LanesLayer
      layout={layout}
      current={current}
      dim={dim}
      toggles={toggles}
      targets={targets.current}
      bodies={bodies.current}
    />
  );
  return (
    <div
      className="rl-tl-grid"
      style={
        {
          "--plot-w": `${layout.width}px`,
          "--head-h": `${HEAD_H}px`,
          gridTemplateColumns: `${NAMES_W}px ${layout.width}px ${TALLY_W}px`,
        } as CSSProperties
      }
    >
      <span className="rl-tl-corner cs-label" aria-hidden="true">
        Provider
      </span>
      <span className="rl-tl-head" aria-hidden="true" />
      <ol className="rl-tl-names" aria-label="Lanes" style={{ height: plotH }}>
        {layout.lanes.map((lane) => (
          <li
            key={lane.provider}
            data-dim={dim && dim !== lane.provider ? "" : undefined}
            style={{ top: lane.top, height: lane.height }}
          >
            <i
              className="rl-ink"
              data-series={lane.provider}
              aria-hidden="true"
              style={{ backgroundColor: providerColor(lane.provider) }}
            />
            <CompanyMark provider={lane.provider} size={18} />
            <span className="rl-lane-name">
              {lane.provider}
              {!lane.order.length && (
                <small className="cs-missing">None placed</small>
              )}
            </span>
          </li>
        ))}
      </ol>
      <div
        className="rl-tl-plot"
        style={{ width: layout.width, height: plotH }}
      >
        <svg
          className="rl-tl-svg"
          width={layout.width}
          height={plotH}
          viewBox={`0 0 ${layout.width} ${plotH}`}
          role="group"
          aria-label={label}
          data-graph-ready=""
          onKeyDown={onKeyDown}
          {...handlers}
        >
          <defs>
            <pattern
              id="rl-hatch"
              width="4"
              height="4"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect className="rl-hatch-ink" width="1.5" height="4" />
            </pattern>
          </defs>
          <g className="rl-gridlines" aria-hidden="true">
            {layout.ticks
              .filter((tick) => tick.major)
              .map((tick) => (
                <line
                  key={tick.x}
                  x1={tick.x}
                  x2={tick.x}
                  y1={0}
                  y2={layout.axisY}
                />
              ))}
          </g>
          {lanes}
          <Axis layout={layout} />
          {ghosts.length > 0 && (
            <g className="rl-ghosts" aria-hidden="true">
              {ghosts.map((mark) => (
                <g
                  key={mark.key}
                  transform={`translate(${mark.x} ${mark.cy})`}
                  style={
                    { "--ink": providerColor(mark.provider) } as CSSProperties
                  }
                >
                  <MarkBody mark={mark} />
                </g>
              ))}
            </g>
          )}
        </svg>
        <TargetLock box={shown ? shown.hit : null} pad={4} />
        {shown && <Tip item={shown} layout={layout} toggles={toggles} />}
      </div>
      <div
        className="rl-tallies"
        role="table"
        aria-label="Not on the timeline, per provider"
      >
        <div role="row" className="rl-tallies-head">
          <span role="columnheader" className="cs-sr">
            Provider
          </span>
          <span role="columnheader">Sources disagree</span>
          <span role="columnheader">No release date</span>
          <span role="columnheader">No date</span>
        </div>
        <div
          role="rowgroup"
          className="rl-tallies-body"
          style={{ height: plotH }}
        >
          {layout.lanes.map((lane) => {
            const tally = tallies.get(lane.provider);
            return (
              <div
                role="row"
                key={lane.provider}
                style={{ top: lane.top, height: lane.height }}
              >
                <span role="rowheader" className="cs-sr">
                  {lane.provider}
                </span>
                <span role="cell">{tally?.rejected ?? "—"}</span>
                <span role="cell">{tally?.unplaced ?? "—"}</span>
                <span role="cell">{tally?.undated ?? "—"}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});

/** The marks, plates and survey spans: re-rendered only when the layout, the focus target or the filter changes. */
const LanesLayer = memo(function LanesLayer({
  layout,
  current,
  dim,
  toggles,
  targets,
  bodies,
}: {
  layout: TimelineLayout;
  current: string | null;
  dim: string | null;
  toggles: Toggles;
  targets: Map<string, SVGGElement>;
  bodies: Map<string, SVGGElement>;
}) {
  return (
    <>
      {layout.lanes.map((lane, i) => (
        <g
          key={lane.provider}
          className="rl-lane"
          data-lane={lane.provider}
          data-dim={dim && dim !== lane.provider ? "" : undefined}
          style={
            {
              "--ink": providerColor(lane.provider),
              // Lanes arrive top to bottom, min(i, 8) x 30ms apart (C-11).
              "--lane-lag": `${Math.min(i, 8) * 30}ms`,
            } as CSSProperties
          }
        >
          <LaneGround lane={lane} width={layout.width} />
          {lane.marks.map((mark) => (
            <g
              key={mark.key}
              className="rl-mark"
              data-key={mark.key}
              {...(mark.key.startsWith("a:")
                ? {
                    "data-announcement": mark.key.slice(2),
                    "data-releases": mark.ids.join(" "),
                  }
                : { "data-release": mark.ids[0] })}
              data-mark={mark.dataMark}
              data-series={mark.provider}
              role="button"
              tabIndex={mark.key === current ? 0 : -1}
              aria-label={markLabel(mark)}
              aria-describedby="rl-key"
              transform={`translate(${mark.x} ${mark.cy})`}
              ref={(el) => {
                if (el) targets.set(mark.key, el);
                else targets.delete(mark.key);
              }}
            >
              <rect
                className="rl-hit"
                x={mark.hit.x - mark.x}
                y={-HIT / 2}
                width={mark.hit.width}
                height={HIT}
              />
              <g
                className="rl-body"
                ref={(el) => {
                  if (el) bodies.set(mark.key, el);
                  else bodies.delete(mark.key);
                }}
              >
                <MarkBody mark={mark} />
              </g>
            </g>
          ))}
          {lane.plates.map((plate) => (
            <PlateMark
              key={plate.key}
              plate={plate}
              current={current}
              toggles={toggles}
              targets={targets}
              bodies={bodies}
            />
          ))}
        </g>
      ))}
    </>
  );
});

/** A lane's ground: its rule, its not-surveyed hatch, partly-surveyed under-rules and their words. */
function LaneGround({ lane, width }: { lane: Lane; width: number }) {
  const bottom = lane.top + lane.height;
  const markRow = lane.base + TIER / 2;
  return (
    <g aria-hidden="true">
      <line
        className="rl-lane-rule"
        x1={0}
        x2={width}
        y1={bottom - 0.5}
        y2={bottom - 0.5}
      />
      {lane.spans.map((span) =>
        span.kind === "not-surveyed" ? (
          <rect
            key={`${span.from}-ns`}
            className="rl-ns"
            data-mark="not-surveyed"
            x={span.x0}
            y={lane.top + 2}
            width={span.x1 - span.x0}
            height={markRow - lane.top - 2}
            fill="url(#rl-hatch)"
          />
        ) : (
          <line
            key={`${span.from}-ps`}
            className="rl-ps"
            data-mark="partly-surveyed"
            x1={span.x0}
            x2={span.x1}
            y1={markRow + 2}
            y2={markRow + 2}
          />
        ),
      )}
      {lane.spans
        .filter((span) => span.words)
        .map((span) => (
          <text
            key={`${span.from}-words`}
            className="rl-span-words"
            x={span.x0 + 4}
            y={bottom - 5}
          >
            {span.words}
          </text>
        ))}
    </g>
  );
}

/** The drawn mark (C-17): dot, hollow dot, month bar or outline, with the secondary-only halo. */
function MarkBody({ mark }: { mark: LaidMark }) {
  const hollow = mark.check === "unverified";
  if (mark.precision === "month") {
    const ring = HALO_OFFSET + STROKE / 2;
    return (
      <>
        {mark.secondaryOnly && (
          <rect
            className="rl-halo"
            x={-ring}
            y={-BAR_H / 2 - ring}
            width={mark.barWidth + 2 * ring}
            height={BAR_H + 2 * ring}
          />
        )}
        <rect
          className={hollow ? "rl-bar is-hollow" : "rl-bar"}
          x={0}
          y={-BAR_H / 2}
          width={mark.barWidth}
          height={BAR_H}
        />
      </>
    );
  }
  return (
    <>
      {mark.secondaryOnly && (
        <circle className="rl-halo" r={R + HALO_OFFSET + STROKE / 2} />
      )}
      <circle className={hollow ? "rl-dot is-hollow" : "rl-dot"} r={R} />
    </>
  );
}

function PlateMark({
  plate,
  current,
  toggles,
  targets,
  bodies,
}: {
  plate: Plate;
  current: string | null;
  toggles: Toggles;
  targets: Map<string, SVGGElement>;
  bodies: Map<string, SVGGElement>;
}) {
  const n = plate.members.length;
  return (
    <g
      className="rl-mark rl-plate"
      data-key={plate.key}
      data-releases={plate.members.flatMap((m) => m.ids).join(" ")}
      data-mark="plate"
      data-series={plate.provider}
      role="button"
      tabIndex={plate.key === current ? 0 : -1}
      aria-label={`Plus ${n}: ${plateWords(plate.members, plate.provider, toggles)}. Enter moves to the first of them in Every entry.`}
      aria-describedby="rl-key"
      transform={`translate(${plate.x} ${plate.cy})`}
      ref={(el) => {
        if (el) targets.set(plate.key, el);
        else targets.delete(plate.key);
      }}
    >
      <rect
        className="rl-hit"
        x={plate.hit.x - plate.x}
        y={-HIT / 2}
        width={plate.hit.width}
        height={HIT}
      />
      <g
        className="rl-body"
        ref={(el) => {
          if (el) bodies.set(plate.key, el);
          else bodies.delete(plate.key);
        }}
      >
        <rect
          className="rl-plate-box"
          x={0.5}
          y={-plate.box.height / 2 + 0.5}
          width={plate.width - 1}
          height={plate.box.height - 1}
        />
        <text
          className="rl-plate-n"
          x={plate.width / 2}
          y={4}
          textAnchor="middle"
        >
          +{n}
        </text>
      </g>
    </g>
  );
}

function Axis({ layout }: { layout: TimelineLayout }) {
  const y = layout.axisY;
  const end = layout.end;
  return (
    <g className="rl-axis" aria-hidden="true">
      <line
        className="rl-axis-base"
        x1={0}
        x2={layout.width}
        y1={y + 0.5}
        y2={y + 0.5}
      />
      {layout.ticks.map((tick) => (
        <g key={tick.x}>
          <line x1={tick.x} x2={tick.x} y1={y} y2={y + 4} />
          {tick.label && (
            <text x={tick.x + 3} y={y + 17}>
              {tick.label}
            </text>
          )}
        </g>
      ))}
      {end && (
        <g className="rl-end">
          <line x1={end.x} x2={end.x} y1={0} y2={y + 22} />
          <text
            x={end.x - 4}
            y={y + 36}
            textAnchor={end.x > end.label.length * 7.2 + 8 ? "end" : "start"}
          >
            {end.label}
          </text>
        </g>
      )}
    </g>
  );
}

/** The tip: every fact the mark encodes, in words (C-16), beside the mark in focus or under the pointer. */
function Tip({
  item,
  layout,
  toggles,
}: {
  item: Item;
  layout: TimelineLayout;
  toggles: Toggles;
}) {
  const centre = item.hit.x + item.hit.width / 2;
  const below = item.hit.y < 140;
  const align =
    centre < 150 ? "start" : centre > layout.width - 150 ? "end" : "middle";
  const style: CSSProperties = {
    left:
      align === "start"
        ? Math.max(0, item.hit.x)
        : align === "end"
          ? undefined
          : centre,
    right:
      align === "end"
        ? Math.max(0, layout.width - item.hit.x - item.hit.width)
        : undefined,
    top: below ? item.hit.y + item.hit.height + 6 : undefined,
    bottom: below ? undefined : layout.height - item.hit.y + 6,
  };
  const words = isPlate(item)
    ? {
        title: `+${item.members.length}`,
        lines: [
          plateWords(item.members, item.provider, toggles),
          "Enter: the first of them in Every entry",
        ],
      }
    : markWords(item);
  return (
    <div
      className="cs-tip rl-tip"
      data-align={align}
      style={style}
      aria-hidden="true"
    >
      <strong>{words.title}</strong>
      {words.lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>
  );
}
