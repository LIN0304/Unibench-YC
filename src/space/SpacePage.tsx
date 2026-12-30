/*
 * The model space: every AI model as a city of two camps, closed and open,
 * that the reader turns in their hands (Room.tsx); five charts, one question
 * each (Tale.tsx); a room whose sides they choose; and the same numbers as a
 * list, for anyone who would rather read them.
 */
import { useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import { HeldStrip } from "../components/deck/HeldStrip";
import { ModelBoard } from "../components/deck/ModelBoard";
import type { DeckItem, DeckMeasure } from "../components/deck/ModelBoard";
import { ModelPicker } from "../components/deck/ModelPicker";
import { toggleMyModel, useMyModels } from "../lib/publicModels";
import { acts } from "./acts";
import {
  CAMPS,
  RECENT,
  axisLabel,
  campOf,
  campWord,
  countOf,
  dayOf,
  dayWords,
  dollars,
  inView,
  keyOf,
  late,
  models,
  pricePages,
  readAt,
  recent,
  shortName,
  tests,
  within,
} from "./data";
import type { AxisId, Camp, SpaceModel } from "./data";
import { priceScale } from "./layout";
import type { Axes } from "./layout";
import { Room } from "./Room";
import { CampKey, Tale } from "./Tale";
import { NOBODY } from "./world";
import type { World } from "./world";
import "../quiet-shell.css";
import "./space.css";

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
    full: 100,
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
  tone: campOf(model),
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

const [first, own] = [acts[0], acts.at(-1)!];
const byMaker = [...new Set(models.map(({ maker }) => maker))].sort((a, b) =>
  a.localeCompare(b),
);
const newestFirst = [...models].reverse();
const listed = newestFirst.map((model) => ({
  ...model,
  key: keyOf(model),
  current: within(model, RECENT),
}));

export default function SpacePage({
  titleRef,
  onOpenModel,
  onOpenScores,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  onOpenModel: (id: string) => void;
  onOpenScores: () => void;
}) {
  const [picking, setPicking] = useState(false);
  /** Whose numbers the list shows. */
  const [camp, setCamp] = useState<Camp>();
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
  /** Who stands out in the city, and in the reader's own room. */
  const [inCity, setInCity] = useState(NOBODY);
  const [follow, setFollow] = useState(NOBODY);
  const [axes, setAxes] = useState<Axes>(own.room!.axes);
  const [look, setLook] = useState("Corner");
  const [city, room] = [useRef<World | null>(null), useRef<World | null>(null)];
  const picked = follow.model >= 0 ? models[follow.model] : undefined;
  const turn = (to: (typeof LOOKS)[number]) => {
    room.current?.aim(to.yaw, to.pitch);
    setLook(to.label);
  };

  const shown = useMemo(
    () => newestFirst.filter((model) => inView(model, RECENT, added)),
    [added],
  );
  const cells = useMemo(
    () =>
      shown
        .filter((model) => !camp || campOf(model) === camp)
        .map((model) => deckItem(model, added.has(model.index))),
    [shown, added, camp],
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
    <div className="space">
      <Room
        id="all"
        look={first.room!}
        axes={first.room!.axes}
        added={added}
        follow={inCity}
        onFollow={setInCity}
        onOpenModel={onOpenModel}
        world={city}
        words={
          <>
            <h1 ref={titleRef} tabIndex={-1}>
              {first.title}
            </h1>
            <p>{first.line}</p>
          </>
        }
        bar={
          <div className="space-camps" role="group" aria-label="Show">
            {([undefined, ...CAMPS] as const).map((camp) => (
              <button
                key={camp ?? "all"}
                data-camp={camp}
                aria-pressed={inCity.camp === camp}
                onClick={() => setInCity({ ...NOBODY, camp })}
              >
                {camp ? campWord[camp] : "All"}{" "}
                <small>{camp ? countOf(camp) : models.length}</small>
              </button>
            ))}
          </div>
        }
      />
      <Tale />
      <Room
        id="yours"
        look={own.room!}
        axes={axes}
        added={added}
        follow={follow}
        onFollow={setFollow}
        onOpenModel={onOpenModel}
        onTurn={() => setLook("")}
        world={room}
        words={
          <>
            <h2>{own.title}</h2>
            <p>{own.line}</p>
            <div className="space-axes">
              {SIDES.map(({ dim, label }) => (
                <label key={dim}>
                  <span>{label}</span>
                  <select
                    value={axes[dim]}
                    onChange={(event) =>
                      setAxes({ ...axes, [dim]: event.target.value as AxisId })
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
          </>
        }
        bar={
          <>
            <CampKey />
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
          </>
        }
      />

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
          tools={
            <div role="group" aria-label="Camp">
              {([undefined, ...CAMPS] as const).map((one) => (
                <button
                  key={one ?? "all"}
                  data-camp={one}
                  aria-pressed={camp === one}
                  onClick={() => setCamp(one)}
                >
                  {one ? campWord[one] : "All"}
                </button>
              ))}
            </div>
          }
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
