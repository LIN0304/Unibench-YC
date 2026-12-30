import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Database,
  IdCard,
  Search,
} from "lucide-react";
import registryData from "../../lib/releaseRegistry";
import fixedSources from "../../../data/live/source-registry.json";
import { downloadFile, safeUrl } from "../../lib/catalog";
import {
  openModels as frontierModels,
  scoreBenchmarks,
  openObservations as scoreObservations,
  scoreSources,
} from "../../lib/modelScores";
import {
  KIND_ORDER,
  KIND_WORDS,
  identitySplitWords,
  kindCounts,
  missingKinds,
  noteParts,
  plural,
  releaseCoverage,
  releaseIdentities,
} from "../../lib/frontierLab";
import type {
  ReleaseRegistry,
  ReleaseRegistryEntry,
} from "../../lib/frontierLab";
import { getModelCard, identityName } from "../../lib/modelCardData";
import { formatDay } from "../../lib/modelCardLayout";
import {
  motionMs,
  prefersReducedMotion,
  useReducedMotion,
} from "../../lib/motion";
import type { ScoreDataset } from "../../lib/modelScores";
import { releaseCaptureState } from "../../lib/releaseCoverage";
import { CompanyMark } from "../CompanyMark";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { ProtocolWorkbench } from "./ProtocolWorkbench";
import { ReleaseEvidence, useSwapIn } from "./ReleaseEvidence";
import { ScenarioStudio } from "./ScenarioStudio";
import "./frontier.css";
import { makerWords } from "../../lib/makerNames";

const registry: ReleaseRegistry = registryData;
const dataset: ScoreDataset = {
  models: frontierModels,
  benchmarks: scoreBenchmarks,
  observations: scoreObservations,
  sources: scoreSources,
};
const releaseEntries = [...registry.models].sort(
  (a, b) =>
    (b.releasedAt || "").localeCompare(a.releasedAt || "") ||
    a.name.localeCompare(b.name),
);
// Dated reports newest first, then undated ones: an unknown date is never
// read as the newest.
const newestReports = [...scoreSources].sort((a, b) =>
  a.publishedAt && b.publishedAt
    ? b.publishedAt.localeCompare(a.publishedAt) || a.name.localeCompare(b.name)
    : a.publishedAt
      ? -1
      : b.publishedAt
        ? 1
        : a.name.localeCompare(b.name),
);
const allKinds = kindCounts(scoreObservations);
const nameOf = (id: string) => identityName(id) ?? id;

/**
 * What the lab says about one release, worked out once: the snapshot is
 * static, so every card, the dossier and the hero read the same facts
 * instead of filtering every cell on every render.
 *
 * `capture` is the state of a report that was retrieved for the release
 * and prints no score table (its card's own sources say so), in the words
 * Report coverage prints for it (releaseCaptureState): such a release is
 * not "without a report", and its report is named, never counted as zero.
 */
interface ReleaseFacts {
  coverage: ReturnType<typeof releaseCoverage>;
  identities: ReturnType<typeof releaseIdentities>;
  kinds: ReturnType<typeof missingKinds>;
  split: string | null;
  capture: string | null;
  retrievedReport: string | null;
}
const factsCache = new Map<string, ReleaseFacts>();
function releaseFacts(entry: ReleaseRegistryEntry): ReleaseFacts {
  const cached = factsCache.get(entry.id);
  if (cached) return cached;
  const coverage = releaseCoverage(entry, scoreObservations);
  const retrieved = (
    getModelCard(entry.scoreModelIds[0] || entry.id).card?.sources ?? []
  ).find((source) => source.status === "retrieved-no-scores");
  const state = retrieved ? releaseCaptureState(retrieved.source.name) : null;
  const facts: ReleaseFacts = {
    coverage,
    identities: releaseIdentities(entry, scoreObservations),
    kinds: missingKinds(kindCounts(coverage.rows)),
    split: identitySplitWords(entry, scoreObservations, nameOf),
    // A report whose benchmark names the catalog captured is still a
    // report with no cells here: said plainly, never "no report imported".
    capture:
      coverage.rows.length || !state
        ? null
        : state.state === "captured"
          ? "Its report holds no score cells here"
          : state.words,
    retrievedReport: retrieved ? retrieved.source.name : null,
  };
  factsCache.set(entry.id, facts);
  return facts;
}
// The newest release whose own identity has numbers: where an unscored
// release's plate points the reader.
const newestWithEvidence = releaseEntries.find(
  (entry) =>
    (releaseIdentities(entry, scoreObservations).primary?.numeric ?? 0) > 0,
);

