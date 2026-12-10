import {
  forwardRef,
  memo,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUpRight,
  FileText,
  GitBranch,
  ListChecks,
} from "lucide-react";
import type {
  PlanStep,
  RouteCandidate,
  RoutingMode,
  StepRoute,
  StepRun,
  TaskPlan,
} from "../../lib/taskPlan";
import type { ScoreSource } from "../../lib/modelScores";
import {
  frontierModelById,
  scoreBenchmarkById,
  scoreObservations,
} from "../../lib/modelScores";
import {
  cellState,
  cellStateLabel,
  cohortIndex,
  cohortKey,
  competitionRank,
  scaleFor,
} from "../../lib/cohort";
import { formatDay } from "../../lib/modelCardLayout";
import { prefersReducedMotion, useSlidingIndicator } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import { CohortChart } from "../evidence/CohortChart";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { RankMark } from "../evidence/RankMark";
import { UnitGlyph, unitWords } from "../evidence/UnitGlyph";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { stepStateWords } from "./MissionGraph";

export type InspectorTab = "step" | "routing" | "evidence";

const costFormat = new Intl.NumberFormat("en-US", {
  minimumSignificantDigits: 3,
  maximumSignificantDigits: 3,
});
/** A scenario cost to three significant figures ("$0.0560"), or "Unpriced". */
export const formatScenarioCost = (value: number | null) =>
  value === null ? "Unpriced" : `$${costFormat.format(value)}`;

const nameOf = (id: string) => frontierModelById.get(id)?.name ?? id;
// Every exact (report, evaluation) cohort, built once: a rank is always read
// inside its own cohort, never across two.
const cohorts = cohortIndex(scoreObservations);
const providerOf = (id: string) => frontierModelById.get(id)?.provider ?? "";

/** Why a candidate is or is not the route, in words. */
function standingWords(c: RouteCandidate, route: StepRoute) {
  const name = route.deciding?.benchmark.name ?? "this evaluation";
  switch (c.standing) {
    case "routed":
      return route.tieBrokenByName ? "Route · =1, tie broken by name" : "Route";
    case "eligible":
      return route.mode === "capability"
        ? "Also rank 1 · tie broken by name"
        : `Within rank ${route.k} · costs more`;
    case "not-first":
      return `Rank ${c.rank!.position} · capability routes rank 1`;
    case "outside-k":
      return `Outside rank ${route.k}`;
    case "unpriced":
      return `Rank ${c.rank!.position} · unpriced scenario`;
    case "no-number":
      return `No numeric value · ${cellStateLabel(cellState(c.cell!), c.cell!.displayValue)}`;
    default:
      return route.deciding
        ? `Not in ${name}`
        : route.state === "no-evidence"
          ? "NO COMPARATIVE EVIDENCE"
          : "No evaluation chosen yet";
  }
}

/**
 * Whether the scrolling view `panel` holds more below what it shows. The
 * docked and sheet views scroll inside a fixed height; while they do, the
 * view fades at its foot and says so in words under it (MO-8), so nothing
 * is ever cut at that edge without a sign.
 */
function useMoreBelow(
  find: () => HTMLElement | null | undefined,
  scrolls: boolean,
  key: string,
  button: { current: HTMLElement | null },
) {
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const panel = find();
    if (!panel || !scrolls) {
      setMore(false);
      return;
    }
    const read = () => {
      const next =
        panel.scrollHeight - panel.scrollTop - panel.clientHeight > 4;
      // The words leave once the end is reached. If they held focus (a
      // keyboard reader pressing them on to the end), focus moves to the
      // view itself, where it stays scrolled, before they go: it is never
      // dropped to the page, and in the sheet it stays inside the dialog.
      // The next Tab then walks the view's own controls.
      if (!next && button.current && document.activeElement === button.current)
        panel.focus({ preventScroll: true });
      setMore(next);
    };
    read();
    panel.addEventListener("scroll", read, { passive: true });
    // The view's own height and its content's (a disclosure opening, a
    // longer step, web fonts arriving) both change what is left below.
    const observer = new ResizeObserver(read);
    observer.observe(panel);
    for (const child of panel.children) observer.observe(child);
    return () => {
      panel.removeEventListener("scroll", read);
      observer.disconnect();
    };
    // `find` reads refs, which are current by now; the key says when.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrolls, key]);
  return more;
}

