import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ComponentType, KeyboardEvent } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Database,
  Radio,
  RefreshCw,
  Search,
  TriangleAlert,
} from "lucide-react";
import { CountValue } from "../CountValue";
import { lazyView } from "../LazyView";
import { AvailabilityTag } from "../availability/AvailabilityTag";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { EmptyPanel, FrameLine, LcdMeter } from "../../cosmic";
import { DIRECTORY_ROWS, useFlip } from "../../lib/flip";
import { benchmarks, downloadFile, safeUrl } from "../../lib/catalog";
import { useSlidingIndicator } from "../../lib/motion";
import { identityName } from "../../lib/modelCardData";
import { formatDay } from "../../lib/modelCardLayout";
import {
  availabilityFor,
  availabilityRows,
  countdownToday,
  isUnavailable,
  loadAvailabilityDetail,
} from "../../lib/availability";
import {
  checkLine,
  countWords,
  domId,
  expiryBucket,
  lastSuccessLabel,
  liveRequest,
  payloadKey,
  priceFreshness,
  priceLabel,
  priceRowId,
  pricingKey,
  rateGap,
  serviceClock,
  sourceTime,
  verificationLine,
} from "../../lib/liveSources";
import type {
  LiveSource,
  LiveStatus,
  ModelPrice,
  PricingSnapshot,
} from "../../lib/liveSources";
import { RateLadder } from "./RateLadder";
import { AsOf, SourceHealth } from "./SourceHealth";
import type { AvailabilityTabProps } from "./AvailabilityTab";
import "../../cosmic/pages/live.css";
import "./live.css";
// The API availability tab's sheet arrives with the view (its chunk carries
// no sheet of its own), so the tab is styled the moment it renders.
import "./availability-tab.css";
import sourceRegistry from "../../../data/live/source-registry.json";

const fixedSourceById = new Map(
  sourceRegistry.sources.map((source) => [source.id, source]),
);
/** The fixed registry the local service fetches from. */
const REGISTERED_SOURCES = sourceRegistry.sources.length;

/*
 * The API availability tab loads on intent (hover, focus or press on its
 * tab) or when a link opens it: its chunk and the per-entry record it reads
 * stay out of the view's own arrival.
 */
const availabilityTab = lazyView(
  () => import("./AvailabilityTab"),
  (module) => module.AvailabilityTab,
);
const preloadAvailability = () => {
  availabilityTab.preload().catch(() => undefined);
  loadAvailabilityDetail().catch(() => undefined);
};
const availabilityIntent = {
  onPointerEnter: preloadAvailability,
  onFocus: preloadAvailability,
  onPointerDown: preloadAvailability,
};
const AVAILABILITY_ENTRIES = availabilityRows().length;
/** The day the pricing rows' availability tags count from (lib/availability). */
const AVAILABILITY_DAY = countdownToday();

const snapshots = import.meta.glob("../../../data/pricing/models.json", {
  eager: true,
  import: "default",
});
const initialPricing = Object.values(snapshots)[0] as
  | PricingSnapshot
  | undefined;
/*
 * The chapters' counted words (C-8), as pure functions so the unit tests
 * check the words the view prints. No snapshot is not zero configurations:
 * without one there is no count, no badge and no "0 of 0".
 */
/** "02 :: API PRICING :: 75 MODEL CONFIGURATIONS :: 32 WITH VERIFIED RATES". */
export function pricingFrameLabel(pricing: PricingSnapshot | null | undefined) {
  if (!pricing) return "02 :: API PRICING :: NO SNAPSHOT";
  const n = pricing.models.length;
  const verified = pricing.models.filter(
    (entry) => entry.priceStatus === "verified",
  ).length;
  return `02 :: API PRICING :: ${n} MODEL ${n === 1 ? "CONFIGURATION" : "CONFIGURATIONS"} :: ${verified} WITH VERIFIED RATES`;
}
/** The ledger's frame; an unreachable service's ledger has no count. */
export function ledgerFrameLabel(count: number | null | undefined) {
  return count == null
    ? "03 :: SOURCE LEDGER :: SOURCE COUNT UNKNOWN"
    : `03 :: SOURCE LEDGER :: ${count.toLocaleString("en")} ${count === 1 ? "SOURCE" : "SOURCES"}`;
}
/** The pricing tab's badge: the snapshot's configurations, or none at all. */
export function pricingBadge(pricing: PricingSnapshot | null | undefined) {
  return pricing ? pricing.models.length : null;
}
/** The pricing result line: a count only when there is a snapshot. */
export function pricingCountWords(
  shown: number,
  pricing: PricingSnapshot | null | undefined,
) {
  return pricing
    ? `${shown} of ${pricing.models.length} model configurations`
    : "No pricing snapshot";
}
/**
 * The pricing date says what it is (R-2): the day the rates were verified,
 * and whether that is the checked-in pricing snapshot or the local
 * service's answer; never a check of today.
 */
export function ratesVerifiedWords(
  pricing: PricingSnapshot | null | undefined,
  fromSnapshot: boolean,
) {
  return pricing?.verifiedAt
    ? `Rates verified ${formatDay(pricing.verifiedAt)} (${fromSnapshot ? "pricing snapshot" : "as the local service reports them"}).`
    : "";
}

const scopeNames: Record<string, string> = {
  all: "All registered sources",
  price: "API pricing",
  report: "Score reports",
  benchmark: "Benchmark references",
  release: "Model releases",
  review: "External benchmark reviews",
  research: "Research source checks",
};
/** A registry kind as a sentence-case label. */
const kindLabel: Record<string, string> = {
  pricing: "Pricing",
  report: "Report",
  benchmark: "Benchmark",
  release: "Release",
  review: "Review",
  research: "Research",
};
/*
 * A fetch or monitoring command has one of these states, and only a real
 * request or the service's own report moves it (after the Taste motion
 * playbook's command states):
 * idle; requesting while its request is in flight (no denominator yet);
 * working while the service reports the fetch running; done for a short
 * acknowledgement once the service reports it finished; error when the
 * request failed, until the next try.
 */
type CommandState = "idle" | "requesting" | "working" | "done" | "error";
const busy = (state: CommandState) =>
  state === "requesting" || state === "working";
/** The command a request belongs to: the scope fetch, one source, monitoring. */
type CommandTarget = "all" | "monitor" | `source:${string}`;
/** A row's result status after a fetch; "checking" is not a result yet. */
const settledStatus = new Set([
  "changed",
  "unchanged",
  "error",
  "ok",
  "fetched",
]);
const ackTone = (status: string) =>
  status === "error" ? "error" : status === "changed" ? "changed" : "ok";
/** An acknowledgement: `at` times its tint (performance clock), `time` is the wall clock it says. */
type RowAck = { token: number; tone: string; at: number; time: number };
/** How long an acknowledgement plays (live.css `live-row-ack`). */
const ACK_MS = 1100;
/** What a reader compares in a price row: its rates and evidence state. */
const priceSignature = (entry: ModelPrice) =>
  JSON.stringify([
    entry.input,
    entry.cachedInput,
    entry.output,
    entry.priceStatus,
    Boolean(entry.stale || entry.freshness?.status === "stale"),
    entry.tiers?.map((tier) => [tier.input, tier.cachedInput, tier.output]),
  ]);
/**
 * Everything a price row prints: the compared signature plus the evidence
 * it shows in words (verification, freshness, conditions, source). The
 * memoised row re-renders only when this, its expiry hour or its
 * acknowledgement changes.
 */
const rowSignature = (entry: ModelPrice) =>
  JSON.stringify([
    priceSignature(entry),
    entry.verifiedAt,
    entry.freshness,
    entry.conditions,
    entry.sourceUrl,
    entry.conditionsSources?.map((source) => [
      source.url,
      source.verifiedAt,
      source.sha256,
    ]),
    entry.tiers?.map((tier) => [tier.id, tier.label, tier.conditions]),
  ]);