/** A report's or release's own notes, with identifiers set as code. */
function NoteText({ text }: { text: string }) {
  return (
    <>
      {noteParts(text).map((part, index) =>
        part.code ? <code key={index}>{part.text}</code> : part.text,
      )}
    </>
  );
}

/**
 * Sections arrive in one opacity fade as they scroll in (never a
 * translation: several hold controls and sliders). A section is only
 * marked as waiting when it starts below the fold and motion is allowed,
 * so content is never hidden for an animation that will not run: reduced
 * motion releases everything at once, and focus moving into a waiting
 * section shows it immediately, without a fade.
 */
function useSectionReveal(
  root: RefObject<HTMLDivElement | null>,
  reduced: boolean,
) {
  useLayoutEffect(() => {
    const container = root.current;
    if (!container) return;
    const sections = [...container.querySelectorAll<HTMLElement>(".fl-reveal")];
    const timers = new Set<number>();
    // A fade that has played is done: it never plays again, even if the
    // motion preference is switched off and on later.
    const release = (section: HTMLElement, fade: boolean) => {
      if (section.dataset.reveal !== "pending") return;
      section.dataset.reveal = fade ? "in" : "done";
      if (!fade) return;
      const timer = window.setTimeout(
        () => {
          timers.delete(timer);
          if (section.dataset.reveal === "in") section.dataset.reveal = "done";
        },
        motionMs("--motion-continuity", 340) + 60,
      );
      timers.add(timer);
    };
    if (reduced || typeof IntersectionObserver === "undefined") {
      sections.forEach((section) => release(section, false));
      return;
    }
    for (const section of sections)
      if (
        !section.dataset.reveal &&
        container.getClientRects().length &&
        section.getBoundingClientRect().top > innerHeight
      )
        section.dataset.reveal = "pending";
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          release(entry.target as HTMLElement, !prefersReducedMotion());
          observer.unobserve(entry.target);
        }),
      { threshold: 0.02 },
    );
    sections
      .filter((section) => section.dataset.reveal === "pending")
      .forEach((section) => observer.observe(section));
    const onFocus = (event: FocusEvent) => {
      const section = (event.target as Element | null)?.closest<HTMLElement>(
        ".fl-reveal",
      );
      if (section) release(section, false);
    };
    container.addEventListener("focusin", onFocus);
    return () => {
      observer.disconnect();
      container.removeEventListener("focusin", onFocus);
      for (const timer of timers) window.clearTimeout(timer);
      sections
        .filter((section) => section.dataset.reveal === "in")
        .forEach((section) => (section.dataset.reveal = "done"));
    };
  }, [root, reduced]);
}

type Request = { id: string; revision: number } | null;

/**
 * The scanner and the scenario share the scanner's current report and
 * evaluation. That context lives here, not in the lab, so a new context
 * re-renders these two chapters only: the release registry, the hero and
 * the archive above and below them stay as they are.
 */
const AnalysisChapters = memo(function AnalysisChapters({
  requestedModel,
  requestedSource,
}: {
  requestedModel: Request;
  requestedSource: Request;
}) {
  const [context, setContext] = useState({ sourceId: "", benchmarkId: "" });
  const setSelection = useCallback(
    (sourceId: string, benchmarkId: string) =>
      setContext((current) =>
        current.sourceId === sourceId && current.benchmarkId === benchmarkId
          ? current
          : { sourceId, benchmarkId },
      ),
    [],
  );
  return (
    <>
      <ProtocolWorkbench
        dataset={dataset}
        requestedModel={requestedModel}
        requestedSource={requestedSource}
        onSelection={setSelection}
      />
      <ScenarioStudio
        dataset={dataset}
        sourceId={context.sourceId}
        benchmarkId={context.benchmarkId}
      />
    </>
  );
});

