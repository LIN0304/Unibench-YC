/*
 * The model space: one room, one stone for every AI model, and seven ways
 * of standing in it. The scroll walks between them; the stones are the same
 * all the way (world.ts). This file holds what is written around the picture:
 * the words of each stop, which models stand in it, one model's card, and the
 * same numbers as a comb of cells for anyone who would rather read them.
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
import { ArrowDown, ArrowUpRight, Plus } from "lucide-react";
import { CompanyMark } from "../components/CompanyMark";
import { HeldStrip } from "../components/deck/HeldStrip";
import { ModelBoard } from "../components/deck/ModelBoard";
import type { DeckItem, DeckMeasure } from "../components/deck/ModelBoard";
import { ModelPicker } from "../components/deck/ModelPicker";
import { prefersReducedMotion } from "../lib/motion";
import { toggleMyModel, useMyModels } from "../lib/publicModels";
import { acts } from "./acts";
import { Card } from "./Card";
import {
  RECENT,
  axisLabel,
  dayOf,
  dayWords,
  dollars,
  inView,
  keyOf,
  late,
  leaders,
  models,
  pricePages,
  readAt,
  recent,
  shortName,
  tests,
  within,
} from "./data";
import type { AxisId, SpaceModel, TestId } from "./data";
import { priceScale } from "./layout";
import type { Axes } from "./layout";
import { createWorld } from "./world";
import type { Area, Follow, Setting, World } from "./world";
import "../quiet-shell.css";
import "./space.css";

/** One stop to the next, in stage heights. */
const STEP = 1.15;
/** Below this the words stand over the picture, not beside it (space.css). */
const STACKED =
  "(max-width: 559.9px), (max-width: 899.9px) and (orientation: portrait)";
const NOBODY: Follow = { model: -1, maker: "" };

/** What the models under the room can be put in order by. */
const MEASURES: DeckMeasure[] = [
  ...tests.map(({ id, label, name, what }) => ({
    id,
    label,
    what: `${name}: ${what[0].toLowerCase()}${what.slice(1)}`,
    say: (value: number) => `${Math.round(value)}%`,
    share: (value: number) => value / 100,
    marks: [0, 25, 50, 75, 100],
    counts: true,
  })),
  {
    id: "price",
    label: "Price",
    what: "What a million tokens written cost, the lowest first.",
    say: dollars,
    share: priceScale,
    marks: [0.01, 0.1, 1, 10, 100],
    low: true,
    counts: true,
    none: "No price",
  },
  {
    id: "date",
    label: "Newest",
    what: "When each model came out, the last one first.",
    say: (day) => dayWords(day, true).replace(/ \d{4}$/, ""),
    share: (day) => (day - RECENT.from) / (RECENT.to - RECENT.from),
    marks: [0, 1, 2, 3, 4].map(
      (step) =>
        RECENT.from + Math.round((step / 4) * (RECENT.to - RECENT.from)),
    ),
  },
];
const deckItem = (model: SpaceModel, mine: boolean): DeckItem => ({
  key: keyOf(model),
  name: shortName(model.name),
  maker: model.maker,
  note: `${model.maker}, ${dayWords(model.day, true)}`,
  mine,
  values: {
    date: model.day,
    price: model.price?.[0] ?? null,
    ...Object.fromEntries(
      tests.map(({ id }) => [id, model.scores[id]?.[0] ?? null]),
    ),
  },
});

const AXES: AxisId[] = [
  "date",
  "price",
  "maker",
  "job",
  ...tests.map(({ id }) => id),
];
const SIDES: { dim: keyof Axes; label: string }[] = [
  { dim: "y", label: "Up" },
  { dim: "x", label: "Across" },
  { dim: "z", label: "Into the room" },
];
const LOOKS = [
  { label: "Corner", yaw: 38, pitch: 20 },
  { label: "Front", yaw: 0, pitch: 0 },
  { label: "Side", yaw: 90, pitch: 0 },
  { label: "Top", yaw: 0, pitch: 90 },
];

const byMaker = [...new Set(models.map(({ maker }) => maker))].sort((a, b) =>
  a.localeCompare(b),
);
const newestFirst = [...models].reverse();
const listed = newestFirst.map((model) => ({
  ...model,
  key: keyOf(model),
  current: within(model, RECENT),
}));

