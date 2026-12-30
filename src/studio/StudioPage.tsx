/*
 * Pulse studio: eight questions on one pinned stage, each with its own facts
 * (facts.ts) and its own form (pictures.ts), and something to press in most.
 * The first studio, one score followed through eight chapters, is "Everything".
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import { ArrowRight, Dices, RotateCcw } from "lucide-react";
import { useLiveModels } from "../lib/liveModels";
import { useReducedMotion } from "../lib/motion";
import { today } from "../lib/publicModels";
import { dayOf, readAt, withLive } from "../lib/sinceChatGPT";
import type { View } from "../lib/views";
import { testById } from "../space/data";
import { CellStage, useCellRoom } from "../pulse/CellStage";
import type { CellStageHandle, Told } from "../pulse/CellStage";
import { TaleStage } from "../pulse/TaleStage";
import {
  ASKED,
  FULL_WEEK,
  STRIP,
  TRIES,
  byWeekday,
  close,
  groups,
  lives,
  makerWord,
  nameOf,
  pulses,
  retry,
  rounds,
  sitters,
  usualLife,
  wrongOf,
} from "./facts";
import { BLUE, EMBER, FAIL, dollarSteps, pictureOf } from "./pictures";
import type { SceneId } from "./pictures";
import "../quiet-shell.css";
import "./studio.css";

const scenes: SceneId[] = [
  "pulse",
  "week",
  "words",
  "wrong",
  "luck",
  "dollar",
  "lives",
  "duel",
];
/** Companies with enough launches to have a day of their own. */
const DAYS_OF = ["", "OpenAI", "Google", "Anthropic"];
const goOn: { view: View; name: string; line: string }[] = [
  { view: "since", name: "Every release.", line: "All of them, in one hive." },
  { view: "space", name: "Model space.", line: "Score, price and date in 3D." },
];
type Key = { word: string; ink: string }[];

