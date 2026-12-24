import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { EmptyPanel, FrameLine, LoadingPanel } from "../../cosmic";
import { downloadFile } from "../../lib/catalog";
import {
  KIND_WORDS,
  isNew,
  modelsCsv,
  money,
  pick,
  priceWords,
  sinceExact,
  sinceWords,
  tokens,
  useLiveModels,
  type Filters,
  type LiveModel,
  type ModelPrice,
  type SortBy,
} from "../../lib/liveModels";
import { CompanyMark } from "../CompanyMark";
import "./launches.css";

const PAGE = 50;
const NO_FILTERS: Filters = {
  query: "",
  company: "",
  kind: "",
  sort: "newest",
};
const SOURCE_NAMES = { openrouter: "OpenRouter", "models.dev": "models.dev" };
const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

/** Whose price it is, when it is not the maker's own. */
const ViaOpenRouter = () => (
  <abbr className="lm-or" title="OpenRouter's price; the maker's is not listed">
    OR
  </abbr>
);

/** A model's two price cells, or one across both when two would not say it. */
function PriceCells({ price }: { price: ModelPrice | null }) {
  if (price?.unit !== "tokens" || price.image)
    return (
      <td colSpan={2} className="lm-flat" data-missing={!price || undefined}>
        {priceWords(price).replace(" per 1M tokens", "")}
        {price && price.unit !== "free" && price.by === "openrouter" && (
          <ViaOpenRouter />
        )}
      </td>
    );
  const more = price.tier ? (
    <abbr
      className="lm-tier"
      title={`Higher above ${tokens(price.tier)} prompt tokens`}
    >
      +
    </abbr>
  ) : null;
  // The mark goes with the last figure, never with a dash.
  const via = price.by === "openrouter" && <ViaOpenRouter />;
  return (
    <>
      <td data-num="">
        {money(price.input)}
        {price.input && more}
        {!price.output && via}
      </td>
      <td data-num="">
        {money(price.output)}
        {price.output && more}
        {price.output && via}
      </td>
    </>
  );
}

function Row({ model, arrived }: { model: LiveModel; arrived: boolean }) {
  return (
    <tr data-arrived={arrived || undefined}>
      <th scope="row">
        <span className="lm-model">
          <CompanyMark provider={model.company} size={22} />
          <span className="lm-name">
            <a href={model.url} target="_blank" rel="noreferrer">
              {model.name}
            </a>
            {isNew(model) && <b className="lm-new">New</b>}
            <small>
              {model.company}
              {model.kind !== "text" && ` · ${KIND_WORDS[model.kind]}`}
            </small>
          </span>
        </span>
      </th>
      <td className="lm-wide">{model.company}</td>
      <td className="lm-wide">{KIND_WORDS[model.kind]}</td>
      <PriceCells price={model.price} />
      <td className="lm-wide" data-num="">
        {tokens(model.context)}
      </td>
      <td className="lm-since" title={sinceExact(model.since)}>
        {sinceWords(model.since)}
      </td>
    </tr>
  );
}

/*
 * Model releases (view=launches): every model on a public API, from every
 * company, newest first, with its price. The list is asked for again every
 * minute; a model that comes while the page is open is lit and announced.
 */
