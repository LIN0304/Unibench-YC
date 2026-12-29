/*
 * How fast AI moves: the days from one model to the next, as a number, as a
 * skyline of months (skyline.ts) and company by company. It follows the
 * page's own companies and year. Months are pressed; nothing is dragged.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties } from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { CompanyMark } from "../components/CompanyMark";
import { PixelNumber } from "../cosmic/PixelNumber";
import type { Rgb } from "../lib/crystal";
import type { Release } from "../lib/sinceChatGPT";
import { createSkyline } from "./skyline";
import type { Skyline, StandId } from "./skyline";
import { daysWord, monthsOf, pacesOf, yearsOf } from "./speed";
import type { Month } from "./speed";

const RISE_MS = 4200;
/** A month at a year's own pace has this many days. */
const MONTH = 30;
const ROWS = 8;
const VIEWS: [StandId, string][] = [
  ["corner", "3D"],
  ["above", "From above"],
];
const LONG =
  "January February March April May June July August September October November December".split(
    " ",
  );
const nameOf = ({ month, year }: Month) => `${LONG[month]} ${year}`;
const daysOf = (every: number) => {
  const word = daysWord(every);
  return `${word} ${word === "1" ? "day" : "days"}`;
};

/** Pictures rest when nobody has touched the page for this long. */
const AWAKE_MS = 30_000;
/** True while it is on the screen, the page in front and the reader there. */
export function useSeen(on: (seen: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const tell = useRef(on);
  tell.current = on;
  useEffect(() => {
    let [inside, here, rest] = [false, true, 0];
    const say = () => tell.current(inside && here && !document.hidden);
    const stir = () => {
      clearTimeout(rest);
      rest = window.setTimeout(() => {
        here = false;
        say();
      }, AWAKE_MS);
      if (here) return;
      here = true;
      say();
    };
    const signs = ["scroll", "pointermove", "pointerdown", "keydown"] as const;
    for (const sign of signs) addEventListener(sign, stir, { passive: true });
    stir();
    const eye = new IntersectionObserver(([part]) => {
      inside = part.isIntersecting;
      say();
    });
    eye.observe(ref.current!);
    document.addEventListener("visibilitychange", say);
    return () => {
      eye.disconnect();
      clearTimeout(rest);
      for (const sign of signs) removeEventListener(sign, stir);
      document.removeEventListener("visibilitychange", say);
    };
  }, []);
  return ref;
}

export function Speed({
  list,
  all,
  who,
  year,
  now,
  reduced,
  toneOf,
  picked,
  beadOf,
  onYear,
  onMaker,
}: {
  /** The chosen companies' releases, and everybody's. */
  list: readonly Release[];
  all: readonly Release[];
  /** The one company chosen, or none. */
  who: string;
  year: string;
  now: number;
  reduced: boolean;
  toneOf: (release: Release) => Rgb;
  picked: readonly string[];
  /** Each chosen company's own colour, where a colour is a company. */
  beadOf: ((maker: string) => string) | null;
  onYear: (year: string) => void;
  onMaker: (maker: string) => void;
}) {
  const months = useMemo(() => monthsOf(list, now), [list, now]);
  const years = useMemo(() => yearsOf(list, now), [list, now]);
  const paces = useMemo(() => pacesOf(all, now), [all, now]);
  const shown = paces.filter(
    ({ maker }, i) => i < ROWS || picked.includes(maker),
  );
  const last = years.at(-1)!;
  const first = years.find(({ count }) => count > 0) ?? last;
  const told = years.find((y) => String(y.year) === year) ?? last;

  const [view, setView] = useState<StandId>("corner");
  const full = months.filter(({ models }) => models.length > 0);
  const [chosen, setChosen] = useState<string | null>(null);
  const best = useMemo(
    () =>
      full
        .filter((m) => !year || String(m.year) === year)
        .reduce<
          Month | undefined
        >((a, b) => (a && a.models.length > b.models.length ? a : b), undefined),
    [full, year],
  );
  const reading = full.find(({ id }) => id === chosen) ?? best;
  const at = reading ? full.indexOf(reading) : -1;
  useEffect(() => setChosen(null), [year, list]);

  /* ---- The skyline ------------------------------------------------------- */
  const canvas = useRef<HTMLCanvasElement>(null);
  const sky = useRef<Skyline>(null);
  const when = useRef<HTMLParagraphElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const risen = useRef(false);
  const rise = useCallback(() => {
    risen.current = true;
    sky.current?.rise(RISE_MS, (share) => {
      const month = months[Math.floor(share * (months.length - 1) + 0.001)];
      if (when.current)
        when.current.textContent = share < 1 ? nameOf(month) : "";
    });
  }, [months]);
  const box = useSeen((seen) => {
    sky.current?.awake(seen && !reduced);
    if (seen && !risen.current && !reduced) rise();
  });
  useLayoutEffect(() => {
    const frame = box.current!;
    const measure = () => {
      const w = frame.clientWidth;
      setRoom({ w, h: Math.round(Math.min(560, Math.max(330, w * 0.92))) });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(frame);
    return () => watch.disconnect();
  }, [box]);
  useEffect(() => {
    const drawn = createSkyline(canvas.current!);
    sky.current = drawn;
    return () => drawn.destroy();
  }, []);
  const city = useMemo(() => {
    const from = months[0].year;
    const span = Math.max(1, months.length);
    return {
      told: Boolean(beadOf),
      years: Array.from({ length: last.year - from + 1 }, (_, i) =>
        String(from + i),
      ),
      most: Math.max(6, ...months.map(({ models }) => models.length)),
      towers: months.map((month, i) => ({
        id: month.id,
        col: month.month,
        row: month.year - from,
        dim: Boolean(year) && String(month.year) !== year,
        blocks: month.models.map((model, n) => ({
          tone: toneOf(model),
          at: (i + (n + 1) / (month.models.length + 1)) / span,
        })),
      })),
    };
  }, [months, last.year, year, toneOf, beadOf]);
  useEffect(() => {
    if (room.w)
      sky.current?.set({ ...city, width: room.w, height: room.h }, reduced);
  }, [city, room, reduced]);
  const readingId = reading?.id ?? null;
  useEffect(() => sky.current?.choose(readingId), [readingId]);

  const makers = useMemo(() => {
    const by = new Map<string, string[]>();
    for (const { maker, name } of reading?.models ?? [])
      by.set(maker, [...(by.get(maker) ?? []), name]);
    return [...by].sort((a, b) => b[1].length - a[1].length);
  }, [reading]);

  return (
    <section className="speed" aria-labelledby="speed-title">
      <header>
        <h2 id="speed-title">
          {told.count > 1 ? (
            <>
              {who ? `${who}: a` : "A"} new model every{" "}
              <span className="speed-number">
                <PixelNumber>{daysWord(told.every)}</PixelNumber>
              </span>{" "}
              {daysWord(told.every) === "1" ? "day" : "days"}
            </>
          ) : (
            `${who || "These companies"}: ${told.count || "no"} new model${told.count === 1 ? "" : "s"} in ${told.year}`
          )}
        </h2>
        <p>
          That is {told.year}
          {told !== first && first.count > 1
            ? `. In ${first.year} it took ${daysOf(first.every)}.`
            : "."}{" "}
          A block is a model, a tower is a month.
        </p>
      </header>

      <div className="speed-picture" ref={box}>
        <p className="speed-when" ref={when} aria-hidden="true" />
        <canvas
          ref={canvas}
          role="img"
          aria-label={`A tower for each month since ChatGPT, a block for each model. ${years.map(({ year: y, count }) => `${y}: ${count}`).join(", ")}. The buttons after this picture read the months.`}
          style={{ height: room.h || undefined }}
          onClick={(event) => {
            const edge = canvas.current!.getBoundingClientRect();
            const id = sky.current?.hit(
              event.clientX - edge.left,
              event.clientY - edge.top,
            );
            if (id && full.some((m) => m.id === id)) setChosen(id);
          }}
        />
        {beadOf && (
          <ul className="speed-key">
            {picked.map((maker) => (
              <li key={maker}>
                <i style={{ "--bead": beadOf(maker) } as CSSProperties} />
                <CompanyMark provider={maker} size={18} />
                {maker}
              </li>
            ))}
          </ul>
        )}
        <div className="hive-group" role="group" aria-label="Seen from">
          {VIEWS.map(([id, label]) => (
            <button
              key={id}
              className="cs-hex"
              aria-pressed={view === id}
              onClick={() => {
                setView(id);
                sky.current?.stand(id);
              }}
            >
              {label}
            </button>
          ))}
          {!reduced && (
            <button className="cs-hex hive-replay" onClick={rise}>
              <RotateCcw size={15} aria-hidden="true" /> Replay
            </button>
          )}
        </div>
      </div>

      <div className="speed-side">
        {reading && (
          <div className="speed-month">
            <div className="month-card">
              <button
                className="cs-hex"
                aria-label="The month before"
                disabled={at <= 0}
                onClick={() => setChosen(full[at - 1].id)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <p aria-live="polite">
                <strong>{nameOf(reading)}</strong>
                <span>
                  {reading.models.length} new{" "}
                  {reading.models.length === 1 ? "model" : "models"}
                </span>
              </p>
              <button
                className="cs-hex"
                aria-label="The month after"
                disabled={at >= full.length - 1}
                onClick={() => setChosen(full[at + 1].id)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
            <ul className="speed-makers">
              {makers.map(([maker, names]) => (
                <li key={maker}>
                  <CompanyMark provider={maker} size={22} />
                  <p>
                    <b>{maker}</b> {names.join(", ")}
                  </p>
                  <span>{names.length}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <h3>One month, year by year</h3>
        <ul className="speed-years">
          {years.map(({ year: y, count, every }) => (
            <li key={y}>
              <button
                aria-pressed={year === String(y)}
                onClick={() => onYear(year === String(y) ? "" : String(y))}
              >
                <b>{y}</b>
                <span className="speed-days" aria-hidden="true">
                  {Array.from({ length: MONTH }, (_, d) => (
                    // A day is lit when the next model has come by its end.
                    <i
                      key={d}
                      data-on={
                        Math.floor((d + 1) / every) > Math.floor(d / every) ||
                        undefined
                      }
                    />
                  ))}
                </span>
                <span>{count ? `every ${daysOf(every)}` : "none"}</span>
              </button>
            </li>
          ))}
        </ul>

        <h3>Who ships most often</h3>
        <p className="speed-note">
          Each hexagon is a release, from a year ago to today.
        </p>
        <ul className="speed-paces">
          {shown.map(({ maker, every, count, at: days }) => (
            <li key={maker}>
              <button
                aria-pressed={picked.includes(maker)}
                onClick={() => onMaker(maker)}
              >
                <CompanyMark provider={maker} size={24} />
                <b>{maker}</b>
                <span>
                  {count > 1 ? `every ${daysOf(every)}` : "once in a year"}
                </span>
                <span className="speed-line" aria-hidden="true">
                  {days.map((x, i) => (
                    <i key={i} style={{ "--at": x } as CSSProperties} />
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
