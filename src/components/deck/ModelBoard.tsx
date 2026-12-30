/*
 * Every model on one number at a time, best first. The one in front stands
 * large beside the list; each line is a bar of cells in the colour of its
 * camp, and choosing another number sends the lines to their new places. Up
 * to three can be put side by side, each number with a scale that shows
 * where they stand among all the others. Nothing here scrolls sideways.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
} from "lucide-react";
import { PixelValue } from "../../cosmic/PixelNumber";
import { prefersReducedMotion } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import { rankingOf } from "./ranking";
import type { DeckItem, DeckMeasure, Ranking } from "./ranking";
import "./deck.css";

export type { DeckItem, DeckMeasure };

/** Lines at first, and with every press after that. */
const FIRST = 10;
const PAGE = 24;
/** Cells in a bar: with a hundred points, one stands for five. */
const CELLS = 20;
const MOST = 3;
/** More numbers than this are chosen from a list, not from a row of buttons. */
const ROW = 5;
const two = (n: number) => String(n).padStart(2, "0");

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
      if (prefersReducedMotion()) continue;
      if (from === undefined && before.size)
        line.animate([{ opacity: 0 }, { opacity: 1 }], 360);
      if (by)
        line.animate(
          [{ transform: `translateY(${by}px)` }, { transform: "none" }],
          { duration: 520, easing: "cubic-bezier(0.2, 0.9, 0.2, 1)" },
        );
    }
    tops.current = now;
  }, [list, order]);
}

/** A bar fills when its line first comes into view. */
function useFill(list: RefObject<HTMLElement | null>, order: string) {
  useEffect(() => {
    const eye = new IntersectionObserver((parts) => {
      for (const { isIntersecting, target } of parts) {
        if (!isIntersecting) continue;
        (target as HTMLElement).dataset.full = "";
        eye.unobserve(target);
      }
    });
    for (const line of list.current?.children ?? [])
      if (!("full" in (line as HTMLElement).dataset)) eye.observe(line);
    return () => eye.disconnect();
  }, [list, order]);
}

/** The scale of a bar: a lit piece of a row of cells, from and to. */
const lit = (from: number, to: number) =>
  ({
    "--from": `${(from * 100).toFixed(2)}%`,
    "--rest": `${((1 - to) * 100).toFixed(2)}%`,
  }) as CSSProperties;

/**
 * One number of the chosen models: a small cell for every model that has it,
 * from the first to the last mark of its scale, and theirs large and in
 * colour.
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
        {ranking.order.map(
          ({ item, value }) =>
            value !== null && (
              <s key={item.key} style={{ left: `${at(value)}%` }} />
            ),
        )}
        {chosen.map((item, i) => {
          const value = item.values[measure.id] ?? null;
          return (
            value !== null && (
              <i
                key={item.key}
                data-lane={lane + i}
                data-tone={item.tone}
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
  tools,
  onAdd,
  onDrop,
}: {
  items: readonly DeckItem[];
  measures: readonly DeckMeasure[];
  label: string;
  /** What else the page lets a reader choose, beside the number. */
  tools?: ReactNode;
  /** Opens the list of every model. */
  onAdd?: () => void;
  onDrop?: (key: string) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [id, setId] = useState(measures[0].id);
  const [picks, setPicks] = useState<readonly string[]>([]);
  const [shown, setShown] = useState(FIRST);
  const measure = measures.find((one) => one.id === id) ?? measures[0];

  const rankings = useMemo(
    () => new Map(measures.map((one) => [one.id, rankingOf(items, one)])),
    [items, measures],
  );
  const ranking = rankings.get(measure.id)!;
  const { order, of } = ranking;
  const missing = items.length - of;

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

  const lines = order.slice(0, shown);
  const more = order.length - lines.length;
  const most = Math.max(...order.map(({ value }) => value ?? 0));
  const keys = lines.map(({ item }) => item.key).join();
  useSlide(list, keys);
  useFill(list, keys);
  const step = (by: number) => {
    const at = measures.indexOf(measure) + by + measures.length;
    setId(measures[at % measures.length].id);
  };
  const single = chosen.length === 1 ? chosen[0] : null;
  const large = single && (single.values[measure.id] ?? null);

  return (
    <div className="deck">
      <div className="deck-tools">
        {measures.length > ROW ? (
          <div className="deck-choose" role="group" aria-label="Order by">
            <button aria-label="The number before" onClick={() => step(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <select
              aria-label="Number"
              value={measure.id}
              onChange={(event) => setId(event.target.value)}
            >
              {measures.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <button aria-label="The next number" onClick={() => step(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        ) : (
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
        )}
        {tools}
      </div>
      <p className="deck-what" role="status">
        {measure.what}
        {missing > 0 &&
          ` ${missing} ${missing === 1 ? "has" : "have"} no number.`}
      </p>
      <div className="deck-board">
        <div className="deck-look">
          {chosen.length > 0 && (
            <section className="deck-side" aria-label="Side by side">
              <ul className="deck-heads">
                {chosen.map((item, i) => (
                  <li key={item.key} data-lane={i} data-tone={item.tone}>
                    <span className="rank-mark">
                      <CompanyMark provider={item.maker} size={30} />
                    </span>
                    <span className="deck-who-is">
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
                    {measure.label}. Place{" "}
                    {order.find((one) => one.item === single)?.rank} of {of}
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
            {lines.map(({ item, value, rank }, i) => {
              const own = lane(item.key);
              // What does not count from zero has a place, not a length.
              const place =
                value === null
                  ? null
                  : Math.min(CELLS - 1, Math.floor(measure.share(value) * CELLS));
              return (
                <li
                  key={item.key}
                  data-key={item.key}
                  data-first={rank === 1 || undefined}
                  data-none={value === null || undefined}
                  data-lane={own}
                  data-tone={item.tone}
                  style={{ "--i": i % FIRST } as CSSProperties}
                >
                  <button
                    aria-pressed={own !== undefined}
                    onClick={() => pick(item.key)}
                  >
                    <i>{rank ? two(rank) : ""}</i>
                    <span className="rank-mark">
                      <CompanyMark provider={item.maker} size={18} />
                    </span>
                    <span className="rank-name">
                      {item.name}
                      {item.mine && (
                        <span className="sr-only"> (added by you)</span>
                      )}
                      <small>{item.maker}</small>
                    </span>
                    <span
                      className="rank-bar"
                      aria-hidden="true"
                      style={
                        place === null
                          ? lit(0, 0)
                          : measure.counts
                            ? lit(0, most > 0 ? value! / (measure.full ?? most) : 0)
                            : lit(place / CELLS, (place + 1) / CELLS)
                      }
                    />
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
                onClick={() => setShown(shown + PAGE)}
              >
                Show {Math.min(PAGE, more)} more
              </button>
            )}
            {onAdd && (
              <button className="cs-button deck-add" onClick={onAdd}>
                <Plus size={16} aria-hidden="true" /> Add a model
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