export default function ModelReleasesView() {
  const { status, feed, arrived } = useLiveModels();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [shown, setShown] = useState(PAGE);
  const [notice, setNotice] = useState("");
  const models = feed?.models;

  const set = (change: Partial<Filters>) => {
    setFilters((now) => ({ ...now, ...change }));
    setShown(PAGE);
    setNotice("");
  };
  const rows = useMemo(
    () => (models ? pick(models, filters) : []),
    [models, filters],
  );
  const companies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const model of models ?? [])
      counts.set(model.company, (counts.get(model.company) ?? 0) + 1);
    return [...counts].sort(([a], [b]) =>
      a.localeCompare(b, "en", { sensitivity: "base" }),
    );
  }, [models]);
  const kinds = useMemo(
    () =>
      (Object.keys(KIND_WORDS) as LiveModel["kind"][]).filter((kind) =>
        models?.some((model) => model.kind === kind),
      ),
    [models],
  );

  // The header's "Export models (CSV)" dispatches this event: the rows the
  // filters leave, all of them, not just the ones drawn so far.
  useEffect(() => {
    const onExport = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== "launches") return;
      if (!feed || !rows.length) {
        setNotice("Nothing to export yet: no models are listed.");
        return;
      }
      downloadFile(
        `unibench-models-${feed.checkedAt.slice(0, 10)}.csv`,
        modelsCsv(rows),
        "text/csv;charset=utf-8",
      );
      setNotice(`Exported ${rows.length} models.`);
    };
    window.addEventListener("unibench:export", onExport);
    return () => window.removeEventListener("unibench:export", onExport);
  }, [feed, rows]);

  if (!feed || !models)
    return status === "failed" ? (
      <EmptyPanel
        frame="NO ANSWER"
        reason="The live model lists cannot be reached right now."
        role="status"
      >
        <p>
          This page tries again every 15 seconds and fills in once one answers.
        </p>
        {notice && <p className="cs-label">{notice}</p>}
      </EmptyPanel>
    ) : (
      <LoadingPanel words="Reading the live model lists" />
    );

  const checked = clock.format(new Date(feed.checkedAt));
  const down = feed.sources.filter((source) => !source.ok);
  const latest = arrived
    .slice(0, 3)
    .map((id) => models.find((model) => model.id === id))
    .filter((model) => model !== undefined);
  const recent = models.filter((model) => isNew(model)).length;

  return (
    <section className="lm" aria-labelledby="lm-title">
      <FrameLine
        label={`LIVE :: ${models.length} MODELS :: ${companies.length} COMPANIES`}
      />
      <h2 id="lm-title" className="cs-display cs-h2">
        {recent
          ? `${recent} new in the last 3 days`
          : "No new models in the last 3 days"}
      </h2>
      <p className="lm-status" data-state={status}>
        <span aria-hidden="true">{status === "ready" ? "●" : "▲"}</span>{" "}
        {status === "ready"
          ? `Checked at ${checked}. Checks again every minute.`
          : `Last checked at ${checked}. The list is not answering; trying again.`}
        {down.map((source) => (
          <span key={source.name}>
            {" "}
            {SOURCE_NAMES[source.name]} did not answer
            {source.at
              ? `, so its rows are from ${clock.format(source.at)}.`
              : ", so its models are missing for now."}
          </span>
        ))}
      </p>
      <p className="lm-arrived" role="status">
        {latest.length > 0 &&
          `Just in: ${latest.map((m) => `${m.name} from ${m.company}`).join(", ")}.`}
      </p>

      <div className="lm-filters">
        <label className="lm-search">
          <span className="sr-only">Search models</span>
          <Search size={16} aria-hidden="true" />
          <input
            className="cs-input"
            type="search"
            placeholder="Search model or company"
            value={filters.query}
            onChange={(event) => set({ query: event.target.value })}
          />
        </label>
        <label>
          <span className="cs-label">Company</span>
          <select
            className="cs-input"
            value={filters.company}
            onChange={(event) => set({ company: event.target.value })}
          >
            <option value="">All {companies.length}</option>
            {companies.map(([company, count]) => (
              <option key={company} value={company}>
                {company} ({count})
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="cs-label">Type</span>
          <select
            className="cs-input"
            value={filters.kind}
            onChange={(event) => set({ kind: event.target.value })}
          >
            <option value="">All</option>
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {KIND_WORDS[kind]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="cs-label">Order</span>
          <select
            className="cs-input"
            value={filters.sort}
            onChange={(event) => set({ sort: event.target.value as SortBy })}
          >
            <option value="newest">Newest first</option>
            <option value="cheapest">Lowest input price</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>
      <p className="cs-label lm-count" role="status">
        {notice ||
          (rows.length === models.length
            ? `${models.length} models`
            : `${rows.length} of ${models.length} models`)}
      </p>

      {rows.length ? (
        <table className="cs-table lm-table">
          <caption className="sr-only">
            Models on a public API, with prices in US dollars per 1 million
            tokens
          </caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col" className="lm-wide">
                Company
              </th>
              <th scope="col" className="lm-wide">
                Type
              </th>
              <th scope="col" data-num="">
                Input<span className="lm-unit"> $/1M</span>
              </th>
              <th scope="col" data-num="">
                Output<span className="lm-unit"> $/1M</span>
              </th>
              <th scope="col" className="lm-wide" data-num="">
                Context
              </th>
              <th scope="col" className="lm-since">
                <span className="lm-unit">On an API </span>since
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((model) => (
              <Row
                key={model.id}
                model={model}
                arrived={arrived.includes(model.id)}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyPanel
          frame="NO MATCH"
          reason="No model matches these filters."
          action={{ label: "Clear filters", onClick: () => set(NO_FILTERS) }}
        />
      )}
      {rows.length > shown && (
        <button
          type="button"
          className="cs-button lm-more"
          onClick={() => setShown((n) => n + PAGE)}
        >
          Show {Math.min(PAGE, rows.length - shown)} more
        </button>
      )}

      <div className="lm-notes">
        <p>
          Prices are US dollars per 1 million tokens, at the standard rate. The
          maker's own price is shown when it is listed. <b>OR</b> marks
          OpenRouter's price, which can come from another host. <b>+</b> means
          the price rises for very long prompts.
        </p>
        <p>
          Read from two public lists,{" "}
          <a
            href="https://openrouter.ai/models"
            target="_blank"
            rel="noreferrer"
          >
            OpenRouter
          </a>{" "}
          and{" "}
          <a href="https://models.dev" target="_blank" rel="noreferrer">
            models.dev
          </a>
          . A model appears here once one of them lists it. A listing is not a
          review: scores are added only from published reports.
        </p>
      </div>
    </section>
  );
}
