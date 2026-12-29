/*
 * Every model on one number at a time, three ways at once. A honeycomb over
 * an axis: each cell stands at its number, and choosing another number sends
 * it to its new place. The chosen ones side by side, each number with a strip
 * that shows where they stand among all the others. And the ranking, a ruled
 * list whose rules are the bars. Nothing here scrolls sideways.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { ArrowUpRight, Plus, X } from "lucide-react";
import { PixelValue } from "../../cosmic/PixelNumber";
import { prefersReducedMotion } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import { stretch, swarmOf } from "./swarm";
import "./deck.css";

export interface DeckItem {
  key: string;
  name: string;
  maker: string;
  /** Said under the name when it is chosen. */
  note?: string;
  /** Added by the reader: it carries a mark and can be taken out again. */
  mine?: boolean;
  /** By measure; a missing number is null, never a zero. */
  values: Record<string, number | null>;
  /** What to say where there is no number, by measure. */
  words?: Record<string, string>;
  /** Its own page, offered once it is chosen. */
  url?: string;
}
export interface DeckMeasure {
  id: string;
  label: string;
  /** What it measures, in one line. */
  what: string;
  say: (value: number) => string;
  /** Its place on the axis, 0 to 1. */
  share: (value: number) => number;
  /** The numbers the axis names. */
  marks: readonly number[];
  /** The smallest number comes first. */
  low?: boolean;
  /** It counts from zero, so a rule may be drawn as long as it is large. */
  counts?: boolean;
  /** What to say when nobody published a number. */
  none?: string;
}

/** Lines to a page. */
const PAGE = 24;
const MOST = 3;
const two = (n: number) => String(n).padStart(2, "0");

interface Ranking {
  /** Best first; whoever has no number stands at the end, without a rank. */
  order: { item: DeckItem; value: number | null; rank: number | null }[];
  /** How many have a number. */
  of: number;
  axis: ReturnType<typeof stretch>;
}
function rankingOf(items: readonly DeckItem[], measure: DeckMeasure): Ranking {
  const sorted = items
    .map((item, i) => ({ item, i, value: item.values[measure.id] ?? null }))
    .sort((a, b) =>
      a.value === null || b.value === null
        ? Number(a.value === null) - Number(b.value === null) || a.i - b.i
        : (measure.low ? a.value - b.value : b.value - a.value) || a.i - b.i,
    );
  const values = sorted.flatMap(({ value }) => (value === null ? [] : value));
  return {
    // Two with one number share a rank.
    order: sorted.map(({ item, value }) => ({
      item,
      value,
      rank: value === null ? null : values.indexOf(value) + 1,
    })),
    of: values.length,
    axis: stretch(values.map(measure.share), measure.marks.map(measure.share)),
  };
}

/** Lines that change places slide there instead of jumping. */
function useSlide(list: RefObject<HTMLElement | null>, order: string) {
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const before = tops.current;
    const now = new Map<string, number>();
    for (const line of el.children as HTMLCollectionOf<HTMLElement>) {
      const key = line.dataset.key!;
      now.set(key, line.offsetTop);
      const from = before.get(key);
      const by = from === undefined ? 0 : from - line.offsetTop;
      if (by && !prefersReducedMotion())
        line.animate(
          [{ transform: `translateY(${by}px)` }, { transform: "none" }],
          { duration: 520, easing: "cubic-bezier(0.2, 0.9, 0.2, 1)" },
        );
    }
    tops.current = now;
  }, [list, order]);
}

/**
 * One number of the chosen models: a tick for every model that has it, from
 * the first to the last mark of its scale, and theirs tall and in colour.
 */
function Strip({
  measure,
  ranking,
  chosen,
  lane = 0,
  on,
}: {
  measure: DeckMeasure;
  ranking: Ranking;
  chosen: readonly DeckItem[];
  /** The colour of the first of them. */
  lane?: number;
  on?: boolean;
}) {
  const at = (value: number) =>
    (ranking.axis.of(measure.share(value)) * 100).toFixed(2);
  return (
    <div className="deck-strip" data-on={on || undefined}>
      <dt>{measure.label}</dt>
      <dd className="deck-ticks" aria-hidden="true">
        <svg viewBox="0 0 100 10" preserveAspectRatio="none">
          <path
            d={ranking.order
              .flatMap(({ value }) =>
                value === null ? [] : `M${at(value)} 3v7`,
              )
              .join("")}
          />
        </svg>
        {chosen.map((item, i) => {
          const value = item.values[measure.id] ?? null;
          return (
            value !== null && (
              <i
                key={item.key}
                data-lane={lane + i}
                style={{ left: `${at(value)}%` }}
              />
            )
          );
        })}
      </dd>
      {chosen.map((item, i) => {
        const value = item.values[measure.id] ?? null;
        const rank = ranking.order.find((one) => one.item === item)?.rank;
        return (
          <dd key={item.key} className="deck-said" data-lane={lane + i}>
            {chosen.length > 1 && (
              <span className="sr-only">{item.name}: </span>
            )}
            <b data-none={value === null || undefined}>
              {value === null
                ? (item.words?.[measure.id] ?? measure.none ?? "Not tested")
                : measure.say(value)}
            </b>
            {rank && (
              <small>
                {rank} of {ranking.of}
              </small>
            )}
          </dd>
        );
      })}
    </div>
  );
}

