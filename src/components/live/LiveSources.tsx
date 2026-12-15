import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Radio,
  RefreshCw,
  Search,
} from "lucide-react";
import { CountValue } from "../CountValue";
import { benchmarks, downloadFile, safeUrl } from "../../lib/catalog";
import {
  liveRequest,
  priceLabel,
  sortPrices,
  sourceTime,
} from "../../lib/liveSources";
import type {
  LiveSource,
  LiveStatus,
  ModelPrice,
  PriceSort,
  PricingSnapshot,
} from "../../lib/liveSources";
// Styles: live.css, which dashboard.tsx loads in cascade order.
import { sources as fixedSources } from "../../../data/live/source-registry.json";

const fixedSourceById = new Map(
  fixedSources.map((source) => [source.id, source]),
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

function PriceRow({ entry }: { entry: ModelPrice }) {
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
  const hasRates = [price.input, price.cachedInput, price.output].some(
    (value) => value != null,
  );
  const status = entry.priceStatus.replaceAll("-", " ");
  return (
    <article className="live-price-row" data-price-model={entry.modelId}>
      <div className="live-price-identity">
        <span>{entry.provider}</span>
        <h3>{entry.modelName}</h3>
        {/* Retained rates past their 24-hour check warn; a source that
            needs review is an error. */}
        <span
          className={`live-state ${stale ? (entry.priceStatus === "verified" ? "is-warning" : "is-error") : ""}`}
        >
          {stale
            ? entry.priceStatus === "verified"
              ? "Stale · last verified rates"
              : "Stale · source needs review"
            : status[0].toUpperCase() + status.slice(1)}
        </span>
      </div>
      {hasRates ? (
        <div className="live-price-values">
          <div>
            <span>Input</span>
            <strong>{cell(price.input)}</strong>
          </div>
          <div>
            <span>Cached input</span>
            <strong>{cell(price.cachedInput)}</strong>
          </div>
          <div>
            <span>Output</span>
            <strong>{cell(price.output)}</strong>
          </div>
          <p>
            {entry.unit} · {price.currency}
          </p>
        </div>
      ) : (
        <p className="live-price-unavailable">
          <strong>{missing}</strong>
          No input, cached input or output rate is established for this
          configuration.
        </p>
      )}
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
  const [pending, setPending] = useState(false);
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
  const [priceSort, setPriceSort] = useState<PriceSort>("provider");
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
      if (signal?.aborted) return;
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
  ) => {
    setPending(true);
    setError("");
    setActionMessage("");
    try {
      await liveRequest(path, { method: "POST", body: JSON.stringify(body) });
      setActionMessage(message);
      await refreshView();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The request could not be completed.",
      );
    } finally {
      setPending(false);
    }
  };
  const prices = useMemo(
    () =>
      sortPrices(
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
        priceSort,
      ),
    [
      pricing,
      priceQuery,
      priceModelId,
      priceProvider,
      priceAvailability,
      priceSort,
    ],
  );
  const checked = status?.counts.checked ?? 0;
  const changed = status?.counts.changed ?? 0;
  const failed = status?.counts.errors ?? status?.counts.error ?? 0;
  const count = status?.counts.total ?? status?.counts.sources ?? 0;
  const percent = status?.refresh.total
    ? Math.round((100 * status.refresh.completed) / status.refresh.total)
    : 0;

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
          <span className="live-kicker">Acquisition controls</span>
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
            disabled={!online || pending || status?.refresh.running}
            onClick={() =>
              void mutate(
                "refresh",
                { scope },
                `Fetch requested for ${scopeNames[scope].toLowerCase()}. Progress and source results update below.`,
              )
            }
          >
            <RefreshCw
              size={17}
              className={status?.refresh.running ? "is-spinning" : ""}
            />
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
            disabled={!online || pending}
            aria-pressed={Boolean(status?.monitor.enabled)}
            onClick={() =>
              void mutate(
                "monitor",
                { enabled: !status?.monitor.enabled, intervalSeconds, scope },
                status?.monitor.enabled
                  ? "Monitoring stopped."
                  : `Monitoring ${scopeNames[scope].toLowerCase()}.`,
              )
            }
          >
            <Activity size={17} />
            {status?.monitor.enabled ? "Stop monitoring" : "Start monitoring"}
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
          <div className="live-fetch-progress">
            <progress
              aria-label="Source fetch progress"
              value={status.refresh.completed}
              max={status.refresh.total || 1}
            />
            <span>
              {status.refresh.completed} / {status.refresh.total} · {percent}%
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
      <div className="live-tabs" role="tablist" aria-label="Live data views">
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
            <span className="live-kicker">Official API prices</span>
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
          <label className="live-price-sort">
            Sort
            <select
              aria-label="Sort API pricing"
              value={priceSort}
              onChange={(event) =>
                setPriceSort(event.target.value as PriceSort)
              }
            >
              <option value="provider">Provider and model</option>
              <option value="input">Input price, low to high</option>
              <option value="output">Output price, low to high</option>
            </select>
          </label>
        </div>
        <div className="live-price-result-count" role="status">
          <span>
            {prices.length} of {pricing?.models.length || 0} model
            configurations
            {priceSort !== "provider" &&
              " · listed rates, ranked within each currency; missing rates last"}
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
        <div className="live-price-list">
          {prices.map((entry) => (
            <PriceRow entry={entry} key={entry.modelId} />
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
            <span className="live-kicker">Fixed source registry</span>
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
        <div className="live-source-list">
          {sources.map((source) => (
            <article
              className="live-source-row"
              key={source.id}
              data-source-id={source.id}
            >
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
                <button
                  className="live-text-button"
                  disabled={!online || pending || status?.refresh.running}
                  aria-label={`Fetch ${source.name}`}
                  onClick={() =>
                    void mutate(
                      "refresh",
                      { sourceIds: [source.id] },
                      `Fetch requested for ${source.name}. Its source row shows the latest result.`,
                    )
                  }
                >
                  <RefreshCw size={13} />
                  Fetch source
                </button>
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