export default function StudioPage({
  titleRef,
  onNavigate,
  onFull,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  onNavigate: (view: View) => void;
  onFull: () => void;
}) {
  const reduced = useReducedMotion();
  const { feed } = useLiveModels();
  const all = useMemo(() => withLive(feed?.models), [feed]);
  // Without the live list, the days end where our own list was last read.
  const now = feed ? today() : Math.min(today(), dayOf(readAt));
  const player = useRef<CellStageHandle>(null);
  const [current, setCurrent] = useState(0);
  const [near, setNear] = useState(false);
  const [room, measure] = useCellRoom();
  const [told, setTold] = useState<Told | null>(null);
  const [maker, setMaker] = useState("");
  const [group, setGroup] = useState(0);
  const [who, setWho] = useState(1);
  const [test, setTest] = useState(0);
  const [turn, setTurn] = useState(0);
  const [round, setRound] = useState(0);
  const [guess, setGuess] = useState<0 | 1 | null>(null);
  const [score, setScore] = useState({ right: 0, of: 0 });

  const scene = scenes[current];
  const sitter = sitters[who % sitters.length];
  const duel = rounds[round % rounds.length];
  const asked = useMemo(
    () => ({
      ...{ all, now, maker, group, sitter, turn, guess },
      ...{ close: close[test], round: duel },
    }),
    [all, now, maker, group, sitter, turn, guess, test, duel],
  );
  const picture = useMemo(
    () => (room.w && room.h > 120 ? pictureOf(scene, room, asked) : null),
    [scene, room, asked],
  );
  /** The same duel, turned over: its cells stay where they are. */
  const [before, setBefore] = useState<{ scene: SceneId; round: number }>();
  useEffect(() => setBefore({ scene, round }), [scene, round]);
  const stays =
    scene === "duel" && before?.scene === "duel" && before.round === round;

  const late = pulses(all, now)[0];
  const days = byWeekday(all, maker).map(({ length }) => length);
  const best = days.indexOf(Math.max(...days));
  const gone = wrongOf(sitter).reduce((sum, n) => sum + n, 0);
  const { upset } = retry(close[test], turn);
  const [first, second] = close[test].pair;
  const [least, most] = [dollarSteps[0], dollarSteps.at(-1)!];
  const test8 = testById.get(duel.test)!;
  const right =
    duel.pair[0].scores[duel.test]![0] > duel.pair[1].scores[duel.test]![0]
      ? 0
      : 1;

  const beats: {
    id: SceneId;
    title: string;
    line: string;
    choose?: ReactNode;
    key: Key;
  }[] = [
    {
      id: "pulse",
      title: `${makerWord(late.maker)} has gone quiet.`,
      line: `${late.silent} days without a launch. It used to take ${late.usual}. Each spike is a launch in the last ${STRIP} days.`,
      key: [{ word: "Quiet for longer than usual", ink: EMBER }],
    },
    {
      id: "week",
      title: `${maker ? `${maker} likes` : "AI comes out on"} a ${FULL_WEEK[best]}.`,
      line: "One cell is one launch since ChatGPT, on the day of the week it came out.",
      choose: (
        <div role="group" aria-label="Company">
          {DAYS_OF.map((one) => (
            <button
              key={one}
              aria-pressed={one === maker}
              onClick={() => setMaker(one)}
            >
              {one || "All"}
            </button>
          ))}
        </div>
      ),
      key: [],
    },
    {
      id: "words",
      title: "Learn the small words.",
      line: "Makers use the same words again and again. One cell is one model.",
      choose: (
        <div role="group" aria-label="What the words promise">
          {groups.map(({ id, say }, i) => (
            <button
              key={id}
              aria-pressed={i === group}
              onClick={() => setGroup(i)}
            >
              {say}
            </button>
          ))}
        </div>
      ),
      key: [],
    },
    {
      id: "wrong",
      title: `${gone} of ${ASKED.toLocaleString("en-US")} wrong.`,
      line: "One cell is one question from five tests. The wrong answers fall out.",
      choose: (
        <select
          aria-label="Model"
          value={who}
          onChange={(event) => setWho(Number(event.target.value))}
        >
          {sitters.map((model, i) => (
            <option key={model.name} value={i}>
              {nameOf(model)}
            </option>
          ))}
        </select>
      ),
      key: [{ word: "Wrong", ink: FAIL }],
    },
    {
      id: "luck",
      title:
        upset > TRIES / 8
          ? "First place can be luck."
          : "This first place is no luck.",
      line: `Both sit the test ${TRIES} more times. ${nameOf(second)} wins ${upset || "none"} of them.`,
      choose: (
        <div role="group" aria-label="Test">
          {close.map((one, i) => (
            <button
              key={one.test}
              aria-pressed={i === test}
              onClick={() => setTest(i)}
            >
              {testById.get(one.test)!.label}
            </button>
          ))}
        </div>
      ),
      key: [
        { word: nameOf(first), ink: EMBER },
        { word: nameOf(second), ink: BLUE },
      ],
    },
    {
      id: "dollar",
      title: `$1 buys ${Math.floor(least.pages)} to ${Math.floor(most.pages)} pages.`,
      line: "Every model writes until the dollar is gone. A page is 500 words.",
      key: [],
    },
    {
      id: "lives",
      title: `Gone after ${usualLife} months.`,
      line: `Half of these ${lives.length} models were switched off by their maker even sooner.`,
      key: [
        { word: "On", ink: EMBER },
        { word: "Switched off", ink: "#6e5c50" },
      ],
    },
    {
      id: "duel",
      title:
        guess === null
          ? "Your turn. Who did better?"
          : guess === right
            ? "Right."
            : "No. It was the other one.",
      line: `${test8.label}: ${test8.what.replace(/\.$/, "")}. One cell is one point.`,
      key: [],
    },
  ];
  const choose = (side: 0 | 1) => {
    setGuess(side);
    setScore(({ right: n, of }) => ({
      right: n + Number(side === right),
      of: of + 1,
    }));
  };
  const foot = (() => {
    if (scene === "duel")
      return guess === null ? (
        <div className="studio-duel" role="group" aria-label="Your guess">
          {duel.pair.map((model, i) => (
            <button key={model.name} onClick={() => choose(i as 0 | 1)}>
              {nameOf(model)}
            </button>
          ))}
        </div>
      ) : (
        <>
          <p aria-live="polite">
            <strong>
              {score.right} of {score.of}
            </strong>{" "}
            right so far.
          </p>
          <button
            className="cs-hex"
            onClick={() => {
              setGuess(null);
              setRound(round + 1);
            }}
          >
            Next pair <ArrowRight size={15} aria-hidden="true" />
          </button>
        </>
      );
    return (
      <>
        <p aria-live="polite">
          {told ? (
            <>
              <strong>{told.title}</strong> {told.lines.join(". ")}
            </>
          ) : scene === "luck" ? (
            "Simulated from the margin printed with each score."
          ) : (
            "Press a cell to read it."
          )}
        </p>
        {scene === "luck" ? (
          <button className="cs-hex" onClick={() => setTurn(turn + 1)}>
            <Dices size={15} aria-hidden="true" /> Try again
          </button>
        ) : (
          !reduced && (
            <button className="cs-hex" onClick={() => player.current?.replay()}>
              <RotateCcw size={15} aria-hidden="true" /> Replay
            </button>
          )
        )}
      </>
    );
  })();

  return (
    <div className="studio">
      <TaleStage
        className="studio-tale"
        titleRef={titleRef}
        label="Eight questions"
        beats={beats}
        current={current}
        onCurrent={setCurrent}
        onNear={() => setNear(true)}
        legend={
          <ul className="tale-key" aria-label="What the colours mean">
            {beats[current].key.map(({ word, ink }) => (
              <li key={word} style={{ "--ink": ink } as CSSProperties}>
                {word}
              </li>
            ))}
          </ul>
        }
      >
        <CellStage
          ref={player}
          fits
          ready={near}
          picture={picture}
          how={stays ? "tint" : "fly"}
          w={room.w}
          label={`${beats[current].title} ${beats[current].line}`}
          onRoom={measure}
          onPick={setTold}
        />
        <div className="tale-foot">{foot}</div>
      </TaleStage>
      <section className="tale-end">
        {goOn.map(({ view, name, line }) => (
          <button
            key={view}
            className="tale-next"
            onClick={() => onNavigate(view)}
          >
            <strong>{name}</strong>
            <span>
              {line}
              <ArrowRight size={20} aria-hidden="true" />
            </span>
          </button>
        ))}
        <button className="tale-next" onClick={onFull}>
          <strong>The first Pulse studio.</strong>
          <span>
            One score, followed through eight chapters.
            <ArrowRight size={20} aria-hidden="true" />
          </span>
        </button>
      </section>
    </div>
  );
}
