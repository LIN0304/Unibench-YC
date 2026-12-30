/*
 * The Agent monitor with everything on it: one job, live. A line says what
 * goes on now; under it the map that opens where someone works, who uses
 * what, what is handed over, and when. Any step opens as a card, can be
 * broken and be given to another model. Without a local server it is a
 * rehearsal and says so; with one, the same page follows a real run.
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
import { Check, Crosshair, Pause, Play as PlayIcon } from "lucide-react";
import { useRunClock } from "../../agents/clock";
import { inkOf } from "../../agents/pictures";
import { actWords, playOf, rehearse, savedBy, taskOf } from "../../agents/play";
import type { Changes, Run } from "../../agents/play";
import {
  ask,
  keepRule,
  keptSettings,
  readLocal,
  tasks,
} from "../../agents/routing";
import type { Local, Rule } from "../../agents/routing";
import { ruleWords } from "../../agents/why";
import { CompanyMark } from "../CompanyMark";
import { downloadFile } from "../../lib/catalog";
import { headlineOf, momentOf, mostDone, planFile } from "../../lib/taskPlan";
import type { View } from "../../lib/views";
import "../../pulse/cell-stage.css";
import "../../agents/agents.css";
import { MissionMap, TeamGraph } from "./MissionGraph";
import type { StageHandle } from "./MissionGraph";
import { MissionCost } from "./MissionCost";
import { MissionInspector } from "./MissionInspector";
import { MissionRoom } from "./MissionRoom";
import { MissionSetup } from "./MissionSetup";
import { MonitorDialog } from "./MonitorDialog";
import { RunLedger } from "./RunLedger";
import type { Focus } from "./missionPictures";
import "./monitor.css";

/** Slow enough to read what each of them does, in ms for one thing done. */
const PACE = 820;
const SPEEDS = [1, 2, 4];
/** Beside the map from here on; below, the card is a sheet. */
const DOCK = 940;

