/*
 * The front door: what UniBench does, readable before anything moves, and
 * then a flight through the results that the scroll steers. Every number is
 * a published one (data.json, written by source.ts); the picture behind it
 * is field.ts. Without WebGL or with motion reduced the same words, scores
 * and links stand still.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Play,
  Waves,
  X,
} from "lucide-react";
import { BrandMark } from "../components/BrandMark";
import { CompanyMark } from "../components/CompanyMark";
import {
  prefersReducedMotion,
  setMotionSetting,
  useMotionSetting,
} from "../lib/motion";
import data from "./data.json";
import { fly, seats, WARP_MS } from "./field";
import type { Plan, Spot } from "./field";
import type { Board, FrontData } from "./types";
import "./front.css";

const { boards, field, inks, missing, numeric, reports, through } =
  data as FrontData;
const cells = numeric + missing;
const num = (n: number) => n.toLocaleString("en-US");
const day = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const inFull = (board: Board, modelId: string) =>
  `/dashboard?${new URLSearchParams({
    view: "models",
    scoreSource: board.reportId,
    scoreMetric: board.testId,
    model: modelId,
  })}`;

/** An element's box inside its scene, wherever the scene is scrolled to. */
function boxIn(scene: HTMLElement, el: HTMLElement | null) {
  let [left, top] = [0, 0];
  let step = el;
  while (step && step !== scene) {
    left += step.offsetLeft;
    top += step.offsetTop;
    step = step.offsetParent as HTMLElement | null;
  }
  const [width, height] = [el?.offsetWidth ?? 0, el?.offsetHeight ?? 0];
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

function measure(root: HTMLElement): Plan {
  const frames = [...root.querySelectorAll<HTMLElement>(".scene-frame")];
  const [W, H] = [frames[0].offsetWidth, frames[0].offsetHeight];
  const find = (scene: number, name: string) =>
    boxIn(frames[scene], frames[scene].querySelector<HTMLElement>(name));
  const phone = W < 860;
  const board = find(0, ".front-board");
  const go = find(0, ".front-go");
  const words = frames.map((_, i) => find(i, ".scene-words"));
  // On a phone the disc lies between the board and the buttons; on a wide
  // screen it floats under the board.
  const floor = phone ? go.top + go.height * 0.35 : H * 0.8;
  const reach = phone
    ? Math.min(W * 0.47, 330)
    : Math.min(W * 0.27, H * 0.56, 460);
  const heads = [
    ...frames[0].querySelectorAll<HTMLElement>(".front-bar"),
  ].flatMap((bar): Spot[] => {
    if (!bar.offsetWidth) return [];
    const box = boxIn(frames[0], bar);
    const share = Number(bar.style.getPropertyValue("--share"));
    return [
      {
        x: box.left + box.width * share,
        y: box.top + box.height / 2,
        side: box.height + 4,
      },
    ];
  });
  const tile = find(1, ".trace-tile");
  const top = words[2].bottom + (phone ? 22 : 36);
  const side = phone ? 20 : Math.max(48, W * 0.08);
  const sign = find(3, ".door-sign");
  return {
    disc: {
      x: phone ? W / 2 : (board.left + board.right) / 2,
      y: phone ? Math.max(board.bottom + 34, floor) : floor,
      reach,
      flat: phone ? 0.3 : 0.32,
    },
    board,
    heads,
    tile: {
      x: tile.left + tile.width / 2,
      y: tile.top + tile.height / 2,
      side: tile.width,
    },
    wall: {
      left: side,
      top,
      width: W - side * 2,
      height: Math.max(80, H - top - (phone ? 26 : 44)),
    },
    mark: {
      x: sign.left + sign.width / 2,
      y: sign.top + sign.height / 2,
      tile: Math.min(sign.width, sign.height) / 3,
    },
    calm: words.map((box, i) => {
      if (i === 0 && phone)
        return { left: 0, top: 0, right: W, bottom: board.bottom };
      const trail = i === 1 ? find(1, ".trace-facts") : box;
      return {
        left: Math.min(box.left, trail.left) - 14,
        top: box.top - 10,
        right: Math.max(box.right, trail.right) + 14,
        bottom: Math.max(box.bottom, trail.bottom) + 10,
      };
    }),
  };
}

/** Where the page rests on each scene, in px from the top. */
const rests = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(".scene")].map((scene, i) => {
    const frame = scene.firstElementChild as HTMLElement;
    const hold = prefersReducedMotion() ? 0 : frame.offsetHeight / 2;
    return i ? scene.offsetTop + hold : 0;
  });

