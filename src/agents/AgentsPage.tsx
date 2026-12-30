/*
 * The Agent Monitor: one job, watched from three sides (pictures.ts) on one
 * pinned stage. The clock is the reader's: it runs, stops, goes back, and at
 * the step only they can do it waits for them. Without a local server it is a
 * rehearsal and says so; with one, the same pictures show a real run.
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
import { ArrowRight, Check, Pause, Play as PlayIcon } from "lucide-react";
import { useReducedMotion } from "../lib/motion";
import type { View } from "../lib/views";
import { CellStage, useCellRoom } from "../pulse/CellStage";
import type { CellStageHandle, Told } from "../pulse/CellStage";
import { TaleStage } from "../pulse/TaleStage";
import { RunPanel } from "./RunPanel";
import { inkOf, minutes, pictureOf } from "./pictures";
import type { ViewId } from "./pictures";
import {
  YOU,
  actKinds,
  actWords,
  playOf,
  rehearse,
  savedBy,
  stepAt,
  taskOf,
} from "./play";
import type { Play, Run } from "./play";
import { ask, keptSettings, readLocal, tasks } from "./routing";
import type { Local } from "./routing";
import "../quiet-shell.css";
import "./agents.css";

const views: ViewId[] = ["map", "done", "time"];
/** One thing done takes this long in the rehearsal, in ms. */
const PACE = 430;

function wordsFor(play: Play): Record<ViewId, { title: string; line: string }> {
  const count = play.steps.reduce((sum, { acts }) => sum + acts.length, 0);
  const by = actKinds
    .map((kind) => ({
      kind,
      n: play.steps.reduce(
        (sum, { acts }) => sum + acts.filter((act) => act.kind === kind).length,
        0,
      ),
    }))
    .sort((a, b) => b.n - a.n)[0];
  const { alone, together } = savedBy(play);
  const less = Math.round((1 - together / Math.max(1, alone)) * 100);
  return {
    map: {
      title: "Who does what, and who gets it next.",
      line: "Each line is one agent. Each cell is one thing it does.",
    },
    done: {
      title: count ? `${count} things done for one answer.` : "Nothing yet.",
      line: count
        ? `Most of all they ${actWords[by.kind][1].toLowerCase()}. A cross is a try that failed.`
        : "The first cell comes with the first thing done.",
    },
    time: {
      title:
        less > 0
          ? `Side by side it takes ${less}% less time.`
          : "Here every step waits for the last.",
      line:
        play.unit === "second"
          ? `${minutes(together)} of work, against ${minutes(alone)} one after another. Your own time is left out.`
          : "The lowest row is the same work, done by one alone.",
    },
  };
}