/* Availability filter labels: short at phone widths, so the select never
   truncates its current value. */
const narrowQuery = "(max-width: 420px)";
const subscribeNarrow = (notify: () => void) => {
  const query = window.matchMedia?.(narrowQuery);
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
};
const useNarrow = () =>
  useSyncExternalStore(
    subscribeNarrow,
    () => Boolean(window.matchMedia?.(narrowQuery).matches),
    () => false,
  );

/**
 * A brief highlight that settles. Give it `key={ack.token}` so each new
 * result remounts it and plays it once; the row itself never remounts.
 * It plays only while it is younger than its animation (data-fresh), so
 * showing its tab again or re-including a filtered row never replays an
 * old result; the settled mark stays, invisible, carrying its tone. With
 * reduced motion it never plays: it is a still 3px rule in its tone.
 */
function RowAck({ ack }: { ack?: RowAck }) {
  const [fresh, setFresh] = useState(
    () => !!ack && performance.now() - ack.at < ACK_MS,
  );
  useEffect(() => {
    if (!fresh || !ack) return;
    const timer = window.setTimeout(
      () => setFresh(false),
      Math.max(0, ACK_MS - (performance.now() - ack.at)),
    );
    return () => window.clearTimeout(timer);
  }, [fresh, ack]);
  return ack ? (
    <span
      className="live-row-ack"
      data-tone={ack.tone}
      data-fresh={fresh || undefined}
      aria-hidden="true"
    />
  ) : null;
}

/** "Updated 14:03:22 UTC": the words that stay while a row's acknowledgement exists. */
const Updated = ({ ack }: { ack?: RowAck }) =>
  ack ? (
    <span className="live-updated" data-tone={ack.tone}>
      Updated {serviceClock(ack.time)}
    </span>
  ) : null;

const statusLabel: Record<string, string> = {
  pending: "Not fetched",
  unchecked: "Not fetched",
  checking: "Fetching",
  fetched: "Acquired",
  ok: "Acquired",
  unchanged: "Unchanged",
  changed: "Changed",
  error: "Fetch failed",
};

/** A figure the service reports: unknown is "—", below ten is words. */
function Figure({ value }: { value: number | null }) {
  if (value == null)
    return (
      <strong className="live-metric-figure">
        <span aria-hidden="true">—</span>
        <span className="sr-only">unknown</span>
      </strong>
    );
  if (value < 10)
    return <strong className="live-metric-figure">{countWords(value)}</strong>;
  return (
    <CountValue as="strong" className="live-metric-figure" value={value} />
  );
}

type PriceRowProps = {
  entry: ModelPrice;
  ack?: RowAck;
  /** The hour this row's expiry was judged in. */
  bucket: number;
  signature: string;
};

