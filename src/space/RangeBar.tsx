/*
 * The time control of the model space: every month as a bar of the models
 * that came out in it, and the part of it that is lit in the room. Drag an
 * edge or the middle, press anywhere, or use the arrow keys.
 */
import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { FIRST, LAST, dayWords, models } from "./data";
import type { Range } from "./data";

const SPAN = LAST - FIRST + 1;
/** Two weeks: a shorter range would hold next to nothing. */
const SHORTEST = 13;
const share = (day: number) => ((day - FIRST) / SPAN) * 100;

const months = (() => {
  const counts = new Map<string, number>();
  for (const { date } of models)
    counts.set(date.slice(0, 7), (counts.get(date.slice(0, 7)) ?? 0) + 1);
  const most = Math.max(...counts.values());
  return [...counts].map(([month, count]) => {
    const [year, m] = month.split("-").map(Number);
    const from = Math.max(FIRST, Date.UTC(year, m - 1, 1) / 86_400_000);
    const to = Math.min(LAST + 1, Date.UTC(year, m, 1) / 86_400_000);
    return { month, from, to, high: count / most };
  });
})();
const years = [...new Set(models.map(({ date }) => date.slice(0, 4)))].map(
  (year) => ({
    year,
    at: Math.max(0, share(Date.UTC(Number(year), 0, 1) / 86_400_000)),
  }),
);

export function RangeBar({
  range,
  onChange,
}: {
  range: Range;
  onChange: (range: Range) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ part: "from" | "to" | "all"; at: number } | null>(null);

  const move = (part: "from" | "to" | "all", day: number) => {
    let { from, to } = range;
    if (part === "from") from = Math.min(Math.max(FIRST, day), to - SHORTEST);
    else if (part === "to") to = Math.max(Math.min(LAST, day), from + SHORTEST);
    else {
      const by = Math.min(LAST - to, Math.max(FIRST - from, day));
      [from, to] = [from + by, to + by];
    }
    if (from !== range.from || to !== range.to) onChange({ from, to });
    return from - range.from;
  };
  const dayAt = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    return FIRST + Math.floor(((clientX - box.left) / box.width) * SPAN);
  };
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const day = dayAt(event.clientX);
    const held = (event.target as HTMLElement).dataset.part as
      | "from"
      | "to"
      | undefined;
    const inside = day > range.from && day < range.to;
    const nearer =
      Math.abs(day - range.from) < Math.abs(day - range.to) ? "from" : "to";
    drag.current = { part: held ?? (inside ? "all" : nearer), at: day };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!held && !inside) move(nearer, day);
  };
  const slide = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held) return;
    const day = dayAt(event.clientX);
    if (held.part === "all") held.at += move("all", day - held.at);
    else move(held.part, day);
  };
  const press = (part: "from" | "to") => (event: KeyboardEvent) => {
    const by = {
      ArrowLeft: -7,
      ArrowDown: -7,
      ArrowRight: 7,
      ArrowUp: 7,
      PageDown: -30,
      PageUp: 30,
    }[event.key];
    const to =
      event.key === "Home"
        ? FIRST
        : event.key === "End"
          ? LAST
          : by && range[part] + by;
    if (to === undefined) return;
    event.preventDefault();
    move(part, to);
  };
  const edge = (part: "from" | "to", label: string) => (
    <div
      className="space-edge"
      role="slider"
      tabIndex={0}
      data-part={part}
      aria-label={label}
      aria-valuemin={part === "from" ? FIRST : range.from + SHORTEST}
      aria-valuemax={part === "from" ? range.to - SHORTEST : LAST}
      aria-valuenow={range[part]}
      aria-valuetext={dayWords(range[part])}
      style={{ left: `${share(range[part] + (part === "to" ? 1 : 0))}%` }}
      onKeyDown={press(part)}
    />
  );
  return (
    <div className="space-range">
      <div
        className="space-track"
        ref={track}
        onPointerDown={start}
        onPointerMove={slide}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div
          className="space-window"
          style={{
            left: `${share(range.from)}%`,
            right: `${100 - share(range.to + 1)}%`,
          }}
        />
        {months.map(({ month, from, to, high }) => (
          <i
            key={month}
            data-in={(from <= range.to && to > range.from) || undefined}
            style={{
              left: `${share(from)}%`,
              width: `calc(${share(to) - share(from)}% - 2px)`,
              height: `${high * 100}%`,
            }}
          />
        ))}
        {edge("from", "First release day")}
        {edge("to", "Last release day")}
      </div>
      <ol aria-hidden="true">
        {years.map(({ year, at }) => (
          <li key={year} style={{ left: `${at}%` }}>
            {year}
          </li>
        ))}
      </ol>
    </div>
  );
}