/** The third scene without the flight: the same wall, drawn once. */
function Wall() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const paper = ref.current!;
    const draw = () => {
      const wide = paper.clientWidth;
      const columns = Math.floor(wide / (wide < 600 ? 7 : 14));
      const step = wide / columns;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      paper.width = wide * ratio;
      paper.height = Math.ceil(cells / columns) * step * ratio;
      const pen = paper.getContext("2d")!;
      pen.scale(ratio, ratio);
      const side = step * 0.66;
      [...field.join("")].forEach((letter, i) => {
        const gap = letter < "a";
        const ink = inks[letter.toLowerCase().charCodeAt(0) - 97];
        pen.fillStyle = pen.strokeStyle = ink;
        pen.globalAlpha = gap ? 1 : 0.32;
        const [x, y] = [(i % columns) * step, Math.floor(i / columns) * step];
        if (gap) pen.strokeRect(x + 0.5, y + 0.5, side - 1, side - 1);
        else pen.fillRect(x, y, side, side);
      });
    };
    const watch = new ResizeObserver(draw);
    watch.observe(paper.parentElement!);
    return () => watch.disconnect();
  }, []);
  return <canvas className="front-wall" ref={ref} aria-hidden="true" />;
}

/** A heading that a line of light writes, as far as its scene has come. */
function Laser({ lines: [first, second] }: { lines: [string, string] }) {
  return (
    <h2 className="laser">
      <span>{first} </span>
      <span>{second}</span>
    </h2>
  );
}

function Go({
  href,
  className = "",
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const away = href.startsWith("https:");
  return (
    <a
      className={`front-button ${className}`}
      href={href}
      {...(away
        ? { target: "_blank", rel: "noopener noreferrer" }
        : { "data-warp": "" })}
    >
      <span>{children}</span>
      {away ? (
        <ArrowUpRight size={18} aria-hidden="true" />
      ) : (
        <ArrowRight size={18} aria-hidden="true" />
      )}
    </a>
  );
}

/** The intro film, tall or wide as the screen is; nothing loads before a tap. */
function Film({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [shape] = useState(() =>
    window.matchMedia("(orientation: portrait)").matches ? "tall" : "wide",
  );
  useEffect(() => box.current!.showModal(), []);
  return (
    <dialog
      ref={box}
      className={`front-video ${shape}`}
      aria-label="UniBench in 36 seconds"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === box.current) box.current.close();
      }}
    >
      <video
        src={`/intro/unibench-intro-${shape}.mp4`}
        poster={`/intro/unibench-intro-${shape}.jpg`}
        controls
        autoPlay
        playsInline
      >
        <track
          kind="captions"
          src="/intro/unibench-intro.vtt"
          srcLang="en"
          label="English"
        />
      </video>
      <button aria-label="Close the intro" onClick={() => box.current!.close()}>
        <X size={22} aria-hidden="true" />
      </button>
    </dialog>
  );
}

