/*
 * The five charts (charts.ts) on one pinned stage. The scroll says which one
 * stands there; its cells fly into the next. The words over it say what it
 * shows, and what can be chosen is chosen right there.
 */
import { useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { useReducedMotion } from "../lib/motion";
import { CellStage, useCellRoom } from "../pulse/CellStage";
import type { CellStageHandle } from "../pulse/CellStage";
import { TaleStage } from "../pulse/TaleStage";
import { LEVELS, acts, cheaperWords, raceWords, winnersWords } from "./acts";
import type { Among, ChartId, Level } from "./acts";
import { chartOf } from "./charts";
import type { ModelTold } from "./charts";
import { campInk, tests } from "./data";
import type { Camp, TestId } from "./data";

const charts = acts.filter((act) => !act.room);

/** Orange is closed and blue is open, in every chart. */
export function CampKey() {
  return (
    <ul className="camp-key tale-key" aria-label="What the colours mean">
      {(["closed", "open"] as const).map((camp: Camp) => (
        <li key={camp} style={{ "--ink": campInk[camp] } as CSSProperties}>
          {camp === "closed" ? "Closed: for rent" : "Open: free to download"}
        </li>
      ))}
    </ul>
  );
}

export function Tale() {
  const reduced = useReducedMotion();
  const player = useRef<CellStageHandle>(null);
  const [current, setCurrent] = useState(0);
  const [near, setNear] = useState(false);
  const [test, setTest] = useState<TestId>("maths");
  const [level, setLevel] = useState<Level>(LEVELS[0]);
  const [among, setAmong] = useState<Among>("all");
  const [room, measure] = useCellRoom();
  const [told, setTold] = useState<ModelTold | null>(null);
  const id = charts[current].id as ChartId;
  const picture = useMemo(
    () =>
      room.w && room.h > 120
        ? chartOf(id, { ...room, test, level, among })
        : null,
    [id, room, test, level, among],
  );

  const said: Partial<Record<ChartId, { title: string; line: string }>> = {
    race: raceWords(test),
    cheaper: cheaperWords(level),
    tests: winnersWords(among),
  };
  const choose: Partial<Record<ChartId, ReactNode>> = {
    race: (
      <select
        aria-label="Test"
        value={test}
        onChange={(event) => setTest(event.target.value as TestId)}
      >
        {tests.map((one) => (
          <option key={one.id} value={one.id}>
            {one.label}
          </option>
        ))}
      </select>
    ),
    cheaper: (
      <div role="group" aria-label="Hard maths solved">
        {LEVELS.map((one) => (
          <button
            key={one}
            aria-pressed={one === level}
            onClick={() => setLevel(one)}
          >
            {one}%
          </button>
        ))}
      </div>
    ),
    tests: (
      <div role="group" aria-label="Best of">
        {(["all", "closed", "open"] as const).map((one) => (
          <button
            key={one}
            aria-pressed={one === among}
            onClick={() => setAmong(one)}
          >
            {one === "all" ? "All" : one === "closed" ? "Closed" : "Open"}
          </button>
        ))}
      </div>
    ),
  };

  const beats = charts.map((act) => ({
    ...act,
    ...said[act.id as ChartId],
    choose: choose[act.id as ChartId],
  }));

  return (
    <TaleStage
      className="space-tale"
      label="Charts"
      beats={beats}
      current={current}
      onCurrent={setCurrent}
      onNear={() => setNear(true)}
      legend={<CampKey />}
    >
      <CellStage
        ref={player}
        fits
        ready={near}
        picture={picture}
        w={room.w}
        label={`${beats[current].title} ${beats[current].line}`}
        onRoom={measure}
        onPick={setTold}
      />
      <div className="tale-foot">
        <p aria-live="polite">
          {told ? (
            <>
              <strong>{told.title}</strong> {told.lines.join(". ")}.
            </>
          ) : (
            "Press a cell to read it."
          )}
        </p>
        {!reduced && (
          <button className="cs-hex" onClick={() => player.current?.replay()}>
            <RotateCcw size={15} aria-hidden="true" /> Replay
          </button>
        )}
      </div>
    </TaleStage>
  );
}
