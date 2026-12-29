/*
 * Every model that came out since ChatGPT, one cell each (hive.ts draws
 * them, sinceChatGPT.ts says what counts). The reader chooses companies and
 * a year; nothing here is dragged. The live list adds new cells while the
 * page is open.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, RefObject } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import { HeldStrip } from "../components/deck/HeldStrip";
import { PixelNumber } from "../cosmic/PixelNumber";
import { PARTS, inkRgb01 } from "../lib/inks";
import { useLiveModels } from "../lib/liveModels";
import { useReducedMotion } from "../lib/motion";
import { today } from "../lib/publicModels";
import {
  FIRST_DAY,
  dayOf,
  readAt,
  releases,
  surveyedThrough,
  withLive,
} from "../lib/sinceChatGPT";
import type { Release } from "../lib/sinceChatGPT";
import { arrange, createHive } from "./hive";
import type { Hive, Rgb } from "./hive";
import "../quiet-shell.css";
import "../components/deck/deck.css";
import "./since.css";

const START = dayOf(FIRST_DAY);
const GROW_MS = 3600;
/** Companies with a button from the start; the rest wait behind "more". */
const FIRST_ROW = 8;
/** Two to eight chosen companies have a colour each, theirs until they go. */
const COLOURS = PARTS.map(
  (ink) => inkRgb01(ink).map((part) => Math.round(part * 255)) as unknown as Rgb,
);
/** Older to newer: from embers to a flame. */
const AGES: Rgb[] = [
  [104, 50, 16],
  [160, 74, 18],
  [214, 98, 20],
  [255, 145, 52],
];
const EPOCH = "https://epoch.ai/benchmarks";

const num = (n: number) => n.toLocaleString("en-US");
const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;
const keyOf = ({ maker, name, date }: Release) => `${maker}|${name}|${date}`;
const words = (day: number, options: Intl.DateTimeFormatOptions) =>
  new Date(day * 86_400_000).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    ...options,
  });
const dateWords = ({ date, day }: Release) =>
  words(day, {
    ...(date.length > 7 ? { day: "numeric" } : {}),
    month: "short",
    year: "numeric",
  });
const yearOf = ({ date }: Release) => date.slice(0, 4);
const ageColor = (share: number): Rgb => {
  const at = Math.max(0, Math.min(1, share)) * (AGES.length - 1);
  const i = Math.min(AGES.length - 2, Math.floor(at));
  return [0, 1, 2].map(
    (c) => AGES[i][c] + (AGES[i + 1][c] - AGES[i][c]) * (at - i),
  ) as unknown as Rgb;
};

