/*
 * Frontier Pulse: how AI got better, told by one scroll. The words are cards
 * that pass over one pinned picture (stage.ts), whose marks are always the
 * same ones: first every exam result, then the points of ten exams, then
 * models in charts. Everything the picture shows is said in the cards or in
 * the table at the end, so the page reads without it. The second half says
 * how we know, and each of its parts opens the chapter of Pulse studio it
 * comes from, over the film.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  Waves,
  X,
} from "lucide-react";
import { BrandMark } from "../components/BrandMark";
import { CompanyMark, markUrl } from "../components/CompanyMark";
import { SiteNav } from "../components/SiteNav";
import { PixelNumber } from "../cosmic/PixelNumber";
import { useLiveModels } from "../lib/liveModels";
import {
  prefersReducedMotion,
  setMotionSetting,
  useMotionSetting,
  useReducedMotion,
} from "../lib/motion";
import { pulseChapters } from "../lib/pulse";
import { withLive } from "../lib/sinceChatGPT";
import { HALF, beats, chapters } from "./beats";
import type { Beat } from "./beats";
import {
  CLOSED,
  COMPANIES,
  OPEN,
  best,
  dayWords,
  dayOf,
  exams,
  models,
  num,
  percent,
  readAt,
  results,
} from "./film";
import type { Choice, Room } from "./scenes";
import { createStage } from "./stage";
import type { Picked, Stage } from "./stage";
import "./film.css";
import "../cosmic/tag.css";
import "../cosmic/kit.css";

/** The letters of a chart are larger here; the same line as in film.css. */
const WIDE = "(min-width: 900px) and (min-height: 481px)";
const calm = () => (prefersReducedMotion() ? "auto" : "smooth");

/** Where a chart may stand, as the title, the key and the cards leave it. */
function roomOf(pin: HTMLElement): Room {
  const box = (name: string) =>
    pin.querySelector<HTMLElement>(name)!.getBoundingClientRect();
  const from = pin.getBoundingClientRect();
  const [title, key] = [box(".film-title"), box(".film-key")];
  const y = title.bottom - from.top + 6;
  return {
    ...{ w: pin.offsetWidth, h: pin.offsetHeight },
    wide: window.matchMedia(WIDE).matches,
    plot: {
      ...{ x: title.left - from.left, y },
      ...{ w: title.width, h: key.top - from.top - y - 14 },
    },
  };
}

interface Kind {
  name: string;
  ink: string;
  mark?: string;
}
const LEGEND: Record<Beat["key"], readonly Kind[]> = {
  companies: COMPANIES.map(({ name, ink }) => {
    const mark = markUrl(name);
    return { name: mark ? name : "Others", ink, mark };
  }),
  kinds: [
    { name: "Anyone can download it", ink: OPEN },
    { name: "Closed", ink: CLOSED },
  ],
  none: [],
};

function Door({
  href,
  title,
  children,
}: {
  href: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <a className="film-door" href={href}>
      <b>{title}</b>
      <span>{children}</span>
      <ArrowRight size={18} aria-hidden="true" />
    </a>
  );
}
const Away = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
    <ArrowUpRight size={14} aria-hidden="true" />
  </a>
);

/**
 * A chapter of Pulse studio over the film: the first telling, whole, with all
 * its controls. It is a page of its own (public/continuum) and is asked for
 * only here.
 */
function Chapter({
  act,
  say,
  onClose,
}: NonNullable<Beat["chapter"]> & { onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    box.current!.showModal();
    // The film does not scroll under it.
    const { style } = document.documentElement;
    style.overflow = "hidden";
    const hear = (event: MessageEvent) => {
      if (
        !page.current ||
        event.source !== page.current.contentWindow ||
        event.data?.type !== "unibench:pulse-ready"
      )
        return;
      const own = page.current.contentWindow as Window & {
        __CONTINUUM__?: {
          go(act: number, share: number, glide: boolean): void;
        };
      };
      // It remembers where it was left; here it is asked for one chapter.
      own.__CONTINUUM__?.go(
        pulseChapters.findIndex(({ id }) => id === act),
        0,
        false,
      );
      own.postMessage({ type: "unibench:intro-lift" }, window.location.origin);
      setReady(true);
    };
    window.addEventListener("message", hear);
    return () => {
      style.overflow = "";
      window.removeEventListener("message", hear);
    };
  }, [act]);
  return (
    <dialog ref={box} className="film-tool" aria-label={say} onClose={onClose}>
      <header>
        <p>{say}</p>
        <button
          className="front-button film-close"
          aria-label="Back to the film"
          onClick={() => box.current!.close()}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <iframe
        ref={page}
        title={say}
        data-ready={ready || undefined}
        src={`/continuum/pulse.html?mode=home#v=4&act=${act}`}
      />
    </dialog>
  );
}

