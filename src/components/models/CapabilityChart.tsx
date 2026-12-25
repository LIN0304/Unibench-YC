/*
 * One test from one report: each model stands on the day it came out, at the
 * score the report gives it. The stepped line is the best score so far among
 * the models of this same report. Dots may use an axis that does not start
 * at zero; the bars further down the page always do.
 */
import { useMemo } from "react";
import type { CSSProperties } from "react";
import { niceTicks } from "../../lib/cohort";
import type { Mark, Pair } from "../../lib/capability";
import { dateString } from "../../lib/modelScores";
import { placeNames } from "../../lib/placeNames";
import type { Box, Place } from "../../lib/placeNames";
import type { ModelRange } from "../../lib/modelRange";
import { releaseWords } from "../../lib/modelRange";
import { CompanyMark } from "../CompanyMark";

const PAD = { top: 18, right: 18, bottom: 30, left: 44 };
/** Inter at 13px, near enough to keep names apart. */
const wide = (name: string) => name.length * 6.9 + 6;

export function CapabilityChart({
  pair,
  marks,
  range,
  width,
  followed,
  onFollow,
  onPoint,
}: {
  pair: Pair;
  marks: readonly Mark[];
  range: ModelRange;
  width: number;
  followed: string | null;
  onFollow: (modelId: string) => void;
  onPoint: (modelId: string | null) => void;
}) {
  const height = width < 620 ? 300 : 360;
  const plot = {
    w: width - PAD.left - PAD.right,
    h: height - PAD.top - PAD.bottom,
  };
  const drawn = useMemo(() => {
    const lower = pair.test.direction === "lower";
    // The best before the range is where the line comes in.
    const older = pair.marks.filter((m) => m.day < range.from);
    const best = (list: readonly Mark[]) =>
      list.length
        ? (lower ? Math.min : Math.max)(...list.map((m) => m.value))
        : null;
    const entry = best(older);
    const values = marks.map((m) => m.value);
    if (entry !== null) values.push(entry);
    let [low, high] = [Math.min(...values), Math.max(...values)];
    if (low === high) [low, high] = [low - 1, high + 1];
    // The axis ends on whole steps, so no mark stands on its very edge.
    const [one, two] = niceTicks(low, high, 4);
    const step = two === undefined ? high - low : two - one;
    low = Math.floor(low / step + 1e-6) * step;
    high = Math.ceil(high / step - 1e-6) * step;
    const ticks = niceTicks(low, high, 5);
    const x = (day: number) =>
      PAD.left +
      ((day + 0.5 - range.from) / (range.to - range.from + 1)) * plot.w;
    const y = (value: number) =>
      PAD.top + (1 - (value - low) / (high - low)) * plot.h;
    const spots = marks.map((mark) => ({
      mark,
      x: Math.min(Math.max(x(mark.day), PAD.left + 10), width - PAD.right - 10),
      y: y(mark.value),
    }));

    let path = "";
    let now = entry;
    let pen = PAD.left;
    /** Where the line runs, so that no name is set across it. */
    const line: Box[] = [];
    const leaders = new Set<string>();
    if (now !== null) path = `M${PAD.left} ${y(now)}`;
    for (const { mark, x: at } of spots) {
      if (now !== null && (lower ? mark.value >= now : mark.value <= now))
        continue;
      path +=
        now === null ? `M${at} ${y(mark.value)}` : `H${at}V${y(mark.value)}`;
      if (now !== null) line.push({ x1: pen, x2: at, y1: y(now), y2: y(now) });
      pen = at;
      leaders.add(mark.modelId);
      now = mark.value;
    }
    if (now !== null) {
      path += `H${width - PAD.right}`;
      line.push({ x1: pen, x2: width - PAD.right, y1: y(now), y2: y(now) });
    }

    // A name that moved the line chooses its place first, then the newest;
    // one without room is still in the list.
    const order = [...spots]
      .reverse()
      .sort(
        (a, b) =>
          Number(leaders.has(b.mark.modelId)) -
          Number(leaders.has(a.mark.modelId)),
      );
    const places = placeNames(
      order.map((s) => ({ x: s.x, y: s.y, widths: [wide(s.mark.name)] })),
      {
        inside: {
          x1: PAD.left - 6,
          x2: width,
          y1: 0,
          y2: height - PAD.bottom + 4,
        },
        lines: line,
      },
    );
    const names = new Map<string, Place>();
    order.forEach((s, i) => {
      if (places[i]) names.set(s.mark.modelId, places[i]);
    });
    const months: { x: number; label: string }[] = [];
    const cursor = new Date(range.from * 86_400_000);
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    for (; cursor.getTime() / 86_400_000 <= range.to; ) {
      months.push({
        x: x(cursor.getTime() / 86_400_000) - 0.5,
        label: releaseWords(cursor.toISOString().slice(0, 7)).slice(0, 3),
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    const room = Math.ceil((months.length * 44) / Math.max(plot.w, 1));
    return {
      spots,
      path,
      names,
      ticks: ticks.map((tick) => ({ tick, y: y(tick) })),
      months: months.filter((_, i) => i % Math.max(1, room) === 0),
    };
  }, [pair, marks, range, width, height, plot.w, plot.h]);

  return (
    <div
      className="mr-plot"
      style={{ height }}
      data-following={
        followed && marks.some((m) => m.modelId === followed) ? "" : undefined
      }
    >
      <svg width={width} height={height} aria-hidden="true">
        {drawn.ticks.map(({ tick, y }) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y} y2={y} />
            <text x={PAD.left - 10} y={y + 4} textAnchor="end">
              {tick.toLocaleString("en-US")}
            </text>
          </g>
        ))}
        {drawn.months.map((m) => (
          <text key={m.x} x={m.x} y={height - 8} textAnchor="middle">
            {m.label}
          </text>
        ))}
        {drawn.path && (
          <path
            key={`${pair.key}:${range.from}`}
            d={drawn.path}
            pathLength={1}
          />
        )}
      </svg>
      <ul>
        {drawn.spots.map(({ mark, x, y }) => {
          const place = drawn.names.get(mark.modelId);
          return (
            <li
              key={mark.modelId}
              style={{ "--x": `${x}px`, "--y": `${y}px` } as CSSProperties}
              data-on={followed === mark.modelId || undefined}
            >
              <button
                type="button"
                aria-pressed={followed === mark.modelId}
                aria-label={`${mark.name}, ${mark.text}, released ${releaseWords(mark.released)}`}
                onClick={() => onFollow(mark.modelId)}
                onPointerEnter={(event) =>
                  event.pointerType === "mouse" && onPoint(mark.modelId)
                }
                onPointerLeave={() => onPoint(null)}
              >
                <CompanyMark provider={mark.provider} size={18} />
                {place && (
                  <span
                    aria-hidden="true"
                    data-align={place.align}
                    style={{ left: place.x - x + 14, top: place.y - y + 14 }}
                  >
                    {mark.name}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="sr-only">
        {`Release dates from ${releaseWords(dateString(range.from))} to ${releaseWords(dateString(range.to))}.`}
      </p>
    </div>
  );
}