const PriceRow = memo(
  function PriceRow({ entry, ack }: PriceRowProps) {
    const [tierId, setTierId] = useState("");
    const selectedTier = entry.tiers?.find((tier) => tier.id === tierId);
    const price = selectedTier || entry;
    const cacheTier =
      selectedTier ||
      entry.tiers?.find((tier) => tier.id === "standard") ||
      entry.tiers?.[0];
    const gap = rateGap(entry);
    const freshness = priceFreshness(entry);
    const expired = freshness.expired && !entry.freshness?.error;
    const missing =
      entry.priceStatus === "not-published" ? "Not published" : "Not verified";
    // A model its availability entry marks retired or no longer listed keeps
    // its listed rates, struck through beside the tag that says why; a row
    // without a rate keeps its own words (a gap is never struck).
    const availability = availabilityFor(entry.modelId);
    const gone = isUnavailable(availability);
    const struck = gone && !gap;
    const cell = (value: number | null) => {
      const words = value == null ? missing : priceLabel(value, price.currency);
      return struck ? <s>{words}</s> : words;
    };
    const referenceName = gap?.referenceModelId
      ? identityName(gap.referenceModelId)
      : null;
    return (
      <article
        className="live-price-row"
        id={priceRowId(entry.modelId)}
        data-price-model={entry.modelId}
        data-row-key={entry.modelId}
        data-gap={gap?.kind}
      >
        <RowAck ack={ack} key={ack?.token} />
        <div className="live-price-identity">
          <span>{entry.provider}</span>
          {/* A priced identity in this snapshot has a Model Card; a price for
              an id the snapshot does not hold gets no link to a missing page. */}
          <div className="live-price-name">
            <h3>{entry.modelName}</h3>
            {identityName(entry.modelId) && (
              <ModelCardLink
                modelId={entry.modelId}
                variant="icon"
                className="live-cardlink"
              />
            )}
          </div>
          {/* Age alone is said once, on the page line; a row's own label is
              kept for a source whose check failed. A row without a rate
              says why in its values, never "stale", and its date is the
              last time its source was retrieved (a later check may have
              failed: that check is not a retrieval). */}
          {freshness.sourceProblem ? (
            <span className="live-state live-state-stale">
              <TriangleAlert size={12} aria-hidden="true" />
              STALE · LAST VERIFIED RATES
            </span>
          ) : null}
          {gone ? (
            <AvailabilityTag
              row={availability}
              today={AVAILABILITY_DAY.today}
              asOf={AVAILABILITY_DAY.asOf}
              dense
            />
          ) : null}
          {gap?.kind === "not-published" ? null : (
            <span className="live-state" data-state={entry.priceStatus}>
              {gap ? "Source last retrieved" : "Verified"}{" "}
              {freshness.verifiedAt
                ? formatDay(freshness.verifiedAt)
                : "on an unknown date"}
            </span>
          )}
          <Updated ack={ack} />
        </div>
        <div className="live-price-values">
          {gap ? (
            <p className="live-price-gap" data-gap={gap.kind}>
              {gap.words}
              {gap.referenceModelId && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="sr-only">. </span>
                  reference identity{" "}
                  {referenceName ? (
                    <ModelCardLink
                      modelId={gap.referenceModelId}
                      className="live-reflink"
                    />
                  ) : (
                    <code>{gap.referenceModelId}</code>
                  )}
                </>
              )}
            </p>
          ) : (
            <>
              <div>
                <span className="live-price-label">Input</span>
                <strong>{cell(price.input)}</strong>
              </div>
              <div>
                <span className="live-price-label">Cached input</span>
                <strong>{cell(price.cachedInput)}</strong>
              </div>
              <div>
                <span className="live-price-label">Output</span>
                <strong>{cell(price.output)}</strong>
              </div>
              <p className="live-price-unit">
                {entry.unit} · {price.currency}
                {struck ? (
                  <span className="cs-sr">
                    {" "}
                    · listed rates, struck through: the model is marked
                    unavailable
                  </span>
                ) : null}
              </p>
            </>
          )}
        </div>
        <div className="live-price-proof">
          {entry.tiers?.length > 0 && (
            <label>
              Pricing tier
              <select
                aria-label={`Pricing tier for ${entry.modelName}`}
                value={tierId}
                onChange={(event) => setTierId(event.target.value)}
              >
                <option value="">Default / listed rate</option>
                {entry.tiers.map((tier) => (
                  <option key={tier.id} value={tier.id}>
                    {tier.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <details>
            <summary>Conditions & fixed source</summary>
            <p>{selectedTier?.conditions || entry.conditions}</p>
            {cacheTier?.cacheWrite != null && (
              <p>
                Cache write:{" "}
                {priceLabel(cacheTier.cacheWrite, cacheTier.currency)}{" "}
                {entry.unit}
              </p>
            )}
            {cacheTier?.cacheWrite5m != null && (
              <p>
                Cache write · 5 minutes:{" "}
                {priceLabel(cacheTier.cacheWrite5m, cacheTier.currency)}{" "}
                {entry.unit}
              </p>
            )}
            {cacheTier?.cacheWrite1h != null && (
              <p>
                Cache write · 1 hour:{" "}
                {priceLabel(cacheTier.cacheWrite1h, cacheTier.currency)}{" "}
                {entry.unit}
              </p>
            )}
            {entry.pricingReferenceModelId && (
              <p>
                Underlying API model:{" "}
                {identityName(entry.pricingReferenceModelId) ? (
                  <ModelCardLink
                    modelId={entry.pricingReferenceModelId}
                    className="live-reflink"
                  />
                ) : (
                  <code>{entry.pricingReferenceModelId}</code>
                )}
                . Harness and tool costs require separate accounting.
              </p>
            )}
            {entry.freshness?.error && (
              <p className="live-proof-note">
                <TriangleAlert size={12} aria-hidden="true" />
                Refresh: {entry.freshness.error}
              </p>
            )}
            {expired && (
              <p className="live-proof-note">
                <TriangleAlert size={12} aria-hidden="true" />A current price
                check is needed. Verification expires after 24 hours; the last
                recorded rates are retained.
              </p>
            )}
            <p>
              Price verified:{" "}
              {entry.verifiedAt
                ? sourceTime(entry.verifiedAt)
                : "Not established"}
            </p>
            <code>{entry.sourceUrl}</code>
            {entry.conditionsSources
              ?.filter((source) => safeUrl(source.url))
              .map((source) => (
                <div key={source.url} className="live-condition-source">
                  <p>{source.scope}</p>
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.url}
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                  <p>Conditions verified: {sourceTime(source.verifiedAt)}</p>
                  <code>{source.sha256}</code>
                </div>
              ))}
          </details>
          {safeUrl(entry.sourceUrl) && (
            <a href={entry.sourceUrl} target="_blank" rel="noreferrer">
              Official pricing
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          )}
        </div>
      </article>
    );
  },
  (before, after) =>
    before.signature === after.signature &&
    before.bucket === after.bucket &&
    before.ack?.token === after.ack?.token,
);

function SourceFetchButton({
  name,
  state,
  disabled,
  onFetch,
}: {
  name: string;
  state: CommandState;
  disabled: boolean;
  onFetch: () => void;
}) {
  return (
    <button
      className="live-text-button"
      data-command={state}
      aria-busy={busy(state)}
      disabled={disabled}
      aria-label={`Fetch ${name}`}
      onClick={onFetch}
    >
      {state === "error" ? (
        <CircleAlert size={13} aria-hidden="true" />
      ) : (
        <RefreshCw
          size={13}
          aria-hidden="true"
          className={busy(state) ? "is-spinning" : ""}
        />
      )}
      Fetch source
    </button>
  );
}

type Tab = "sources" | "pricing" | "availability";
const TABS: Tab[] = ["pricing", "sources", "availability"];

/**
 * The API availability tab's place in the view: a loading line while its
 * chunk arrives (a real load, said once to a screen reader), the tab once it
 * is in, or an alert with one retry if the chunk could not be loaded.
 */
// Memoised: the view re-renders on every poll of the local service, and
// the tab (500 rows and an axis) should re-render only when it is shown or
// hidden, or the connection changes.
const AvailabilityHost = memo(function AvailabilityHost({
  shown,
  connection,
}: {
  shown: boolean;
  connection: "online" | "lost" | "unknown";
}) {
  const [Tab, setTab] = useState<ComponentType<AvailabilityTabProps> | null>(
    () => availabilityTab.module(),
  );
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (Tab) return;
    let live = true;
    setFailed(false);
    setSaid("Loading the API availability tab");
    availabilityTab.preload().then(
      () => {
        if (live) setTab(() => availabilityTab.module());
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [Tab, attempt]);
  if (Tab)
    return <Tab Tag={AvailabilityTag} shown={shown} connection={connection} />;
  if (failed)
    return (
      <EmptyPanel
        role="alert"
        frame="API AVAILABILITY :: NOT LOADED"
        reason="The API availability tab could not be loaded."
        action={{ label: "Try again", onClick: () => setAttempt((n) => n + 1) }}
      />
    );
  return (
    <p className="cs-loading live-tab-loading">
      <span className="cs-spinner" aria-hidden="true" />{" "}
      <span aria-hidden="true">Loading the API availability tab</span>
      <span className="cs-sr" role="status">
        {said}
      </span>
    </p>
  );
});

export function LiveSources() {
  const [priceModelId, setPriceModelId] = useState(
    () => new URLSearchParams(location.search).get("priceModel") || "",
  );
  const [liveSourceId, setLiveSourceId] = useState(
    () => new URLSearchParams(location.search).get("liveSource") || "",
  );
  const requestedSource = fixedSourceById.get(liveSourceId);
  const [sourceLookup, setSourceLookup] = useState<
    "loading" | "found" | "missing" | "unavailable"
  >("loading");
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [sources, setSources] = useState<LiveSource[]>([]);
  const [total, setTotal] = useState(0);
  const [pricing, setPricing] = useState<PricingSnapshot | undefined>(
    initialPricing,
  );
  const [online, setOnline] = useState(false);
  // When the service last answered (wall clock). It is kept in a ref, so a
  // poll that changes nothing renders nothing; `lostAt` copies it into
  // state once, when a poll fails, and every service figure then says it
  // is "as of" that time.
  const lastAnswer = useRef<number | null>(null);
  const [lostAt, setLostAt] = useState<number | null>(null);
  // The last payload of each kind, as a stable hash: a poll whose payload
  // is unchanged skips its state update (no idle re-render).
  const keys = useRef({ status: "", sources: "", pricing: "" });
  const [error, setError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  // The command whose request is in flight, the one whose last request
  // failed, and a short "finished" acknowledgement once the service
  // reports the fetch it accepted as done.
  const [request, setRequest] = useState<CommandTarget | null>(null);
  const [failedCommand, setFailedCommand] = useState<CommandTarget | null>(
    null,
  );
  const [finished, setFinished] = useState<CommandTarget | null>(null);
  const awaiting = useRef<{ target: CommandTarget; after: number } | null>(
    null,
  );
  // When the view on screen was requested; an older response that arrives
  // late never replaces a newer one.
  const viewStamp = useRef(0);
  const pending = request !== null;
  // Rows whose fetch result changed since the last poll, by source id.
  const [acks, setAcks] = useState<Record<string, RowAck>>({});
  const results = useRef(new Map<string, string>());
  const [priceAcks, setPriceAcks] = useState<Record<string, RowAck>>({});
  const priceResults = useRef(new Map<string, string>());
  const ackCount = useRef(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  const priceFilterRef = useRef<HTMLDivElement>(null);
  const sourceFilterRef = useRef<HTMLDivElement>(null);
  const priceListRef = useRef<HTMLDivElement>(null);
  const sourceListRef = useRef<HTMLDivElement>(null);
  const [scope, setScope] = useState("all");
  const [intervalSeconds, setIntervalSeconds] = useState(900);
  const [kind, setKind] = useState(() => {
    const value = new URLSearchParams(location.search).get("sourceKind") || "";
    return value !== "all" && value in scopeNames ? value : "";
  });
  const [query, setQuery] = useState("");
  const [priceQuery, setPriceQuery] = useState("");
  const [priceProvider, setPriceProvider] = useState("");
  const [priceAvailability, setPriceAvailability] = useState("");
  const [page, setPage] = useState(0);
  const [tab, setTabState] = useState<Tab>(() => {
    const params = new URLSearchParams(location.search);
    const asked = params.get("liveTab");
    if (asked === "availability") return "availability";
    return asked === "sources" ||
      (asked !== "pricing" &&
        (params.has("liveSource") || params.has("sourceKind")))
      ? "sources"
      : "pricing";
  });
  // The availability tab mounts on its first show and then stays, hidden
  // like the others, so a return finds it as it was left.
  const [availabilityOpened, setAvailabilityOpened] = useState(
    () => tab === "availability",
  );
  const setTab = (next: Tab) => {
    if (next === "availability") setAvailabilityOpened(true);
    setTabState(next);
  };
  // A link that names the availability tab (a Journal figure, the Model
  // releases header) lands on it, as a link to an exact row lands on its
  // filter line.
  const [landsOnTab] = useState(
    () =>
      tab === "availability" &&
      new URLSearchParams(location.search).get("liveTab") === "availability",
  );
  const [expanded, setExpanded] = useState<string | null>(null);
  const [events, setEvents] = useState<
    { id: number; message: string; at: string }[]
  >([]);
  // The hour in which rows judge their 24-hour expiry; memoised rows
  // re-check when it turns.
  const [bucket, setBucket] = useState(() => expiryBucket());
  // A ledger row to bring into view once it is rendered (the ladder's
  // "+k tiers" link).
  const [reveal, setReveal] = useState<{ id: string; token: number } | null>(
    null,
  );
  const narrow = useNarrow();
  const pageSize = 20;

  useEffect(() => {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({
      priceModel: priceModelId,
      liveSource: liveSourceId,
      sourceKind: kind,
    })) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    url.searchParams.set("liveTab", tab);
    history.replaceState(
      history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }, [priceModelId, liveSourceId, tab, kind]);

  useEffect(() => {
    const timer = window.setInterval(() => setBucket(expiryBucket()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshView = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String(page * pageSize),
      });
      if (liveSourceId) {
        params.set("limit", "5000");
        params.set("offset", "0");
        // Only the registered URL narrows a lookup. The requested ID is never a fetch target.
        if (requestedSource) params.set("query", requestedSource.url);
      } else {
        if (kind) params.set("kind", kind === "price" ? "pricing" : kind);
        if (query.trim()) params.set("query", query.trim());
      }
      const sentAt = performance.now();
      const result = await Promise.allSettled([
        liveRequest<LiveStatus>("status", { signal }),
        liveSourceId && !requestedSource
          ? Promise.resolve({ sources: [] as LiveSource[], total: 0 })
          : liveRequest<{ sources: LiveSource[]; total: number }>(
              `sources?${params}`,
              { signal },
            ),
        liveRequest<PricingSnapshot>("prices", { signal }),
      ]);
      if (signal?.aborted || sentAt < viewStamp.current) return;
      viewStamp.current = sentAt;
      if (result[0].status === "fulfilled") {
        const next = result[0].value;
        lastAnswer.current = Date.now();
        const key = payloadKey(next);
        if (key !== keys.current.status) {
          keys.current.status = key;
          setStatus(next);
          setEvents((next.events || []).slice(-8).reverse());
        }
        setOnline(true);
        setLostAt(null);
      } else {
        setOnline(false);
        // Figures stay as the service last reported them, marked "as of".
        setLostAt(lastAnswer.current);
      }
      if (result[1].status === "fulfilled") {
        const rows = liveSourceId
          ? result[1].value.sources.filter(
              (source) => source.id === liveSourceId,
            )
          : result[1].value.sources;
        const nextTotal = liveSourceId ? rows.length : result[1].value.total;
        const key = payloadKey([rows, nextTotal]);
        if (key !== keys.current.sources) {
          keys.current.sources = key;
          setSources(rows);
          setTotal(nextTotal);
        }
        setSourceLookup(rows.length ? "found" : "missing");
      } else if (liveSourceId) {
        keys.current.sources = "";
        setSources([]);
        setTotal(0);
        setSourceLookup("unavailable");
      }
      if (result[2].status === "fulfilled") {
        const key = pricingKey(result[2].value);
        if (key !== keys.current.pricing) {
          keys.current.pricing = key;
          setPricing(result[2].value);
        }
      }
    },
    [page, kind, query, liveSourceId, requestedSource],
  );

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    // A new view (page, filter, source) must render its own first answer.
    keys.current.sources = "";
    const update = async () => {
      if (busy || controller.signal.aborted) return;
      busy = true;
      try {
        await refreshView(controller.signal);
      } finally {
        busy = false;
      }
    };
    void update();
    const timer = window.setInterval(() => {
      if (!document.hidden) void update();
    }, 3000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [refreshView]);

  const mutate = async (
    path: "refresh" | "monitor",
    body: Record<string, unknown>,
    message: string,
    target: CommandTarget,
  ) => {
    setRequest(target);
    setFailedCommand(null);
    setFinished(null);
    setError("");
    setActionMessage("");
    try {
      await liveRequest(path, { method: "POST", body: JSON.stringify(body) });
      setActionMessage(message);
      // A fetch is only finished when the service says so, not when it
      // accepts the request.
      if (path === "refresh")
        awaiting.current = { target, after: performance.now() };
      await refreshView();
    } catch (reason) {
      awaiting.current = null;
      setFailedCommand(target);
      setError(
        reason instanceof Error
          ? reason.message
          : "The request could not be completed.",
      );
    } finally {
      setRequest(null);
    }
  };

  // Completion comes from the service's own report: once an accepted fetch
  // is no longer running, acknowledge it once and say so in words.
  useEffect(() => {
    const accepted = awaiting.current;
    if (
      !accepted ||
      request ||
      !status ||
      status.refresh.running ||
      viewStamp.current < accepted.after
    )
      return;
    awaiting.current = null;
    setFinished(accepted.target);
    setActionMessage(
      "Fetch finished. Each source row shows its latest result.",
    );
  }, [status, request]);
  // The acknowledgement is presentation: it settles back to idle.
  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(() => setFinished(null), 1400);
    return () => window.clearTimeout(timer);
  }, [finished]);

  // Acknowledge a row once when its fetch result changes between polls
  // (a new status or a new check time). Rows are matched by source id, and
  // rows that were not on the previous page or result set never flash.
  useEffect(() => {
    const previous = results.current;
    const next = new Map(
      sources.map((source) => [
        source.id,
        `${source.state.status}|${source.state.checkedAt ?? ""}`,
      ]),
    );
    results.current = next;
    const changedRows = sources.filter((source) => {
      const before = previous.get(source.id);
      return (
        before !== undefined &&
        before !== next.get(source.id) &&
        settledStatus.has(source.state.status)
      );
    });
    setAcks((current) => {
      const kept = Object.fromEntries(
        Object.entries(current).filter(([id]) => next.has(id)),
      );
      if (
        !changedRows.length &&
        Object.keys(kept).length === Object.keys(current).length
      )
        return current;
      for (const source of changedRows)
        kept[source.id] = {
          token: ++ackCount.current,
          tone: ackTone(source.state.status),
          at: performance.now(),
          time: Date.now(),
        };
      return kept;
    });
  }, [sources]);

  // The same acknowledgement for a price row whose rates or evidence state
  // changed between two reports from the service. The bundled snapshot is
  // only a starting point, so replacing it on load never flashes.
  useEffect(() => {
    if (!pricing || pricing === initialPricing) return;
    const previous = priceResults.current;
    const next = new Map(
      pricing.models.map((entry) => [entry.modelId, priceSignature(entry)]),
    );
    priceResults.current = next;
    const changedRows = pricing.models.filter(
      (entry) =>
        previous.has(entry.modelId) &&
        previous.get(entry.modelId) !== next.get(entry.modelId),
    );
    setPriceAcks((current) => {
      // Only models in the current report keep an acknowledgement.
      const kept = Object.fromEntries(
        Object.entries(current).filter(([id]) => next.has(id)),
      );
      if (
        !changedRows.length &&
        Object.keys(kept).length === Object.keys(current).length
      )
        return current;
      for (const entry of changedRows)
        kept[entry.modelId] = {
          token: ++ackCount.current,
          tone:
            entry.stale || entry.freshness?.status === "stale"
              ? "error"
              : "changed",
          at: performance.now(),
          time: Date.now(),
        };
      return kept;
    });
  }, [pricing]);

  const commandState = (
    target: CommandTarget,
    working: boolean,
  ): CommandState =>
    request === target
      ? "requesting"
      : working
        ? "working"
        : failedCommand === target
          ? "error"
          : finished === target
            ? "done"
            : "idle";
  const prices = useMemo(
    () =>
      (pricing?.models || []).filter(
        (entry) =>
          (!priceModelId || entry.modelId === priceModelId) &&
          (!priceProvider || entry.provider === priceProvider) &&
          (!priceAvailability ||
            (priceAvailability === "rates"
              ? entry.priceStatus === "verified"
              : entry.priceStatus !== "verified")) &&
          `${entry.modelName} ${entry.provider}`
            .toLowerCase()
            .includes(priceQuery.trim().toLowerCase()),
      ),
    [pricing, priceQuery, priceModelId, priceProvider, priceAvailability],
  );
  const signatures = useMemo(
    () =>
      new Map(
        (pricing?.models || []).map((entry) => [
          entry.modelId,
          rowSignature(entry),
        ]),
      ),
    [pricing],
  );
  // The lines judge age against the clock, so they are re-judged each hour.
  const staleLine = useMemo(() => {
    void bucket;
    return pricing ? verificationLine(pricing.models) : null;
  }, [pricing, bucket]);
  const failedLine = useMemo(() => {
    void bucket;
    return pricing ? checkLine(pricing.models) : null;
  }, [pricing, bucket]);
  const providers = useMemo(
    () =>
      [
        ...new Set((pricing?.models || []).map((entry) => entry.provider)),
      ].sort(),
    [pricing],
  );

  // The service's state: connected, lost after answering (figures are then
  // "as of" its last answer), or never reached (figures are unknown).
  const connection: "online" | "lost" | "unknown" = online
    ? "online"
    : status
      ? "lost"
      : "unknown";
  const asOf = connection === "lost" && lostAt ? serviceClock(lostAt) : "";
  const known = (value: number | undefined) =>
    status && value != null ? value : null;
  const checked = known(status?.counts.checked);
  const changed = known(status?.counts.changed);
  const failed = known(status?.counts.errors ?? status?.counts.error);
  const count = known(status?.counts.total ?? status?.counts.sources);
  // Progress is a count of a total only when the service reports both the
  // total and how many are done; otherwise it is indeterminate, never a
  // made-up 0. Only counts are printed, never a percentage (SPEC R-4). A
  // lost service's last report is not a running fetch: nothing loops then.
  const refreshing = online && Boolean(status?.refresh.running);
  const refreshTotal = status?.refresh.total;
  const refreshDone = status?.refresh.completed;
  const progress =
    refreshTotal && refreshDone != null
      ? { done: Math.min(refreshDone, refreshTotal), total: refreshTotal }
      : null;
  const fetchState = commandState("all", refreshing);
  const monitorState = commandState("monitor", false);
  const monitorLabels = ["Start monitoring", "Stop monitoring"];
  const monitorLabel = monitorLabels[status?.monitor.enabled ? 1 : 0];
  useSlidingIndicator(tabsRef, '[aria-selected="true"]', tab);
  // Filters and pages keep each row's identity (keyed by model or source id).
  useFlip(
    priceListRef,
    prices.map((entry) => entry.modelId).join("|"),
    DIRECTORY_ROWS,
  );
  useFlip(
    sourceListRef,
    sources.map((source) => source.id).join("|"),
    DIRECTORY_ROWS,
  );

  // The ladder's "+k tiers" link: make sure the row is listed (clearing
  // filters that hide it), then bring it into view and put focus on its
  // tier choice once it has rendered.
  const openTiers = useCallback(
    (modelId: string) => {
      const listed = prices.some((entry) => entry.modelId === modelId);
      if (!listed) {
        setPriceModelId("");
        setPriceQuery("");
        setPriceProvider("");
        setPriceAvailability("");
      }
      setReveal({ id: modelId, token: Date.now() });
    },
    [prices],
  );
  useLayoutEffect(() => {
    if (!reveal) return;
    const row = document.getElementById(priceRowId(reveal.id));
    if (!row) return;
    const target =
      row.querySelector<HTMLElement>("select") ??
      row.querySelector<HTMLElement>("summary");
    target?.focus({ preventScroll: true });
    row.scrollIntoView({ block: "start" });
    setReveal(null);
  }, [reveal, prices]);

  // The ladder's skip link: focus moves to the ledger's search, past the
  // ladder's card links and tier chips.
  const skipLadder = useCallback(() => {
    const search = document.getElementById("live-price-search");
    search?.focus({ preventScroll: true });
    search
      ?.closest(".live-price-filters")
      ?.scrollIntoView({ block: "start", behavior: "instant" });
  }, []);

  // A link to one exact row (a Model Card's "live status", a Journal figure,
  // a Pulse chapter) opens on that row's filter line, with the row right
  // below it, instead of at the top of the page above the figures and the
  // rate ladder: like a link to an anchor, the page lands there at once.
  // App has already put the new view at the top when this runs; whatever
  // the reader scrolls afterwards is theirs.
  // A link to the availability tab lands on the tab list, the tab selected.
  const landing = () =>
    tab === "pricing"
      ? priceModelId && priceFilterRef.current
      : tab === "sources"
        ? liveSourceId && sourceFilterRef.current
        : landsOnTab && tabsRef.current;
  useLayoutEffect(() => {
    const line = landing();
    if (!line) return;
    if (tab !== "availability") {
      line.scrollIntoView({ block: "start", behavior: "instant" });
      return;
    }
    // The tab list lands one frame after the view first paints. The view
    // loads on its first visit, so it replaces a loading line: a scroll in
    // that same frame would count everything below the line (the activity
    // log, the footer) as having moved while the reader watched.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (line.isConnected)
          line.scrollIntoView({ block: "start", behavior: "instant" });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
    // Only the link that opened the view lands; later filters never jump.
  }, []);
  // Focus lands with the view. A link followed inside the dashboard moves
  // focus to App's page title, in App's own effect, which runs after this
  // view's effects (or, on a later commit, after them): left there, the
  // first Tab would jump back to the top of the page, far from the row the
  // reader came for. So while the view is new, a focus move to the page
  // title goes on to the filter line instead (without scrolling: the line
  // is already in place), and the next Tab reaches its Clear button. A page
  // opened from the address bar has nothing focused and keeps it that way.
  // The reader's first key or pointer press, or two seconds, end the watch.
  useEffect(() => {
    const line = landing();
    if (!line) return;
    // On the tab list, focus goes to the selected tab itself; a page opened
    // from the address bar on that tab focuses it too (the link named it).
    const target =
      tab === "availability"
        ? document.getElementById("live-availability-tab")
        : line;
    const isTitle = (target: EventTarget | null) =>
      target instanceof HTMLElement && target.matches(".page-title");
    const land = () => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
    if (
      isTitle(document.activeElement) ||
      (tab === "availability" && document.activeElement === document.body)
    ) {
      land();
      return;
    }
    const onFocus = (event: FocusEvent) => {
      if (isTitle(event.target)) {
        stop();
        land();
      }
    };
    const stop = () => {
      window.clearTimeout(timer);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("keydown", stop, true);
    };
    const timer = window.setTimeout(stop, 2000);
    document.addEventListener("focusin", onFocus);
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("keydown", stop, true);
    return stop;
  }, []);

  // Tab panels are hidden, not unmounted, and showing a hidden subtree
  // restarts its CSS animations: every block that already arrived in a
  // panel (its heading's wipe, the ladder's fade, the rows' rise, a row's
  // acknowledgement) would play again on each return to its tab. The reader
  // has seen them, so on a return they end before the first frame is
  // painted and the panel shows as it was left. A block still waiting below
  // the fold keeps its arrival for when it scrolls in; transitions, FLIP
  // glides and loops (a spinner while a fetch runs) are not entrances and
  // play on.
  const shownTabs = useRef(new Set<Tab>([tab]));
  const lastTab = useRef(tab);
  useLayoutEffect(() => {
    if (lastTab.current === tab) return;
    lastTab.current = tab;
    if (!shownTabs.current.has(tab)) {
      shownTabs.current.add(tab);
      return;
    }
    const panel = document.getElementById(`live-${tab}-panel`);
    for (const animation of panel?.getAnimations({ subtree: true }) ?? []) {
      if (!("animationName" in animation)) continue;
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (target instanceof Element && target.closest(".reveal-pending"))
        continue;
      if (animation.effect?.getComputedTiming().endTime === Infinity) continue;
      try {
        animation.finish();
      } catch {
        /* A stopped animation (playback rate 0) has nothing to end. */
      }
    }
  }, [tab]);

  // Tabs follow the APG pattern: arrows and Home/End move the selection and
  // focus together; only the selected tab is in the tab order.
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.indexOf(tab);
    const next =
      event.key === "ArrowRight"
        ? TABS[(index + 1) % TABS.length]
        : event.key === "ArrowLeft"
          ? TABS[(index - 1 + TABS.length) % TABS.length]
          : event.key === "Home"
            ? TABS[0]
            : event.key === "End"
              ? TABS[TABS.length - 1]
              : null;
    if (!next) return;
    event.preventDefault();
    setTab(next);
    document.getElementById(`live-${next}-tab`)?.focus();
  };

  const filtered = Boolean(
    priceQuery || priceModelId || priceProvider || priceAvailability,
  );
  // Counted labels for the chapters' frame lines (C-8), from the data on
  // screen (the helpers above).
  const pricingFrame = pricingFrameLabel(pricing);
  const ledgerFrame = ledgerFrameLabel(count);
  const ratesVerified = ratesVerifiedWords(pricing, pricing === initialPricing);
  const metrics: {
    value: number | null;
    label: string;
    meter?: "ember" | "neutral";
  }[] = [
    { value: count, label: "Registered sources" },
    { value: checked, label: "Sources checked", meter: "ember" },
    { value: changed, label: "Changed since baseline", meter: "ember" },
    { value: failed, label: "Fetch errors", meter: "neutral" },
  ];

  return (
    <div
      className="live-workspace"
      data-testid="live-sources"
      data-connected={online}
      data-connection={connection}
    >
      <section className="live-intro">
        <div className="live-intro-head">
          <FrameLine
            label={`01 :: SOURCE CONTROL :: ${REGISTERED_SOURCES.toLocaleString("en")} REGISTERED SOURCES`}
          />
          <h2 className="cs-display cs-h2" data-cs-heading="">
            A fixed source. A visible change.
          </h2>
          <p>
            Official prices, exact source paths and every change the local
            service detects, in one place.
          </p>
        </div>
        <div
          className="live-connection cs-bracketed"
          data-connection={connection}
        >
          <Radio size={24} aria-hidden="true" />
          <strong>
            {online ? "Local service connected" : "SNAPSHOT MODE"}
          </strong>
          <span>
            {online ? (
              "Source state refreshes every 3 seconds"
            ) : connection === "lost" ? (
              <AsOf time={asOf} />
            ) : (
              "Fetching needs the local service"
            )}
          </span>
          {!online && <code>npm run dev</code>}
          <span>
            All {benchmarks.length} catalog records keep fixed source mappings.
            Source access does not establish score correctness.
          </span>
        </div>
      </section>

      <section
        className="live-control-room cs-bracketed"
        aria-label="Fetch and monitoring controls"
      >
        <div className="live-control-heading">
          <span className="live-kicker">Acquisition controls</span>
          {connection === "lost" ? (
            <AsOf time={asOf} className="live-state" />
          ) : (
            <span
              className="live-state"
              data-status={refreshing ? "checking" : "unchanged"}
            >
              {connection === "unknown"
                ? "Service unreachable"
                : refreshing
                  ? "Fetch in progress"
                  : status?.monitor.enabled
                    ? "Monitoring"
                    : "Manual"}
            </span>
          )}
        </div>
        <div className="live-control-inputs">
          <label>
            Source scope
            <select
              aria-label="Fetch source scope"
              value={scope}
              onChange={(event) => setScope(event.target.value)}
            >
              {Object.entries(scopeNames).map(([id, label]) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="live-button live-primary"
            data-state={fetchState}
            aria-busy={busy(fetchState)}
            disabled={!online || pending || refreshing}
            onClick={() =>
              void mutate(
                "refresh",
                { scope },
                `Fetch requested for ${scopeNames[scope].toLowerCase()}. Progress and source results update below.`,
                "all",
              )
            }
          >
            {fetchState === "error" ? (
              <CircleAlert size={17} aria-hidden="true" />
            ) : (
              <RefreshCw
                size={17}
                aria-hidden="true"
                className={busy(fetchState) ? "is-spinning" : ""}
              />
            )}
            Fetch now
          </button>
          <label>
            Check interval
            <select
              aria-label="Monitoring interval"
              value={intervalSeconds}
              onChange={(event) =>
                setIntervalSeconds(Number(event.target.value))
              }
            >
              <option value={60}>Every minute · focused sources</option>
              <option value={300}>Every 5 minutes</option>
              <option value={900}>Every 15 minutes</option>
              <option value={3600}>Every hour</option>
            </select>
          </label>
          <button
            className="live-button"
            data-command={monitorState}
            aria-busy={busy(monitorState)}
            disabled={!online || pending}
            aria-pressed={Boolean(status?.monitor.enabled)}
            onClick={() =>
              void mutate(
                "monitor",
                { enabled: !status?.monitor.enabled, intervalSeconds, scope },
                status?.monitor.enabled
                  ? "Monitoring stopped."
                  : `Monitoring ${scopeNames[scope].toLowerCase()}.`,
                "monitor",
              )
            }
          >
            {monitorState === "error" ? (
              <CircleAlert size={17} aria-hidden="true" />
            ) : (
              <Activity size={17} aria-hidden="true" />
            )}
            {/* Both labels share one cell so switching never resizes the
                control; only the visible one is part of its name. */}
            <span className="live-label-stack">
              {monitorLabels.map((label) => (
                <span
                  key={label}
                  aria-hidden={label === monitorLabel ? undefined : true}
                  data-current={label === monitorLabel}
                >
                  {label}
                </span>
              ))}
            </span>
          </button>
        </div>
        <p className="live-note">
          Monitoring reports the changes it detects in the selected public
          sources; publishers do not provide an instant push feed. This polls
          the fixed source registry while the local service runs. It is not the
          scheduled API-docs monitor. Original benchmark snapshots remain
          available.
        </p>
        {online && status?.monitor.enabled && (
          <p className="live-monitor-state" role="status">
            Watching {status.monitor.sourceIds?.length ?? "selected"} sources ·
            Active interval: {status.monitor.intervalSeconds}s · Next check:{" "}
            {sourceTime(status.monitor.nextRunAt)}
          </p>
        )}
        {refreshing && (
          <div
            className="live-fetch-progress"
            data-progress={progress ? "determinate" : "indeterminate"}
          >
            {progress ? (
              <progress
                aria-label="Source fetch progress"
                value={progress.done}
                max={progress.total}
              />
            ) : (
              <progress aria-label="Source fetch progress" />
            )}
            <span>
              {progress
                ? `${progress.done} of ${progress.total} ${progress.total === 1 ? "source" : "sources"} fetched`
                : "Fetching · total not reported yet"}
            </span>
          </div>
        )}
        {error && (
          <p className="live-error" role="alert">
            {error}
          </p>
        )}
        {actionMessage && (
          <p className="live-action-message" role="status">
            <Check size={14} aria-hidden="true" />
            {actionMessage}
          </p>
        )}
      </section>

      <div className="live-figures">
        <div className="live-metrics" aria-label="Local service counts">
          {metrics.map((metric) => (
            <div key={metric.label}>
              <Figure value={metric.value} />
              <span className="live-metric-label">{metric.label}</span>
              {/* A count over the registry, when the service gave both. */}
              {metric.meter && metric.value != null && count ? (
                <LcdMeter
                  className="live-metric-meter"
                  value={metric.value}
                  max={count}
                  single={metric.meter === "ember"}
                  words={`${countWords(metric.value)} of ${count.toLocaleString("en")}`}
                />
              ) : null}
            </div>
          ))}
        </div>
        {connection !== "online" && (
          <p className="live-figures-note" id="live-service-note">
            {connection === "lost" ? (
              <AsOf time={asOf} />
            ) : (
              <>
                <TriangleAlert size={12} aria-hidden="true" />
                Service unreachable · counts unknown
              </>
            )}
          </p>
        )}
        <SourceHealth counts={status?.counts} connection={connection} />
      </div>
      <div
        className="live-tabs has-sliding-indicator"
        data-indicator-style="underline"
        role="tablist"
        aria-label="Fetch & pricing views"
        ref={tabsRef}
      >
        <button
          role="tab"
          className="cs-tab"
          aria-selected={tab === "pricing"}
          aria-controls="live-pricing-panel"
          id="live-pricing-tab"
          tabIndex={tab === "pricing" ? 0 : -1}
          onClick={() => setTab("pricing")}
          onKeyDown={onTabKey}
        >
          API pricing
          {/* No snapshot is not zero configurations: no badge then. */}
          {pricing ? <span>{pricingBadge(pricing)}</span> : null}
        </button>
        <button
          role="tab"
          className="cs-tab"
          aria-selected={tab === "sources"}
          aria-controls="live-sources-panel"
          id="live-sources-tab"
          tabIndex={tab === "sources" ? 0 : -1}
          onClick={() => setTab("sources")}
          onKeyDown={onTabKey}
          aria-describedby={
            connection !== "online" ? "live-service-note" : undefined
          }
        >
          Source ledger
          <span>
            {connection === "lost" && (
              <TriangleAlert size={12} aria-hidden="true" />
            )}
            {count == null ? (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">unknown</span>
              </>
            ) : (
              count.toLocaleString("en")
            )}
          </span>
        </button>
        <button
          role="tab"
          className="cs-tab"
          aria-selected={tab === "availability"}
          aria-controls="live-availability-panel"
          id="live-availability-tab"
          tabIndex={tab === "availability" ? 0 : -1}
          onClick={() => setTab("availability")}
          onKeyDown={onTabKey}
          {...availabilityIntent}
        >
          API availability<span>{AVAILABILITY_ENTRIES}</span>
        </button>
      </div>

      <section
        id="live-pricing-panel"
        role="tabpanel"
        aria-labelledby="live-pricing-tab"
        tabIndex={0}
        hidden={tab !== "pricing"}
      >
        <div className="live-section-heading">
          <div>
            <FrameLine label={pricingFrame} />
            <h2 className="cs-display cs-h2" data-cs-heading="">
              Compare the actual billing units.
            </h2>
            <p>
              Input, cache reads and output are separate. Batch, long-context
              and peak/off-peak conditions stay attached to their rates.
              {ratesVerified ? ` ${ratesVerified}` : null}
            </p>
          </div>
          <button
            className="live-button"
            disabled={!pricing}
            onClick={() =>
              downloadFile(
                "unibench-official-api-pricing.json",
                JSON.stringify(pricing, null, 2),
              )
            }
          >
            <ArrowDownToLine size={15} aria-hidden="true" />
            Export pricing
          </button>
        </div>
        {(failedLine || staleLine || connection === "lost") && (
          <div className="live-rate-status">
            {failedLine && (
              <p className="live-check-line">
                <span>
                  <TriangleAlert size={12} aria-hidden="true" />
                  {failedLine}
                </span>
              </p>
            )}
            {(staleLine || connection === "lost") && (
              <p className="live-stale-line">
                {staleLine && (
                  <span>
                    <TriangleAlert size={12} aria-hidden="true" />
                    {staleLine}
                  </span>
                )}
                {connection === "lost" && (
                  <span>
                    Prices <AsOf time={asOf} />
                  </span>
                )}
              </p>
            )}
          </div>
        )}
        {pricing && (
          <RateLadder
            models={pricing.models}
            onOpenTiers={openTiers}
            onSkip={skipLadder}
          />
        )}
        {priceModelId && (
          <div
            className="live-action-message live-exact-filter"
            role="status"
            data-testid="price-model-filter"
            ref={priceFilterRef}
            tabIndex={-1}
          >
            <span>
              {pricing?.models.some((entry) => entry.modelId === priceModelId)
                ? `Exact model: ${identityName(priceModelId) ?? priceModelId} (${priceModelId})`
                : "The requested pricing model is not in the retained ledger. No model was substituted."}
            </span>
            <button
              className="live-button"
              onClick={() => {
                setPriceModelId("");
                setPriceQuery("");
              }}
            >
              Clear model filter
            </button>
          </div>
        )}
        <div className="live-price-filters">
          <label className="live-search">
            <Search size={17} aria-hidden="true" />
            <input
              id="live-price-search"
              aria-label="Search API pricing"
              value={priceQuery}
              onChange={(event) => setPriceQuery(event.target.value)}
              placeholder="Find a model or provider…"
            />
          </label>
          <label>
            Provider
            <select
              aria-label="Pricing provider"
              value={priceProvider}
              onChange={(event) => setPriceProvider(event.target.value)}
            >
              <option value="">All providers</option>
              {providers.map((provider) => (
                <option key={provider}>{provider}</option>
              ))}
            </select>
          </label>
          <label>
            Rate availability
            <select
              aria-label="Pricing availability"
              value={priceAvailability}
              onChange={(event) => setPriceAvailability(event.target.value)}
            >
              <option value="">
                {narrow ? "All states" : "All evidence states"}
              </option>
              <option value="rates">
                {narrow ? "Verified" : "Verified rates"}
              </option>
              <option value="missing">
                {narrow ? "No rate" : "No listed rate"}
              </option>
            </select>
          </label>
        </div>
        <div className="live-price-result-count" role="status">
          <span>{pricingCountWords(prices.length, pricing)}</span>
          {(priceQuery || priceProvider || priceAvailability) && (
            <button
              className="live-text-button"
              onClick={() => {
                setPriceQuery("");
                setPriceProvider("");
                setPriceAvailability("");
              }}
            >
              Reset pricing filters
            </button>
          )}
        </div>
        <div className="live-price-list" ref={priceListRef}>
          {prices.map((entry) => (
            <PriceRow
              entry={entry}
              key={entry.modelId}
              ack={priceAcks[entry.modelId]}
              bucket={bucket}
              signature={signatures.get(entry.modelId) ?? ""}
            />
          ))}
        </div>
        {!prices.length && (
          <div className="live-empty">
            <Database size={24} aria-hidden="true" />
            <h3>
              {filtered
                ? "No matching API prices"
                : "No verified pricing payload loaded"}
            </h3>
            <p>
              {filtered
                ? "Clear the filter or try a different model or provider."
                : "Price fields remain empty until an official source can establish them."}
            </p>
          </div>
        )}
        <p className="live-note">
          {pricing?.scope ||
            "Only explicitly verified public rates are presented."}
        </p>
      </section>

      <section
        id="live-sources-panel"
        role="tabpanel"
        aria-labelledby="live-sources-tab"
        tabIndex={0}
        hidden={tab !== "sources"}
      >
        <div className="live-section-heading">
          <div>
            <FrameLine label={ledgerFrame} />
            <h2 className="cs-display cs-h2" data-cs-heading="">
              Every source has an address.
            </h2>
            <p>
              Inspect the exact URL, linked benchmark IDs, most recent result,
              and content fingerprint.
            </p>
          </div>
          <button
            className="live-button"
            disabled={!sources.length}
            onClick={() =>
              downloadFile(
                "unibench-source-audit-page.json",
                JSON.stringify(
                  {
                    exportedAt: new Date().toISOString(),
                    scope: { kind, query, liveSourceId, page, pageSize },
                    total,
                    sources,
                  },
                  null,
                  2,
                ),
              )
            }
          >
            <ArrowDownToLine size={15} aria-hidden="true" />
            Export this page
          </button>
        </div>
        {liveSourceId && (
          <div
            className="live-action-message live-exact-filter"
            role="status"
            data-testid="live-source-filter"
            ref={sourceFilterRef}
            tabIndex={-1}
          >
            <span>
              {!requestedSource
                ? "The requested source is not registered. No source was substituted."
                : sourceLookup === "unavailable"
                  ? "The local service could not verify this registered source. No source was substituted."
                  : sourceLookup === "missing"
                    ? "The requested source is not in the active registry. No source was substituted."
                    : `${sourceLookup === "loading" ? "Checking exact source" : "Exact source"}: ${requestedSource.name}`}
            </span>
            <button
              className="live-button"
              onClick={() => {
                setLiveSourceId("");
                setQuery("");
                setKind("");
                setPage(0);
              }}
            >
              Clear source filter
            </button>
          </div>
        )}
        <div className="live-ledger-filters">
          <label className="live-search">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Search fixed sources"
              value={query}
              onChange={(event) => {
                setLiveSourceId("");
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="Source, URL, or benchmark ID…"
            />
          </label>
          <label>
            Source kind
            <select
              aria-label="Filter source kind"
              value={kind}
              onChange={(event) => {
                setLiveSourceId("");
                setKind(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All kinds</option>
              {Object.entries(scopeNames)
                .filter(([id]) => id !== "all")
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="live-source-list" ref={sourceListRef}>
          {sources.map((source) => {
            const rowId = domId(source.id);
            const ack = acks[source.id];
            const open = expanded === source.id;
            return (
              <article
                className="live-source-row"
                key={source.id}
                data-source-id={source.id}
                data-row-key={source.id}
              >
                <RowAck ack={ack} key={ack?.token} />
                <div className="live-source-main">
                  <span className="live-source-kind">
                    {kindLabel[source.kind] ?? source.kind}
                  </span>
                  <div>
                    <h3 id={`live-source-name-${rowId}`}>{source.name}</h3>
                    <a
                      href={safeUrl(source.url) ? source.url : undefined}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {source.url}
                      <span className="sr-only"> (opens in a new tab)</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  </div>
                  <span
                    className="live-state"
                    data-status={source.state.status}
                  >
                    {statusLabel[source.state.status] || source.state.status}
                  </span>
                </div>
                <div className="live-source-meta">
                  {connection === "lost" && <AsOf time={asOf} />}
                  {source.state.checkedAt && (
                    <span>Checked {sourceTime(source.state.checkedAt)}</span>
                  )}
                  <span>{lastSuccessLabel(source.state)}</span>
                  {source.state.pricingStatus && (
                    <span
                      className={
                        source.state.pricingStatus === "stale"
                          ? "live-pricing-stale"
                          : undefined
                      }
                    >
                      {source.state.pricingStatus === "stale" && (
                        <TriangleAlert size={12} aria-hidden="true" />
                      )}
                      Pricing: {source.state.pricingStatus}
                    </span>
                  )}
                  <Updated ack={ack} />
                  <button
                    className="live-text-button"
                    aria-expanded={open}
                    aria-controls={`live-source-detail-${rowId}`}
                    aria-describedby={`live-source-name-${rowId}`}
                    onClick={() => setExpanded(open ? null : source.id)}
                  >
                    Inspect mapping
                  </button>
                  <SourceFetchButton
                    name={source.name}
                    state={commandState(
                      `source:${source.id}`,
                      refreshing && source.state.status === "checking",
                    )}
                    disabled={!online || pending || refreshing}
                    onFetch={() =>
                      void mutate(
                        "refresh",
                        { sourceIds: [source.id] },
                        `Fetch requested for ${source.name}. Its source row shows the latest result.`,
                        `source:${source.id}`,
                      )
                    }
                  />
                </div>
                <div
                  className="live-source-detail"
                  id={`live-source-detail-${rowId}`}
                  hidden={!open}
                >
                  <div>
                    <span className="live-kicker">Linked identities</span>
                    <p>
                      {source.relatedIds?.join(" · ") ||
                        "Source-level evidence"}
                    </p>
                  </div>
                  <div>
                    <span className="live-kicker">Content SHA-256</span>
                    <code>
                      {source.state.sha256 || "No successful fetch recorded"}
                    </code>
                  </div>
                  {(source.state.error || source.state.pricingError) && (
                    <p className="live-error">
                      {source.state.error || source.state.pricingError}
                    </p>
                  )}
                  <p className="live-note">
                    A changed fingerprint means source content changed. It does
                    not automatically establish a revised benchmark score.
                  </p>
                </div>
              </article>
            );
          })}
        </div>
        {!sources.length && (
          <div className="live-empty">
            <Search size={24} aria-hidden="true" />
            <h3>
              {online
                ? "No matching fixed sources"
                : "Start the local service to inspect fetch state"}
            </h3>
            <p>
              Fixed benchmark URLs remain available in the benchmark catalog.
            </p>
          </div>
        )}
        <div className="live-pagination">
          <span>
            {connection !== "online" ? (
              <>
                <TriangleAlert size={12} aria-hidden="true" />
                Source count unknown
              </>
            ) : (
              <>
                {total ? page * pageSize + 1 : 0}–
                {Math.min((page + 1) * pageSize, total)} of {total} sources
              </>
            )}
          </span>
          <div>
            <button
              className="live-button"
              aria-label="Previous source page"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <span>
              {page + 1} /{" "}
              {connection === "online"
                ? Math.max(1, Math.ceil(total / pageSize))
                : "—"}
            </span>
            <button
              className="live-button"
              aria-label="Next source page"
              disabled={
                connection !== "online" || (page + 1) * pageSize >= total
              }
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section
        id="live-availability-panel"
        role="tabpanel"
        aria-labelledby="live-availability-tab"
        tabIndex={0}
        hidden={tab !== "availability"}
      >
        {availabilityOpened ? (
          <AvailabilityHost
            shown={tab === "availability"}
            connection={connection}
          />
        ) : null}
      </section>

      <details className="live-events">
        {/* A count of what the service reported; none is known without it. */}
        <summary>
          Recent acquisition activity
          {connection === "unknown" ? "" : ` (${events.length})`}
        </summary>
        {events.length ? (
          events.map((event) => (
            <p key={event.id}>
              <time>{sourceTime(event.at)}</time>
              {event.message}
            </p>
          ))
        ) : (
          <p>Fetch source data to begin the activity record.</p>
        )}
      </details>
    </div>
  );
}