export default function AgentMonitor({
  onNavigate,
  onThere,
}: {
  onNavigate: (view: View) => void;
  /** Its code has come and it stands in the page. */
  onThere: (there: boolean) => void;
}) {
  useLayoutEffect(() => onThere(true), [onThere]);
  const [settings, setSettings] = useState(keptSettings);
  const [local, setLocal] = useState<Local | null>(null);
  const [task, setTask] = useState(tasks[0].id);
  const [run, setRun] = useState<Run | null>(null);
  const [changes, setChanges] = useState<Required<Changes>>({
    breaks: {},
    given: {},
  });
  const readScores = useCallback(() => {
    // The scores may have been changed on the router's page meanwhile.
    void readLocal().then((found) => {
      if (found) setLocal(found);
      setSettings(found?.settings ?? keptSettings());
    });
  }, []);
  const play = useMemo(
    () =>
      run ? playOf(run, settings) : rehearse(taskOf(task), settings, changes),
    [run, settings, task, changes],
  );

  /** One rule for every page and for real runs: kept where the scores are. */
  const choose = (rule: Rule) => {
    const next = { ...settings, rule };
    setSettings(next);
    if (!local) keepRule(rule);
    else ask<Local>("/api/router", next).then(setLocal).catch(readScores);
  };
  const companies = [
    ...new Set(play.steps.flatMap(({ model }) => model?.maker || [])),
  ];

  /* ---- The clock ---------------------------------------------------------- */
  const root = useRef<HTMLDivElement>(null);
  const map = useRef<StageHandle>(null);
  const team = useRef<StageHandle>(null);
  const lanes = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [speed, setSpeed] = useState(0);
  const now = useRef(0);
  const latest = useRef(play);
  latest.current = play;
  const [told, setTold] = useState(() => ({
    play,
    moment: momentOf(play, 0),
  }));
  const clock = useRunClock({
    ...{ play, run, near, subject: task, pace: PACE / SPEEDS[speed] },
    onTime(time, set) {
      now.current = time;
      lanes.current?.style.setProperty(
        "--now",
        String(time / latest.current.total),
      );
      const next = {
        play: latest.current,
        moment: momentOf(latest.current, time),
      };
      setTold((was) =>
        was.play === next.play && was.moment.key === next.moment.key
          ? was
          : next,
      );
      if (!set) return;
      map.current?.nudge();
      team.current?.nudge();
    },
  });
  const { shown, going, live } = clock;
  // A moment belongs to its own plan: the words never mix two of them.
  const said = told.play === play ? told.moment : momentOf(play, now.current);
  /** The job is at the reader's own step. */
  const waits = said.steps.some(({ is }) => is === "waiting");
  const plays = going && !clock.waits;

  /* ---- What is looked at --------------------------------------------------- */
  const [chosen, setChosen] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const [focus, setFocus] = useState<Focus | null>(null);
  useEffect(() => {
    const box = root.current!;
    const watch = new ResizeObserver(() => {
      if (box.clientWidth) setDocked(box.clientWidth >= DOCK);
    });
    watch.observe(box);
    // It is kept in the page while another one is shown.
    const eye = new IntersectionObserver(([part]) => {
      if (part.isIntersecting) readScores();
    });
    eye.observe(box);
    return () => {
      watch.disconnect();
      eye.disconnect();
    };
  }, [readScores]);
  const inspect = (step: number) => {
    setChosen(step);
    if (!docked) setOpen(true);
  };
  const looked = Math.min(chosen ?? said.last, play.steps.length - 1);
  const start = (id: string) => {
    setTask(id);
    setChanges({ breaks: {}, given: {} });
    setChosen(null);
    setFocus(null);
  };
  const follow = (next: Run | null) => {
    if (next?.id !== run?.id) {
      setChosen(null);
      setFocus(null);
    }
    setRun(next);
  };

  /* ---- The reader's word ---------------------------------------------------- */
  const [asked, setAsked] = useState(false);
  const approve = () => {
    if (!run) return clock.pass();
    setAsked(true);
    void ask<Run>(`/api/runs/${run.id}`, { action: "approve" })
      .then(setRun)
      .catch(() => undefined)
      .finally(() => setAsked(false));
  };

  /* ---- The words -------------------------------------------------------------- */
  const headline = headlineOf(play, said);
  const [[most, many] = [undefined, 0]] = mostDone(play);
  const { alone, together } = savedBy(play);
  const less = Math.round((1 - together / Math.max(1, alone)) * 100);
  const whole = play.steps.reduce((sum, { acts }) => sum + acts.length, 0);
  const router = () => {
    setOpen(false);
    onNavigate("router");
  };
  const card = (
    <MissionInspector
      {...{ play, settings }}
      moment={said}
      step={looked}
      steering={
        run
          ? null
          : {
              ...changes,
              onBreak(id, broken) {
                const i = play.steps.findIndex((step) => step.id === id);
                const { is, acts } = said.steps[i];
                // At once where it runs, else in the middle of it.
                const when =
                  is === "running"
                    ? acts
                    : Math.ceil(play.steps[i].acts.length / 2);
                // What is done is seen again from its beginning, to see it
                // break.
                if (broken && is === "done")
                  clock.again(play.steps[i].start / play.total);
                setChosen(i);
                setChanges(({ given, breaks: { [id]: _, ...rest } }) => ({
                  given,
                  breaks: broken ? { ...rest, [id]: when } : rest,
                }));
              },
              onGive: (id, model) =>
                setChanges(({ breaks, given: { [id]: _, ...rest } }) => ({
                  breaks,
                  given: model ? { ...rest, [id]: model } : rest,
                })),
            }
      }
      onStep={setChosen}
      onRouter={router}
    />
  );

  return (
    <div
      className="agents agent-monitor"
      data-testid="agent-monitor"
      data-running={plays || live || undefined}
      data-docked={docked || undefined}
      ref={root}
    >
      <section className="mission-command" aria-label="The job">
        {run ? (
          <p className="mission-asked">{play.goal}</p>
        ) : (
          <div role="group" aria-label="Which job">
            {tasks.map((one) => (
              <button
                key={one.id}
                aria-pressed={one.id === task}
                onClick={() => start(one.id)}
              >
                {one.name}
              </button>
            ))}
          </div>
        )}
        <div className="mission-way">
          {!run && (
            <div role="group" aria-label="How to choose the models">
              {(["best", "value"] as const).map((mode) => (
                <button
                  key={mode}
                  aria-pressed={settings.rule.mode === mode}
                  onClick={() => choose({ ...settings.rule, mode })}
                >
                  {ruleWords[mode]}
                </button>
              ))}
            </div>
          )}
          <p>
            {companies.map((maker) => (
              <CompanyMark key={maker} provider={maker} size={22} />
            ))}
            <span>
              {companies.length}{" "}
              {companies.length === 1 ? "company" : "companies"}
            </span>
          </p>
        </div>
        <p
          className="mission-headline"
          aria-live="polite"
          style={{ "--letters": headline.length } as CSSProperties}
        >
          <span key={headline}>{headline}</span>
        </p>
        <ol className="mission-steps" aria-label="The steps">
          {play.steps.map((step, i) => {
            const { is, acts } = said.steps[i];
            return (
              <li key={step.id}>
                <button
                  aria-label={`Step ${i + 1}: ${step.title}, ${is}`}
                  aria-current={looked === i ? "step" : undefined}
                  data-is={is}
                  style={
                    {
                      "--ink": inkOf(step.agent),
                      "--done":
                        is === "done"
                          ? 1
                          : acts / Math.max(1, step.acts.length),
                    } as CSSProperties
                  }
                  onClick={() => inspect(i)}
                />
              </li>
            );
          })}
        </ol>
      </section>

      <section className="mission-flight" aria-label="The map">
        <div className="mission-map">
          <MissionMap
            ref={map}
            play={play}
            hand={clock.hand}
            chosen={chosen}
            label={`The map of the job: ${play.steps.length} steps by ${play.agents.length} agents and you. The buttons above open each step.`}
            onStep={inspect}
            onSeen={() => setNear(true)}
          />
        </div>
        {docked && (
          <aside className="mission-dockside" aria-label="The step">
            {card}
            {chosen !== null && (
              <button className="cs-hex" onClick={() => setChosen(null)}>
                <Crosshair size={16} aria-hidden="true" /> Follow the work
              </button>
            )}
          </aside>
        )}
      </section>

      {!run && (
        <MissionCost
          {...{ task, settings }}
          agents={play.agents}
          onRule={choose}
        />
      )}

      <div className="mission-pair">
        <section className="mission-team" aria-label="Who does what">
          <h2>
            {most
              ? `Mostly they ${actWords[most][1].toLowerCase()}: ${many} of ${whole}.`
              : "Nothing done yet."}
          </h2>
          <div
            className="mission-who"
            role="group"
            aria-label="Follow one agent"
          >
            {play.agents.map((name, agent) => (
              <button
                key={name}
                aria-pressed={focus?.agent === agent}
                style={{ "--ink": inkOf(agent) } as CSSProperties}
                onClick={() =>
                  setFocus(focus?.agent === agent ? null : { agent })
                }
              >
                {name}
              </button>
            ))}
          </div>
          <TeamGraph
            ref={team}
            {...{ play, focus }}
            hand={clock.hand}
            label={`${mostDone(play)
              .map(([kind, n]) => `${actWords[kind][1]}: ${n}`)
              .join(", ")}`}
            onFocus={setFocus}
          />
        </section>
        <section className="mission-room" aria-label="The room">
          <h2>What they hand over.</h2>
          <MissionRoom
            {...{ play, asked }}
            moment={said}
            now={now.current}
            onApprove={approve}
            onStep={inspect}
          />
        </section>
      </div>

      <section className="mission-time" aria-label="The time" ref={lanes}>
        <h2>
          {less > 0
            ? `Side by side, ${less}% less time.`
            : "Every step waits for the last."}
        </h2>
        <RunLedger {...{ play, chosen }} moment={said} onStep={inspect} />
      </section>

      <MissionSetup
        {...{ play, local, task, run }}
        onTask={start}
        onRun={follow}
        onExport={() =>
          downloadFile(
            "unibench-plan.json",
            JSON.stringify(planFile(play, said, Boolean(run)), null, 2),
            "application/json",
          )
        }
        onRouter={router}
      />

      <div className="mission-clock">
        <button
          className="cs-hex agents-play"
          aria-label={plays ? "Stop" : "Play"}
          disabled={live}
          onClick={clock.toggle}
        >
          {plays ? <Pause size={18} /> : <PlayIcon size={18} />}
        </button>
        <div className="agents-line">
          <input
            ref={clock.slider}
            type="range"
            min={0}
            max={1000}
            defaultValue={0}
            disabled={live}
            aria-label="How far the job has come"
            aria-valuetext={`${said.finished} of ${play.steps.length} steps done`}
            onChange={(event) => clock.go(Number(event.target.value) / 1000)}
          />
          <p>
            <strong>
              {said.finished} of {play.steps.length}
            </strong>{" "}
            {run ? "Real run" : "Rehearsal"}
          </p>
        </div>
        {waits ? (
          <button
            className="cs-button primary agents-yes"
            disabled={asked}
            onClick={approve}
          >
            <Check size={17} aria-hidden="true" /> Approve
          </button>
        ) : (
          !live && (
            <button
              className="cs-hex mission-speed"
              aria-label={`Speed: ${SPEEDS[speed]} times`}
              onClick={() => setSpeed((speed + 1) % SPEEDS.length)}
            >
              {SPEEDS[speed]}×
            </button>
          )
        )}
      </div>

      {!docked && (
        <MonitorDialog
          open={open}
          title={play.steps[looked].title}
          onClose={() => {
            setOpen(false);
            setChosen(null);
          }}
          className="mission-detail-sheet"
        >
          {card}
        </MonitorDialog>
      )}
      {shown.end && !run && (
        <p className="sr-only" role="status">
          The rehearsal is over.
        </p>
      )}
    </div>
  );
}