export default function Front() {
  const root = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLCanvasElement>(null);
  const flight = useRef<ReturnType<typeof fly>>(null);
  const plan = useRef<Plan>(null);
  const [chosen, setChosen] = useState(0);
  const [newest, setNewest] = useState("");
  const [picture, setPicture] = useState(true);
  const [film, setFilm] = useState(false);
  const motion = useMotionSetting();
  const board = boards[chosen];
  const [first] = board.rows;

  useEffect(() => {
    document.title = "UniBench: AI model scores you can check";
    document.documentElement.dataset.theme = "dark";
  }, []);

  /** Shows the words of the scene the flight is at, and hides the others. */
  const show = useMemo(
    () => (at: number) => {
      const el = root.current;
      if (!el) return;
      const still = prefersReducedMotion();
      el.style.setProperty("--at", at.toFixed(3));
      el.querySelectorAll<HTMLElement>(".scene").forEach((scene, i) => {
        const off = Math.abs(at - i);
        const seen = still
          ? 1
          : 1 - Math.min(1, Math.max(0, (off - 0.18) / 0.2));
        scene.style.setProperty("--seen", seen.toFixed(3));
        scene.toggleAttribute("data-on", seen > 0.5);
        scene.toggleAttribute("data-past", at > i);
      });
    },
    [],
  );

  // The page's own places, read again whenever its layout changes.
  useLayoutEffect(() => {
    const el = root.current!;
    const read = () => {
      plan.current = measure(el);
      flight.current?.wake();
    };
    read();
    const watch = new ResizeObserver(read);
    for (const part of el.querySelectorAll(
      ".scene-frame, .front-board, .scene-words",
    ))
      watch.observe(part);
    return () => watch.disconnect();
  }, [chosen, motion.reduced]);

  useEffect(() => {
    const el = root.current!;
    let stops: number[] = [];
    let high = -1;
    const at = () => {
      // Without motion there is no flight: the disc stays with the board.
      if (prefersReducedMotion()) return 0;
      if (high !== el.offsetHeight) {
        high = el.offsetHeight;
        stops = rests(el);
      }
      const y = window.scrollY;
      const next = stops.findIndex((stop) => stop > y);
      if (next < 0) return stops.length - 1;
      const [from, to] = [stops[next - 1] ?? 0, stops[next]];
      return next - 1 + (y - from) / (to - from);
    };
    const bars = () => el.querySelectorAll<HTMLElement>(".front-bar");
    const started = fly(paper.current!, seats(field, inks), {
      at,
      plan: () => plan.current!,
      onMove: show,
      onLand: (row, landed) => {
        bars()[row]?.toggleAttribute("data-landed", landed);
      },
    });
    flight.current = started;
    setPicture(Boolean(started));
    show(at());
    if (started) return () => started.stop();
    const follow = () => show(at());
    window.addEventListener("scroll", follow, { passive: true });
    return () => window.removeEventListener("scroll", follow);
  }, [show, motion.reduced]);

  useEffect(() => {
    flight.current?.show(
      board.rows.map((row) => row.square),
      board.ring,
    );
  }, [board, motion.reduced]);

  // The one live line: the newest language model on a public API.
  useEffect(() => {
    const ask = async () => {
      try {
        const answer = await fetch("/api/new-models?newest");
        const model = answer.ok ? await answer.json() : null;
        if (typeof model?.name === "string")
          setNewest(`${model.name} by ${model.company}, ${model.since}`);
      } catch {
        /* Offline: the door keeps its own words. */
      }
    };
    const timer = window.setTimeout(ask, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  // A link inside the site is a dive through the picture; the next page
  // opens at its far end. Coming back finds everything in its place.
  useEffect(() => {
    const back = () => flight.current?.warp(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  const dive = (event: MouseEvent) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>(
      "a[data-warp]",
    );
    if (
      !link ||
      !flight.current ||
      prefersReducedMotion() ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    flight.current.warp(true);
    root.current!.dataset.leaving = "";
    window.setTimeout(() => {
      window.location.assign(link.href);
      delete root.current?.dataset.leaving;
    }, WARP_MS - 40);
  };

  const still = motion.reduced || !picture;
  const toScene = (index: number) =>
    window.scrollTo({
      top: rests(root.current!)[index],
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  const scene = (index: number, name: string) => ({
    className: `scene scene-${name}`,
    // Tabbing on brings the scene of the focused link into place.
    onFocus: (event: { target: Element; currentTarget: Element }) => {
      if (
        event.target.matches(":focus-visible") &&
        !event.currentTarget.hasAttribute("data-on")
      )
        toScene(index);
    },
  });

  return (
    <div
      className="front"
      data-picture={picture ? "on" : "off"}
      data-still={motion.reduced ? "" : undefined}
      ref={root}
      onClick={dive}
    >
      <a className="front-skip" href="/dashboard">
        Skip to the dashboard
      </a>
      <header className="front-bar-top">
        <a className="front-brand" href="/" aria-label="UniBench home">
          <BrandMark />
          <span>UniBench</span>
        </a>
        <nav aria-label="Site">
          <a href="/dashboard?view=journal" data-warp="">
            Journal
          </a>
          <a href="/pulse" data-warp="">
            Story
          </a>
          <a href="/dashboard" data-warp="">
            Dashboard <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </nav>
        <button
          className="front-motion"
          aria-label="Reduce motion"
          aria-pressed={motion.reduced}
          disabled={motion.system}
          title={
            motion.system
              ? "Motion is reduced by your system setting"
              : "Reduce motion"
          }
          onClick={() =>
            setMotionSetting(
              motion.setting === "reduced" ? "system" : "reduced",
            )
          }
        >
          <Waves size={18} aria-hidden="true" />
        </button>
        <i className="front-fuse" aria-hidden="true" />
      </header>

      <main className="front-film">
        <div className="front-pin" aria-hidden="true">
          <canvas ref={paper} />
        </div>

        <section {...scene(0, "scores")} aria-labelledby="front-title">
          <div className="scene-frame">
            <div className="scene-words">
              <h1 id="front-title">
                <span>AI model scores </span>
                <span>you can check.</span>
              </h1>
              <p>
                {num(numeric)} published test results, each linked to the report
                it came from.
              </p>
            </div>
            <div className="front-board">
              <div className="front-skills" role="group" aria-label="Skill">
                {boards.map((b, i) => (
                  <button
                    key={b.testId}
                    aria-pressed={i === chosen}
                    onClick={() => setChosen(i)}
                  >
                    {b.skill}
                  </button>
                ))}
              </div>
              <div className="front-test" aria-live="polite">
                <strong>{board.test}</strong>
                <span>Higher is better</span>
              </div>
              <ol>
                {board.rows.map((row, i) => (
                  <li key={i}>
                    <a href={inFull(board, row.modelId)} data-warp="">
                      <CompanyMark provider={row.maker} size={16} />
                      <span className="front-model">{row.model}</span>
                      <strong>{row.value}</strong>
                      <span
                        className="front-bar"
                        aria-hidden="true"
                        style={
                          {
                            "--share": row.share,
                            "--row": i,
                          } as CSSProperties
                        }
                      >
                        <i />
                        <b />
                      </span>
                    </a>
                  </li>
                ))}
              </ol>
              <a
                className="front-source"
                href={board.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>
                  Source: {board.report}, {day(board.date)}
                </span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            </div>
            <div className="front-go">
              <Go href="/dashboard" className="primary">
                See the scores
              </Go>
              <button className="front-button" onClick={() => setFilm(true)}>
                <Play size={16} fill="currentColor" aria-hidden="true" />
                <span>Watch intro</span>
              </button>
              <button className="front-cue" onClick={() => toScene(1)}>
                <span>How it works</span>
                <ArrowDown size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        <section {...scene(1, "trace")}>
          <div className="scene-frame">
            <div className="scene-words">
              <Laser lines={["Every number", "has a source."]} />
              <p>Take the top one. This is where it comes from.</p>
            </div>
            <div className="trace">
              <div className="trace-tile">
                <strong>{first.value}</strong>
              </div>
              <dl className="trace-facts">
                {[
                  ["Model", first.model],
                  ["Test", board.test],
                  ["Report", board.report],
                  ["Published", day(board.date)],
                ].map(([name, value], i) => (
                  <div key={name} style={{ "--i": i } as CSSProperties}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="trace-go">
                <Go href={board.url}>Open the report</Go>
              </div>
            </div>
          </div>
        </section>

        <section {...scene(2, "gaps")}>
          <div className="scene-frame">
            <div className="scene-words">
              <Laser lines={["A gap stays", "a gap."]} />
              <p>
                The {num(missing)} outlined cells below have no published
                number. We leave them empty and never guess.
              </p>
            </div>
            {still ? <Wall /> : null}
          </div>
        </section>

        <section {...scene(3, "doors")}>
          <div className="scene-frame">
            <div className="door-sign" aria-hidden="true">
              {still ? <BrandMark /> : null}
            </div>
            <div className="scene-words">
              <Laser lines={["Where to", "next?"]} />
              <ul className="doors">
                {[
                  {
                    href: "/dashboard?view=space",
                    name: "Compare models in 3D",
                    line: "Score, price and date at once, as you scroll.",
                  },
                  {
                    href: "/dashboard?view=launches",
                    name: "See the newest models",
                    line: newest || "Every model on a public API.",
                  },
                  {
                    href: "/dashboard?view=reviews",
                    name: "Check a test first",
                    line: "What independent reviewers found.",
                  },
                  {
                    href: "/pulse",
                    name: "Play the full story",
                    line: "Eight chapters through the same results.",
                  },
                ].map((door, i) => (
                  <li key={door.href} style={{ "--i": i } as CSSProperties}>
                    <a href={door.href} data-warp="">
                      <strong>{door.name}</strong>
                      <span>{door.line}</span>
                      <ArrowRight size={20} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>
      <footer className="front-foot">
        Copied from {reports} public reports through {day(through)}. We link to
        the results; we do not run the tests ourselves.
      </footer>
      {film ? <Film onClose={() => setFilm(false)} /> : null}
    </div>
  );
}