export default function EveryRelease({
  titleRef,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { feed, status } = useLiveModels();
  const reduced = useReducedMotion();
  const all = useMemo(() => withLive(feed?.models), [feed]);
  const added = all.length - releases.length;
  const now = today();

  const makers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { maker } of all)
      counts.set(maker, (counts.get(maker) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [all]);
  /** A company's place is its colour; one that leaves leaves its place empty. */
  const [places, setPlaces] = useState<string[]>([]);
  const picked = useMemo(() => places.filter(Boolean), [places]);
  const colourOf = (maker: string) => COLOURS[places.indexOf(maker)];
  const coloured = picked.length > 1 && places.length <= COLOURS.length;
  const [more, setMore] = useState(false);
  const [year, setYear] = useState("");
  const [apart, setApart] = useState(false);

  /** What is in the hive, oldest first. */
  const list = useMemo(
    () =>
      picked.length ? all.filter(({ maker }) => picked.includes(maker)) : all,
    [all, picked],
  );
  /** What is lit: the chosen year's, or all of it. */
  const lit = useMemo(
    () => (year ? list.filter((r) => yearOf(r) === year) : list),
    [list, year],
  );
  const years = useMemo(() => {
    const counts = new Map<string, number>();
    for (let y = 2022; y <= Number(words(now, { year: "numeric" })); y += 1)
      counts.set(String(y), 0);
    for (const r of list)
      counts.set(yearOf(r), (counts.get(yearOf(r)) ?? 0) + 1);
    return [...counts];
  }, [list, now]);
  const split = apart && (picked.length === 0 || picked.length > 1);

  const [chosen, setChosen] = useState<string | null>(null);
  const at = Math.max(
    0,
    chosen ? lit.findIndex((r) => keyOf(r) === chosen) : lit.length - 1,
  );
  const reading = lit[at] as Release | undefined;

  /* ---- The picture ------------------------------------------------------- */
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hive = useRef<Hive>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const frame = box.current!;
    const measure = () => {
      const w = frame.clientWidth;
      const wide = window.innerWidth >= 1000;
      setRoom({
        w,
        h: wide
          ? Math.max(520, Math.min(860, window.innerHeight - 110))
          : Math.min(w * 1.12, 620),
      });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(frame);
    return () => watch.disconnect();
  }, []);

  const picture = useMemo(() => {
    if (!room.w) return null;
    const groups = split
      ? makers
          .filter(([maker]) => !picked.length || picked.includes(maker))
          .map(([maker]) => ({
            label: maker,
            of: list.filter((r) => r.maker === maker),
          }))
      : [{ label: "", of: list }];
    const plan = arrange(
      groups.map(({ label, of }) => ({
        label,
        rings: of.map((r) => Number(yearOf(r)) - 2022),
      })),
      room.w,
      split && room.w < 600 ? room.h * 1.5 : room.h,
    );
    const span = Math.max(1, now - START);
    return {
      width: room.w,
      height: Math.ceil(plan.height),
      size: plan.size,
      labels: plan.labels,
      cells: groups.flatMap(({ of }, g) =>
        of.map((r, i) => ({
          key: keyOf(r),
          name: r.name,
          x: plan.cells[g][i][0],
          y: plan.cells[g][i][1],
          at: Math.min(1, (r.day - START) / span),
          dim: Boolean(year) && yearOf(r) !== year,
          color: coloured
            ? COLOURS[places.indexOf(r.maker)]
            : ageColor(((r.day - START) / span) ** 1.3),
        })),
      ),
    };
  }, [room, split, makers, picked, places, coloured, list, year, now]);

  /* ---- The number -------------------------------------------------------- */
  /** What the number says while the hive grows; null once it stands. */
  const [counted, setCounted] = useState<number | null>(null);
  const when = useRef<HTMLSpanElement>(null);
  const total = lit.length;
  const until =
    year && year !== String(years.at(-1)?.[0]) ? `31 Dec ${year}` : "today";
  const say = useCallback((n: number | null, day: string) => {
    setCounted(n);
    if (when.current) when.current.textContent = day;
  }, []);
  const rest = useRef(until);
  useLayoutEffect(() => {
    rest.current = until;
    say(null, until);
  }, [total, until, say]);

  const grow = useCallback(() => {
    const days = lit.map(({ day }) => day);
    const span = Math.max(1, now - START);
    hive.current?.replay(GROW_MS, (share) => {
      if (share >= 1) {
        say(null, rest.current);
        return;
      }
      const day = START + share * span;
      say(
        days.filter((d) => d <= day).length,
        words(day, { month: "short", year: "numeric" }),
      );
    });
  }, [lit, now, say]);

  useEffect(() => {
    const drawn = createHive(canvas.current!);
    hive.current = drawn;
    return () => drawn.destroy();
  }, []);
  const opened = useRef(false);
  useEffect(() => {
    if (!picture) return;
    hive.current?.set(picture, reduced);
    if (opened.current) return;
    opened.current = true;
    if (!reduced) grow();
  }, [picture, reduced, grow]);
  const readingKey = reading ? keyOf(reading) : null;
  useEffect(() => {
    hive.current?.choose(readingKey);
  }, [readingKey]);

  const point = (event: { clientX: number; clientY: number }) => {
    const edge = canvas.current!.getBoundingClientRect();
    return [event.clientX - edge.left, event.clientY - edge.top] as const;
  };
  const choose = (event: { clientX: number; clientY: number }) => {
    const key = hive.current?.hit(...point(event));
    if (key && lit.some((r) => keyOf(r) === key)) setChosen(key);
    return key;
  };
  const step = (by: number) => {
    const next = lit[at + by];
    if (next) setChosen(keyOf(next));
  };
  const toggle = (maker: string) => {
    setChosen(null);
    setPlaces((was) => {
      if (was.includes(maker)) {
        const left = was.map((one) => (one === maker ? "" : one));
        while (left.length && !left.at(-1)) left.pop();
        return left;
      }
      const free = was.indexOf("");
      if (free < 0) return [...was, maker];
      return was.map((one, i) => (i === free ? maker : one));
    });
  };
  const pickYear = (next: string) => {
    setChosen(null);
    setYear(next);
    if (picture) hive.current?.ripple(picture.width / 2, picture.height / 2);
  };

  const pace = (() => {
    if (total < 2) return "";
    const from = year ? Math.max(START, dayOf(`${year}-01-01`)) : START;
    const to = year ? Math.min(now, dayOf(`${year}-12-31`)) : now;
    const every = (to - from + 1) / total;
    return every < 1.05
      ? "One a day."
      : `One every ${every < 10 ? every.toFixed(1).replace(/\.0$/, "") : Math.round(every)} days.`;
  })();
  const row = makers.filter(
    ([maker], i) => more || i < FIRST_ROW || picked.includes(maker),
  );
  const hidden = makers.length - (more ? FIRST_ROW : row.length);
  const newest = lit.slice(-5).reverse();
  const live = feed
    ? `Live. Checked ${feed.checkedAt.slice(11, 16)} UTC, and again every minute.`
    : status === "failed"
      ? `The live list is not answering. This is our own list, read ${words(dayOf(readAt), { day: "numeric", month: "short", year: "numeric" })}.`
      : "Asking the live list…";

  return (
    <div className="hive" data-split={split || undefined}>
      <header className="hive-head">
        <h1 ref={titleRef} tabIndex={-1}>
          <span className="hive-number" aria-hidden="true">
            <PixelNumber>{num(counted ?? total)}</PixelNumber>
          </span>
          <span className="sr-only">{num(total)} </span>
          <span className="hive-title">
            AI models {year ? `in ${year}` : "since ChatGPT"}
          </span>
        </h1>
        <p>
          {year
            ? words(Math.max(START, dayOf(`${year}-01-01`)), {
                day: "numeric",
                month: "short",
                year: "numeric",
              })
            : "30 Nov 2022"}{" "}
          to{" "}
          <span aria-hidden="true" ref={when}>
            {until}
          </span>
          <span className="sr-only">{until}</span>. {pace}
        </p>
        <p className="hive-live" data-status={feed ? "ready" : status}>
          {live}
        </p>
      </header>

      <div className="hive-controls">
        <div className="hive-group" role="group" aria-label="Companies">
          <button
            className="cs-hex"
            aria-pressed={!picked.length}
            onClick={() => {
              setChosen(null);
              setPlaces([]);
            }}
          >
            All companies
          </button>
          {row.map(([maker, count]) => (
            <button
              key={maker}
              className="cs-hex"
              aria-pressed={picked.includes(maker)}
              onClick={() => toggle(maker)}
            >
              {coloured && picked.includes(maker) && (
                <i
                  style={
                    {
                      "--bead": css(colourOf(maker)),
                    } as CSSProperties
                  }
                />
              )}
              {maker} <small>{count}</small>
            </button>
          ))}
          {hidden > 0 && (
            <button
              className="cs-hex hive-more"
              aria-expanded={more}
              aria-label={more ? "Fewer companies" : `${hidden} more companies`}
              onClick={() => setMore(!more)}
            >
              {more ? "Fewer" : `+${hidden}`}
            </button>
          )}
        </div>
        <div className="hive-group hive-years" role="group" aria-label="Year">
          <button
            className="cs-hex"
            aria-pressed={!year}
            onClick={() => pickYear("")}
          >
            All<span className="hive-wide"> years</span>
          </button>
          {years.map(([y, count]) => (
            <button
              key={y}
              className="cs-hex"
              aria-pressed={year === y}
              onClick={() => pickYear(year === y ? "" : y)}
            >
              {y} <small>{count}</small>
            </button>
          ))}
        </div>
        <div className="hive-group" role="group" aria-label="Arrangement">
          <button
            className="cs-hex"
            aria-pressed={!split}
            onClick={() => setApart(false)}
          >
            One hive
          </button>
          <button
            className="cs-hex"
            aria-pressed={split}
            disabled={picked.length === 1}
            onClick={() => setApart(true)}
          >
            By company
          </button>
          {!reduced && (
            <button className="cs-hex hive-replay" onClick={grow}>
              <RotateCcw size={15} aria-hidden="true" /> Replay
            </button>
          )}
        </div>
      </div>

      <div className="hive-picture" ref={box}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={`${num(total)} cells, one for each model, the oldest in the middle. The buttons after this picture read them one by one.`}
          style={{ height: picture?.height }}
          onPointerMove={(event) => {
            if (event.pointerType !== "mouse") return;
            choose(event);
            if (!reduced) hive.current?.light(point(event));
          }}
          onPointerLeave={() => hive.current?.light(null)}
          onClick={(event) => {
            if (choose(event)) hive.current?.ripple(...point(event));
          }}
        />
      </div>

      <div className="hive-reading">
        {reading ? (
          <>
            <div className="hive-card">
              <button
                className="cs-hex"
                aria-label="The one before"
                disabled={at <= 0}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <p aria-live="polite">
                <strong>{reading.name}</strong>
                <span>
                  {reading.maker}, {dateWords(reading)}
                </span>
                <span>
                  {num(at + 1)} of {num(total)}.{" "}
                  {reading.loose && "One source gives this date. "}
                  <a
                    href={reading.source || EPOCH}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {reading.source ? "Source" : "Epoch AI's list"}
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                </span>
              </p>
              <button
                className="cs-hex"
                aria-label="The one after"
                disabled={at >= total - 1}
                onClick={() => step(1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
            <h2>{year ? `Last of ${year}` : "The newest"}</h2>
            <ul>
              {newest.map((r) => (
                <li key={keyOf(r)}>
                  <button
                    aria-pressed={r === reading}
                    onClick={() => setChosen(keyOf(r))}
                  >
                    <span>{r.name}</span>
                    <span>
                      {r.maker}, {dateWords(r).replace(/ \d{4}$/, "")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="hive-none">
            No model from {picked.join(", ")} in {year}.
          </p>
        )}
      </div>

      <footer className="hive-foot">
        <HeldStrip />
        <details className="deck-held">
          <summary>
            <span>What counts as one</span>
          </summary>
          <p>
            Sizes of one model that came out together are one release. So are a
            preview and the finished model, on the preview&apos;s day. Dated
            snapshots, modes and other hosts&apos; copies do not count, and
            neither do models nobody outside can use.
          </p>
          <p>
            We read the pages of 15 makers up to{" "}
            {words(dayOf(surveyedThrough), {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            . Everything else comes from the models{" "}
            <a href={EPOCH} target="_blank" rel="noopener noreferrer">
              Epoch AI
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>{" "}
            tested, so small makers and the last weeks can be short. The live
            list fills them in
            {added > 0 ? `: ${num(added)} so far` : ""}.
          </p>
        </details>
      </footer>
    </div>
  );
}