/** "Agents' Last Exam · % ↑ · report [date]": the deciding evaluation named once. */
function DecidingHead({
  route,
  source,
  declared,
  skipped,
  ownOnly,
}: {
  route: StepRoute;
  source?: ScoreSource;
  declared: number;
  /** Names of the declared evaluations before the one that decided. */
  skipped: string[];
  /** The publisher, when every model with a number here is its own. */
  ownOnly: string | null;
}) {
  const b = route.deciding!.benchmark;
  return (
    <div className="routing-head">
      <span className="monitor-kicker">Deciding evaluation</span>
      <p className="routing-evaluation">
        <UnitGlyph unit={b.unit} direction={b.direction} hang />
        <span data-verbatim>{b.name}</span>
      </p>
      <p className="routing-scope">
        {b.unit} · {b.direction === "higher" ? "higher" : "lower"} is better ·{" "}
        {source?.name ?? route.sourceId} ·{" "}
        {source?.publishedAt ? formatDay(source.publishedAt) : "Undated"}
      </p>
      {route.deciding!.rationale && (
        <p className="routing-rationale">{route.deciding!.rationale}</p>
      )}
      {ownOnly && (
        <p className="routing-rationale">
          Every model with a number here is {ownOnly}'s own: this rank compares{" "}
          {ownOnly}'s models only.
        </p>
      )}
      <p className="routing-scope">
        {route.deciding!.chosen
          ? "Your choice: this report holds none of the evaluations the step declares."
          : route.deciding!.entry === 0
            ? `The step's first declared choice, of ${declared}.`
            : `The step's declared choice ${route.deciding!.entry! + 1} of ${declared}: this report has no ${skipped.join(" or ")} with two or more numbers.`}
      </p>
    </div>
  );
}

const MissionInspectorView = forwardRef<
  HTMLHeadingElement,
  {
    plan: TaskPlan;
    step: PlanStep;
    state: StepRun;
    route: StepRoute;
    selectedCandidate?: RouteCandidate;
    source?: ScoreSource;
    publisher: string | null;
    mode: RoutingMode;
    advancing: boolean;
    tab: InspectorTab;
    presentation: "dock" | "inline" | "sheet";
    /** Routing inputs are locked while the run has attempts. */
    locked: boolean;
    onTab: (tab: InspectorTab) => void;
    onStep: (id: string) => void;
    onCandidate: (id: string) => void;
    onChoose: (benchmarkId: string) => void;
  }
