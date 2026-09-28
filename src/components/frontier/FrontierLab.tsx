import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Database,
  IdCard,
  Search,
} from "lucide-react";
import registryData from "../../../data/frontier/registry.json";
import fixedSources from "../../../data/live/source-registry.json";
import { downloadFile, safeUrl } from "../../lib/catalog";
import {
  frontierModels,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "../../lib/modelScores";
import { releaseCoverage } from "../../lib/frontierLab";
import { identityName } from "../../lib/modelCardData";
import { prefersReducedMotion, reducedMotionQuery } from "../../lib/motion";
import type { ReleaseRegistry } from "../../lib/frontierLab";
import type { ScoreDataset } from "../../lib/modelScores";
import { CompanyMark } from "../CompanyMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { EvidenceField } from "./EvidenceField";
import { ProtocolWorkbench } from "./ProtocolWorkbench";
import { ScenarioStudio } from "./ScenarioStudio";
import "./frontier.css";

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
const newestReports = [...scoreSources].sort((a, b) =>
  (b.publishedAt || "").localeCompare(a.publishedAt || ""),
);
const formatCount = (value: number) => value.toLocaleString("en");

export function FrontierLab({
  onOpenModel,
  onOpenSource,
  presentation = "workspace",
}: {
  onOpenModel?: (modelId: string) => void;
  onOpenSource?: (sourceId: string) => void;
  presentation?: "home" | "workspace";
}) {
  const HeroHeading = presentation === "home" ? "h1" : "h2";
  const root = useRef<HTMLDivElement>(null);
  const requestRevision = useRef(0);
  const [selectedId, setSelectedId] = useState(releaseEntries[0]?.id || "");
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("");
  const [allReleases, setAllReleases] = useState(false);
  const [allReports, setAllReports] = useState(false);
  const [showField, setShowField] = useState(true);
  // Starts off when the system or the dashboard's Motion switch asks for
  // less motion, and turns off live if either does later.
  const [motion, setMotion] = useState(() => !prefersReducedMotion());
  const [requestedModel, setRequestedModel] = useState<{
    id: string;
    revision: number;
  } | null>(() => ({
    id: releaseEntries[0]?.scoreModelIds[0] || "",
    revision: 0,
  }));
  const [requestedSource, setRequestedSource] = useState<{
    id: string;
    revision: number;
  } | null>(null);
  const [context, setContext] = useState({
    sourceId: newestReports[0]?.id || "",
    benchmarkId: "",
  });
  const selected =
    releaseEntries.find((entry) => entry.id === selectedId) ||
    releaseEntries[0];
  // The release's own identity comes first in its registry entry; a
  // release with no imported scores has a registry-only card of its own.
  const cardId = selected ? selected.scoreModelIds[0] || selected.id : "";
  const cardName = cardId ? identityName(cardId) : null;
  const releaseSource = fixedSources.sources.find(
    (source) =>
      source.kind === "release" &&
      source.relatedIds.includes(selected?.id || ""),
  );
  const coverage = useMemo(
    () =>
      selected
        ? releaseCoverage(selected, scoreObservations)
        : { rows: [], numeric: 0, missing: 0, reports: 0, configurations: 0 },
    [selected],
  );
  const providers = [
    ...new Set(releaseEntries.map((entry) => entry.provider)),
  ].sort();
  const filteredEntries = releaseEntries.filter(
    (entry) =>
      (!provider || entry.provider === provider) &&
      `${entry.name} ${entry.provider}`
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const shownEntries =
    allReleases || query || provider
      ? filteredEntries
      : filteredEntries.slice(0, 8);
  const numericCount = scoreObservations.filter(
    (row) => row.value !== null,
  ).length;
  const setSelection = useCallback(
    (sourceId: string, benchmarkId: string) =>
      setContext((current) =>
        current.sourceId === sourceId && current.benchmarkId === benchmarkId
          ? current
          : { sourceId, benchmarkId },
      ),
    [],
  );
  const jump = (id: string) => {
    const section = document.getElementById(id);
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({
      behavior: motion && !prefersReducedMotion() ? "smooth" : "instant",
      block: "start",
    });
  };

  useEffect(() => {
    const container = root.current;
    if (!container) return;
    const media = reducedMotionQuery();
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!container.getClientRects().length) return;
      const rect = container.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight) return;
      const progress = Math.max(
        0,
        Math.min(1, -rect.top / Math.max(1, rect.height - innerHeight)),
      );
      container.style.setProperty("--fl-progress", String(progress));
      container.style.setProperty(
        "--fl-drift",
        motion && !media.matches
          ? `${Math.max(-18, Math.min(18, -rect.top * 0.035))}px`
          : "0px",
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onPreference = () => {
      if (media.matches) setMotion(false);
      schedule();
    };
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting)
            entry.target.setAttribute("data-entered", "true");
        }),
      { threshold: 0.03 },
    );
    container
      .querySelectorAll(".fl-reveal")
      .forEach((element) => observer.observe(element));
    window.addEventListener("scroll", schedule, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", schedule, { passive: true });
    media.addEventListener("change", onPreference);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      media.removeEventListener("change", onPreference);
    };
  }, [motion]);

  const selectRelease = (id: string, inspect = false) => {
    const entry = releaseEntries.find((release) => release.id === id);
    setSelectedId(id);
    if (entry) {
      setRequestedSource(null);
      setRequestedModel({
        id: entry.scoreModelIds[0] || "",
        revision: ++requestRevision.current,
      });
    }
    if (inspect) jump("frontier-protocol");
  };
  const inspectReport = (id: string) => {
    setRequestedModel(null);
    setRequestedSource({ id, revision: ++requestRevision.current });
    jump("frontier-protocol");
  };

  return (
    <div
      className="frontier-lab"
      ref={root}
      data-testid="frontier-lab"
      data-motion={motion}
      data-presentation={presentation}
    >
      <div className="fl-reading-progress" aria-hidden="true">
        <i />
      </div>
      <div className="fl-topline">
        <span className="fl-kicker">
          <span className="fl-status-dot" />
          {presentation === "home"
            ? "THE CONTINUUM / AN INTERACTIVE FIELD GUIDE"
            : "FRONTIER / CONTINUUM LAB"}
        </span>
        <span className="fl-fine">
          Registry updated {registry.verifiedAt.slice(0, 10)}
        </span>
      </div>
      <section
        className={`fl-hero ${!showField ? "fl-reading-mode" : ""}`}
        aria-labelledby="frontier-title"
      >
        <div className="fl-hero-copy">
          <span className="fl-kicker">NOT A SCORE. A SYSTEM.</span>
          <HeroHeading id="frontier-title">
            The frontier.
            <br /> <em>In motion.</em>
          </HeroHeading>
          <p>
            Discover the releases. Inspect the evidence. Change the assumptions.
          </p>
          <p className="fl-hero-detail">
            {presentation === "home"
              ? "An evolving field guide to AI models, the numbers used to judge them, and what those numbers leave unsaid. Read the story. Then explore the data."
              : "A current release registry, connected to exact benchmark observations and the conditions behind them."}
          </p>
          <div className="fl-button-row">
            <button
              className="fl-button fl-primary"
              onClick={() => jump("frontier-releases")}
            >
              Explore the releases
              <ArrowDown size={16} />
            </button>
            <button
              className="fl-button"
              onClick={() => jump("frontier-protocol")}
            >
              Open the scanner
              <ArrowRight size={16} />
            </button>
          </div>
          <div className="fl-motion-controls">
            <label>
              <input
                type="checkbox"
                checked={motion}
                onChange={(event) => setMotion(event.target.checked)}
              />
              Scroll motion
            </label>
            <label>
              <input
                type="checkbox"
                checked={showField}
                onChange={(event) => setShowField(event.target.checked)}
              />
              Data field
            </label>
          </div>
        </div>
        {showField &&
          (coverage.rows.length ? (
            <EvidenceField
              rows={coverage.rows}
              name={selected?.name || "No model selected"}
              dataset={dataset}
              motion={motion}
            />
          ) : (
            <aside
              className="fl-release-preview"
              aria-label="Selected release evidence state"
            >
              <div className="fl-release-preview-top">
                <span className="fl-kicker">LATEST SELECTED RELEASE</span>
                <span>{selected?.releasedAt || "Date unknown"}</span>
              </div>
              <CompanyMark provider={selected?.provider || ""} size={34} />
              <h3>{selected?.name || "No model selected"}</h3>
              <p>{selected?.provider} · Official release documented</p>
              <div className="fl-release-preview-state">
                <span className="fl-status-dot" />
                <strong>Awaiting benchmark evidence</strong>
              </div>
              <p className="fl-fine">
                No score observations are imported for this exact release.
                Choose a scored release to inspect its data field.
              </p>
            </aside>
          ))}
      </section>
      {presentation === "home" && (
        <section
          className="fl-editorial-note"
          aria-labelledby="frontier-story-heading"
        >
          <div>
            <span className="fl-kicker">A NOTE ON READING THE FRONTIER</span>
            <h2 id="frontier-story-heading">What changes. What remains.</h2>
          </div>
          <div>
            <p>
              A new release can arrive before its benchmark evidence does. A
              higher score can describe a different setup. A missing result
              tells us something a zero cannot.
            </p>
            <p>
              This field guide follows those distinctions through four
              interactive chapters: meet the models, examine their conditions,
              change the assumptions, and return to the original reports.
            </p>
          </div>
        </section>
      )}
      <div className="fl-evidence-totals" aria-label="Frontier evidence totals">
        {[
          { label: "CURRENT RELEASE ENTRIES", value: releaseEntries.length },
          { label: "EXACT CONFIGURATIONS", value: frontierModels.length },
          { label: "NUMERIC OBSERVATIONS", value: numericCount },
          {
            label: "NONNUMERIC OBSERVATIONS",
            value: scoreObservations.length - numericCount,
          },
        ].map((stat) => (
          <div key={stat.label}>
            <strong>{formatCount(stat.value)}</strong>
            <span>{stat.label}</span>
          </div>
        ))}
      </div>
      <nav className="fl-chapter-nav" aria-label="Frontier lab sections">
        {[
          ["01", "Releases", "frontier-releases"],
          ["02", "Protocol scanner", "frontier-protocol"],
          ["03", "Scenario studio", "frontier-scenario"],
          ["04", "Report archive", "frontier-archive"],
        ].map(([number, label, id]) => (
          <button key={id} onClick={() => jump(id)}>
            <span>{number}</span>
            {label}
            <ArrowRight size={14} />
          </button>
        ))}
      </nav>
      <section
        className="fl-section fl-release-section fl-reveal"
        id="frontier-releases"
        tabIndex={-1}
        aria-labelledby="frontier-releases-heading"
      >
        <div className="fl-section-heading">
          <div>
            <span className="fl-kicker">01 / RELEASE REGISTRY</span>
            <h3 id="frontier-releases-heading">New models belong up front.</h3>
            <p>
              Official release metadata and retained scores have separate
              lifecycles.
            </p>
          </div>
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
            <ArrowDown size={15} />
          </button>
        </div>
        <div className="fl-release-tools">
          <label className="fl-search">
            <Search size={17} />
            <input
              aria-label="Search release registry"
              placeholder="Find a model or provider…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="fl-provider">
            Provider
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
          <span className="fl-fine" role="status">
            {filteredEntries.length} release entries
          </span>
        </div>
        <div className="fl-release-list" aria-label="Current release registry">
          {shownEntries.map((entry, index) => {
            const entryCoverage = releaseCoverage(entry, scoreObservations);
            return (
              <button
                key={entry.id}
                className="fl-release-card"
                aria-pressed={selectedId === entry.id}
                onClick={() => selectRelease(entry.id)}
                style={{ "--fl-index": index % 4 } as CSSProperties}
                data-testid={`frontier-release-${entry.id}`}
              >
                <span className="fl-release-date">
                  {entry.releasedAt || "RELEASE DAY UNKNOWN"}
                  <ArrowUpRight size={15} />
                </span>
                <span className="fl-release-provider">
                  <CompanyMark provider={entry.provider} size={22} />
                  {entry.provider}
                </span>
                <strong>{entry.name}</strong>
                <span className="fl-release-evidence">
                  {entryCoverage.rows.length ? (
                    <>
                      <b>{entryCoverage.numeric}</b> numeric observations{" "}
                      <span>· {entryCoverage.reports} reports</span>
                    </>
                  ) : (
                    "Release verified · scores not imported"
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {!filteredEntries.length && (
          <div className="fl-empty">
            No release matches this filter.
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
            <ArrowDown size={15} />
          </button>
        )}
        {selected && (
          <div
            className="fl-release-dossier"
            data-testid="frontier-release-dossier"
          >
            <div className="fl-selected-identity">
              <span className="fl-kicker">SELECTED RELEASE</span>
              {/* Another release is another record: its name and notes are
                  keyed by id and crossfade in, while the actions below keep
                  their place and focus. */}
              <h4 className="fl-swap" key={`name-${selected.id}`}>
                <CompanyMark provider={selected.provider} size={28} />
                {selected.name}
              </h4>
              <p className="fl-swap" key={`notes-${selected.id}`}>
                {selected.notes}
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
                    <ArrowUpRight size={15} />
                  </a>
                )}
                {coverage.rows.length > 0 && (
                  <button
                    className="fl-button fl-primary"
                    onClick={() => selectRelease(selected.id, true)}
                  >
                    Inspect exact evidence
                    <ArrowRight size={15} />
                  </button>
                )}
                {onOpenModel && selected.scoreModelIds.length > 0 && (
                  <button
                    className="fl-button"
                    onClick={() => onOpenModel(selected.scoreModelIds[0])}
                  >
                    Model workspace
                    <ArrowUpRight size={15} />
                  </button>
                )}
                {cardName && (
                  <ModelCardLink
                    modelId={cardId}
                    variant="button"
                    className="fl-button fl-card-link"
                  >
                    <IdCard size={15} aria-hidden="true" />
                    {/* Seen as "Model card", heard as "<Model> model card". */}
                    <span className="sr-only">{cardName}</span>
                    <span aria-hidden="true">Model card</span>
                  </ModelCardLink>
                )}
                {releaseSource && (
                  <a
                    className="fl-button"
                    href={`/dashboard?view=live&liveSource=${encodeURIComponent(releaseSource.id)}`}
                  >
                    Source checks & updates <ArrowUpRight size={15} />
                  </a>
                )}
              </div>
            </div>
            <dl
              className="fl-release-facts fl-swap"
              key={`facts-${selected.id}`}
            >
              <div>
                <dt>Documented release</dt>
                <dd>{selected.releasedAt || "Day not established"}</dd>
              </div>
              <div>
                <dt>Official source verified</dt>
                <dd>{selected.verifiedAt.slice(0, 10)}</dd>
              </div>
              <div>
                <dt>Retained evidence</dt>
                <dd>
                  {coverage.numeric} numeric · {coverage.missing} nonnumeric
                </dd>
              </div>
              <div>
                <dt>Exact identity mapping</dt>
                <dd>
                  {coverage.configurations} configurations · {coverage.reports}{" "}
                  reports
                </dd>
              </div>
            </dl>
          </div>
        )}
        <p className="fl-fine fl-registry-scope">{registry.scope}</p>
      </section>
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
      <section
        className="fl-section fl-archive fl-reveal"
        id="frontier-archive"
        tabIndex={-1}
        aria-labelledby="frontier-archive-heading"
      >
        <div className="fl-section-heading">
          <div>
            <span className="fl-kicker">04 / THE REPORT ARCHIVE</span>
            <h3 id="frontier-archive-heading">
              Every number has a paper trail.
            </h3>
            <p>
              Open the original report and its acquisition notes. Unknown
              publication dates remain visible. Counts refer to retained
              observations; a paired source cell can yield more than one
              observation.
            </p>
          </div>
          <span className="fl-archive-count">
            {String(scoreSources.length).padStart(2, "0")}
            <small>retained reports</small>
          </span>
        </div>
        <div className="fl-report-stack">
          {(allReports ? newestReports : newestReports.slice(0, 6)).map(
            (source, index) => {
              const rows = scoreObservations.filter(
                (row) => row.sourceId === source.id,
              );
              const numeric = rows.filter((row) => row.value !== null).length;
              return (
                <details className="fl-report-plane" key={source.id}>
                  <summary>
                    <span className="fl-report-number">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span>
                      <b>{source.name}</b>
                      <small>
                        {source.publishedAt || "Publication day unknown"} ·
                        acquired {source.retrievedAt.slice(0, 10)}
                      </small>
                    </span>
                    <span className="fl-report-count">
                      {formatCount(rows.length)}
                      <small>retained observations</small>
                    </span>
                    <ArrowDown size={16} />
                  </summary>
                  <div className="fl-report-content">
                    <p>{source.notes}</p>
                    <p className="fl-fine">
                      {numeric} numeric · {rows.length - numeric} nonnumeric
                      observations ·{" "}
                      {new Set(rows.map((row) => row.modelId)).size} exact
                      configurations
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
                          <ArrowUpRight size={15} />
                        </a>
                      )}
                      <button
                        className="fl-button"
                        onClick={() => inspectReport(source.id)}
                      >
                        Inspect in scanner
                        <ArrowRight size={15} />
                      </button>
                      {onOpenSource && (
                        <button
                          className="fl-button"
                          onClick={() => onOpenSource(source.id)}
                        >
                          Open report workspace
                          <ArrowUpRight size={15} />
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
          <ArrowDown size={15} />
        </button>
      </section>
      <footer className="fl-footer">
        <Database size={17} />
        <p>
          Source-backed releases. Retained observations. Explicit missingness.
          <br />
          <span>
            Release checks are dated snapshots. Provider-reported scores are not
            independent reproductions.
          </span>
        </p>
        <span aria-hidden="true">[ END / BEGIN AGAIN ]</span>
      </footer>
    </div>
  );
}
