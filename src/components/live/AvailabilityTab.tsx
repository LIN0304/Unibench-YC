import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ComponentType, ReactNode, RefObject } from "react";
import { FrameLine, LcdMeter, kickScroll } from "../../cosmic";
import { useScrollReveal } from "../../lib/motion";
import "./availability-tab.css";
import { identityName } from "../../lib/modelCardData";
import { domId } from "../../lib/liveSources";
import {
  AVAILABILITY_CHECKS,
  FIRST_PARTY,
  availabilityRows,
  countdownToday,
  freshness,
  glyphFor,
  isUnavailable,
  loadAvailabilityDetail,
  staleFor,
  unverifiedNote,
  type AvailabilityDetail,
  type AvailabilityDetailRow,
  type AvailabilityRow,
  type StaleInfo,
} from "../../lib/availability";
import type { AvailabilityTagProps } from "../availability/AvailabilityTag";
import discoveredFile from "../../../data/availability/discovered.json";
import sourcesFile from "../../../data/availability/sources.json";
import { CellText, EvidenceLink, ModelCell } from "./AvailabilityCells";
import { ChangeFeed, type DiscoveredId } from "./ChangeFeed";
import { RetirementAxis, todayWords } from "./RetirementAxis";
import {
  STATUS_ORDER,
  axisEntries,
  axisModel,
  counted,
  coverage,
  coverageSentence,
  deprecationCell,
  entryMixWords,
  evidenceSource,
  fillWord,
  firstHandState,
  glyphRowWords,
  glyphRows,
  laneWords,
  lastSupported,
  lastSupportedCell,
  notAnnounced,
  openItems,
  platformWords,
  providerCoverage,
  providersOf,
  readModeOf,
  replacementCell,
  retirementCell,
  statusCounts,
  totalsWords,
  unavailableDeck,
  dateWords,
  dayIndex,
  type AxisMark,
  type Cell,
  type ReadMode,
  type SourceKind,
  READ_WORDS,
  lanesOf,
} from "./availabilityModel";

/*
 * The API availability tab (SPEC §3.4): whether each model or configuration
 * is offered on its maker's API (or a partner platform), as the sourced
 * history and the provider pages it cites record it. Its chunk loads when
 * the reader asks for the tab; the per-entry record (models.json: names,
 * evidence, history) loads with it. The first commit holds the head, the
 * monitor's state, the coverage line and the status rows, all from the
 * eager data; the tables then render in slices that yield between them,
 * and the tab says data-stage="complete" once every row is in.
 */

type Tag = ComponentType<AvailabilityTagProps>;
type Detail = AvailabilityDetail | null | "failed";

const DISCOVERED = (discoveredFile as { discovered: DiscoveredId[] })
  .discovered;
const NOTES = (
  sourcesFile as {
    sources: { id: string; role?: string; notes?: string | null }[];
  }
).sources;

/**
 * Rows each slice adds once the record is in; the first slice fills a
 * screen. Small enough that no slice's style, layout and paint make a long
 * task near 200 ms on the tab's first show (SPEC 3.4 Arrival).
 */
const FIRST_ROWS = 30;
const SLICE_ROWS = 50;

/** Runs `run` when the browser is idle (or soon), returning a cancel. */
function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 120 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 16);
  return () => window.clearTimeout(id);
}

const STATUS_FILTERS: {
  id: string;
  label: string;
  test: (r: AvailabilityRow) => boolean;
}[] = [
  {
    id: "available",
    label: "Available",
    test: (r) => r.status === "available",
  },
  {
    id: "deprecated",
    label: "Deprecated",
    test: (r) => r.status === "deprecated",
  },
  { id: "unavailable", label: "Unavailable", test: isUnavailable },
  { id: "unknown", label: "Not checked", test: (r) => r.status === "unknown" },
  {
    id: "not-applicable",
    label: "Not API models",
    test: (r) => r.status === "not-applicable",
  },
];

type SortKey = "provider" | "model" | "status" | "retirement";
const SORT_LABELS: Record<SortKey, string> = {
  provider: "Provider · platform",
  model: "Model",
  status: "Status",
  retirement: "Retirement",
};

export interface AvailabilityTabProps {
  /**
   * The status tag. The view hands in its own copy (its pricing rows use it
   * too), so this chunk imports nothing from the view's chunk and adds no
   * sheet of its own: the tab's CSS arrives with the view.
   */
  Tag: Tag;
  /** True while the tab is the selected one. */
  shown: boolean;
  /** The local service's state (section 7 speaks only when it is online). */
  connection: "online" | "lost" | "unknown";
}