export default function Film() {
  const pin = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const date = useRef<HTMLSpanElement>(null);
  const stage = useRef<Stage>(null);
  const menu = useRef<HTMLDialogElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const { feed } = useLiveModels();
  const reduced = useReducedMotion();
  const { reduced: less } = useMotionSetting();
  const [exam, setExam] = useState(0);
  const [refused, setRefused] = useState(true);
  const [at, setAt] = useState(0);
  const [away, setAway] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [tool, setTool] = useState<Beat["chapter"] | null>(null);
  const choice: Choice = useMemo(
    () => ({ exam, refused, releases: withLive(feed?.models) }),
    [exam, refused, feed],
  );
  /** Another exam: the marks move, so nothing stays held. */
  const choose = (next: number) => {
    stage.current?.drop();
    setPicked(null);
    setExam((next + exams.length) % exams.length);
  };
  const answer = (no: boolean) => {
    stage.current?.drop();
    setPicked(null);
    setRefused(no);
  };
  const beat = beats[at];
  // The plate stays inside the window; its line still ends at the cell.
  const mid = picked
    ? Math.min(Math.max(picked.x, 142), (pin.current?.offsetWidth ?? 390) - 142)
    : 0;
  const title =
    typeof beat.title === "string" ? beat.title : beat.title(choice);
  const here = chapters.filter((chapter) => chapter.at <= at).at(-1)!;

  useEffect(() => {
    document.title = "Frontier Pulse: watch AI get better — UniBench";
    document.documentElement.dataset.theme = "dark";
  }, []);

  useEffect(() => {
    const made = createStage(
      {
        pin: pin.current!,
        steps: [...scroll.current!.querySelectorAll<HTMLElement>(".film-step")],
      },
      {
        onBeat: setAt,
        onDate: (text) => {
          date.current!.textContent = text;
        },
        onWay: (share) =>
          line.current!.style.setProperty("--way", share.toFixed(4)),
      },
    );
    stage.current = made;
    let was = window.scrollY;
    const leave = (y: number) =>
      scroll.current!.style.setProperty(
        "--gone",
        Math.min(1, y / (0.34 * window.innerHeight)).toFixed(3),
      );
    leave(was);
    const follow = () => {
      const y = window.scrollY;
      leave(y);
      // The bar steps aside on the way down and comes back on the way up.
      if (Math.abs(y - was) > 6) {
        setAway(y > was && y > 120);
        was = y;
      }
      made.drop();
      setPicked(null);
      made.wake();
    };
    window.addEventListener("scroll", follow, { passive: true });
    document.addEventListener("visibilitychange", made.wake);
    return () => {
      window.removeEventListener("scroll", follow);
      document.removeEventListener("visibilitychange", made.wake);
      made.stop();
      stage.current = null;
    };
  }, []);

  useEffect(() => stage.current?.still(reduced), [reduced]);
  // The layout, read again when it changes, and once the letters are there.
  useEffect(() => {
    let gone = false;
    const read = () => {
      if (!gone) stage.current?.set(roomOf(pin.current!), choice);
    };
    read();
    void document.fonts?.ready.then(read);
    const watch = new ResizeObserver(read);
    watch.observe(pin.current!);
    watch.observe(scroll.current!);
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, [choice]);

  const go = useCallback((index: number) => {
    const step =
      scroll.current!.querySelectorAll<HTMLElement>(".film-step")[index];
    const card = step.querySelector<HTMLElement>(".film-card") ?? step;
    const top = card.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({
      top: index ? top - window.innerHeight * 0.45 : 0,
      behavior: calm(),
    });
  }, []);
  const tap = (event: MouseEvent) => {
    if (
      (event.target as Element).closest("a, button, select, .film-card, dialog")
    )
      return;
    const from = pin.current!.getBoundingClientRect();
    setPicked(
      stage.current?.pick(
        event.clientX - from.left,
        event.clientY - from.top,
      ) ?? null,
    );
  };

  return (
    <div
      className="film"
      data-wide-title={beat.id === "start" ? undefined : ""}
    >
      <a className="film-skip" href="#film-end">
        Skip to the end
      </a>
      <SiteNav drawer={drawer} />
      <header className="film-top" data-away={away || undefined}>
        <button
          className="front-button film-burger"
          aria-label="Toggle navigation"
          aria-haspopup="dialog"
          aria-controls="site-drawer"
          onClick={() => drawer.current!.showModal()}
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <a className="film-brand" href="/" aria-label="UniBench home">
          <BrandMark />
        </a>
        <p className="film-crumb">
          Learn <i aria-hidden="true">/</i> <b>Frontier Pulse</b>
        </p>
        <button
          className="front-button film-where"
          aria-haspopup="dialog"
          onClick={() => menu.current!.showModal()}
        >
          <span className="sr-only">Parts of the film, now </span>
          <span>{here.name}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        <button
          className="front-button film-motion"
          aria-label="Reduce motion"
          aria-pressed={less}
          onClick={() => setMotionSetting(less ? "system" : "reduced")}
        >
          <Waves size={18} aria-hidden="true" />
        </button>
      </header>
      <span className="film-line" ref={line} aria-hidden="true" />

      <dialog
        ref={menu}
        className="film-menu"
        aria-label="Parts of the film"
        onClick={(event) => {
          if (event.target === menu.current) menu.current.close();
        }}
      >
        <div className="film-halves">
          {["How AI got better", "How we know"].map((half, second) => (
            <section key={half} aria-label={half}>
              <h2>{half}</h2>
              <ol>
                {chapters
                  .filter((chapter) => chapter.at >= HALF === Boolean(second))
                  .map((chapter) => (
                    <li key={chapter.beat}>
                      <button
                        aria-current={chapter === here ? "step" : undefined}
                        onClick={() => {
                          menu.current!.close();
                          go(chapter.at);
                        }}
                      >
                        {chapter.name}
                      </button>
                    </li>
                  ))}
              </ol>
            </section>
          ))}
        </div>
        <button
          className="front-button film-close"
          aria-label="Close"
          onClick={() => menu.current!.close()}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </dialog>

      {tool && <Chapter {...tool} onClose={() => setTool(null)} />}

      <main onClick={tap}>
        <div className="film-reel" ref={scroll}>
          <div className="film-pin" ref={pin}>
            <div className="film-title" data-on={title ? "" : undefined}>
              <p>{title}</p>
              <span className="film-date" ref={date} />
              {beat.choose === "check" && (
                <div
                  className="film-check"
                  role="group"
                  aria-label="What the check says"
                >
                  {[true, false].map((no) => (
                    <button
                      key={String(no)}
                      className="front-button"
                      aria-pressed={refused === no}
                      onClick={() => answer(no)}
                    >
                      {no ? "No, do it again" : "Yes, send it"}
                    </button>
                  ))}
                </div>
              )}
              {beat.choose === "exam" && (
                <div className="film-exam" role="group" aria-label="Exam">
                  <button
                    className="front-button"
                    aria-label="The exam before"
                    onClick={() => choose(exam - 1)}
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <select
                    aria-label="Exam"
                    value={exam}
                    onChange={(event) => choose(Number(event.target.value))}
                  >
                    {exams.map(({ id, label }, i) => (
                      <option key={id} value={i}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    className="front-button"
                    aria-label="The exam after"
                    onClick={() => choose(exam + 1)}
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
            {picked && (
              <div
                className="lock-tag film-tag"
                data-side={picked.y < 190 ? "below" : "above"}
                style={
                  {
                    "--mid": `${mid}px`,
                    "--at": `calc(50% + ${picked.x - mid}px)`,
                    "--y": `${picked.y}px`,
                  } as CSSProperties
                }
                role="status"
              >
                {picked.maker && (
                  <CompanyMark provider={picked.maker} size={22} />
                )}
                <b>{picked.title}</b>
                {picked.lines.map((text) => (
                  <span key={text}>{text}</span>
                ))}
                {picked.url && (
                  <Away href={picked.url}>
                    {new URL(picked.url).hostname.replace(/^www\./, "")}
                  </Away>
                )}
              </div>
            )}
            <div className="film-key">
              <ul>
                {LEGEND[beat.key].map(({ name, ink, mark }) => (
                  <li key={name}>
                    <i
                      data-mark={mark && ""}
                      style={
                        {
                          "--ink": ink,
                          "--mark": mark && `url(${mark})`,
                        } as CSSProperties
                      }
                    />
                    {name}
                  </li>
                ))}
              </ul>
              {beat.cell && <p>{beat.cell}</p>}
            </div>
          </div>

          {beats.map((one, i) => (
            <section
              key={one.id}
              id={one.id}
              className={`film-step${i ? "" : " film-hero"}`}
              style={
                { "--long": one.long ?? (i ? 1.45 : 1.15) } as CSSProperties
              }
            >
              {i ? (
                <div className="film-card">
                  <h2>{one.head!(choice)}</h2>
                  <p>{one.body!(choice)}</p>
                  {one.note && <small>{one.note}</small>}
                  {one.chapter && (
                    <button
                      className="front-button film-more"
                      aria-haspopup="dialog"
                      onClick={() => setTool(one.chapter!)}
                    >
                      {one.chapter.say}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="film-open">
                  <h1>
                    Watch AI <br />
                    get better.
                  </h1>
                  <p>
                    <PixelNumber>{num(results.length)}</PixelNumber> exam
                    results from {num(models.length)} public models. Each column
                    is one result, as tall as its score.
                  </p>
                  <div className="film-ways">
                    <button
                      className="front-button film-start"
                      onClick={() => go(1)}
                    >
                      Start
                      <ChevronDown size={18} aria-hidden="true" />
                    </button>
                    <button className="front-button" onClick={() => go(HALF)}>
                      How we know
                    </button>
                  </div>
                </div>
              )}
            </section>
          ))}
        </div>

        <section className="film-end" id="film-end">
          <h2>Now look for yourself.</h2>
          <nav aria-label="Where to go next">
            <Door href="/dashboard" title="Who is best now">
              Every score, with the report it came from
            </Door>
            <Door href="/dashboard?view=since" title="Every release">
              {num(choice.releases.length)} models since ChatGPT, by company and
              year
            </Door>
            <Door href="/dashboard?view=space" title="Model space">
              Score, price and date in one room you can turn
            </Door>
            <Door href="/dashboard?view=continuum" title="Pulse studio">
              The eight chapters behind “How we know”, beside your work
            </Door>
          </nav>

          <details className="film-exams">
            <summary>The ten exams and their best scores</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Exam</th>
                  <th scope="col">Best</th>
                  <th scope="col">Model</th>
                </tr>
              </thead>
              <tbody>
                {exams.map(({ id, label, name, what, url }, i) => {
                  const { model, score } = best(i);
                  return (
                    <tr key={id}>
                      <th scope="row">
                        {label}
                        <small>
                          {what} <Away href={url}>{name}</Away>
                        </small>
                      </th>
                      <td>{percent(score)}</td>
                      <td>
                        {model.name}
                        <small>
                          {model.maker}, {dayWords(model.day)}
                        </small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
          <p className="film-from">
            Exam results from{" "}
            <Away href="https://epoch.ai/benchmarks">Epoch AI</Away> and job
            lengths from{" "}
            <Away href="https://metr.org/time-horizons/">METR</Away>, both under
            CC BY 4.0, read on {dayWords(dayOf(readAt))}. A result nobody
            published stays out.
          </p>
        </section>
      </main>
    </div>
  );
}