export default function AgentsPage({
  titleRef,
  onNavigate,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  onNavigate: (view: View) => void;
}) {
  const reduced = useReducedMotion();
  const [settings, setSettings] = useState(keptSettings);
  const [local, setLocal] = useState<Local | null>(null);
  const [task, setTask] = useState(tasks[0].id);
  const [run, setRun] = useState<Run | null>(null);
  useEffect(() => {
    void readLocal().then((found) => {
      if (!found) return;
      setLocal(found);
      setSettings(found.settings);
    });
  }, []);
  const play = useMemo(
    () =>
      run ? playOf(run, settings.models) : rehearse(taskOf(task), settings),
    [run, settings, task],
  );
  const live = run?.status === "running" || run?.status === "waiting";

  /* ---- The clock --------------------------------------------------------- */
  // It stands in a ref: the picture reads it for every frame.
  const time = useRef(0);
  const [going, setGoing] = useState(false);
  const goes = useRef(false);
  goes.current = going;
  const passed = useRef(false);
  const [shown, setShown] = useState({ step: 0, gate: false, end: false });
  const slider = useRef<HTMLInputElement>(null);
  const player = useRef<CellStageHandle>(null);
  const playing = useRef(play);
  playing.current = play;
  const isLive = useRef(live);
  isLive.current = Boolean(live);
  const gate = play.steps.find(({ agent }) => agent === YOU);
  /** It stops in the middle of the reader's own step. */
  const stopAt = gate && !run ? (gate.start + gate.end) / 2 : Infinity;

  const tellTime = useCallback(() => {
    const { total } = playing.current;
    const now = time.current * total;
    if (slider.current) {
      slider.current.value = String(Math.round(time.current * 1000));
      slider.current.style.setProperty("--at", String(time.current));
    }
    const next = {
      step: stepAt(playing.current, now),
      gate: false,
      end: time.current >= 1,
    };
    return next;
  }, []);
  const setTime = useCallback(
    (to: number) => {
      time.current = Math.min(1, Math.max(0, to));
      const next = tellTime();
      setShown((was) =>
        was.step === next.step && was.end === next.end ? was : next,
      );
      player.current?.nudge();
    },
    [tellTime],
  );
  useEffect(() => {
    if (!going) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      const { total, unit } = playing.current;
      const gap = Math.min(80, now - last);
      last = now;
      // A real run comes back in about the time of a rehearsal.
      const whole = unit === "act" ? total * PACE : 22_000;
      const before = time.current * total;
      let after = before + (gap / whole) * total;
      let waits = false;
      if (!passed.current && before <= stopAt && after >= stopAt) {
        after = stopAt;
        waits = true;
      }
      time.current = Math.min(1, after / total);
      const next = { ...tellTime(), gate: waits };
      setShown((was) =>
        was.step === next.step && was.gate === next.gate && was.end === next.end
          ? was
          : next,
      );
      if (next.end) return setGoing(false);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [going, stopAt, tellTime]);
  // Another job starts from its beginning; without motion it stands done.
  const [near, setNear] = useState(false);
  const running = run?.id;
  useLayoutEffect(() => {
    passed.current = false;
    setTime(reduced || running ? 1 : 0);
    setGoing(false);
  }, [reduced, running, setTime, task]);
  useEffect(() => {
    if (near && !reduced && !running) setGoing(true);
  }, [near, reduced, running, task]);
  useLayoutEffect(() => {
    if (live) setTime(1);
  }, [live, play, setTime]);
  const waits = run ? run.status === "waiting" : shown.gate && going;
  const stands = useRef(waits);
  stands.current = waits;

  /* ---- The picture ------------------------------------------------------- */
  const [current, setCurrent] = useState(0);
  const [room, measure] = useCellRoom();
  const [told, setTold] = useState<Told | null>(null);
  const view = views[current];
  const drawn = useRef<{ view: ViewId; run?: string } | null>(null);
  const hand = useMemo(
    () => ({
      at: () => time.current,
      going: () => goes.current || isLive.current,
      waits: () => stands.current,
    }),
    [],
  );
  const picture = useMemo(
    () => (room.w && room.h > 120 ? pictureOf(view, play, room, hand) : null),
    [view, play, room, hand],
  );
  // New cells of a run come in where they are; only another view flies.
  const how =
    live && drawn.current?.view === view && drawn.current.run === running
      ? ("tint" as const)
      : undefined;
  useEffect(() => {
    if (picture) drawn.current = { view, run: running };
  }, [picture, view, running]);

  const words = wordsFor(play);
  const step = play.steps[shown.step];
  const beats = views.map((id) => ({
    ...{ id, ...words[id] },
    choose:
      id === "map" && !run ? (
        <div role="group" aria-label="The job">
          {tasks.map((one) => (
            <button
              key={one.id}
              aria-pressed={one.id === task}
              onClick={() => setTask(one.id)}
            >
              {one.name}
            </button>
          ))}
        </div>
      ) : undefined,
  }));
  const end = useRef<HTMLElement>(null);
  const approve = () => {
    if (run) {
      void ask<Run>(`/api/runs/${run.id}`, { action: "approve" }).then(setRun);
      return;
    }
    passed.current = true;
    setShown((was) => ({ ...was, gate: false }));
  };

  return (
    <div className="agents">
      <TaleStage
        className="agents-tale"
        titleRef={titleRef}
        label="Three ways to see it"
        beats={beats}
        current={current}
        onCurrent={setCurrent}
        onNear={() => setNear(true)}
        legend={
          <ul className="tale-key" aria-label="What the colours mean">
            {[...play.agents, "You"].map((name, i) => (
              <li
                key={name}
                style={
                  {
                    "--ink": inkOf(i < play.agents.length ? i : YOU),
                  } as CSSProperties
                }
              >
                {name}
              </li>
            ))}
          </ul>
        }
      >
        <CellStage
          ref={player}
          fits
          ready={near}
          how={how}
          picture={picture}
          w={room.w}
          label={`${words[view].title} ${words[view].line}`}
          onRoom={measure}
          onPick={setTold}
        />
        <div className="agents-foot">
          <button
            className="cs-hex agents-play"
            aria-label={going && !waits ? "Stop" : "Play"}
            disabled={live}
            onClick={() => {
              if (shown.end) {
                passed.current = false;
                setTime(0);
              }
              setGoing(!going || shown.end);
            }}
          >
            {going && !waits ? <Pause size={18} /> : <PlayIcon size={18} />}
          </button>
          <div className="agents-line">
            <input
              ref={slider}
              type="range"
              min={0}
              max={1000}
              defaultValue={0}
              disabled={live}
              aria-label="How far the job has come"
              aria-valuetext={`Step ${shown.step + 1} of ${play.steps.length}: ${step.title}`}
              onChange={(event) => {
                setGoing(false);
                const to = Number(event.target.value) / 1000;
                passed.current = to * play.total > stopAt;
                setTime(to);
              }}
            />
            <p aria-live="polite">
              {told ? (
                <>
                  <strong>{told.title}</strong> {told.lines.join(", ")}
                </>
              ) : (
                <>
                  <strong>
                    {shown.end && !live
                      ? run?.status === "failed"
                        ? "It failed"
                        : run?.status === "stopped"
                          ? "Stopped"
                          : "Done"
                      : `Step ${shown.step + 1} of ${play.steps.length}`}
                  </strong>{" "}
                  {run?.error ||
                    (waits ? "It waits for your word." : step.title)}
                </>
              )}
            </p>
          </div>
          {waits ? (
            <button className="cs-button primary agents-yes" onClick={approve}>
              <Check size={17} aria-hidden="true" /> Approve
            </button>
          ) : run?.status === "done" ? (
            <button
              className="cs-hex agents-read"
              onClick={() =>
                end.current?.scrollIntoView({
                  behavior: reduced ? "instant" : "smooth",
                })
              }
            >
              Read it
            </button>
          ) : (
            <span className="agents-note">
              {run ? "Real run" : "Rehearsal"}
            </span>
          )}
        </div>
      </TaleStage>
      <section className="tale-end" ref={end}>
        <RunPanel
          local={local}
          task={task}
          run={run}
          onTask={setTask}
          onRun={setRun}
        />
        <button className="tale-next" onClick={() => onNavigate("router")}>
          <strong>Change who gets what.</strong>
          <span>
            You set the scores; the best one gets the job.
            <ArrowRight size={20} aria-hidden="true" />
          </span>
        </button>
        <details>
          <summary>The steps as a list</summary>
          <ol>
            {play.steps.map(({ id, title, agent, model, acts }) => (
              <li key={id}>
                <strong>{title}</strong>{" "}
                {agent === YOU
                  ? "You"
                  : `${play.agents[agent]}${model ? `, ${model.name}` : ""}, ${acts.length} things done`}
              </li>
            ))}
          </ol>
          {!run && (
            <p>
              This is a rehearsal: no model is called, and how much each step
              does is made up. Who gets which step is not: it follows the scores
              on the Score router page.
            </p>
          )}
        </details>
      </section>
    </div>
  );
}