export function ModelBoard({
  items,
  measures,
  label,
  onAdd,
  onDrop,
}: {
  items: readonly DeckItem[];
  measures: readonly DeckMeasure[];
  label: string;
  /** Opens the list of older models. */
  onAdd?: () => void;
  onDrop?: (key: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [wide, setWide] = useState(0);
  const [id, setId] = useState(measures[0].id);
  const [picks, setPicks] = useState<readonly string[]>([]);
  const [pages, setPages] = useState(1);
  const measure = measures.find((one) => one.id === id) ?? measures[0];

  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setWide(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const rankings = useMemo(
    () => new Map(measures.map((one) => [one.id, rankingOf(items, one)])),
    [items, measures],
  );
  const ranking = rankings.get(measure.id)!;
  const { order, of, axis } = ranking;
  const swarm = useMemo(
    () =>
      swarmOf(
        items.map((item) => {
          const value = item.values[measure.id] ?? null;
          return value === null ? null : axis.of(measure.share(value));
        }),
        wide || 360,
        wide < 560 ? 300 : 380,
      ),
    [items, measure, axis, wide],
  );
  const marks = measure.marks.flatMap((value) => {
    const share = axis.of(measure.share(value));
    return share < -0.001 || share > 1.001 ? [] : { value, share };
  });
  const missing = items.length - of;
  const best = new Set(
    order.filter(({ rank }) => rank === 1).map(({ item }) => item.key),
  );

  const picked = picks.flatMap(
    (key) => items.find((item) => item.key === key) ?? [],
  );
  // Until the reader chooses, the first one stands for how it works.
  const chosen = picked.length ? picked : order.slice(0, 1).map((o) => o.item);
  const pick = (key: string) =>
    setPicks((was) =>
      was.includes(key)
        ? was.filter((one) => one !== key)
        : [...was.slice(-MOST + 1), key],
    );
  const lane = (key: string) => {
    const at = picks.indexOf(key);
    return at < 0 ? undefined : at;
  };
  // Whoever leaves the list leaves the comparison.
  useEffect(() => {
    setPicks((was) =>
      was.every((key) => items.some((item) => item.key === key))
        ? was
        : was.filter((key) => items.some((item) => item.key === key)),
    );
  }, [items]);

  const lines = order.slice(0, pages * PAGE);
  const more = order.length - lines.length;
  const most = Math.max(...order.map(({ value }) => value ?? 0));
  useSlide(list, lines.map(({ item }) => item.key).join());
  const single = chosen.length === 1 ? chosen[0] : null;
  const large = single && (single.values[measure.id] ?? null);

  return (
    <div className="deck">
      <div className="deck-measures" role="group" aria-label="Order by">
        {measures.map(({ id, label }) => (
          <button
            key={id}
            className="cs-hex"
            aria-pressed={id === measure.id}
            onClick={() => setId(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="deck-board">
        <div className="deck-look">
          <figure className="deck-figure">
            {/* The list beside it says and does the same, line by line. */}
            <div className="deck-plot" ref={box} aria-hidden="true">
              <ul
                className="deck-comb"
                style={
                  {
                    height: swarm.foot,
                    "--span": `${swarm.cell.toFixed(1)}px`,
                    "--high": `${swarm.high.toFixed(1)}px`,
                  } as CSSProperties
                }
              >
                {items.map((item, i) => {
                  const spot = swarm.spots[i];
                  return (
                    <li
                      key={item.key}
                      data-away={!spot || undefined}
                      style={
                        spot
                          ? ({
                              "--x": `${spot.x.toFixed(1)}px`,
                              "--y": `${spot.y.toFixed(1)}px`,
                              "--i": i % 24,
                            } as CSSProperties)
                          : undefined
                      }
                    >
                      <button
                        className="deck-cell"
                        tabIndex={-1}
                        title={`${item.name}, ${item.maker}`}
                        data-best={best.has(item.key) || undefined}
                        data-lane={lane(item.key)}
                        onClick={() => pick(item.key)}
                      >
                        <CompanyMark
                          provider={item.maker}
                          size={Math.round(swarm.cell * 0.4)}
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="deck-axis">
                {marks.map(({ value, share }) => (
                  <span
                    key={value}
                    style={{ left: swarm.along(share) }}
                    data-end={
                      share > 0.93 ? "right" : share < 0.07 ? "left" : undefined
                    }
                  >
                    {measure.say(value)}
                  </span>
                ))}
              </div>
            </div>
            <figcaption role="status">
              {measure.what}
              {missing > 0 &&
                ` ${missing} ${missing === 1 ? "has" : "have"} no number.`}
            </figcaption>
          </figure>

          {chosen.length > 0 && (
            <section className="deck-side" aria-label="Side by side">
              <ul className="deck-heads">
                {chosen.map((item, i) => (
                  <li key={item.key} data-lane={i}>
                    <span>
                      <strong>{item.name}</strong>
                      <small>
                        {item.note ?? item.maker}
                        {item.url && (
                          <>
                            .{" "}
                            <a href={item.url} target="_blank" rel="noreferrer">
                              Its page
                              <ArrowUpRight size={13} aria-hidden="true" />
                            </a>
                          </>
                        )}
                      </small>
                    </span>
                    {item.mine && onDrop && (
                      <button
                        className="deck-drop"
                        onClick={() => onDrop(item.key)}
                      >
                        Take out
                      </button>
                    )}
                    {picked.length > 0 && (
                      <button
                        className="icon-button"
                        aria-label={`Close ${item.name}`}
                        onClick={() => pick(item.key)}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {single && large !== null && (
                <p className="deck-focus-number">
                  <PixelValue>{measure.say(large)}</PixelValue>
                  <span>
                    {measure.label}, {order.find((o) => o.item === single)?.rank}{" "}
                    of {of}
                  </span>
                </p>
              )}
              <dl className="deck-strips">
                {measures.map((one) => (
                  <Strip
                    key={one.id}
                    measure={one}
                    ranking={rankings.get(one.id)!}
                    chosen={chosen}
                    on={one.id === measure.id}
                  />
                ))}
              </dl>
              <p className="deck-hint">
                {picked.length < MOST
                  ? `Choose up to ${MOST} models to see them side by side.`
                  : "The next one you choose takes the place of the first."}
              </p>
            </section>
          )}
        </div>

        <div className="deck-ranking">
          <ol
            className="rank"
            ref={list}
            aria-label={`${label}, ${measure.label}, best first`}
          >
            {lines.map(({ item, value, rank }) => {
              const own = lane(item.key);
              return (
                <li
                  key={item.key}
                  data-key={item.key}
                  data-first={rank === 1 || undefined}
                  data-none={value === null || undefined}
                  data-lane={own}
                  style={
                    {
                      "--share":
                        measure.counts && value !== null && most > 0
                          ? value / most
                          : 0,
                    } as CSSProperties
                  }
                >
                  <button
                    aria-pressed={own !== undefined}
                    onClick={() => pick(item.key)}
                  >
                    <i>{rank ? two(rank) : ""}</i>
                    <CompanyMark provider={item.maker} size={20} />
                    <span className="rank-name">
                      {item.name}
                      {item.mine && (
                        <span className="sr-only"> (added by you)</span>
                      )}
                      <small>{item.maker}</small>
                    </span>
                    <b>
                      {value === null
                        ? (item.words?.[measure.id] ??
                          measure.none ??
                          "Not tested")
                        : measure.say(value)}
                    </b>
                  </button>
                  {own !== undefined && (
                    <dl className="deck-strips rank-more">
                      {measures.map((one) => (
                        <Strip
                          key={one.id}
                          measure={one}
                          ranking={rankings.get(one.id)!}
                          chosen={[item]}
                          lane={own}
                          on={one.id === measure.id}
                        />
                      ))}
                    </dl>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="rank-foot">
            {more > 0 && (
              <button
                className="cs-button deck-more"
                onClick={() => setPages(pages + 1)}
              >
                Show {Math.min(PAGE, more)} more
              </button>
            )}
            {onAdd && (
              <button className="cs-button deck-add" onClick={onAdd}>
                <Plus size={16} aria-hidden="true" /> Add an older model
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
