/*
 * The front door: what UniBench does, readable before anything moves, and
 * then one room that the scroll walks through. A column of glass stands for
 * every model all the way down: its score, its price, where the number comes
 * from, what is left empty, and the company mark. The numbers are the
 * published ones (data.json, written by source.ts); the picture is blocks.ts
 * and stage.ts. Without WebGL the same words, scores and links stand still.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, PointerEvent, ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Play,
  Waves,
  X,
} from "lucide-react";
import { PixelNumber } from "../cosmic/PixelNumber";
import { BrandMark } from "../components/BrandMark";
import {
  prefersReducedMotion,
  setMotionSetting,
  useMotionSetting,
} from "../lib/motion";
import { ELSE, HOMES } from "../lib/makers";
import { dollars, leaders, models, percent } from "./blocks";
import type { Box, Plan } from "./blocks";
import { numeric, pair, reports, tests, through } from "./data.json";
import { WARP_MS, createStage, seenAt } from "./stage";
import type { Stage } from "./stage";
import "./front.css";
import "../cosmic/kit.css";

const num = (n: number) => n.toLocaleString("en-US");
const day = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const [story] = tests;
const [older, newer] = [models[pair.old], models[pair.now]];
const times = Math.round(older.price! / newer.price!);
const empty = models.filter((model) => model.scores[0] === null).length;

/** An element's box inside its scene, wherever the scene is scrolled to. */
function boxIn(frame: HTMLElement, el: HTMLElement): Box {
  let [x, y] = [0, 0];
  let step: HTMLElement | null = el;
  while (step && step !== frame) {
    x += step.offsetLeft;
    y += step.offsetTop;
    step = step.offsetParent as HTMLElement | null;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
/** The same line as in front.css: from here on the words stand to a side. */
const WIDE = "(min-width: 860px), (min-width: 560px) and (max-height: 480px)";
function measure(root: HTMLElement): Plan {
  const pin = root.querySelector<HTMLElement>(".front-pin")!;
  const placesOf = (what: string) =>
    [...root.querySelectorAll<HTMLElement>(what)].map((el) =>
      boxIn(el.closest<HTMLElement>(".scene-frame")!, el),
    );
  return {
    size: { w: pin.offsetWidth, h: pin.offsetHeight },
    phone: !window.matchMedia(WIDE).matches,
    views: placesOf(".scene-view"),
    words: placesOf(".scene-scores .scene-words > *"),
  };
}

/** What each scene is about, in the row of steps under them. */
const SCENES = ["Scores", "Price", "Source", "Gaps", "Next"];
/** A scene has stood still for this much of the screen when it is read. */
const REST = 0.9;
/** Where the page rests on each scene, in px from the top. */
const rests = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(".scene")].map((scene, i) => {
    const frame = scene.firstElementChild as HTMLElement;
    return i ? scene.offsetTop + frame.offsetHeight * REST : 0;
  });
/** What the colours of the columns say. */
const KEYS = [...Object.entries(HOMES), ["Others", ELSE]];
const Keys = () => (
  <span className="front-keys">
    {KEYS.map(([name, ink]) => (
      <span key={name} style={{ "--ink": ink } as CSSProperties}>
        {name}
      </span>
    ))}
  </span>
);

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
      aria-label="UniBench in 34 seconds"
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

/** The words of a scene, the picture's place beside them, and the rest. */
function Words({ lines, children }: { lines: string[]; children?: ReactNode }) {
  return (
    <div className="scene-words">
      <h2>
        {lines.map((line) => (
          <span key={line}>{line} </span>
        ))}
      </h2>
      {children}
    </div>
  );
}
const Away = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
    <ArrowUpRight size={14} aria-hidden="true" />
  </a>
);