>(function MissionInspector(
  {
    plan,
    step,
    state,
    route,
    selectedCandidate,
    source,
    publisher,
    mode,
    advancing,
    tab,
    presentation,
    locked,
    onTab,
    onStep,
    onCandidate,
    onChoose,
  },
  headingRef,
) {
  const scope = useId();
  const tabList = useRef<HTMLDivElement>(null);
  // The open view, for the edge fade and its words.
  const panels = useRef<Partial<Record<InspectorTab, HTMLElement | null>>>({});
  const panelRefs = useRef(
    Object.fromEntries(
      (["step", "routing", "evidence"] as InspectorTab[]).map((id) => [
        id,
        (el: HTMLElement | null) => {
          panels.current[id] = el;
        },
      ]),
    ) as Record<InspectorTab, (el: HTMLElement | null) => void>,
  );
  const moreButton = useRef<HTMLButtonElement>(null);
  const more = useMoreBelow(
    () => panels.current[tab],
    presentation !== "inline",
    `${tab}|${step.id}|${selectedCandidate?.model.id ?? ""}|${route.state}`,
    moreButton,
  );
  // One underline slides between the inspector views.
  useSlidingIndicator(tabList, '[aria-selected="true"]', tab);
  // The same lineage the graph highlights, in words: what this step waits
  // on (Depends on) and what waits on it (Unblocks).
  const dependents = plan.steps.filter((s) => s.dependsOn.includes(step.id));
  const tabs: { id: InspectorTab; label: string; icon: typeof ListChecks }[] = [
    { id: "step", label: "Step", icon: ListChecks },
    { id: "routing", label: "Routing", icon: GitBranch },
    { id: "evidence", label: "Evidence", icon: FileText },
  ];
  const routed = route.routed;
  const own = (provider: string) =>
    publisher && publisher === provider ? publisher : null;
  const reportDate = source?.publishedAt
    ? formatDay(source.publishedAt)
    : "Undated";
  // Any ranked cell's entry carries the whole deciding cohort.
  const chartRank = route.deciding
    ? (route.candidates.find((c) => c.rank)?.rank ?? null)
    : null;
  const chartScale =
    route.deciding && chartRank
      ? scaleFor(
          route.deciding.benchmark.unit,
          route.deciding.benchmark.direction,
          chartRank.cohort.map((c) => c.value),
        )
      : null;
  const index = plan.steps.indexOf(step);
  // A cohort whose numbers are all the publisher's own models compares that
  // publisher with itself; the route says so beside its rank.
  const ownOnly =
    publisher &&
    chartRank &&
    chartRank.cohort.every((cell) => providerOf(cell.modelId) === publisher)
      ? publisher
      : null;

  const choose = route.options.length > 0 && !route.deciding && (
    <div className="routing-choice">
      <p>
        <strong>No declared evaluation in this report · choose one</strong>
      </p>
      <label>
        Deciding evaluation for this step
        <select
          value=""
          disabled={locked}
          onChange={(event) => onChoose(event.target.value)}
        >
          <option value="" disabled>
            Choose an evaluation
          </option>
          {route.options.map((option) => (
            <option key={option.benchmarkId} value={option.benchmarkId}>
              {option.name} · n = {option.numeric}
              {option.cells > option.numeric
                ? ` (${option.cells - option.numeric} without a number)`
                : ""}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const routeCard = (
    <div className="step-route-card" data-state={route.state}>
      <span className="monitor-kicker">Assigned from evidence</span>
      {routed && route.deciding ? (
        <>
          <div className="step-route-model">
            <CompanyMark provider={routed.model.provider} size={24} />
            <strong>{routed.model.name}</strong>
          </div>
          <div className="step-route-rank">
            <RankMark
              rank={routed.rank}
              ownProvider={own(routed.model.provider)}
            />
            {route.tieBrokenByName && (
              <span className="ev-chip">tie broken by name</span>
            )}
          </div>
          <p className="step-route-value">
            <UnitGlyph
              unit={route.deciding.benchmark.unit}
              direction={route.deciding.benchmark.direction}
            />
            <strong className="step-route-figure">
              {routed.cell?.displayValue}
            </strong>
            <span>
              in <span data-verbatim>{route.deciding.benchmark.name}</span>
            </span>
          </p>
          {ownOnly && (
            <p className="step-route-note">
              Only {ownOnly}'s own models have a number here.
            </p>
          )}
          <p className="step-route-source">
            {source?.name} · {reportDate}
            {route.mode === "value" && (
              <> · {formatScenarioCost(routed.cost)} per step</>
            )}
          </p>
        </>
      ) : route.state === "choose" ? (
        choose
      ) : route.state === "no-route" ? (
        <p className="step-route-empty">
          No eligible candidate: every model at rank {route.k} or better in{" "}
          {route.deciding?.benchmark.name} needs a scenario rate.
        </p>
      ) : (
        <p className="step-route-empty">
          <span className="routing-state">NO COMPARATIVE EVIDENCE</span> This
          report has no evaluation in this step's domains with two or more
          numbers.
        </p>
      )}
      {route.state !== "choose" && (
        <button type="button" onClick={() => onTab("routing")}>
          Why this model? <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  // The step's claim: the route card leads the docked and sheet views, so
  // it is in view on arrival; inline, it sits beside the contract.
  const routeColumn = (
    <div className="step-route-column">
      {routeCard}
      <div
        className="step-domain-tags"
        role="group"
        aria-label="Routing domains"
      >
        {step.domains.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
    </div>
  );

  return (
    <div className="mission-inspector" data-presentation={presentation}>
      <header className="mission-inspector-heading">
        {presentation !== "sheet" && (
          <h2 className="monitor-heading" ref={headingRef} tabIndex={-1}>
            Step details
          </h2>
        )}
        <span className="mission-inspector-meta">
          <span>
            Step {index + 1} of {plan.steps.length}
          </span>
          <span className={`step-status ${state.status}`}>
            {stepStateWords(state, advancing)}
          </span>
        </span>
        <h3>{step.title}</h3>
      </header>
      <div
        className="inspector-tabs has-sliding-indicator"
        data-indicator-style="underline"
        role="tablist"
        aria-label="Mission inspector views"
        ref={tabList}
      >
        {tabs.map(({ id, label, icon: Icon }, i) => (
          <button
            type="button"
            key={id}
            id={`${scope}-${id}-tab`}
            role="tab"
            aria-selected={tab === id}
            aria-controls={`${scope}-${id}-panel`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => onTab(id)}
            onKeyDown={(event) => {
              const target =
                event.key === "ArrowRight"
                  ? (i + 1) % tabs.length
                  : event.key === "ArrowLeft"
                    ? (i + tabs.length - 1) % tabs.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? tabs.length - 1
                        : null;
              if (target !== null) {
                event.preventDefault();
                onTab(tabs[target].id);
                document
                  .getElementById(`${scope}-${tabs[target].id}-tab`)
                  ?.focus();
              }
            }}
          >
            <Icon size={14} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <section
        id={`${scope}-step-panel`}
        role="tabpanel"
        aria-labelledby={`${scope}-step-tab`}
        className="inspector-panel mission-step-inspector"
        hidden={tab !== "step"}
        tabIndex={0}
        ref={panelRefs.current.step}
        data-more={(tab === "step" && more) || undefined}
      >
        {presentation !== "inline" && routeColumn}
        <div className="step-contract-column">
          <p className="step-task">{step.task}</p>
          <dl className="step-contract">
            <div>
              <dt>Deliverable</dt>
              <dd>{step.output}</dd>
            </div>
            <div>
              <dt>Acceptance</dt>
              <dd>{step.acceptance}</dd>
            </div>
            <div>
              <dt>Depends on</dt>
              <dd>
                {step.dependsOn.length
                  ? step.dependsOn.map((id) => (
                      <button
                        type="button"
                        className="dependency-link"
                        key={id}
                        onClick={() => onStep(id)}
                      >
                        {plan.steps.find((s) => s.id === id)?.title}
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </button>
                    ))
                  : "Entry point · no dependencies"}
              </dd>
            </div>
            <div>
              <dt>Unblocks</dt>
              <dd>
                {dependents.length
                  ? dependents.map((dependent) => (
                      <button
                        type="button"
                        className="dependency-link"
                        key={dependent.id}
                        onClick={() => onStep(dependent.id)}
                      >
                        {dependent.title}
                        <ArrowDownRight size={12} aria-hidden="true" />
                      </button>
                    ))
                  : "Final step · nothing depends on it"}
              </dd>
            </div>
            <div>
              <dt>Simulated attempts</dt>
              <dd>
                {state.attempts}
                <span>
                  {state.status === "running"
                    ? ` · ${stepStateWords(state, advancing)}`
                    : ""}
                </span>
              </dd>
            </div>
          </dl>
        </div>
        {presentation === "inline" && routeColumn}
      </section>
      <section
        id={`${scope}-routing-panel`}
        role="tabpanel"
        aria-labelledby={`${scope}-routing-tab`}
        className="inspector-panel mission-candidates"
        hidden={tab !== "routing"}
        tabIndex={0}
        ref={panelRefs.current.routing}
        data-more={(tab === "routing" && more) || undefined}
      >
        {route.deciding ? (
          <DecidingHead
            route={route}
            source={source}
            declared={step.decidingEvaluations.length}
            skipped={step.decidingEvaluations
              .slice(0, route.deciding.entry ?? 0)
              .map((entry) => entry.rationale.split(":")[0])}
            ownOnly={ownOnly}
          />
        ) : route.state === "choose" ? (
          choose
        ) : (
          <p className="routing-empty">
            <span className="routing-state">NO COMPARATIVE EVIDENCE</span>
            This report has no evaluation in this step's domains (
            {step.domains.join(", ")}) with two or more numbers, so no model can
            be routed from it.
          </p>
        )}
        <details className="routing-method">
          <summary>How this step is routed</summary>
          <p>
            The step declares its evaluations in order. The first one this
            report holds with at least two numbers decides; evaluations are
            never pooled, averaged or combined, even when their names match.
            Ranks are standard competition ranks inside that one report and
            evaluation, in its own direction.
          </p>
          <p>
            {mode === "value"
              ? `Value routes the cheapest priced model at rank ${route.k} or better; unpriced models stay listed and ineligible.`
              : "Capability routes the model at rank 1; a tie goes to the first by name, and says so."}{" "}
            A rank is not measured task success.
          </p>
          {route.deciding && !route.deciding.chosen && (
            <ol className="routing-declared">
              {step.decidingEvaluations.map((entry, i) => (
                <li
                  key={i}
                  data-current={i === route.deciding!.entry || undefined}
                >
                  {entry.rationale}
                </li>
              ))}
            </ol>
          )}
        </details>
        {chartRank && chartScale && (
          <div className="routing-cohort">
            <CohortChart
              rank={chartRank}
              scale={chartScale}
              currentModelId={routed?.model.id ?? ""}
              providerOf={providerOf}
              nameOf={nameOf}
            />
          </div>
        )}
        {route.candidates.length > 0 && (
          <>
            <div className="inspector-section-meta">
              <strong>
                {route.candidates.filter((c) => c.eligible).length} eligible
              </strong>
              <span>
                {route.candidates.length}{" "}
                {route.candidates.length === 1 ? "model" : "models"} with
                evidence in this step's domains
              </span>
            </div>
            <ul className="candidate-list">
              {route.candidates.map((candidate) => {
                const describe = `${scope}-${candidate.model.id}-about`;
                const numeric = Boolean(candidate.rank);
                return (
                  <li key={candidate.model.id}>
                    <button
                      type="button"
                      className={`candidate-row ${selectedCandidate?.model.id === candidate.model.id ? "selected" : ""}`}
                      data-standing={candidate.standing}
                      onClick={() => onCandidate(candidate.model.id)}
                      aria-label={`Inspect evidence for ${candidate.model.name}`}
                      aria-describedby={describe}
                    >
                      <span className="candidate-row-main">
                        <span className="candidate-rank">
                          {candidate.rank
                            ? candidate.rank.label.replace(/ of \d+$/, "")
                            : "—"}
                        </span>
                        <CompanyMark
                          provider={candidate.model.provider}
                          size={20}
                        />
                        <span className="candidate-name">
                          {candidate.model.name}
                        </span>
                        <span className="candidate-value">
                          {numeric ? (
                            candidate.cell?.displayValue
                          ) : candidate.cell ? (
                            <EvidenceMark
                              state={cellState(candidate.cell)}
                              size={12}
                            />
                          ) : null}
                        </span>
                      </span>
                      <span className="candidate-row-footer">
                        <span className="candidate-standing">
                          {standingWords(candidate, route)}
                        </span>
                        <span>{formatScenarioCost(candidate.cost)} / step</span>
                      </span>
                      {(own(candidate.model.provider) ||
                        candidate.conditionsDiffer) && (
                        <span className="candidate-chips">
                          {candidate.conditionsDiffer && (
                            <span className="ev-chip">Conditions differ</span>
                          )}
                          {own(candidate.model.provider) && (
                            <span className="ev-chip ev-chip-publisher">
                              Report by {own(candidate.model.provider)}
                            </span>
                          )}
                        </span>
                      )}
                    </button>
                    <span id={describe} className="sr-only">
                      {candidate.rank && route.deciding
                        ? `Rank ${candidate.rank.label} in ${route.deciding.benchmark.name}, ${unitWords(route.deciding.benchmark.unit, route.deciding.benchmark.direction)}, ${source?.name}. `
                        : ""}
                      {standingWords(candidate, route)}.{" "}
                      {candidate.conditionsDiffer
                        ? "This report lists it more than once in this evaluation; conditions differ. "
                        : ""}
                      Scenario cost {formatScenarioCost(candidate.cost)} per
                      step.
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="monitor-fine">
              Select a candidate to inspect every original source cell.
            </p>
          </>
        )}
      </section>
      <section
        id={`${scope}-evidence-panel`}
        role="tabpanel"
        aria-labelledby={`${scope}-evidence-tab`}
        className="inspector-panel mission-evidence"
        hidden={tab !== "evidence"}
        tabIndex={0}
        ref={panelRefs.current.evidence}
        data-more={(tab === "evidence" && more) || undefined}
      >
        {selectedCandidate ? (
          <>
            <div className="evidence-model">
              <CompanyMark
                provider={selectedCandidate.model.provider}
                size={24}
              />
              <ModelCardLink modelId={selectedCandidate.model.id} shared>
                {selectedCandidate.model.name}
              </ModelCardLink>
            </div>
            <div className="inspector-section-meta">
              <span>
                {selectedCandidate.evidence.length}{" "}
                {selectedCandidate.evidence.length === 1 ? "cell" : "cells"} in
                this step's domains · {source?.name} · {reportDate}
              </span>
              {source && (
                <a href={source.url} target="_blank" rel="noreferrer">
                  Source report
                  <span className="sr-only"> (opens in a new tab)</span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              )}
            </div>
            <p className="monitor-fine">
              Values as the report printed them, in their own units. Each rank
              compares this model only with the other models in the same report
              and evaluation.
            </p>
            <div className="evidence-cell-list">
              {selectedCandidate.evidence.length ? (
                selectedCandidate.evidence.map((observation) => {
                  const benchmark = scoreBenchmarkById.get(
                    observation.benchmarkId,
                  );
                  const kind = cellState(observation);
                  const rank = benchmark
                    ? competitionRank(
                        observation,
                        cohorts.get(
                          cohortKey(
                            observation.sourceId,
                            observation.benchmarkId,
                          ),
                        ) ?? [],
                        benchmark,
                        nameOf,
                      )
                    : null;
                  return (
                    <article
                      key={observation.id}
                      className="evidence-cell"
                      data-state={kind}
                      data-deciding={
                        observation.benchmarkId ===
                          route.deciding?.benchmark.id || undefined
                      }
                    >
                      <h4>
                        {benchmark && (
                          <UnitGlyph
                            unit={benchmark.unit}
                            direction={benchmark.direction}
                            hang
                          />
                        )}
                        <span data-verbatim>
                          {benchmark?.name || observation.benchmarkId}
                        </span>
                      </h4>
                      {observation.benchmarkId ===
                        route.deciding?.benchmark.id && (
                        <span className="evidence-deciding">
                          Decides this step
                        </span>
                      )}
                      <div className="evidence-cell-value">
                        {kind === "numeric" ? (
                          <strong className="evidence-value">
                            {observation.displayValue}
                          </strong>
                        ) : (
                          <span className="evidence-missing">
                            <EvidenceMark state={kind} size={12} />
                            <span>
                              No numeric value ·{" "}
                              {cellStateLabel(kind, observation.displayValue)}
                            </span>
                            {kind !== "not-applicable" && (
                              <span className="evidence-verbatim">
                                printed as “{observation.displayValue}”
                              </span>
                            )}
                          </span>
                        )}
                        <RankMark
                          rank={rank}
                          ownProvider={own(selectedCandidate.model.provider)}
                        />
                      </div>
                      <p>
                        {observation.date
                          ? formatDay(observation.date)
                          : "Undated"}
                      </p>
                      <details>
                        <summary>Inspect source conditions</summary>
                        <p>{observation.conditions}</p>
                        <dl>
                          <div>
                            <dt>Source model label</dt>
                            <dd>
                              {observation.reportedModelLabel ||
                                selectedCandidate.model.name}
                            </dd>
                          </div>
                          <div>
                            <dt>Observation ID</dt>
                            <dd>
                              <code>{observation.id}</code>
                            </dd>
                          </div>
                        </dl>
                      </details>
                    </article>
                  );
                })
              ) : (
                <p className="monitor-fine">
                  No source observations in this step’s routing domains.
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="monitor-fine">
            This report has no model with a result in this step's domains.
          </p>
        )}
      </section>
      {more && (
        <button
          ref={moreButton}
          type="button"
          className="inspector-more"
          onClick={() => {
            const panel = panels.current[tab];
            panel?.scrollBy({
              top: panel.clientHeight * 0.8,
              behavior: prefersReducedMotion() ? "auto" : "smooth",
            });
          }}
        >
          More below <ArrowDown size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
});

/*
 * Memoised: the simulation re-renders the monitor on every 900ms tick, and
 * the step details (the largest tree on the page) change only when their
 * own step, route, tab or lock does. AgentMonitor passes stable callbacks,
 * and a tick keeps the object of every step it does not touch.
 */
export const MissionInspector = memo(MissionInspectorView);