export function AvailabilityTab({
  Tag,
  shown,
  connection,
}: AvailabilityTabProps) {
  const rows = availabilityRows();
  const checks = AVAILABILITY_CHECKS;
  const { today, asOf } = useMemo(() => countdownToday(), []);
  const fresh = useMemo(() => freshness(checks), [checks]);
  const [detail, setDetail] = useState<Detail>(null);
  useEffect(() => {
    let live = true;
    loadAvailabilityDetail().then(
      (loaded) => live && setDetail(loaded),
      () => live && setDetail("failed"),
    );
    return () => {
      live = false;
    };
  }, []);
  const settled = detail !== null;

  const derived = useMemo(() => {
    const record = new Map<string, AvailabilityDetailRow>(
      detail && detail !== "failed" ? detail.models.map((m) => [m.key, m]) : [],
    );
    const loaded = Boolean(detail && detail !== "failed");
    const modeOf = (row: AvailabilityRow): ReadMode | null | undefined =>
      loaded ? readModeOf(record.get(row.key)) : undefined;
    const kindOf = (row: AvailabilityRow) =>
      evidenceSource(row.firstEvidenceUrl)?.kind ?? null;
    // True, false, or null for a provider page while the record (how each
    // page was read) is not loaded: never counted or named as either.
    const firstHandOf = (row: AvailabilityRow) =>
      firstHandState(kindOf(row), modeOf(row));
    const nameOf = (row: AvailabilityRow) =>
      (row.catalogModelId && identityName(row.catalogModelId)) ||
      record.get(row.key)?.name ||
      row.apiIds[0] ||
      row.key;
    const stale = new Map<string, StaleInfo | null>(
      rows.map((row) => [row.key, staleFor(row, checks)]),
    );
    return {
      record,
      loaded,
      failed: detail === "failed",
      modeOf,
      kindOf,
      firstHandOf,
      nameOf,
      stale,
    };
  }, [detail, rows, checks]);

  const c = useMemo(() => coverage(rows, checks, NOTES), [rows, checks]);
  const counts = useMemo(() => statusCounts(rows), [rows]);
  const glyphs = useMemo(
    () => glyphRows(rows, checks, glyphFor),
    [rows, checks],
  );
  const providerTable = useMemo(
    () => providerCoverage(rows, checks),
    [rows, checks],
  );
  const open = useMemo(() => openItems(rows, checks), [rows, checks]);
  const model = useMemo(
    () => (settled ? axisModel(rows, derived.firstHandOf) : null),
    [settled, rows, derived],
  );

  // Slices: the three tables fill in order, a slice at a time, after the
  // record is in; each slice is a transition, so input is never held up.
  const unavailable = useMemo(() => rows.filter(isUnavailable), [rows]);
  // The axis's table: every entry it draws a date for and every entry with
  // no retirement date announced, lane by lane, earliest date first.
  const retirementRows = useMemo(() => {
    if (!model) return [];
    const dated = new Set(model.dated.map((r) => r.key));
    const lane = new Map(lanesOf(rows).map((l, i) => [l.key, i]));
    const first = (r: AvailabilityRow) =>
      [
        r.deprecatedAt,
        r.retirementDate,
        r.retirementNotBefore,
        r.lastSupportedDate,
      ]
        .filter((d): d is string => Boolean(d))
        .sort()[0] ?? "9999";
    return rows
      .filter((r) => dated.has(r.key) || notAnnounced(r))
      .sort(
        (a, b) =>
          (lane.get(`${a.provider}|${a.platform}`) ?? 0) -
            (lane.get(`${b.provider}|${b.platform}`) ?? 0) ||
          first(a).localeCompare(first(b)) ||
          derived.nameOf(a).localeCompare(derived.nameOf(b)),
      );
  }, [model, rows, derived]);
  const total = rows.length + retirementRows.length + unavailable.length;
  const [budget, setBudget] = useState(FIRST_ROWS);
  useEffect(() => {
    if (!settled || budget >= total) return;
    return whenIdle(() =>
      startTransition(() => setBudget((b) => Math.min(total, b + SLICE_ROWS))),
    );
  }, [settled, budget, total]);
  const complete = settled && budget >= total;
  const slice = (offset: number, length: number) =>
    settled ? Math.max(0, Math.min(length, budget - offset)) : 0;
  const entryLimit = slice(0, rows.length);
  const retirementLimit = slice(rows.length, retirementRows.length);
  const unavailableLimit = slice(
    rows.length + retirementRows.length,
    unavailable.length,
  );

  // Blocks that mount after the place committed arrive as if they had
  // mounted with it: the first set of sections,
  // then those that come with the record. A hidden panel waits for its show.
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useScrollReveal(shown ? root : null, settled ? "availability-details" : "availability-snapshot");
  // New headings mounted late: the scroll engine reads its targets again.
  useEffect(() => {
    if (shown) kickScroll();
  }, [shown, settled]);

  const tagFor = (row: AvailabilityRow) => (
    <Tag
      row={row}
      today={today}
      asOf={asOf}
      stale={derived.stale.get(row.key) ?? null}
    />
  );

  return (
    <div
      className="av-tab"
      ref={setRoot}
      data-stage={complete ? "complete" : "staging"}
    >
      <div className="live-section-heading av-head">
        <div>
          <FrameLine
            label={`04 :: API AVAILABILITY :: ${counted(rows.length, "ENTRY", "ENTRIES")}`}
          />
          <h2 className="cs-display cs-h2" data-cs-heading="" id="av-title">
            API availability
          </h2>
          <p>
            Each entry's API status as the sourced history and the provider
            pages it cites record it. Every date names its source and how that
            source was read. A retired model is marked unavailable and kept,
            never deleted.
          </p>
        </div>
      </div>

      <section
        className="av-section cs-dither"
        id="av-freshness"
        aria-labelledby="av-freshness-title"
      >
        <FrameLine label={fresh.frame} />
        <h3 className="av-h3" id="av-freshness-title">
          How current this is
        </h3>
        <p className="av-fresh" data-freshness={fresh.state}>
          {fresh.words}
        </p>
        {open ? <p className="av-open">{open}</p> : null}
      </section>

      <section
        className="av-section cs-dither"
        id="av-coverage"
        aria-labelledby="av-coverage-title"
      >
        <FrameLine
          label={`COVERAGE :: ${c.enabled} OF ${c.listed} LISTED SOURCES ENABLED`}
        />
        <h3 className="av-h3" id="av-coverage-title">
          Which sources have been read
        </h3>
        <LcdMeter
          className="av-meter"
          value={c.enabled}
          max={c.listed}
          words={`${c.enabled} of ${c.listed} listed sources enabled`}
        />
        <p className="av-coverage" data-coverage="">
          {coverageSentence(c)}
        </p>
        <div className="av-table-frame">
          <table className="cs-table av-table av-coverage-table" role="table">
            <caption className="cs-sr">
              Listed sources per provider and platform
            </caption>
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">
                  Provider
                </th>
                <th role="columnheader" scope="col">
                  Entries
                </th>
                <th role="columnheader" scope="col">
                  Enabled sources
                </th>
                <th role="columnheader" scope="col">
                  Listed sources
                </th>
                <th role="columnheader" scope="col">
                  Read at least once
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {providerTable.map((p) => (
                <tr
                  role="row"
                  key={p.key}
                  data-lane={p.key}
                  data-platform-row={
                    p.platform !== FIRST_PARTY ? "" : undefined
                  }
                >
                  <td role="cell" data-label="Provider">
                    {p.platform === FIRST_PARTY ? (
                      p.provider
                    ) : (
                      // One node, so a stacked row keeps it beside its label.
                      <span>
                        <span aria-hidden="true">↳ </span>
                        {platformWords(p.platform)}
                        <span className="cs-sr"> ({p.provider})</span>
                      </span>
                    )}
                  </td>
                  <td role="cell" data-label="Entries" data-num="">
                    {p.entries}
                  </td>
                  <td role="cell" data-label="Enabled sources" data-num="">
                    {p.enabled}
                  </td>
                  <td role="cell" data-label="Listed sources" data-num="">
                    {p.listed}
                  </td>
                  <td role="cell" data-label="Read at least once" data-num="">
                    {p.read}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        className="av-section cs-dither"
        id="av-status"
        aria-labelledby="av-status-title"
      >
        <FrameLine
          label={`STATUS :: ${counted(rows.length, "ENTRY", "ENTRIES")} :: ${glyphs.length} PROVIDER ROWS`}
        />
        <h3 className="av-h3" id="av-status-title">
          Status per entry
        </h3>
        <p className="av-mix">{entryMixWords(rows)}</p>
        <ul className="av-glyph-rows">
          {glyphs.map((g) => (
            <li key={g.key} data-lane={g.key} data-entries={g.total}>
              <span className="av-glyphs" aria-hidden="true">
                {g.glyphs}
              </span>
              <span className="av-glyph-words">{glyphRowWords(g)}</span>
            </li>
          ))}
        </ul>
        <p className="av-totals">{totalsWords(counts)}</p>
        <p className="av-key-line">
          Key: <span aria-hidden="true">●</span> available ·{" "}
          <span aria-hidden="true">◐</span> deprecated ·{" "}
          <span aria-hidden="true">⊘</span> unavailable (retired) ·{" "}
          <span aria-hidden="true">◌</span> unavailable (no longer listed) ·{" "}
          <span aria-hidden="true">?</span> not checked ·{" "}
          <span aria-hidden="true">–</span> evaluation configuration or base
          checkpoint
        </p>
        <EveryEntry
          rows={rows}
          limit={entryLimit}
          settled={settled}
          derived={derived}
          tagFor={tagFor}
        />
      </section>

      <section
        className="av-section cs-dither"
        id="av-retirement"
        aria-labelledby="av-retirement-title"
      >
        <Retirement
          rows={rows}
          shown={shown}
          tableRows={retirementRows}
          limit={retirementLimit}
          model={model}
          today={today}
          derived={derived}
          tagFor={tagFor}
        />
      </section>

      <section
        className="av-section cs-dither"
        id="av-unavailable"
        aria-labelledby="av-unavailable-title"
      >
        <FrameLine
          label={`UNAVAILABLE :: ${counted(unavailable.length, "ENTRY", "ENTRIES")}`}
        />
        <h3 className="av-h3" id="av-unavailable-title">
          Unavailable entries
        </h3>
        {settled ? (
          unavailableDeck(rows, derived.firstHandOf).map((line) => (
            <p className="av-deck" key={line}>
              {line}
            </p>
          ))
        ) : (
          <p className="av-deck">
            Retired or no longer listed, according to the source in each row.
          </p>
        )}
        <AvailabilityTable
          caption="Unavailable entries: retired or no longer listed"
          className="av-unavailable-table"
          rows={unavailable}
          limit={unavailableLimit}
          settled={settled}
          columns={UNAVAILABLE_COLUMNS}
          derived={derived}
          tagFor={tagFor}
          today={today}
        />
      </section>

      <section
        className="av-section cs-dither"
        id="av-changes"
        aria-labelledby="av-changes-title"
      >
        <FrameLine label="CHANGE RECORD :: CONFIRMED BY THE MONITOR" />
        <h3 className="av-h3" id="av-changes-title">
          Changes the monitor confirmed
        </h3>
        <ChangeFeed detail={detail} checks={checks} discovered={DISCOVERED} />
        {connection === "online" ? (
          <p className="av-local" data-overlay="local">
            Local service connected: this machine can read the enabled sources
            once. A local read never changes a status.
          </p>
        ) : null}
      </section>
    </div>
  );
}

type Derived = {
  record: Map<string, AvailabilityDetailRow>;
  loaded: boolean;
  /** The per-entry record could not be loaded. */
  failed: boolean;
  modeOf: (row: AvailabilityRow) => ReadMode | null | undefined;
  kindOf: (row: AvailabilityRow) => SourceKind | null;
  firstHandOf: (row: AvailabilityRow) => boolean | null;
  nameOf: (row: AvailabilityRow) => string;
  stale: Map<string, StaleInfo | null>;
};

/* ------------------------------------------------------------ every entry -- */

function EveryEntry({
  rows,
  limit,
  settled,
  derived,
  tagFor,
}: {
  rows: readonly AvailabilityRow[];
  limit: number;
  settled: boolean;
  derived: Derived;
  tagFor: (row: AvailabilityRow) => ReactNode;
}) {
  const [provider, setProvider] = useState("");
  const [platform, setPlatform] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({
    key: "provider",
    descending: false,
  });
  const providers = useMemo(() => providersOf(rows), [rows]);
  const platforms = useMemo(
    () =>
      [...new Set(rows.map((r) => r.platform))].sort((a, b) =>
        a === FIRST_PARTY ? -1 : b === FIRST_PARTY ? 1 : a.localeCompare(b),
      ),
    [rows],
  );
  const sorted = useMemo(() => {
    const order = (row: AvailabilityRow) => STATUS_ORDER.indexOf(row.status);
    const when = (row: AvailabilityRow) =>
      (row.retirementDateKind === "exact" && row.retirementDate) ||
      (row.retirementDateKind === "not-before" && row.retirementNotBefore) ||
      "9999";
    const byProvider = (a: AvailabilityRow, b: AvailabilityRow) =>
      a.provider.localeCompare(b.provider) ||
      (a.platform === FIRST_PARTY ? -1 : 0) -
        (b.platform === FIRST_PARTY ? -1 : 0) ||
      a.platform.localeCompare(b.platform) ||
      order(a) - order(b) ||
      derived.nameOf(a).localeCompare(derived.nameOf(b));
    const compare: Record<
      SortKey,
      (a: AvailabilityRow, b: AvailabilityRow) => number
    > = {
      provider: byProvider,
      model: (a, b) =>
        derived.nameOf(a).localeCompare(derived.nameOf(b)) || byProvider(a, b),
      status: (a, b) => order(a) - order(b) || byProvider(a, b),
      retirement: (a, b) => when(a).localeCompare(when(b)) || byProvider(a, b),
    };
    const list = [...rows].sort(compare[sort.key]);
    return sort.descending ? list.reverse() : list;
  }, [rows, sort, derived]);
  const statusTest = STATUS_FILTERS.find((f) => f.id === status)?.test;
  const shown = (row: AvailabilityRow) =>
    (!provider || row.provider === provider) &&
    (!platform || row.platform === platform) &&
    (!statusTest || statusTest(row));
  const matching = rows.filter(shown).length;
  const filtered = Boolean(provider || platform || status);
  const sortButton = (key: SortKey) => (
    <button
      type="button"
      className="av-sort"
      aria-pressed={sort.key === key}
      onClick={() =>
        startTransition(() =>
          setSort((s) =>
            s.key === key
              ? { key, descending: !s.descending }
              : { key, descending: false },
          ),
        )
      }
    >
      {SORT_LABELS[key]}
      <span aria-hidden="true">
        {sort.key === key ? (sort.descending ? " ▼" : " ▲") : ""}
      </span>
    </button>
  );
  const ariaSort = (key: SortKey) =>
    sort.key === key
      ? sort.descending
        ? "descending"
        : "ascending"
      : undefined;
  return (
    <div className="av-every">
      <h4 className="av-subhead" id="av-every-title">
        Every entry
      </h4>
      <div className="av-filters">
        <label>
          Provider
          <select
            aria-label="Entries by provider"
            value={provider}
            onChange={(e) => {
              const value = e.target.value;
              startTransition(() => setProvider(value));
            }}
          >
            <option value="">All providers</option>
            {providers.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          Platform
          <select
            aria-label="Entries by platform"
            value={platform}
            onChange={(e) => {
              const value = e.target.value;
              startTransition(() => setPlatform(value));
            }}
          >
            <option value="">All platforms</option>
            {platforms.map((p) => (
              <option key={p} value={p}>
                {platformWords(p)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            aria-label="Entries by status"
            value={status}
            onChange={(e) => {
              const value = e.target.value;
              startTransition(() => setStatus(value));
            }}
          >
            <option value="">All statuses</option>
            {STATUS_FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="av-count" role="status">
        <span>
          {matching} of {counted(rows.length, "entry", "entries")}
        </span>
        {filtered ? (
          <button
            type="button"
            className="live-text-button"
            onClick={() =>
              startTransition(() => {
                setProvider("");
                setPlatform("");
                setStatus("");
              })
            }
          >
            Show every entry
          </button>
        ) : null}
      </div>
      <div
        className="av-table-frame av-scroll"
        tabIndex={0}
        role="region"
        aria-label="Every entry (scrolls)"
      >
        <table
          className="cs-table av-table av-every-table"
          role="table"
          aria-labelledby="av-every-title"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col" aria-sort={ariaSort("model")}>
                {sortButton("model")}
              </th>
              <th
                role="columnheader"
                scope="col"
                aria-sort={ariaSort("provider")}
              >
                {sortButton("provider")}
              </th>
              <th
                role="columnheader"
                scope="col"
                aria-sort={ariaSort("status")}
              >
                {sortButton("status")}
              </th>
              <th
                role="columnheader"
                scope="col"
                aria-sort={ariaSort("retirement")}
              >
                {sortButton("retirement")}
              </th>
              <th role="columnheader" scope="col">
                Deprecation
              </th>
              <th role="columnheader" scope="col">
                Replacement
              </th>
              <th role="columnheader" scope="col">
                Source
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {sorted.slice(0, settled ? limit : 0).map((row) => (
              <EntryRow
                key={row.key}
                row={row}
                hidden={!shown(row)}
                name={derived.nameOf(row)}
                mode={derived.modeOf(row)}
                why={derived.record.get(row.key)}
                tag={tagFor(row)}
              />
            ))}
          </tbody>
        </table>
        {!settled ? (
          <Preparing words="Loading the record behind each entry" />
        ) : null}
      </div>
    </div>
  );
}

/**
 * A loading line: the words in view at once, and a live region that is
 * empty at mount and filled after it, so they are announced (C-12.6).
 */
export function Preparing({ words }: { words: string }) {
  const [said, setSaid] = useState("");
  useEffect(() => setSaid(words), [words]);
  return (
    <p className="av-preparing">
      <span aria-hidden="true">{words}</span>
      <span className="cs-sr" role="status">
        {said}
      </span>
    </p>
  );
}

/** The verbatim passage an entry's status rests on, or the unverified claim. */
function Why({ record }: { record: AvailabilityDetailRow | undefined }) {
  const claim = unverifiedNote(record);
  const snippet = record?.evidence?.[0]?.snippet;
  if (!claim && !snippet) return null;
  return (
    <details className="av-why">
      <summary>Why?</summary>
      {snippet ? <q className="av-why-quote">{snippet}</q> : null}
      {claim ? <p className="av-why-claim">{claim}</p> : null}
    </details>
  );
}

const EntryRow = memo(
  function EntryRow({
    row,
    hidden,
    name,
    mode,
    why,
    tag,
  }: {
    row: AvailabilityRow;
    hidden: boolean;
    name: string;
    mode: ReadMode | null | undefined;
    why: AvailabilityDetailRow | undefined;
    tag: ReactNode;
  }) {
    return (
      <tr
        role="row"
        data-entry={row.key}
        hidden={hidden}
        className={isUnavailable(row) ? "cs-unavailable" : undefined}
      >
        <td role="cell" data-label="Model">
          <ModelCell row={row} name={name} />
        </td>
        <td role="cell" data-label="Provider · platform">
          {laneWords(row.provider, row.platform)}
        </td>
        <td role="cell" data-label="Status">
          {/* One node, so a stacked row keeps the tag and its Why? together
              beside the label. */}
          <div className="av-status">
            {tag}
            <Why record={why} />
          </div>
        </td>
        <td role="cell" data-label="Retirement">
          <CellText cell={retirementCell(row)} />
        </td>
        <td role="cell" data-label="Deprecation">
          <CellText cell={deprecationCell(row)} />
        </td>
        <td role="cell" data-label="Replacement">
          <ReplacementText row={row} />
        </td>
        <td role="cell" data-label="Source">
          <EvidenceLink row={row} mode={mode} />
        </td>
      </tr>
    );
  },
  (a, b) =>
    a.row === b.row &&
    a.hidden === b.hidden &&
    a.name === b.name &&
    a.mode === b.mode &&
    a.why === b.why,
);

function ReplacementText({ row }: { row: AvailabilityRow }) {
  const cell = replacementCell(row);
  return cell.missing ? (
    <CellText cell={cell} />
  ) : (
    <code className="av-api-id">{cell.text}</code>
  );
}

/* ------------------------------------------------------- retirement dates -- */

/**
 * A mark's kind in words: one entry's ("retires 30 Nov 2026") or a plate's
 * ("7 entries scheduled to retire"). An available entry's not-before date is
 * the floor its provider gives ("not sooner than"); a retired entry's is a
 * bound on when it went ("not before").
 */
export function markWords(mark: AxisMark): string {
  const plate = mark.entries.length > 1;
  switch (mark.kind) {
    case "retired":
      return "retired";
    case "scheduled":
      return plate ? "scheduled to retire" : "retires";
    case "deprecation":
      return "deprecated";
    case "last-supported":
      return "last supported";
    case "not-before":
      return `${plate ? "with " : ""}retirement ${
        mark.entries.every((e) => e.row.status === "available")
          ? "not sooner than"
          : "not before"
      }`;
  }
}

/**
 * A mark's date in words. A scheduled retirement whose day has passed says
 * so in the library's words (P-AV-1): nothing has confirmed it happened.
 */
function markWhen(mark: AxisMark, today: string): string {
  const passed =
    mark.kind === "scheduled" && dayIndex(mark.date) < dayIndex(today);
  return `${markWords(mark)} ${dateWords(mark.date)}${
    passed ? " · retirement date passed · not confirmed by a docs check" : ""
  }`;
}

type TableFilter =
  | { kind: "mark"; mark: AxisMark }
  | { kind: "unannounced"; provider: string }
  | null;

function Retirement({
  rows,
  shown,
  tableRows,
  limit,
  model,
  today,
  derived,
  tagFor,
}: {
  rows: readonly AvailabilityRow[];
  shown: boolean;
  tableRows: readonly AvailabilityRow[];
  limit: number;
  model: ReturnType<typeof axisModel> | null;
  today: string;
  derived: Derived;
  tagFor: (row: AvailabilityRow) => ReactNode;
}) {
  const [provider, setProvider] = useState("");
  const [filter, setFilter] = useState<TableFilter>(null);
  const [focusRow, setFocusRow] = useState<{
    key: string;
    token: number;
  } | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  // Counted from the entries themselves, so the frame states them before the
  // per-entry record is in (the record decides only filled or hollow): a
  // count that is not known yet is never printed as zero.
  const datedCount = useMemo(
    () => rows.filter((r) => axisEntries(r, () => true).length > 0).length,
    [rows],
  );
  const datedKeys = useMemo(
    () => new Set(model?.dated.map((r) => r.key)),
    [model],
  );
  const unannouncedCount = useMemo(
    () => rows.filter(notAnnounced).length,
    [rows],
  );
  const lastCount = useMemo(
    () =>
      rows.filter((r) =>
        lastSupported(r, derived.kindOf(r), derived.modeOf(r), today),
      ).length,
    [rows, derived, today],
  );
  const printed = rows.filter((r) => r.lastSupportedDate).length;
  // Stable between renders, so the axis names its marks once per change.
  const dims = useCallback(
    (p: string) => Boolean(provider && provider !== p),
    [provider],
  );
  const providers = useMemo(
    () =>
      providersOf(
        tableRows.length ? tableRows : rows.filter((r) => notAnnounced(r)),
      ),
    [tableRows, rows],
  );
  const inFilter = (row: AvailabilityRow) => {
    if (provider && row.provider !== provider) return false;
    if (!filter) return true;
    if (filter.kind === "unannounced")
      return row.provider === filter.provider && notAnnounced(row);
    return filter.mark.entries.some((e) => e.row.key === row.key);
  };
  const showing = tableRows.filter(inFilter).length;
  const filterWords = (() => {
    if (filter?.kind === "mark") {
      const m = filter.mark;
      const lane = m.entries[0].row;
      return `${laneWords(lane.provider, lane.platform)}: showing the ${counted(m.entries.length, "entry", "entries")} ${m.entries.length > 1 ? "" : "that "}${markWhen(m, today)}${FILTER_FILL[fillWord(m.firstHand)]}.`;
    }
    if (filter?.kind === "unannounced")
      return `Showing the ${counted(showing, "entry", "entries")} of ${filter.provider} with no retirement date announced.`;
    if (provider)
      return `Showing ${showing} of ${counted(tableRows.length, "entry", "entries")}: ${provider}.`;
    return null;
  })();
  // Enter on a mark: its row, in view and focused. A filter that hides the
  // row is cleared first; the row may still be in a later slice, so focus
  // waits for it to render.
  useLayoutEffect(() => {
    if (!focusRow) return;
    const row = document.getElementById(retirementRowId(focusRow.key));
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: "instant" });
    row.focus({ preventScroll: true });
    setFocusRow(null);
  }, [focusRow, limit, filter, provider]);
  const describe = useCallback(
    (mark: AxisMark) => describeMark(mark, derived, today),
    [derived, today],
  );
  const describeUnannounced = useCallback(
    (p: string) => {
      const group = model?.notAnnounced.find((g) => g.provider === p);
      const n = group?.rows.length ?? 0;
      return {
        name: `${p}: ${counted(n, "entry", "entries")}, no retirement date announced. Press Enter to list ${n === 1 ? "it" : "them"} in the table.`,
        tip: [
          `${p}: ${counted(n, "entry", "entries")}, no retirement date announced`,
          ...(group?.rows.map((r) => `${derived.nameOf(r)} · ${r.status}`) ??
            []),
        ],
      };
    },
    [model, derived],
  );
  return (
    <>
      <FrameLine
        label={`RETIREMENT DATES :: ${counted(datedCount, "DATED ENTRY", "DATED ENTRIES")} :: ${unannouncedCount} NOT ANNOUNCED`}
      />
      <h3 className="av-h3" id="av-retirement-title">
        Retirement dates by provider
      </h3>
      <p className="av-deck">
        One lane per provider and platform; a plate holds the entries of one
        kind on one day whose dates were read the same way. Filled marks and
        solid edges: dates read on the provider's own documentation or
        announcement. Hollow marks, outlined halves and dashed edges
        (unverified): a forum, an independent page, or a provider page known
        only through a search summary, as each row says.
      </p>
      {derived.failed ? (
        <p className="av-deck">
          The per-entry record did not load, so how each provider page was read
          is unknown: those dates are drawn as not established and say so.
        </p>
      ) : null}
      <p
        className="av-last"
        data-last-supported={derived.loaded ? lastCount : undefined}
      >
        {printed === 0
          ? `None of the ${counted(rows.length, "entry", "entries")} has a separate last-supported date. Retired entries show the retirement date their source gives.`
          : `${counted(printed, "entry's source prints", "entries' sources print")} a separate last-supported date, drawn as its own mark.`}
        {/* Which pages were read is in the per-entry record: the count waits
            for it rather than say a number it cannot know yet. */}
        {derived.loaded
          ? ` Where that source is the provider's own documentation or announcement, read from the page, its retirement date is also the last day supported: ${counted(lastCount, "entry has", "entries have")} one ("Supported until" while the date is ahead).`
          : null}
      </p>
      <div className="av-filters">
        <label>
          Provider
          <select
            aria-label="Retirement dates: provider"
            value={provider}
            onChange={(e) => {
              const value = e.target.value;
              startTransition(() => {
                setProvider(value);
                setFilter(null);
              });
            }}
          >
            <option value="">All providers</option>
            {providers.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      {model ? (
        <RetirementAxis
          model={model}
          today={today}
          todayLabel={todayWords(today, Boolean(import.meta.env?.DEV))}
          describe={describe}
          describeUnannounced={describeUnannounced}
          dim={dims}
          keyId="av-axis-key"
          shown={shown}
          onActivate={(mark) => {
            // Focus goes to the first of the mark's rows in the table's own
            // order, so the reader starts at the top of what it shows.
            const keys = new Set(mark.entries.map((e) => e.row.key));
            const first =
              tableRows.find((r) => keys.has(r.key))?.key ??
              mark.entries[0].row.key;
            startTransition(() => {
              if (mark.entries.length > 1) {
                setFilter({ kind: "mark", mark });
                setProvider("");
              } else if (
                !tableRows.some((r) => r.key === first && inFilter(r))
              ) {
                setFilter(null);
                setProvider("");
              }
              setFocusRow({ key: first, token: Date.now() });
            });
          }}
          onActivateUnannounced={(p) => {
            const first = tableRows.find(
              (r) => r.provider === p && notAnnounced(r),
            );
            startTransition(() => {
              setFilter({ kind: "unannounced", provider: p });
              setProvider("");
              if (first) setFocusRow({ key: first.key, token: Date.now() });
            });
          }}
          onEscape={() => startTransition(() => setFilter(null))}
        />
      ) : (
        <div className="av-axis-frame">
          <Preparing words="Preparing the retirement axis" />
        </div>
      )}
      <ul className="av-axis-key" id="av-axis-key">
        <li>
          <span className="av-key-mark" data-key="filled" aria-hidden="true" />
          Filled circle: retirement date on the provider's own page, read from
          the page
        </li>
        <li>
          <span className="av-key-mark" data-key="hollow" aria-hidden="true" />
          Hollow circle: unverified date, from another page or a search summary
        </li>
        <li>
          <span className="av-key-mark" data-key="tick" aria-hidden="true" />
          Half-filled: deprecation date; an outlined half is unverified
        </li>
        <li>
          <span className="av-key-mark" data-key="band" aria-hidden="true" />
          Open band: retirement not before this date; dashed is unverified
        </li>
        <li>
          <span className="av-key-mark" data-key="plate" aria-hidden="true" />
          Plate: several entries of one kind on one day (
          <span aria-hidden="true">⊘ </span>retirement,{" "}
          <span aria-hidden="true">◐ </span>deprecation,{" "}
          <span aria-hidden="true">≥ </span>not before); a dashed edge is
          unverified; Enter lists them below
        </li>
        <li>
          <span className="av-key-mark" data-key="today" aria-hidden="true" />
          Dashed rule: the date this page counts from
        </li>
      </ul>
      <h4 className="av-subhead" id="av-retirement-table-title">
        Retirement dates
      </h4>
      <div className="av-count" role="status">
        {/* Empty while the table waits for the record: no count until its
            rows are known. */}
        <span>
          {filterWords ??
            (model
              ? `${counted(tableRows.length, "entry", "entries")}: every date the axis draws, and the entries with no retirement date announced.`
              : null)}
        </span>
        {filter || provider ? (
          <button
            type="button"
            className="live-text-button"
            onClick={() =>
              startTransition(() => {
                setFilter(null);
                setProvider("");
              })
            }
          >
            Show every row
          </button>
        ) : null}
      </div>
      <AvailabilityTable
        caption="Retirement dates"
        labelledBy="av-retirement-table-title"
        className="av-retirement-table"
        tableRef={tableRef}
        rows={tableRows}
        limit={limit}
        settled={Boolean(model)}
        columns={RETIREMENT_COLUMNS}
        derived={derived}
        tagFor={tagFor}
        today={today}
        isHidden={(row) => !inFilter(row)}
        rowId={retirementRowId}
        dated={(row) => datedKeys.has(row.key)}
      />
    </>
  );
}

export const retirementRowId = (key: string) => `av-ret-${domId(key)}`;

/** A plate filter's words name how its dates were read when not first-hand. */
const FILTER_FILL = {
  filled: "",
  hollow: " (unverified dates)",
  unknown: " (how their sources were read is not loaded)",
} as const;

/**
 * How a plate's dates were read, in words (every entry in a plate shares
 * it): first-hand, unverified, or not known while the record is not loaded.
 */
const PLATE_FILL = {
  filled:
    "Each date was read on the provider's own documentation or announcement.",
  hollow:
    "None was read on the provider's own page; each row names its source.",
  unknown: "How their sources were read is not loaded.",
} as const;

/**
 * A mark's accessible name and tip: every fact it encodes, in words. A date
 * not established first-hand is named "Unverified" (T-7) whatever its kind:
 * a retirement, a deprecation, a not-before date or a plate of them.
 */
export function describeMark(
  mark: AxisMark,
  derived: Pick<Derived, "kindOf" | "modeOf" | "nameOf">,
  today: string,
): { name: string; tip: string[] } {
  const first = mark.entries[0].row;
  const lane = laneWords(first.provider, first.platform);
  const when = markWhen(mark, today);
  const fill = fillWord(mark.firstHand);
  if (mark.entries.length > 1) {
    const names = mark.entries.map((e) => derived.nameOf(e.row));
    const head = `${lane}: ${counted(mark.entries.length, "entry", "entries")} ${when}`;
    return {
      name: `${fill === "hollow" ? "Unverified dates. " : ""}${head}. ${PLATE_FILL[fill]} Press Enter to list them in the table.`,
      tip: [`${head}${fill === "hollow" ? " (unverified)" : ""}`, ...names],
    };
  }
  const row = mark.entries[0].row;
  const source = evidenceSource(row.firstEvidenceUrl);
  const mode = derived.modeOf(row);
  const sourceWords = source
    ? `Source: ${source.host}, ${source.kind ?? "page of unrecorded kind"}${
        mode
          ? `, ${READ_WORDS[mode]}`
          : mode === undefined
            ? "; how it was read is not loaded"
            : ""
      }.`
    : "No source recorded.";
  const last =
    mark.kind === "retired" || mark.kind === "scheduled"
      ? lastSupported(row, source?.kind ?? null, mode, today)
      : null;
  const name = `${fill === "hollow" ? "Unverified date. " : ""}${lane}: ${derived.nameOf(row)}, ${when}.${last ? ` ${last.words}.` : ""} ${sourceWords}`;
  return {
    name,
    tip: [
      `${derived.nameOf(row)} · ${lane}`,
      `${when}${fill === "hollow" ? " (unverified)" : ""}`,
      ...(last ? [last.words] : []),
      sourceWords,
    ],
  };
}

/* ---------------------------------------------------------------- tables -- */

type Column =
  | "model"
  | "provider"
  | "status"
  | "dates"
  | "last"
  | "replacement"
  | "source";
/** The tables' columns, fixed lists so their rows' memo holds. */
const RETIREMENT_COLUMNS: readonly Column[] = [
  "model",
  "provider",
  "status",
  "dates",
  "replacement",
  "source",
];
const UNAVAILABLE_COLUMNS: readonly Column[] = [
  "model",
  "provider",
  "status",
  "last",
  "source",
];
const COLUMN_WORDS: Record<Column, string> = {
  model: "Model",
  provider: "Provider · platform",
  status: "Status",
  dates: "Dates",
  last: "Last supported",
  replacement: "Replacement",
  source: "Source",
};

/**
 * The axis's dates for one entry, one labelled line each: the retirement
 * date and its kind, the deprecation date, the last day supported. Three
 * narrow lines read better than three wide columns beside the status.
 */
function DatesCell({
  row,
  kind,
  mode,
  today,
}: {
  row: AvailabilityRow;
  kind: SourceKind | null;
  mode: ReadMode | null | undefined;
  today: string;
}) {
  const last = lastSupported(row, kind, mode, today);
  const lines: [string, Cell][] = [
    ["Retirement", retirementCell(row)],
    ["Deprecation", deprecationCell(row)],
    last
      ? [
          last.words.startsWith("Supported until")
            ? "Supported until"
            : "Last supported",
          { text: dateWords(last.date) },
        ]
      : ["Last supported", lastSupportedCell(row, kind, mode, today)],
  ];
  return (
    <dl className="av-dates">
      {lines.map(([label, cell]) => (
        <div key={label}>
          {/* The space lets a narrow cell wrap between label and date. */}
          <dt>{label}</dt>{" "}
          <dd>
            <CellText cell={cell} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One row of the retirement or unavailable table. Memoised: a slice, a
 * filter or a focus move re-renders only the rows whose own facts changed
 * (the tag element is rebuilt each time but says the same for one row).
 */
const TableRow = memo(
  function TableRow({
    row,
    columns,
    name,
    kind,
    mode,
    today,
    tag,
    id,
    dated,
    hidden,
  }: {
    row: AvailabilityRow;
    columns: readonly Column[];
    name: string;
    kind: SourceKind | null;
    mode: ReadMode | null | undefined;
    today: string;
    tag: ReactNode;
    id: string | undefined;
    dated: boolean;
    hidden: boolean;
  }) {
    const cell = (column: Column) => {
      switch (column) {
        case "model":
          return <ModelCell row={row} name={name} />;
        case "provider":
          return laneWords(row.provider, row.platform);
        case "status":
          return tag;
        case "dates":
          return <DatesCell row={row} kind={kind} mode={mode} today={today} />;
        case "last":
          return <CellText cell={lastSupportedCell(row, kind, mode, today)} />;
        case "replacement":
          return <ReplacementText row={row} />;
        case "source":
          return <EvidenceLink row={row} mode={mode} />;
      }
    };
    return (
      <tr
        role="row"
        id={id}
        tabIndex={id ? -1 : undefined}
        data-entry={row.key}
        data-dated={dated ? "" : undefined}
        hidden={hidden}
        className={isUnavailable(row) ? "cs-unavailable" : undefined}
      >
        {columns.map((column) => (
          <td role="cell" key={column} data-label={COLUMN_WORDS[column]}>
            {cell(column)}
          </td>
        ))}
      </tr>
    );
  },
  (a, b) =>
    a.row === b.row &&
    a.columns === b.columns &&
    a.name === b.name &&
    a.kind === b.kind &&
    a.mode === b.mode &&
    a.today === b.today &&
    a.id === b.id &&
    a.dated === b.dated &&
    a.hidden === b.hidden,
);

function AvailabilityTable({
  caption,
  labelledBy,
  className,
  tableRef,
  rows,
  limit,
  settled,
  columns,
  derived,
  tagFor,
  today,
  isHidden,
  rowId,
  dated,
}: {
  caption: string;
  labelledBy?: string;
  className: string;
  tableRef?: RefObject<HTMLTableElement | null>;
  rows: readonly AvailabilityRow[];
  limit: number;
  settled: boolean;
  columns: readonly Column[];
  derived: Derived;
  tagFor: (row: AvailabilityRow) => ReactNode;
  today: string;
  isHidden?: (row: AvailabilityRow) => boolean;
  rowId?: (key: string) => string;
  dated?: (row: AvailabilityRow) => boolean;
}) {
  return (
    <div
      className="av-table-frame av-scroll"
      tabIndex={0}
      role="region"
      aria-label={`${caption} (scrolls)`}
    >
      <table
        className={`cs-table av-table ${className}`}
        role="table"
        ref={tableRef}
        aria-labelledby={labelledBy}
      >
        {labelledBy ? null : <caption className="cs-sr">{caption}</caption>}
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((column) => (
              <th role="columnheader" scope="col" key={column}>
                {COLUMN_WORDS[column]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.slice(0, settled ? limit : 0).map((row) => (
            <TableRow
              key={row.key}
              row={row}
              columns={columns}
              name={derived.nameOf(row)}
              kind={derived.kindOf(row)}
              mode={derived.modeOf(row)}
              today={today}
              tag={tagFor(row)}
              id={rowId?.(row.key)}
              dated={Boolean(dated?.(row))}
              hidden={Boolean(isHidden?.(row))}
            />
          ))}
        </tbody>
      </table>
      {!settled ? (
        <Preparing words="Loading the record behind each entry" />
      ) : null}
    </div>
  );
}
