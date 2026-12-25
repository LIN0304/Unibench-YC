/*
 * Every release as one square on its day, and the part of the year the
 * reader is looking at. Drag an edge, drag the middle, or press anywhere to
 * bring the nearer edge there; the arrow keys do the same.
 */
import { useMemo, useRef } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { dateString } from "../../lib/modelScores";
import { EARLIEST, releaseWords } from "../../lib/modelRange";
import type { ModelRange } from "../../lib/modelRange";

export interface Release {
  id: string;
  day: number;
  scored: boolean;
}
const SQUARE = 7;
const STEP = 9;
/** Two weeks: a shorter range would hold next to nothing. */
const SHORTEST = 13;

const monthsBetween = (from: number, to: number) => {
  const months: { day: number; label: string; year: string }[] = [];
  const cursor = new Date(from * 86_400_000);
  cursor.setUTCDate(1);
  for (;;) {
    const day = cursor.getTime() / 86_400_000;
    if (day > to) return months;
    const date = cursor.toISOString().slice(0, 7);
    if (day >= from)
      months.push({
        day,
        label: releaseWords(date).slice(0, 3),
        year: date.slice(0, 4),
      });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
};

export function ReleaseStrip({
  releases,
  range,
  last,
  width,
  onChange: show,
  onDone,
}: {
  releases: readonly Release[];
  range: ModelRange;
  last: number;
  width: number;
  onChange: (range: ModelRange) => void;
  onDone: (range: ModelRange) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  /** The range as last moved; a key press ends in the same event. */
  const now = useRef(range);
  const drag = useRef<{ part: "from" | "to" | "all"; at: number } | null>(null);
  const onChange = (next: ModelRange) => {
    now.current = next;
    show(next);
  };
  const span = last - EARLIEST + 1;
  const share = (day: number) => (day - EARLIEST) / span;

  // One column per few days, as many as fit side by side.
  const { squares, high } = useMemo(() => {
    const days = Math.max(1, Math.ceil((STEP * span) / Math.max(width, 1)));
    const stacks = new Map<number, number>();
    const squares = releases.map((release) => {
      const column = Math.floor((release.day - EARLIEST) / days);
      const row = stacks.get(column) ?? 0;
      stacks.set(column, row + 1);
      return {
        ...release,
        x: Math.min(
          width - SQUARE,
          ((column * days + days / 2) / span) * width - SQUARE / 2,
        ),
        row,
      };
    });
    return { squares, high: Math.max(1, ...stacks.values()) * STEP };
  }, [releases, span, width]);

  const clampRange = (part: "from" | "to" | "all", next: ModelRange) => {
    let { from, to } = next;
    if (part === "from")
      from = Math.min(Math.max(EARLIEST, from), to - SHORTEST);
    else if (part === "to") to = Math.max(Math.min(last, to), from + SHORTEST);
    else {
      const slip = Math.max(0, EARLIEST - from) - Math.max(0, to - last);
      from += slip;
      to += slip;
    }
    return { from, to };
  };
  const dayAt = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    return EARLIEST + Math.floor(((clientX - box.left) / box.width) * span);
  };
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const day = dayAt(event.clientX);
    const part = (event.target as HTMLElement).dataset.part as
      | "from"
      | "to"
      | undefined;
    const inside = day > range.from && day < range.to;
    const nearer =
      Math.abs(day - range.from) < Math.abs(day - range.to) ? "from" : "to";
    drag.current = { part: part ?? (inside ? "all" : nearer), at: day };
    now.current = range;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!part && !inside)
      onChange(clampRange(nearer, { ...range, [nearer]: day }));
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held) return;
    const day = dayAt(event.clientX);
    if (held.part === "all") {
      const by = day - held.at;
      if (!by) return;
      const next = clampRange("all", {
        from: range.from + by,
        to: range.to + by,
      });
      held.at += next.from - range.from;
      onChange(next);
    } else onChange(clampRange(held.part, { ...range, [held.part]: day }));
  };
  const stop = () => {
    if (!drag.current) return;
    drag.current = null;
    onDone(now.current);
  };
  const press =
    (part: "from" | "to") => (event: KeyboardEvent<HTMLDivElement>) => {
      const by = {
        ArrowLeft: -1,
        ArrowDown: -1,
        ArrowRight: 1,
        ArrowUp: 1,
        PageDown: -30,
        PageUp: 30,
      }[event.key];
      const to =
        event.key === "Home"
          ? EARLIEST
          : event.key === "End"
            ? last
            : by && range[part] + by;
      if (to === undefined) return;
      event.preventDefault();
      onChange(clampRange(part, { ...range, [part]: to }));
      onDone(now.current);
    };
  const edge = (part: "from" | "to", label: string) => (
    <div
      className="mr-edge"
      role="slider"
      tabIndex={0}
      data-part={part}
      aria-label={label}
      aria-valuemin={part === "from" ? EARLIEST : range.from + SHORTEST}
      aria-valuemax={part === "from" ? range.to - SHORTEST : last}
      aria-valuenow={range[part]}
      aria-valuetext={releaseWords(dateString(range[part]))}
      style={{ left: `${share(range[part] + (part === "to" ? 1 : 0)) * 100}%` }}
      onKeyDown={press(part)}
    />
  );
  const months = monthsBetween(EARLIEST, last);
  const every = width < 620 ? 3 : 1;
  return (
    <div className="mr-strip">
      <div
        className="mr-track"
        ref={track}
        style={{ "--high": `${high}px` } as CSSProperties}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
      >
        <div
          className="mr-window"
          style={{
            left: `${share(range.from) * 100}%`,
            right: `${(1 - share(range.to + 1)) * 100}%`,
          }}
        />
        <svg width={width} height={high} aria-hidden="true">
          {squares.map((s) => (
            <rect
              key={s.id}
              x={s.scored ? s.x : s.x + 0.5}
              y={high - (s.row + 1) * STEP + (s.scored ? 0 : 0.5)}
              width={s.scored ? SQUARE : SQUARE - 1}
              height={s.scored ? SQUARE : SQUARE - 1}
              data-scored={s.scored || undefined}
              data-in={(s.day >= range.from && s.day <= range.to) || undefined}
            />
          ))}
        </svg>
        {edge("from", "First release day")}
        {edge("to", "Last release day")}
      </div>
      <ol className="mr-months" aria-hidden="true">
        {months
          .filter((_, i) => i % every === 0)
          .map((m, i, all) => (
            <li
              key={m.day}
              // A name with no room before the edge ends there instead.
              style={
                share(m.day) * width > width - 26
                  ? { right: 0 }
                  : { left: `${share(m.day) * 100}%` }
              }
            >
              {m.label}
              {(i === 0 || all[i - 1].year !== m.year) && ` ${m.year}`}
            </li>
          ))}
      </ol>
    </div>
  );
}