/** Who does best at one test, among the models of the chosen dates. */
function Leaders({
  test,
  among,
  picked,
  onPick,
}: {
  test: TestId;
  among: readonly SpaceModel[];
  picked: number;
  onPick: (model: number) => void;
}) {
  const best = leaders(test, among);
  if (!best.length) return <em>Not tested</em>;
  return (
    <>
      <button
        aria-pressed={best[0].index === picked}
        onClick={() => onPick(best[0].index)}
      >
        <CompanyMark provider={best[0].maker} size={15} /> {best[0].name}
      </button>
      {best.length > 1 && <em>and {best.length - 1} more</em>}
      <strong>{Math.round(best[0].scores[test]![0])}%</strong>
    </>
  );
}

export default function SpacePage({
  titleRef,
  onOpenModel,
  onOpenScores,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  onOpenModel: (id: string) => void;
  onOpenScores: () => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const [failed, setFailed] = useState(false);
  const [act, setAct] = useState(0);
  const [picking, setPicking] = useState(false);
  const mine = useMyModels();
  /** Older models the reader added, by index. */
  const added = useMemo(
    () =>
      new Set(
        listed
          .filter(({ key, current }) => !current && mine.includes(key))
          .map((model) => model.index),
      ),
    [mine],
  );
  const [follow, setFollow] = useState(NOBODY);
  const [axes, setAxes] = useState<Axes>(acts.at(-1)!.axes);
  const [look, setLook] = useState("Corner");
  const [place, setPlace] = useState<Pick<
    Setting,
    "size" | "areas" | "stacked"
  > | null>(null);
  const picked = follow.model >= 0 ? models[follow.model] : undefined;

  /* The room each stop's words leave for the picture. */
  const measure = useCallback(() => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const size = { w: Math.round(box.width), h: Math.round(box.height) };
    const stacked = window.matchMedia(STACKED).matches;
    const bar = stage
      .current!.querySelector(".space-bar")!
      .getBoundingClientRect();
    const bottom = bar.top - box.top - 4;
    // On a small screen an open card stands where the words were.
    const card = stage
      .current!.querySelector(".space-card")
      ?.getBoundingClientRect();
    const areas = [
      ...stage.current!.querySelectorAll<HTMLElement>(".space-words"),
    ].map((el, i): Area => {
      const text = el.getBoundingClientRect();
      const under = (stacked && card ? card : text).bottom - box.top;
      // Beside the words, or under them: the city is as wide as the stage
      // where that is high enough.
      const [x, y] = stacked
        ? [0, under + 4]
        : i || size.h < 480
          ? [text.right - box.left, 8]
          : [0, under - Math.min(130, under * 0.4)];
      const w = size.w - x - (stacked ? 0 : 24);
      return { x, y, w, h: Math.max(200, bottom - y) };
    });
    setPlace((was) =>
      JSON.stringify(was) === JSON.stringify({ size, stacked, areas })
        ? was
        : { size, stacked, areas },
    );
  }, []);
  useLayoutEffect(() => {
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(stage.current!);
    for (const el of stage.current!.querySelectorAll(
      ".space-words, .space-bar",
    ))
      watch.observe(el);
    return () => watch.disconnect();
  }, [measure]);
  useLayoutEffect(measure, [measure, follow.model]);

  /* The picture. */
  useEffect(() => {
    const steps = [
      ...stage.current!.querySelectorAll<HTMLElement>(".space-words"),
    ];
    const made = createWorld(picture.current!, words.current!, {
      onScroll: (now, seen) => {
        setAct(now);
        steps.forEach((el, i) =>
          el.style.setProperty("--seen", seen(i).toFixed(3)),
        );
      },
      onPick: (model) =>
        setFollow((was) =>
          model < 0 || model === was.model ? NOBODY : { model, maker: "" },
        ),
      onTurn: () => setLook(""),
    });
    world.current = made;
    if (!made) {
      setFailed(true);
      steps.forEach((el, i) => el.style.setProperty("--seen", i ? "0" : "1"));
      return;
    }
    // Kept here: a last scroll can arrive after React has let go of the page.
    const [long, still] = [scroll.current!, stage.current!];
    const read = () => {
      const box = long.getBoundingClientRect();
      const top = parseFloat(getComputedStyle(still).top) || 0;
      const step = still.clientHeight * STEP;
      if (!step) return;
      made.scroll(
        Math.min(acts.length - 1, Math.max(0, (top - box.top) / step)),
      );
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    const onMotion = () => made.wake();
    window.addEventListener("unibench:motion", onMotion);
    return () => {
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
      window.removeEventListener("unibench:motion", onMotion);
      made.stop();
      world.current = null;
    };
  }, []);
  useEffect(() => {
    if (place)
      world.current?.set({ ...place, range: RECENT, added, follow, axes });
  }, [place, added, follow, axes]);

  const open = !!picked;
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("[role=dialog], dialog[open]")
      )
        setFollow(NOBODY);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  const goTo = (index: number) => {
    const box = scroll.current!.getBoundingClientRect();
    const top = parseFloat(getComputedStyle(stage.current!).top) || 0;
    window.scrollTo({
      top:
        window.scrollY +
        box.top -
        top +
        index * stage.current!.clientHeight * STEP,
      behavior: prefersReducedMotion() ? "instant" : "smooth",
    });
  };
  const turn = (to: (typeof LOOKS)[number]) => {
    setLook(to.label);
    world.current?.aim(to.yaw, to.pitch);
  };

  const shown = useMemo(
    () => newestFirst.filter((model) => inView(model, RECENT, added)),
    [added],
  );
  const cells = useMemo(
    () => shown.map((model) => deckItem(model, added.has(model.index))),
    [shown, added],
  );
  const pages = useMemo(
    () => [
      ...new Map(
        Object.values(pricePages).map((page) => [page.url, page]),
      ).values(),
    ],
    [],
  );

  return (
    <div
      className="space"
      data-picked={picked ? "" : undefined}
      data-failed={failed || undefined}
    >
      <div
        className="space-scroll"
        ref={scroll}
        style={
          {
            // Nothing to walk through without a picture.
            "--steps": failed ? 0 : (acts.length - 1) * STEP,
          } as CSSProperties
        }
      >
        <div className="space-stage" ref={stage}>
          <div className="space-picture" ref={picture} data-act={acts[act].id}>
            <div className="space-names" ref={words} aria-hidden="true" />
          </div>
          {failed && (
            <p className="space-failed" role="status">
              This browser cannot draw the 3D room. Every number in it is in the
              cells below.
            </p>
          )}
          {acts.map(({ id, title, line }, i) => (
            <div
              className="space-words"
              key={id}
              data-on={i === act || undefined}
              inert={i !== act}
              style={{ "--seen": i ? 0 : 1 } as CSSProperties}
            >
              {i ? (
                <h2>{title}</h2>
              ) : (
                <h1 ref={titleRef} tabIndex={-1}>
                  {title}
                </h1>
              )}
              <p>{line}</p>
              {!i && (
                <button className="space-link" onClick={() => goTo(1)}>
                  Scroll to walk through it
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
              )}
              {id === "tests" && (
                <ol className="space-leaders" aria-label="Best at each test">
                  {tests.map((test) => (
                    <li key={test.id}>
                      <span>{test.label}</span>
                      <Leaders
                        test={test.id}
                        among={shown}
                        picked={follow.model}
                        onPick={(model) => {
                          setFollow({ model, maker: "" });
                          // The list steps aside for the card it opens.
                          requestAnimationFrame(() =>
                            stage.current
                              ?.querySelector<HTMLElement>(".space-card")
                              ?.focus({ preventScroll: true }),
                          );
                        }}
                      />
                    </li>
                  ))}
                </ol>
              )}
              {id === "yours" && (
                <div className="space-axes">
                  {SIDES.map(({ dim, label }) => (
                    <label key={dim}>
                      <span>{label}</span>
                      <select
                        value={axes[dim]}
                        onChange={(event) =>
                          setAxes({
                            ...axes,
                            [dim]: event.target.value as AxisId,
                          })
                        }
                      >
                        {AXES.map((axis) => (
                          <option key={axis} value={axis}>
                            {axisLabel(axis)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <div role="group" aria-label="Look from">
                    {LOOKS.map((to) => (
                      <button
                        key={to.label}
                        aria-pressed={look === to.label}
                        onClick={() => turn(to)}
                      >
                        {to.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
          {picked && (
            <Card
              model={picked}
              added={added.has(picked.index)}
              onAdd={
                within(picked, RECENT)
                  ? undefined
                  : () => toggleMyModel(keyOf(picked))
              }
              onClose={() => setFollow(NOBODY)}
              onOpen={onOpenModel}
            />
          )}
          <nav className="space-dots" aria-label="Stops">
            {acts.map(({ id, title }, i) => (
              <button
                key={id}
                aria-label={title}
                aria-current={i === act ? "step" : undefined}
                onClick={() => goTo(i)}
              />
            ))}
          </nav>
          <div className="space-bar">
            <ul className="space-key" aria-label="What the marks mean">
              <li data-mark="lit">Last 60 days</li>
              <li data-mark="old">Older: press to add</li>
              <li data-mark="open">Anyone can download it</li>
            </ul>
            <p className="space-count" role="status">
              <strong>{recent.length}</strong> models
              {added.size > 0 && (
                <>
                  {" "}
                  <strong>+ {added.size}</strong> yours
                </>
              )}
            </p>
            <button className="cs-button" onClick={() => setPicking(true)}>
              <Plus size={16} aria-hidden="true" />
              Add a model
            </button>
            <label className="space-follow">
              <span className="sr-only">Follow a model or a maker</span>
              <select
                value={
                  picked
                    ? `m${follow.model}`
                    : follow.maker && `@${follow.maker}`
                }
                onChange={({ target: { value } }) =>
                  setFollow(
                    value.startsWith("m")
                      ? { model: Number(value.slice(1)), maker: "" }
                      : { model: -1, maker: value.slice(1) },
                  )
                }
              >
                <option value="">Follow a model</option>
                <optgroup label="Makers">
                  {byMaker.map((maker) => (
                    <option key={maker} value={`@${maker}`}>
                      {maker}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Models, newest first">
                  {(picked && !shown.includes(picked)
                    ? [picked, ...shown]
                    : shown
                  ).map((model) => (
                    <option key={model.index} value={`m${model.index}`}>
                      {model.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          </div>
        </div>
      </div>

      <div className="space-end">
        <h2>Every number, best first.</h2>
        <p className="space-sub">
          {recent.length} models from{" "}
          {late ? "the newest 60 days we have" : "the last 60 days"}
          {added.size > 0 && ` and ${added.size} you added`}.
        </p>
        <ModelBoard
          items={cells}
          measures={MEASURES}
          label="Models"
          onAdd={() => setPicking(true)}
          onDrop={toggleMyModel}
        />
        <button className="space-link primary" onClick={onOpenScores}>
          Compare models report by report
        </button>
        <HeldStrip />
        <details>
          <summary>Where the numbers come from</summary>
          <p>
            Epoch AI ran every test here itself, so the scores of one test can
            be compared with each other. Two different tests cannot, and nothing
            on this page adds them up. Each model stands at the best setting
            Epoch AI ran.
          </p>
          <ul>
            {tests.map(({ id, label, name, what, url }) => (
              <li key={id}>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {label}
                  <ArrowUpRight size={13} aria-hidden="true" />
                </a>
                : {name}. {what}
              </li>
            ))}
          </ul>
          <p>
            Prices are what makers charge for a million tokens written, read on
            their own pages on {dayWords(dayOf(readAt))} or, for some, in
            September. A model that writes longer answers costs more than its
            price suggests, and makers count tokens differently.{" "}
            {pages.map((page, i) => (
              <span key={page.url}>
                {i > 0 && ", "}
                <a href={page.url} target="_blank" rel="noopener noreferrer">
                  {page.name}
                </a>
              </span>
            ))}
            .
          </p>
          <p>
            Task length is METR’s estimate of how long a job, timed on experts,
            a model finishes half the time. METR has stopped updating it, so
            nothing from the last 60 days has one, and it calls values above 16
            hours unreliable.
          </p>
          <p>
            Scores: Epoch AI, “Capabilities &amp; benchmarking”,{" "}
            <a
              href="https://epoch.ai/benchmarks"
              target="_blank"
              rel="noopener noreferrer"
            >
              epoch.ai/benchmarks
            </a>
            . Task lengths:{" "}
            <a
              href="https://metr.org/time-horizons/"
              target="_blank"
              rel="noopener noreferrer"
            >
              METR
            </a>
            . Both are shared under{" "}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noopener noreferrer"
            >
              CC BY 4.0
            </a>
            ; we joined them by model and drew them our way. Worth a visit too:{" "}
            <a
              href="https://www.vals.ai/benchmarks"
              target="_blank"
              rel="noopener noreferrer"
            >
              Vals AI
            </a>{" "}
            and{" "}
            <a
              href="https://arcprize.org/leaderboard"
              target="_blank"
              rel="noopener noreferrer"
            >
              ARC Prize
            </a>
            , whose numbers may not be copied here.
          </p>
        </details>
      </div>
      {picking && (
        <ModelPicker models={listed} onClose={() => setPicking(false)} />
      )}
    </div>
  );
}
