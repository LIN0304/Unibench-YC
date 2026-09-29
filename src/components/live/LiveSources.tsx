import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
} from "lucide-react";
import { CountValue } from "../CountValue";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { DIRECTORY_ROWS, useFlip } from "../../lib/flip";
import { benchmarks, downloadFile, safeUrl } from "../../lib/catalog";
import { useSlidingIndicator } from "../../lib/motion";
import { identityName } from "../../lib/modelCardData";
import { liveRequest, priceLabel, sourceTime } from "../../lib/liveSources";
import type {
  LiveSource,
  LiveStatus,
  ModelPrice,
  PricingSnapshot,
} from "../../lib/liveSources";
import "./live.css";
import sourceRegistry from "../../../data/live/source-registry.json";

const fixedSourceById = new Map(
  sourceRegistry.sources.map((source) => [source.id, source]),
);

const snapshots = import.meta.glob("../../../data/pricing/models.json", {
  eager: true,
  import: "default",
});
const initialPricing = Object.values(snapshots)[0] as
  | PricingSnapshot
  | undefined;
const scopeNames: Record<string, string> = {
  all: "All registered sources",
  price: "API pricing",
  report: "Score reports",
  benchmark: "Benchmark references",
  release: "Model releases",
  review: "External benchmark reviews",
  research: "Research source checks",
};
/*
 * A fetch or monitoring command has one of these states, and only a real
 * request or the service's own report moves it (Taste recipe MOTION-UI-01):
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
type RowAck = { token: number; tone: string; at: number };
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
 * A brief highlight that settles. Give it `key={ack.token}` so each new
 * result remounts it and plays it once; the row itself never remounts.
 * It plays only while it is younger than its animation (data-fresh), so
 * showing its tab again or re-including a filtered row never replays an
 * old result; the settled mark stays, invisible, carrying its tone.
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

function PriceRow({ entry, ack }: { entry: ModelPrice; ack?: RowAck }) {
  const [tierId, setTierId] = useState("");
  const selectedTier = entry.tiers?.find((tier) => tier.id === tierId);
  const price = selectedTier || entry;
  const cacheTier =
    selectedTier ||
    entry.tiers?.find((tier) => tier.id === "standard") ||
    entry.tiers?.[0];
  const verifiedAt = entry.freshness?.lastSuccessAt || entry.verifiedAt;
  const verifiedTime = Date.parse(verifiedAt || "");
  const age = Date.now() - verifiedTime;
  const expired =
    entry.priceStatus === "verified" &&
    (!verifiedAt ||
      !/(?:Z|[+-]\d{2}:\d{2})$/i.test(verifiedAt) ||
      !Number.isFinite(verifiedTime) ||
      age > 86_400_000 ||
      age < -300_000);
  const stale = entry.stale || entry.freshness?.status === "stale" || expired;
  const missing =
    entry.priceStatus === "not-published" ? "Not published" : "Not verified";
  const cell = (value: number | null) =>
    value == null ? missing : priceLabel(value, price.currency);
  return (
    <article
      className="live-price-row"
      data-price-model={entry.modelId}
      data-row-key={entry.modelId}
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
        <span className={`live-state ${stale ? "is-error" : ""}`}>
          {stale
            ? entry.priceStatus === "verified"
              ? "STALE · LAST VERIFIED RATES"
              : "STALE · SOURCE NEEDS REVIEW"
            : entry.priceStatus.replaceAll("-", " ").toUpperCase()}
        </span>
      </div>
      <div className="live-price-values">
        <div>
          <span>INPUT</span>
          <strong>{cell(price.input)}</strong>
        </div>
        <div>
          <span>CACHED INPUT</span>
          <strong>{cell(price.cachedInput)}</strong>
        </div>
        <div>
          <span>OUTPUT</span>
          <strong>{cell(price.output)}</strong>
        </div>
        <p>
          {entry.unit} · {price.currency}
        </p>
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
              Underlying API model: <code>{entry.pricingReferenceModelId}</code>
              . Harness and tool costs require separate accounting.
            </p>
          )}
          {entry.freshness?.error && (
            <p className="live-error">Refresh: {entry.freshness.error}</p>
          )}
          {expired && !entry.freshness?.error && (
            <p className="live-error">
              A current price check is needed. Verification expires after 24
              hours; the last recorded rates are retained.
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
                  <ArrowUpRight size={13} />
                </a>
                <p>Conditions verified: {sourceTime(source.verifiedAt)}</p>
                <code>{source.sha256}</code>
              </div>
            ))}
        </details>
        {safeUrl(entry.sourceUrl) && (
          <a href={entry.sourceUrl} target="_blank" rel="noreferrer">
            Official pricing
            <ArrowUpRight size={14} />
          </a>
        )}
      </div>
    </article>
  );
}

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
      data-state={state}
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
  const [tab, setTab] = useState<"sources" | "pricing">(() => {
    const params = new URLSearchParams(location.search);
    return params.get("liveTab") === "sources" ||
      (params.get("liveTab") !== "pricing" &&
        (params.has("liveSource") || params.has("sourceKind")))
      ? "sources"
      : "pricing";
  });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [events, setEvents] = useState<
    { id: number; message: string; at: string }[]
  >([]);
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
        setStatus(next);
        setOnline(true);
        setEvents((next.events || []).slice(-8).reverse());
      } else setOnline(false);
      if (result[1].status === "fulfilled") {
        const rows = liveSourceId
          ? result[1].value.sources.filter(
              (source) => source.id === liveSourceId,
            )
          : result[1].value.sources;
        setSources(rows);
        setTotal(liveSourceId ? rows.length : result[1].value.total);
        setSourceLookup(rows.length ? "found" : "missing");
      } else if (liveSourceId) {
        setSources([]);
        setTotal(0);
        setSourceLookup("unavailable");
      }
      if (result[2].status === "fulfilled") setPricing(result[2].value);
    },
    [page, kind, query, liveSourceId, requestedSource],
  );

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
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
  const checked = status?.counts.checked ?? 0;
  const changed = status?.counts.changed ?? 0;
  const failed = status?.counts.errors ?? status?.counts.error ?? 0;
  const count = status?.counts.total ?? status?.counts.sources ?? 0;
  // Progress is only a fraction when the service reports a denominator;
  // otherwise it is indeterminate, never a made-up 0% (MOTION-UI-03).
  const refreshTotal = status?.refresh.total ?? 0;
  const refreshDone = Math.min(status?.refresh.completed ?? 0, refreshTotal);
  const percent = refreshTotal
    ? Math.round((100 * refreshDone) / refreshTotal)
    : null;
  const refreshing = Boolean(status?.refresh.running);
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

  return (
    <div
      className="live-workspace"
      data-testid="live-sources"
      data-connected={online}
    >
      <section className="live-intro">
        <div>
          <span className="live-kicker">SOURCE CONTROL / PUBLIC EVIDENCE</span>
          <h2>
            A fixed source. <em>A visible change.</em>
          </h2>
          <p>
            Official prices, exact source paths and every detected change — in
            one place.
          </p>
        </div>
        <div className="live-connection">
          <Radio size={24} />
          <strong>
            {online ? "LOCAL SERVICE CONNECTED" : "SNAPSHOT MODE"}
          </strong>
          <span>
            {online
              ? "Source state refreshes every 3 seconds"
              : "Live fetching needs the local backend"}
          </span>
          {!online && <code>npm run dev</code>}
          <span>
            All {benchmarks.length} benchmark records retain fixed source
            mappings. Source access does not establish score correctness.
          </span>
        </div>
      </section>

      <section
        className="live-control-room"
        aria-label="Fetch and monitoring controls"
      >
        <div className="live-control-heading">
          <span className="live-kicker">ACQUISITION CONTROLS</span>
          <span
            className="live-state"
            data-status={status?.refresh.running ? "checking" : "unchanged"}
          >
            {status?.refresh.running
              ? "FETCH IN PROGRESS"
              : status?.monitor.enabled
                ? "MONITORING"
                : "MANUAL"}
          </span>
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
            data-state={monitorState}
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
          Monitoring polls the selected public sources while the local service
          runs. It reports detected changes; publishers do not provide an
          instant push feed. Original benchmark snapshots remain available.
        </p>
        {status?.monitor.enabled && (
          <p className="live-monitor-state" role="status">
            Watching {status.monitor.sourceIds?.length ?? "selected"} sources ·
            Active interval: {status.monitor.intervalSeconds}s · Next check:{" "}
            {sourceTime(status.monitor.nextRunAt)}
          </p>
        )}
        {status?.refresh.running && (
          <div
            className="live-fetch-progress"
            data-progress={percent === null ? "indeterminate" : "determinate"}
          >
            {percent === null ? (
              <progress aria-label="Source fetch progress" />
            ) : (
              <progress
                aria-label="Source fetch progress"
                value={refreshDone}
                max={refreshTotal}
              />
            )}
            <span>
              {percent === null
                ? "Fetching · total not reported yet"
                : `${refreshDone} / ${refreshTotal} · ${percent}%`}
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
            <Check size={14} />
            {actionMessage}
          </p>
        )}
      </section>

      <div className="live-metrics" aria-label="Live source audit counts">
        {[
          { value: count, label: "REGISTERED SOURCES" },
          { value: checked, label: "SOURCES CHECKED" },
          { value: changed, label: "CHANGES DETECTED" },
          { value: failed, label: "FETCH ERRORS" },
        ].map((metric) => (
          <div key={metric.label}>
            {status ? (
              <CountValue as="strong" value={metric.value} />
            ) : (
              <strong>—</strong>
            )}
            <span>{metric.label}</span>
          </div>
        ))}
      </div>
      <div
        className="live-tabs has-sliding-indicator"
        data-indicator-style="underline"
        role="tablist"
        aria-label="Live data views"
        ref={tabsRef}
      >
        <button
          role="tab"
          aria-selected={tab === "pricing"}
          aria-controls="live-pricing-panel"
          id="live-pricing-tab"
          onClick={() => setTab("pricing")}
        >
          API pricing<span>{pricing?.models.length || 0}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "sources"}
          aria-controls="live-sources-panel"
          id="live-sources-tab"
          onClick={() => setTab("sources")}
        >
          Source ledger<span>{count}</span>
        </button>
      </div>

      <section
        id="live-pricing-panel"
        role="tabpanel"
        aria-labelledby="live-pricing-tab"
        hidden={tab !== "pricing"}
      >
        <div className="live-section-heading">
          <div>
            <span className="live-kicker">OFFICIAL API PRICES</span>
            <h2>Compare the actual billing units.</h2>
            <p>
              Input, cache reads, and output are separate. Batch, long-context,
              and peak/off-peak conditions stay attached to their rates.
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
            <ArrowDownToLine size={15} />
            Export pricing
          </button>
        </div>
        {priceModelId && (
          <div
            className="live-action-message"
            role="status"
            data-testid="price-model-filter"
          >
            <span>
              {pricing?.models.some((entry) => entry.modelId === priceModelId)
                ? `Exact model: ${priceModelId}`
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
            <Search size={17} />
            <input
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
              {[
                ...new Set(
                  (pricing?.models || []).map((entry) => entry.provider),
                ),
              ]
                .sort()
                .map((provider) => (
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
              <option value="">All evidence states</option>
              <option value="rates">Published rates</option>
              <option value="missing">Rates not established</option>
            </select>
          </label>
        </div>
        <div className="live-price-result-count" role="status">
          <span>
            {prices.length} of {pricing?.models.length || 0} model
            configurations
          </span>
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
            />
          ))}
        </div>
        {!prices.length && (
          <div className="live-empty">
            <Database size={24} />
            <h3>
              {priceQuery || priceModelId || priceProvider || priceAvailability
                ? "No matching API prices"
                : "No verified pricing payload loaded"}
            </h3>
            <p>
              {priceQuery || priceModelId || priceProvider || priceAvailability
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
        hidden={tab !== "sources"}
      >
        <div className="live-section-heading">
          <div>
            <span className="live-kicker">FIXED SOURCE REGISTRY</span>
            <h2>Every source has an address.</h2>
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
            <ArrowDownToLine size={15} />
            Export this page
          </button>
        </div>
        {liveSourceId && (
          <div
            className="live-action-message"
            role="status"
            data-testid="live-source-filter"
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
            <Search size={17} />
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
          {sources.map((source) => (
            <article
              className="live-source-row"
              key={source.id}
              data-source-id={source.id}
              data-row-key={source.id}
            >
              <RowAck ack={acks[source.id]} key={acks[source.id]?.token} />
              <div className="live-source-main">
                <span className="live-source-kind">{source.kind}</span>
                <div>
                  <h3>{source.name}</h3>
                  <a
                    href={safeUrl(source.url) ? source.url : undefined}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {source.url}
                    <ArrowUpRight size={13} />
                  </a>
                </div>
                <span className="live-state" data-status={source.state.status}>
                  {statusLabel[source.state.status] || source.state.status}
                </span>
              </div>
              <div className="live-source-meta">
                <span>Checked {sourceTime(source.state.checkedAt)}</span>
                <span>
                  Last success {sourceTime(source.state.lastSuccessAt)}
                </span>
                {source.state.pricingStatus && (
                  <span
                    className={
                      source.state.pricingStatus === "stale" ? "live-error" : ""
                    }
                  >
                    Pricing: {source.state.pricingStatus}
                  </span>
                )}
                <button
                  className="live-text-button"
                  aria-expanded={expanded === source.id}
                  onClick={() =>
                    setExpanded(expanded === source.id ? null : source.id)
                  }
                >
                  {expanded === source.id
                    ? "Close evidence"
                    : "Inspect mapping"}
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
              {expanded === source.id && (
                <div className="live-source-detail">
                  <div>
                    <span className="live-kicker">LINKED IDENTITIES</span>
                    <p>
                      {source.relatedIds?.join(" · ") ||
                        "Source-level evidence"}
                    </p>
                  </div>
                  <div>
                    <span className="live-kicker">CONTENT SHA-256</span>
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
              )}
            </article>
          ))}
        </div>
        {!sources.length && (
          <div className="live-empty">
            <Search size={24} />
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
            {total ? page * pageSize + 1 : 0}–
            {Math.min((page + 1) * pageSize, total)} of {total} sources
          </span>
          <div>
            <button
              className="live-button"
              aria-label="Previous source page"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <span>
              {page + 1} / {Math.max(1, Math.ceil(total / pageSize))}
            </span>
            <button
              className="live-button"
              aria-label="Next source page"
              disabled={(page + 1) * pageSize >= total}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </section>

      <details className="live-events">
        <summary>Recent acquisition activity ({events.length})</summary>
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
