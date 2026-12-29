/*
 * What the models of a time range can do. The reader picks the range (the
 * recent models by default), and everything under it answers for exactly
 * those models: one skill large, on the days they came out, and every skill
 * small. Loaded on its own, with the release ledger it draws.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowUpRight, FileText, X } from "lucide-react";
import ledgerIndex from "../../../data/releases/ledger-index.json";
import { safeUrl } from "../../lib/catalog";
import { baseName, marksIn, modelsIn, skillsIn } from "../../lib/capability";
import type { Mark, Pair, Skill } from "../../lib/capability";
import { frontierModelById, scoreObservations } from "../../lib/modelScores";
import type { ScoreObservation } from "../../lib/modelScores";
import {
  EARLIEST,
  PRESETS,
  pace,
  presetOf,
  presetRange,
  rangeWords,
  recentWords,
  releaseWords,
  releasedOn,
} from "../../lib/modelRange";
import type { ModelRange as Range } from "../../lib/modelRange";
import { middleOf } from "../../lib/releasePace";
import { decodeLedgerIndex } from "../../lib/releases";
import { shortDate } from "../../lib/overview";
import { CompanyMark } from "../CompanyMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { CapabilityChart } from "./CapabilityChart";
import { ReleaseStrip } from "./ReleaseStrip";
import type { Release } from "./ReleaseStrip";
import "./model-range.css";

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const releases: (Release & { name: string })[] = (() => {
  const scored = new Set(
    scoreObservations.filter((o) => o.value !== null).map((o) => o.modelId),
  );
  type Raw = Parameters<typeof decodeLedgerIndex>[0];
  return decodeLedgerIndex(ledgerIndex as unknown as Raw)
    .entries.flatMap((e) =>
      e.placementCheck === "confirmed" && e.placementDate
        ? [
            {
              id: e.id,
              name: e.name,
              day: middleOf(e.placementDate),
              scored: scored.has(e.id),
            },
          ]
        : [],
    )
    .filter((r) => r.day >= EARLIEST)
    .sort((a, b) => Number(b.scored) - Number(a.scored) || a.day - b.day);
})();
const LAST = Math.max(...releases.map((r) => r.day));

/** The width an element has, kept up to date. */
function useWidth(): [number, (node: HTMLElement | null) => void] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [width, setNode];
}

const byScore = (pair: Pair, marks: readonly Mark[]) =>
  [...marks].sort(
    (a, b) =>
      (pair.test.direction === "lower" ? 1 : -1) * (a.value - b.value) ||
      a.name.localeCompare(b.name),
  );
const reportWords = (pair: Pair) =>
  pair.report.publishedAt
    ? `${pair.report.name}, ${shortDate(pair.report.publishedAt, true)}`
    : pair.report.name;
const directionWords = ({ test }: Pair) =>
  `${test.unit === "%" ? "Percent" : test.unit.charAt(0).toUpperCase() + test.unit.slice(1)}, ${test.direction === "lower" ? "lower" : "higher"} is better`;

/** A skill's tests under the reports that ran them, the fullest report first. */
const byReport = (pairs: readonly Pair[]) => {
  const reports = new Map<string, Pair[]>();
  for (const pair of pairs)
    reports.set(pair.report.name, [
      ...(reports.get(pair.report.name) ?? []),
      pair,
    ]);
  return [...reports];
};

/** The arrow stays on the line of the last word. */
function Outside({ href, children }: { href: string; children: string }) {
  const at = children.lastIndexOf(" ") + 1;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children.slice(0, at)}
      <span>
        {children.slice(at)}
        <ArrowUpRight size={14} aria-hidden="true" />
      </span>
    </a>
  );
}