// Each report's cells by kind, counted once from the static snapshot.
const reportCounts = new Map(
  scoreSources.map((source) => {
    const rows = scoreObservations.filter((row) => row.sourceId === source.id);
    return [
      source.id,
      {
        rows: rows.length,
        kinds: kindCounts(rows),
        configurations: new Set(rows.map((row) => row.modelId)).size,
      },
    ];
  }),
);

/** The report archive: every report's own counts, newest dated first. */
const ReportArchive = memo(function ReportArchive({
  onInspect,
  onOpenSource,
}: {
  onInspect: (sourceId: string) => void;
  onOpenSource?: (sourceId: string) => void;
}) {
  const [allReports, setAllReports] = useState(false);
  return (
    <section
      className="fl-section fl-archive fl-reveal"
      id="frontier-archive"
      tabIndex={-1}
      aria-labelledby="frontier-archive-heading"
    >
      <div className="fl-section-head">
        <span className="fl-chapter-n" aria-hidden="true">
          4
        </span>
        <h2 id="frontier-archive-heading">Report archive</h2>
      </div>
      <div className="fl-section-deck">
        <p>
          Every number has a paper trail: open the original report and its
          acquisition notes. Unknown publication dates stay visible as Undated.
          Counts are of retained observations; a paired source cell can yield
          more than one.
        </p>
        <p className="fl-archive-count">
          {plural(scoreSources.length, "report")} retained
        </p>
      </div>
      <div className="fl-report-stack">
        {(allReports ? newestReports : newestReports.slice(0, 6)).map(
          (source, index) => {
            const counts = reportCounts.get(source.id)!;
            return (
              <details className="fl-report-plane" key={source.id}>
                <summary>
                  <span className="fl-report-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span>
                    <b>{source.name}</b>
                    <small>
                      {source.publishedAt
                        ? formatDay(source.publishedAt)
                        : "Undated"}{" "}
                      · acquired {formatDay(source.retrievedAt)}
                    </small>
                  </span>
                  <span className="fl-report-count">
                    <b>{counts.rows.toLocaleString("en")}</b>{" "}
                    <small>retained observations</small>
                  </span>
                  <ArrowDown size={16} aria-hidden="true" />
                </summary>
                <div className="fl-report-content">
                  <p>
                    <NoteText text={source.notes} />
                  </p>
                  <p className="fl-report-kinds">
                    {KIND_ORDER.filter(
                      (state) => state === "numeric" || counts.kinds[state] > 0,
                    ).map((state) => (
                      <span key={state}>
                        <EvidenceMark state={state} />
                        {counts.kinds[state].toLocaleString("en")}{" "}
                        {KIND_WORDS[state]}
                      </span>
                    ))}
                    <span>
                      {plural(counts.configurations, "exact configuration")}
                    </span>
                  </p>
                  <div className="fl-button-row">
                    {safeUrl(source.url) && (
                      <a
                        href={source.url}
                        className="fl-button"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Read original source
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </a>
                    )}
                    <button
                      className="fl-button"
                      onClick={() => onInspect(source.id)}
                    >
                      Inspect in scanner
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                    {onOpenSource && (
                      <button
                        className="fl-button"
                        onClick={() => onOpenSource(source.id)}
                      >
                        Open report workspace
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </details>
            );
          },
        )}
      </div>
      <button
        className="fl-button fl-show-all"
        onClick={() => setAllReports((value) => !value)}
      >
        {allReports
          ? "Collapse archive"
          : `Open all ${scoreSources.length} reports`}
        <ArrowDown size={15} aria-hidden="true" />
      </button>
    </section>
  );
});

/** Where a lab chapter starts: focused, then scrolled to its kicker. */
function jump(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  if (section.dataset.reveal === "pending") section.dataset.reveal = "done";
  section.focus({ preventScroll: true });
  section.scrollIntoView({
    behavior: prefersReducedMotion() ? "instant" : "smooth",
    block: "start",
  });
}

export const FrontierLab = memo(function FrontierLab({
  onOpenModel,
  onOpenSource,
}: {
  onOpenModel?: (modelId: string) => void;
  onOpenSource?: (sourceId: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const requestRevision = useRef(0);
  const reduced = useReducedMotion();
  const [selectedId, setSelectedId] = useState(releaseEntries[0]?.id || "");
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("");
  const [allReleases, setAllReleases] = useState(false);
  // Null until a release or report asks for one: the scanner then opens on
  // the newest dated report and its best-covered evaluation, not on an
  // empty selection from a release with no imported scores.
  const [requestedModel, setRequestedModel] = useState<Request>(null);
  const [requestedSource, setRequestedSource] = useState<Request>(null);
  useSectionReveal(root, reduced);
  useSwapIn(root, selectedId, '[data-swap="release"]');
  // A release chosen from the hero's own plate takes focus to its new
  // plate, so the reader is not left on a control that has gone.
  const focusHero = useRef(false);
  useLayoutEffect(() => {
    if (!focusHero.current) return;
    focusHero.current = false;
    const region = document.querySelector<HTMLElement>(
      ".fl-dateline-plate-region",
    );
    if (!region) return;
    region.focus({ preventScroll: true });
    // Its ring is never left under the sticky top bar.
    const margin = parseFloat(getComputedStyle(region).scrollMarginTop) || 0;
    if (region.getBoundingClientRect().top < margin)
      region.scrollIntoView({
        block: "start",
        behavior: prefersReducedMotion() ? "instant" : "smooth",
      });
  }, [selectedId]);

  const selected =
    releaseEntries.find((entry) => entry.id === selectedId) ||
    releaseEntries[0];
  const facts = selected ? releaseFacts(selected) : null;
  const coverage = facts?.coverage;
  const cardId = selected ? selected.scoreModelIds[0] || selected.id : "";
  const cardName = cardId ? identityName(cardId) : null;
  const releaseSource = fixedSources.sources.find(
    (source) =>
      source.kind === "release" &&
      source.relatedIds.includes(selected?.id || ""),
  );
  const providers = [
    ...new Set(releaseEntries.map((entry) => entry.provider)),
  ].sort();
  const filteredEntries = releaseEntries.filter(
    (entry) =>
      (!provider || entry.provider === provider) &&
      `${entry.name} ${makerWords(entry.provider)}`
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const shownEntries =
    allReleases || query || provider
      ? filteredEntries
      : filteredEntries.slice(0, 8);

  const selectRelease = useCallback(
    (id: string, inspect = false, focus = false) => {
      const entry = releaseEntries.find((release) => release.id === id);
      focusHero.current = focus;
      setSelectedId(id);
      if (entry) {
        setRequestedSource(null);
        setRequestedModel({
          id: entry.scoreModelIds[0] || "",
          revision: ++requestRevision.current,
        });
      }
      if (inspect) jump("frontier-protocol");
    },
    [],
  );
  const showRelease = useCallback(
    (id: string) => selectRelease(id, false, true),
    [selectRelease],
  );
  const inspectReport = useCallback((id: string) => {
    setRequestedModel(null);
    setRequestedSource({ id, revision: ++requestRevision.current });
    jump("frontier-protocol");
  }, []);

  return (
    <div
      className="frontier-lab"
      ref={root}
      data-testid="frontier-lab"
      data-motion={reduced ? "false" : "true"}
      data-presentation="workspace"
    >
      <div className="fl-hero">
        {selected && (
          <ReleaseEvidence
            release={selected}
            observations={scoreObservations}
            capture={facts?.capture ?? null}
            retrievedReport={facts?.retrievedReport ?? null}
            evidenceRelease={
              newestWithEvidence && newestWithEvidence.id !== selected.id
                ? newestWithEvidence
                : null
            }
            onShowRelease={showRelease}
          />
        )}
        <div className="fl-button-row fl-hero-actions">
          <button
            className="fl-button fl-primary"
            onClick={() => jump("frontier-releases")}
          >
            Explore the releases
            <ArrowDown size={16} aria-hidden="true" />
          </button>
          <button
            className="fl-button"
            onClick={() => jump("frontier-protocol")}
          >
            Open the scanner
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      {/* Counts of records and cells, each kind of cell on its own: the
          three ways a report leaves a cell without a number are never one
          "nonnumeric" figure, and none of them is a zero. */}
      <ul className="fl-evidence-totals" aria-label="Frontier evidence totals">
        <li>
          <strong>{releaseEntries.length.toLocaleString("en")}</strong>{" "}
          <span>release entries</span>
        </li>
        <li>
          <strong>{frontierModels.length.toLocaleString("en")}</strong>{" "}
          <span>exact configurations</span>
        </li>
        {KIND_ORDER.filter((state) => allKinds[state] > 0).map((state) => (
          <li key={state} data-state={state}>
            <strong>{allKinds[state].toLocaleString("en")}</strong>{" "}
            <span>
              <EvidenceMark state={state} />
              {KIND_WORDS[state]}
            </span>
          </li>
        ))}
      </ul>
      <nav className="fl-chapter-nav" aria-label="Frontier lab sections">
        {[
          ["1", "Releases", "frontier-releases"],
          ["2", "Protocol scanner", "frontier-protocol"],
          ["3", "Scenario studio", "frontier-scenario"],
          ["4", "Report archive", "frontier-archive"],
        ].map(([number, label, id]) => (
          <button key={id} onClick={() => jump(id)}>
            <span aria-hidden="true">{number}</span>
            {label}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        ))}
      </nav>
      <section
        className="fl-section fl-release-section fl-reveal"
        id="frontier-releases"
        tabIndex={-1}
        aria-labelledby="frontier-releases-heading"
      >
        <div className="fl-section-head">
          <span className="fl-chapter-n" aria-hidden="true">
            1
          </span>
          <h2 id="frontier-releases-heading">Releases</h2>
        </div>
        <div className="fl-section-deck">
          <p>
            Official release metadata and retained scores have separate
            lifecycles. Registry checked {formatDay(registry.verifiedAt)}.
          </p>
          <button
            className="fl-button"
            onClick={() =>
              downloadFile(
                "unibench-release-registry.json",
                JSON.stringify(registryData, null, 2),
              )
            }
          >
            Export registry
            <ArrowDown size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="fl-release-tools">
          <label className="fl-search">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Search release registry"
              placeholder="Find a model or provider…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="fl-provider">
            <span>Provider</span>
            <select
              aria-label="Release provider"
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
            >
              <option value="">All {providers.length} providers</option>
              {providers.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <span className="fl-fine fl-release-count" role="status">
            {plural(filteredEntries.length, "release entry", "release entries")}
          </span>
        </div>
        <div className="fl-release-list" aria-label="Current release registry">
          {shownEntries.map((entry) => {
            const entryFacts = releaseFacts(entry);
            const { primary, others } = entryFacts.identities;
            return (
              <button
                key={entry.id}
                className="fl-release-card"
                aria-pressed={selectedId === entry.id}
                onClick={() => selectRelease(entry.id)}
                data-testid={`frontier-release-${entry.id}`}
              >
                <span className="fl-release-date">
                  {entry.releasedAt ? formatDay(entry.releasedAt) : "Undated"}
                </span>
                <span className="fl-release-provider">
                  <CompanyMark provider={entry.provider} size={20} />
                  {entry.provider}
                </span>
                <strong>{entry.name}</strong>
                {/* The card counts the release's own identity; its other
                    configurations are counted apart, never added in. */}
                <span className="fl-release-evidence">
                  {primary && entryFacts.coverage.rows.length ? (
                    <>
                      <span>
                        <b>{primary.numeric.toLocaleString("en")}</b> numeric ·{" "}
                        {plural(primary.reports, "report")}
                      </span>
                      {others.configurations > 0 && (
                        <span className="fl-release-more">
                          {others.numeric.toLocaleString("en")} more across{" "}
                          {plural(
                            others.configurations,
                            others.harness
                              ? "harness configuration"
                              : "configuration",
                          )}
                        </span>
                      )}
                    </>
                  ) : (
                    (entryFacts.capture ?? "No report imported")
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {!filteredEntries.length && (
          <div className="fl-empty">
            <p>No release matches this filter.</p>
            <button
              className="fl-button"
              onClick={() => {
                setQuery("");
                setProvider("");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        {!query && !provider && filteredEntries.length > 8 && (
          <button
            className="fl-button fl-show-all"
            onClick={() => setAllReleases((value) => !value)}
          >
            {allReleases
              ? "Show featured releases"
              : `Show all ${filteredEntries.length} release entries`}
            <ArrowDown size={15} aria-hidden="true" />
          </button>
        )}
        {selected && facts && coverage && (
          <div
            className="fl-release-dossier"
            data-testid="frontier-release-dossier"
          >
            <div className="fl-selected-identity">
              <h3 className="fl-dossier-kicker">Selected release</h3>
              {/* Another release is another record: its name and notes are
                  keyed by id and crossfade in, while the actions below keep
                  their place and focus. */}
              <h4 data-swap="release" key={`name-${selected.id}`}>
                <CompanyMark provider={selected.provider} size={26} />
                {selected.name}
              </h4>
              <p data-swap="release" key={`notes-${selected.id}`}>
                <NoteText text={selected.notes} />
              </p>
              <div className="fl-button-row">
                {safeUrl(selected.sourceUrl) && (
                  <a
                    className="fl-button"
                    href={selected.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Official release source
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                )}
                {/* One primary action in the lab: "Explore the releases".
                    This one is an ordinary button beside the others. */}
                {coverage.rows.length > 0 && (
                  <button
                    className="fl-button"
                    onClick={() => selectRelease(selected.id, true)}
                  >
                    Inspect exact evidence
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                )}
                {onOpenModel && selected.scoreModelIds.length > 0 && (
                  <button
                    className="fl-button"
                    onClick={() => onOpenModel(selected.scoreModelIds[0])}
                  >
                    Model workspace
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </button>
                )}
                {cardName && (
                  <ModelCardLink
                    modelId={cardId}
                    variant="button"
                    className="fl-button fl-dossier-card"
                  >
                    <IdCard size={15} aria-hidden="true" />
                    <span className="sr-only">{cardName}</span>
                    <span aria-hidden="true">Model card</span>
                  </ModelCardLink>
                )}
                {releaseSource && (
                  <a
                    className="fl-button"
                    href={`/dashboard?view=live&liveSource=${encodeURIComponent(releaseSource.id)}`}
                  >
                    Source checks & updates{" "}
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
            <dl
              className="fl-release-facts"
              data-swap="release"
              key={`facts-${selected.id}`}
            >
              <div>
                <dt>Documented release</dt>
                <dd>
                  {selected.releasedAt
                    ? formatDay(selected.releasedAt)
                    : "Day not established"}
                </dd>
              </div>
              <div>
                <dt>Official source verified</dt>
                <dd>{formatDay(selected.verifiedAt)}</dd>
              </div>
              <div>
                <dt>Retained evidence</dt>
                <dd>
                  <span className="fl-facts-count">
                    {facts.split ??
                      (coverage.rows.length
                        ? `${coverage.numeric.toLocaleString("en")} numeric`
                        : facts.capture
                          ? "0 numeric"
                          : "0 numeric · no report imported")}
                  </span>
                  {/* A retrieved report without a score table: words only,
                      in Report coverage's own words, never a mark. */}
                  {facts.capture && (
                    <span className="fl-facts-state">{facts.capture}</span>
                  )}
                  {facts.kinds.length > 0 && (
                    <span className="fl-facts-kinds">
                      {facts.kinds.map((kind) => (
                        <span key={kind.state}>
                          <EvidenceMark state={kind.state} />
                          {kind.words}
                        </span>
                      ))}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Exact identity mapping</dt>
                <dd>
                  {/* Reports are counted by the cells they hold here; a
                      report retrieved without a score table holds none. */}
                  {plural(selected.scoreModelIds.length, "configuration")} ·{" "}
                  {coverage.reports
                    ? plural(coverage.reports, "report")
                    : facts.capture
                      ? "no report with cells"
                      : "0 reports"}
                </dd>
              </div>
            </dl>
          </div>
        )}
        <p className="fl-fine fl-registry-scope">{registry.scope}</p>
      </section>
      <AnalysisChapters
        requestedModel={requestedModel}
        requestedSource={requestedSource}
      />
      <ReportArchive onInspect={inspectReport} onOpenSource={onOpenSource} />
      <footer className="fl-footer">
        <Database size={17} aria-hidden="true" />
        <p>
          Source-backed releases. Retained observations. Explicit missingness.
          <br />
          <span>
            Release checks are dated snapshots. Provider-reported scores are not
            independent reproductions.
          </span>
        </p>
      </footer>
    </div>
  );
});
