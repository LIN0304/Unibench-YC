import { useEffect, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { EmptyPanel, LoadingPanel } from "../../cosmic";
import { downloadFile } from "../../lib/catalog";
import {
  KIND_WORDS,
  currentModels,
  isMainCompany,
  isNew,
  modelsCsv,
  money,
  pick,
  priceWords,
  sinceDay,
  sinceExact,
  sinceWords,
  tokens,
  useLiveModels,
  type Filters,
  type LiveModel,
  type ModelPrice,
  type SortBy,
} from "../../lib/liveModels";
import {
  PUBLIC_DAYS,
  modelKey,
  today,
  toggleMyModel,
  useMyModels,
  windowOn,
} from "../../lib/publicModels";
import { CompanyMark } from "../CompanyMark";
import { HeldStrip } from "../deck/HeldStrip";
import { ModelBoard } from "../deck/ModelBoard";
import type { DeckItem, DeckMeasure } from "../deck/ModelBoard";
import { ModelPicker } from "../deck/ModelPicker";
import "./launches.css";
import { onExportAsked } from "../../lib/exportRequest";

const PAGE = 50;
/** Companies with a button from the start; the rest wait behind "+n". */
const FIRST_ROW = 6;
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

/** A price from a tenth of a cent to a hundred dollars, each step ten times. */
const priceShare = (value: number) =>
  Math.min(1, Math.max(0, (Math.log10(Math.max(value, 0.001)) + 3) / 5));
const PRICES = [0.01, 0.1, 1, 10, 100];
const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
/** What the models can be put in order by. */
const measuresOn = (now: number): DeckMeasure[] => [
  {
    id: "since",
    label: "Newest",
    what: "The day each model reached a public API, the last one first.",
    say: (at) => day.format(at * 86_400_000),
    share: (at) => (at - windowOn(now).from) / (PUBLIC_DAYS - 1),
    marks: [0, 1, 2, 3, 4].map((step) => now - (4 - step) * 14),
    none: "No date",
  },
  {
    id: "output",
    label: "Price to write",
    what: "Dollars for a million tokens the model writes, the lowest first.",
    say: money,
    share: priceShare,
    marks: PRICES,
    low: true,
    counts: true,
    none: "No price",
  },
  {
    id: "input",
    label: "Price to read",
    what: "Dollars for a million tokens the model reads, the lowest first.",
    say: money,
    share: priceShare,
    marks: PRICES,
    low: true,
    counts: true,
    none: "No price",
  },
  {
    id: "context",
    label: "Memory",
    what: "How many tokens a model can hold in one go, the most first.",
    say: tokens,
    share: (value) => Math.min(1, Math.log10(Math.max(value, 1000) / 1000) / 4),
    marks: [8_000, 32_000, 128_000, 400_000, 1_000_000, 4_000_000, 10_000_000],
    counts: true,
    none: "Not stated",
  },
];
const deckItem = (model: LiveModel, mine: boolean): DeckItem => {
  const per = model.price?.unit === "tokens" ? model.price : null;
  const free = model.price?.unit === "free";
  const other =
    model.price?.unit === "request"
      ? { words: { input: "Per request", output: "Per request" } }
      : {};
  return {
    key: model.id,
    name: model.name,
    maker: model.company,
    note: `${model.company}, ${KIND_WORDS[model.kind].toLowerCase()}. ${priceWords(model.price)}. ${sinceWords(model.since)}`,
    mine,
    url: model.url,
    values: {
      since: model.since ? sinceDay(model) : null,
      output: free ? 0 : (per?.output ?? null),
      input: free ? 0 : (per?.input ?? null),
      context: model.context,
    },
    ...other,
  };
};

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
 * Model releases (view=launches): the models of the main companies from
 * their first day on a public API to their sixtieth, with their prices.
 * Smaller companies are one press away, an older model is the reader's to
 * add. The list is asked for again every minute; a model that comes while
 * the page is open is lit and announced.
 */
export default function ModelReleasesView() {
  const { status, feed, arrived } = useLiveModels();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [shown, setShown] = useState(PAGE);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<"chart" | "table">("chart");
  const [small, setSmall] = useState(false);
  const [adding, setAdding] = useState(false);
  const [everyone, setEveryone] = useState(false);
  /** On a phone the search and the types wait behind one button. */
  const [refining, setRefining] = useState(false);
  const mine = useMyModels();
  const now = today();
  const every = feed?.models;
  const models = useMemo(() => {
    if (!every) return undefined;
    const main = new Set(currentModels(every, mine, now));
    const { from } = windowOn(now);
    return every.filter(
      (model) => main.has(model) || (small && sinceDay(model) >= from),
    );
  }, [every, mine, now, small]);
  /** Current models of the companies that wait behind one button. */
  const smaller = useMemo(
    () =>
      (every ?? []).filter(
        (model) =>
          !isMainCompany(model.company) &&
          sinceDay(model) >= windowOn(now).from &&
          !mine.includes(modelKey(model.name)),
      ).length,
    [every, mine, now],
  );
  const listed = useMemo(() => {
    const current = new Set(currentModels(every ?? [], [], now));
    return (every ?? []).map((model) => ({
      key: modelKey(model.name),
      name: model.name,
      maker: model.company,
      date: model.since?.slice(0, 10) ?? "",
      current: current.has(model),
    }));
  }, [every, now]);
  const measures = useMemo(() => measuresOn(now), [now]);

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
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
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
    // A press before the list has answered waits for it.
    if (!feed && status !== "failed") return;
    return onExportAsked("launches", () => {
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
    });
  }, [feed, rows, status]);

  if (!feed || !models)
    return status === "failed" ? (
      <EmptyPanel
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

  const row = companies.filter(
    ([company], i) => everyone || i < FIRST_ROW || filters.company === company,
  );
  const hidden = companies.length - row.length + (smaller > 0 ? 1 : 0);
  const checked = clock.format(new Date(feed.checkedAt));
  const down = feed.sources.filter((source) => !source.ok);
  const latest = arrived
    .slice(0, 3)
    .map((id) => models.find((model) => model.id === id))
    .filter((model) => model !== undefined);
  const recent = models.filter((model) => isNew(model)).length;

  return (
    <section className="lm" aria-labelledby="lm-title">
      <h2 id="lm-title" className="cs-display cs-h2">
        {recent
          ? `${recent} new in the last 3 days`
          : `${models.length} models from the last ${PUBLIC_DAYS} days`}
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
        <div className="deck-measures" role="group" aria-label="Company">
          <button
            className="cs-hex"
            aria-pressed={!filters.company}
            onClick={() => set({ company: "" })}
          >
            All companies
          </button>
          {row.map(([company, count]) => (
            <button
              key={company}
              className="cs-hex"
              aria-pressed={filters.company === company}
              onClick={() =>
                set({ company: filters.company === company ? "" : company })
              }
            >
              <span aria-hidden="true">
                <CompanyMark provider={company} size={16} />
              </span>
              {company} <small>{count}</small>
            </button>
          ))}
          {(everyone || small) && (smaller > 0 || small) && (
            <button
              className="cs-hex"
              aria-pressed={small}
              onClick={() => {
                setSmall(!small);
                set({ company: "" });
              }}
            >
              Smaller companies <small>{smaller}</small>
            </button>
          )}
          {(everyone || hidden > 0) && (
            <button
              className="cs-hex"
              aria-expanded={everyone}
              aria-label={everyone ? "Fewer companies" : "More companies"}
              onClick={() => setEveryone(!everyone)}
            >
              {everyone ? "Fewer" : `+${hidden}`}
            </button>
          )}
          <button
            className="cs-hex lm-refine"
            aria-expanded={refining}
            onClick={() => setRefining(!refining)}
          >
            <Search size={15} aria-hidden="true" /> Search
          </button>
        </div>
        <div className="lm-tools" data-open={refining || undefined}>
          <label className="lm-search">
            <span className="sr-only">Search models</span>
            <Search size={16} aria-hidden="true" />
            <input
              className="cs-input"
              type="search"
              placeholder="Search these models"
              value={filters.query}
              onChange={(event) => set({ query: event.target.value })}
            />
          </label>
          {kinds.length > 1 && (
            <div className="deck-measures" role="group" aria-label="Type">
              <button
                className="cs-hex"
                aria-pressed={!filters.kind}
                onClick={() => set({ kind: "" })}
              >
                Every type
              </button>
              {kinds.map((kind) => (
                <button
                  key={kind}
                  className="cs-hex"
                  aria-pressed={filters.kind === kind}
                  onClick={() =>
                    set({ kind: filters.kind === kind ? "" : kind })
                  }
                >
                  {KIND_WORDS[kind]}
                </button>
              ))}
            </div>
          )}
          <button className="cs-button" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden="true" /> Add a model
          </button>
          <div className="deck-measures" role="group" aria-label="Show as">
            {(["chart", "table"] as const).map((one) => (
              <button
                key={one}
                className="cs-hex"
                aria-pressed={form === one}
                onClick={() => setForm(one)}
              >
                {one === "chart" ? "Chart" : "Full table"}
              </button>
            ))}
          </div>
          {form === "table" && (
            <label className="lm-order">
              <span className="sr-only">Order</span>
              <select
                className="cs-input"
                value={filters.sort}
                onChange={(event) =>
                  set({ sort: event.target.value as SortBy })
                }
              >
                <option value="newest">Newest first</option>
                <option value="cheapest">Lowest input price</option>
                <option value="name">Name</option>
              </select>
            </label>
          )}
        </div>
      </div>
      <p className="cs-label lm-count" role="status">
        {notice ||
          (rows.length === models.length
            ? `${models.length} models`
            : `${rows.length} of ${models.length} models`)}
      </p>

      {rows.length && form === "chart" ? (
        <ModelBoard
          items={rows.map((model) =>
            deckItem(model, mine.includes(modelKey(model.name))),
          )}
          measures={measures}
          label="Models on a public API"
          onAdd={() => setAdding(true)}
          onDrop={(id) => {
            const model = rows.find((one) => one.id === id);
            if (model) toggleMyModel(modelKey(model.name));
          }}
        />
      ) : rows.length ? (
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
          reason="No model matches these filters."
          action={{ label: "Clear filters", onClick: () => set(NO_FILTERS) }}
        />
      )}
      {form === "table" && rows.length > shown && (
        <button
          type="button"
          className="cs-button lm-more"
          onClick={() => setShown((n) => n + PAGE)}
        >
          Show {Math.min(PAGE, rows.length - shown)} more
        </button>
      )}

      <HeldStrip />
      {adding && (
        <ModelPicker models={listed} onClose={() => setAdding(false)} />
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
          . A model appears once one of them lists it and stays for{" "}
          {PUBLIC_DAYS} days, its first day included; after that it is yours to
          add. A listing is not a review: scores come only from published
          reports.
        </p>
      </div>
    </section>
  );
}