export default function Front() {
  const root = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage>(null);
  const touched = useRef(false);
  const [test, setTest] = useState(0);
  const [newest, setNewest] = useState("");
  const [picture, setPicture] = useState(true);
  const [film, setFilm] = useState(false);
  const motion = useMotionSetting();
  const best = useMemo(() => leaders(test, 6), [test]);

  useEffect(() => {
    document.title = "UniBench: AI model scores you can check";
    document.documentElement.dataset.theme = "dark";
  }, []);

  /**
   * Shows the words of the scene that both the picture and the page are at.
   * The picture follows the page a moment later, so on a quick scroll either
   * one alone would leave words lying over the picture.
   */
  const show = useCallback((at: number, page: number) => {
    const el = root.current;
    if (!el) return;
    el.style.setProperty("--at", at.toFixed(3));
    el.querySelectorAll<HTMLElement>(".scene").forEach((scene, i) => {
      const seen = Math.min(seenAt(at - i), seenAt(page - i));
      scene.style.setProperty("--seen", seen.toFixed(3));
      // They rise into place, and leave upward, away from the picture.
      scene.style.setProperty("--way", page > i ? "-1" : "1");
      scene.toggleAttribute("data-on", seen > 0.5);
    });
    const here = Math.round(page);
    el.querySelectorAll(".front-rail button").forEach((step, i) => {
      if (i === here) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
    });
  }, []);

  useEffect(() => {
    const el = root.current!;
    let stops: number[] = [];
    let high = -1;
    const at = () => {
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
    const made = createStage(
      pin.current!,
      names.current!,
      [pair.old, pair.now],
      {
        at,
        onMove: show,
      },
    );
    stage.current = made;
    setPicture(Boolean(made));
    if (!made) return;
    const follow = () => {
      // A tapped dot lets go when the page moves on.
      if (touched.current) made.aim(null);
      touched.current = false;
      made.wake();
    };
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("unibench:motion", follow);
    return () => {
      window.removeEventListener("scroll", follow);
      window.removeEventListener("unibench:motion", follow);
      made.stop();
      stage.current = null;
    };
  }, [show]);

  // The page's own places, read again whenever its layout changes. It has to
  // follow the effect above: before that there is no stage to tell.
  useEffect(() => {
    const el = root.current!;
    const read = () => stage.current?.set(measure(el), test);
    read();
    const watch = new ResizeObserver(read);
    for (const part of el.querySelectorAll(".scene-frame, .scene-view"))
      watch.observe(part);
    return () => watch.disconnect();
  }, [test, picture]);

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

  // A link inside the site is a dive into the picture; the next page opens
  // at its far end. Coming back finds everything in its place.
  useEffect(() => {
    const back = () => stage.current?.warp(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  const dive = (event: MouseEvent) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>(
      "a[data-warp]",
    );
    if (
      !link ||
      !stage.current ||
      prefersReducedMotion() ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    stage.current.warp(true);
    root.current!.dataset.leaving = "";
    window.setTimeout(() => {
      window.location.assign(link.href);
      delete root.current?.dataset.leaving;
    }, WARP_MS - 40);
  };
  const point = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const over = !(event.target as Element).closest("a, button, header");
    stage.current?.aim(over ? { x: event.clientX, y: event.clientY } : null);
  };
  const tap = (event: MouseEvent) => {
    touched.current = true;
    stage.current?.aim({ x: event.clientX, y: event.clientY });
  };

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
      onPointerMove={point}
      onPointerLeave={() => stage.current?.aim(null)}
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
          <a href="/dashboard?view=space" data-warp="">
            Model space
          </a>
          <a href="/dashboard?view=journal" data-warp="">
            Journal
          </a>
          <a href="/pulse" data-warp="">
            Story
          </a>
          <a href="/dashboard" data-warp="">
            Dashboard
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
        <div className="front-pin" ref={pin} aria-hidden="true">
          <div className="front-names" ref={names} />
        </div>

        <nav className="front-rail" aria-label="This page">
          {SCENES.map((name, i) => (
            <button
              key={name}
              aria-current={i ? undefined : "step"}
              onClick={() => toScene(i)}
            >
              <span>{name}</span>
            </button>
          ))}
        </nav>

        <section {...scene(0, "scores")} aria-labelledby="front-title">
          <div className="scene-frame">
            <div className="scene-words">
              <h1 id="front-title">
                <span>AI model scores </span>
                <span>you can check.</span>
              </h1>
              <p>
                See who scores best, what it costs and where each number comes
                from.
              </p>
            </div>
            <div className="scene-side">
              <div className="scene-view" onClick={tap} />
              <div
                className="front-tests"
                role="group"
                aria-label="Test"
                style={{ "--test": test } as CSSProperties}
              >
                {tests.map(({ label }, i) => (
                  <button
                    key={label}
                    aria-pressed={i === test}
                    onClick={() => setTest(i)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <ol className="front-best" aria-label={tests[test].name}>
                {best.map((i) => (
                  <li key={i}>
                    <span>{models[i].name}</span>
                    <strong>{percent(models[i].scores[test]!)}</strong>
                    <i
                      style={
                        {
                          "--share": models[i].scores[test]! / 100,
                        } as CSSProperties
                      }
                    />
                  </li>
                ))}
              </ol>
              <p className="scene-note">
                <Keys />
                <span className="front-hint">Higher is better. </span>
                Tested by <Away href={tests[test].url}>Epoch AI</Away>
              </p>
            </div>
            <div className="scene-more front-go">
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

        <section {...scene(1, "price")}>
          <div className="scene-frame">
            <Words lines={["Same score.", `${times} times the price.`]}>
              <p>
                {older.name} and {newer.name} both solve{" "}
                {percent(newer.scores[0]!)} of the hard maths. A million tokens
                written costs {dollars(older.price!)} with one and{" "}
                {dollars(newer.price!)} with the other.
              </p>
            </Words>
            <div className="scene-side">
              <div className="scene-view" onClick={tap} />
              <p className="scene-note">
                <Keys />
                <span className="front-hint">Each column is a model. </span>
                Prices from <Away href={pair.page.url}>{pair.page.name}</Away>,
                read {day(pair.page.readAt)}
              </p>
            </div>
            <div className="scene-more">
              <Go href="/dashboard?view=space">Compare every model</Go>
            </div>
          </div>
        </section>

        <section {...scene(2, "source")}>
          <div className="scene-frame">
            <Words lines={["Every number", "has a source."]}>
              <p>Take this one. One click shows you who measured it.</p>
            </Words>
            <div className="scene-side">
              <div className="scene-view">
                <strong className="front-number">
                  <PixelNumber>{`${newer.scores[0]!.toFixed(1)}%`}</PixelNumber>
                </strong>
              </div>
            </div>
            <div className="scene-more">
              <dl className="front-facts">
                {[
                  ["Model", `${newer.name}, by ${pair.maker}`],
                  ["Test", story.name],
                  ["Tested by", "Epoch AI"],
                ].map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <Go href={story.url}>Open the source</Go>
              <p className="front-also">
                The {num(numeric)} results in our tables link to the {reports}{" "}
                reports they came from.
              </p>
            </div>
          </div>
        </section>

        <section {...scene(3, "gaps")}>
          <div className="scene-frame">
            <Words lines={["No score?", "We leave it empty."]}>
              <p>
                {empty} of these {models.length} models have no result on this
                maths test. Their places stay empty. We never guess.
              </p>
            </Words>
            <div className="scene-side">
              <div className="scene-view" onClick={tap} />
              <p className="scene-note">
                <Keys />
                One cell for each model. Taller is better.
              </p>
            </div>
          </div>
        </section>

        <section {...scene(4, "doors")}>
          <div className="scene-frame">
            <Words lines={["Where to next?"]} />
            <div className="scene-side" aria-hidden="true">
              <div className="scene-view">{picture ? null : <BrandMark />}</div>
            </div>
            <ul className="scene-more doors">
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
                  name: "Watch AI get better",
                  line: "Every exam since ChatGPT, in one scroll.",
                },
              ].map((door) => (
                <li key={door.href}>
                  <a href={door.href} data-warp="">
                    <strong>{door.name}</strong>
                    <span>{door.line}</span>
                    <ArrowRight size={20} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <footer className="front-foot">
        Results copied from {reports} public reports through {day(through)}, and
        from <Away href="https://epoch.ai/benchmarks">Epoch AI</Away> (CC BY).
        We link to the results; we do not run the tests ourselves.
      </footer>
      {film ? <Film onClose={() => setFilm(false)} /> : null}
    </div>
  );
}