export function ModelRange({
  range,
  onRange,
  onInspect,
}: {
  range: Range;
  onRange: (range: Range) => void;
  onInspect: (observation: ScoreObservation) => void;
}) {
  // While an edge is dragged only this part follows; the page follows once.
  const [draft, setDraft] = useState<Range | null>(null);
  const live = draft ?? range;
  const [skillId, setSkillId] = useState("coding");
  /** The test a reader chose for a skill; the rest open on the fullest. */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [followed, setFollowed] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [everySkill, setEverySkill] = useState(false);
  /** The chart whose whole list the reader opened. */
  const [longList, setLongList] = useState("");
  const [width, measure] = useWidth();
  const [chartWidth, measureChart] = useWidth();
  const chart = useRef<HTMLDivElement>(null);
  const setChart = useCallback((node: HTMLDivElement | null) => {
    chart.current = node;
  }, []);

  const skills = useMemo(() => skillsIn(live), [live]);
  const models = useMemo(() => modelsIn(live), [live]);
  const skill = skills.find((s) => s.id === skillId) ?? skills[0];
  const follow = (id: string) => setFollowed((now) => (now === id ? null : id));
  const lit = pointed ?? followed;
  // A model that left the range is no longer followed.
  const following =
    followed && models.some((id) => baseName(id) === baseName(followed))
      ? followed
      : null;

  /** The pair a skill opens on: chosen, else with the followed model on it. */
  const pairOf = (own: Skill): Pair =>
    own.pairs.find((p) => p.key === chosen[own.id]) ??
    own.pairs.find((p) => p.marks.some((m) => m.modelId === following)) ??
    own.pairs[0];
  const pair = skill && pairOf(skill);
  const marks = useMemo(() => (pair ? marksIn(pair, live) : []), [pair, live]);
  const ranked = pair ? byScore(pair, marks) : [];
  const listed =
    ranked.length > 8 && pair?.key !== longList ? ranked.slice(0, 6) : ranked;
  const older = pair ? pair.marks.length - marks.length : 0;

  const preset = presetOf(live);
  const inside = releases.filter((r) => r.day >= live.from && r.day <= live.to);
  const waiting = inside.filter((r) => !r.scored);
  const commit = (next: Range) => {
    setDraft(null);
    onRange(next);
  };
  const model = following ? frontierModelById.get(following) : undefined;
  const profile = following
    ? skills.filter((s) =>
        s.pairs.some((p) => p.marks.some((m) => m.modelId === following)),
      ).length
    : 0;

  return (
    <section className="mr" aria-labelledby="mr-title" ref={measure}>
      <header className="mr-head">
        <div>
          <h2 id="mr-title">
            What {preset === "recent" ? "new" : "these"} models can do
          </h2>
          <p>
            <strong>{count(models.length, "model")}</strong> with published
            scores, released {rangeWords(live)}.
          </p>
        </div>
        <div className="mr-presets" role="group" aria-label="Release dates">
          {PRESETS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={preset === id}
              onClick={() => commit(presetRange(id))}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {width > 0 && (
        <ReleaseStrip
          releases={releases}
          range={live}
          last={LAST}
          width={width}
          onChange={setDraft}
          onDone={commit}
        />
      )}
      <div className="mr-note">
        <p>
          <span>
            <i data-scored="" aria-hidden="true" /> Has scores here
          </span>
          <span>
            <i aria-hidden="true" /> None published here yet
          </span>
        </p>
        {preset === "recent" && (
          <p>
            Opens on the last {recentWords}: {pace.releases} releases, after{" "}
            {pace.before} in the {recentWords} before. The faster they come, the
            shorter this gets.
          </p>
        )}
      </div>

      {pair && skill ? (
        <>
          <div className="mr-skills" role="group" aria-label="Skill">
            {skills.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === skill.id}
                onClick={() => setSkillId(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="mr-main" ref={setChart}>
            <div className="mr-about">
              <label>
                <span className="sr-only">Test</span>
                <select
                  aria-label="Test"
                  value={pair.key}
                  onChange={(event) =>
                    setChosen((now) => ({
                      ...now,
                      [skill.id]: event.target.value,
                    }))
                  }
                >
                  {byReport(skill.pairs).map(([report, own]) => (
                    <optgroup key={report} label={report}>
                      {own.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.test.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <p>
                {directionWords(pair)}. Reported by{" "}
                {safeUrl(pair.report.url) ? (
                  <Outside href={pair.report.url}>{reportWords(pair)}</Outside>
                ) : (
                  reportWords(pair)
                )}
              </p>
            </div>
            <div className="mr-figure">
              <div className="mr-canvas" ref={measureChart}>
                {chartWidth > 0 && (
                  <CapabilityChart
                    pair={pair}
                    marks={marks}
                    range={live}
                    width={chartWidth}
                    followed={lit}
                    onFollow={follow}
                    onPoint={setPointed}
                  />
                )}
                <p className="mr-key">
                  <i aria-hidden="true" /> Best so far in this report
                  {older > 0 && `. ${count(older, "older model")} not shown`}
                  {pair.undated.length > 0 &&
                    `. No release date for ${pair.undated.join(", ")}`}
                </p>
              </div>
              <ol className="mr-list">
                {listed.map((m) => (
                  <li key={m.modelId} data-on={lit === m.modelId || undefined}>
                    <button
                      type="button"
                      onClick={() => onInspect(m.observation)}
                      onPointerEnter={(event) =>
                        event.pointerType === "mouse" && setPointed(m.modelId)
                      }
                      onPointerLeave={() => setPointed(null)}
                    >
                      <CompanyMark provider={m.provider} size={16} />
                      <span>
                        {m.name}
                        <small>{releaseWords(m.released)}</small>
                      </span>
                      <strong>{m.text}</strong>
                      <span className="sr-only">, see its source</span>
                    </button>
                  </li>
                ))}
                {listed.length < ranked.length && (
                  <li>
                    <button
                      type="button"
                      className="mr-rest"
                      onClick={() => setLongList(pair.key)}
                    >
                      {ranked.length - listed.length} more
                    </button>
                  </li>
                )}
              </ol>
            </div>
          </div>

          <div className="mr-every">
            <div className="mr-every-head">
              <h3>
                {model ? `${model.name}, skill by skill` : "Skill by skill"}
              </h3>
              {model && following ? (
                <p>
                  {model.provider}, released{" "}
                  {releaseWords(releasedOn(following)!)}. Scores in {profile} of{" "}
                  {skills.length} skills.{" "}
                  <ModelCardLink modelId={following}>
                    <FileText size={14} aria-hidden="true" /> Model card
                  </ModelCardLink>
                  <button type="button" onClick={() => setFollowed(null)}>
                    <X size={14} aria-hidden="true" /> All models
                  </button>
                </p>
              ) : (
                <p>
                  One test each, from one report. Tap a model to follow it
                  through every skill.
                </p>
              )}
            </div>
            <ul className="mr-panels" data-all={everySkill || undefined}>
              {skills.map((s) => {
                const own = pairOf(s);
                const rows = byScore(own, marksIn(own, live));
                const has = rows.findIndex((m) => m.modelId === following);
                // The followed model is always one of the five on show.
                const top =
                  has > 4 ? [...rows.slice(0, 4), rows[has]] : rows.slice(0, 5);
                const rest = rows.length - top.length;
                return (
                  <li
                    key={s.id}
                    data-current={s.id === skill.id || undefined}
                    data-without={(following && has < 0) || undefined}
                  >
                    <h4>
                      <button
                        type="button"
                        onClick={() => {
                          setSkillId(s.id);
                          chart.current?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        {s.label}
                      </button>
                    </h4>
                    <p title={`${own.test.name}, ${own.report.name}`}>
                      {following && has < 0
                        ? "No published scores for this model here yet"
                        : own.test.name}
                    </p>
                    <ol>
                      {top.map((m, i) => (
                        <li
                          key={m.modelId}
                          data-on={lit === m.modelId || undefined}
                          data-best={m.best || undefined}
                          style={
                            {
                              "--at": m.at,
                              "--i": i,
                            } as CSSProperties
                          }
                        >
                          <button
                            type="button"
                            aria-pressed={followed === m.modelId}
                            onClick={() => follow(m.modelId)}
                            onPointerEnter={(event) =>
                              event.pointerType === "mouse" &&
                              setPointed(m.modelId)
                            }
                            onPointerLeave={() => setPointed(null)}
                          >
                            <span>{m.name}</span>
                            <strong>{m.text}</strong>
                            <i
                              data-spot={
                                own.scale.kind === "range" || undefined
                              }
                              aria-hidden="true"
                            />
                          </button>
                        </li>
                      ))}
                    </ol>
                    <small>
                      {own.test.direction === "lower" && "Lower is better. "}
                      {rest > 0 && `${rest} more in the chart`}
                    </small>
                  </li>
                );
              })}
            </ul>
            {!everySkill && skills.length > 4 && (
              <button
                type="button"
                className="mr-more"
                onClick={() => setEverySkill(true)}
              >
                All {skills.length} skills
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="mr-empty">
          <h3>No published scores for this range yet</h3>
          <p>
            {waiting.length
              ? `Released in it: ${waiting
                  .slice(0, 8)
                  .map((r) => r.name)
                  .join(
                    ", ",
                  )}${waiting.length > 8 ? ` and ${waiting.length - 8} more` : ""}.`
              : "No confirmed release falls in it either."}
          </p>
          <button type="button" onClick={() => commit(presetRange("recent"))}>
            Back to the last {recentWords}
          </button>
        </div>
      )}
    </section>
  );
}
