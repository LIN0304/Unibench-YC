import { ArrowUpRight } from "lucide-react";
import type { ModelCard, PricingTier } from "../../lib/modelCard.types";
import type { FigureDestination } from "../../lib/journalFigures";
import { rateGap } from "../../lib/liveSources";
import { formatDay } from "../../lib/modelCardLayout";
import { hrefFor, inApp } from "../journal/FigureChip";
import { ModelCardLink } from "./ModelCardLink";
import "./mc-diagrams.css";

type Pricing = ModelCard["pricing"];

// Ledger rates print as recorded: no rounding, no currency conversion.
const rate = (value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: 6 });

const SPOKEN_CURRENCY: Record<string, string> = {
  USD: "US dollars",
  CNY: "Chinese yuan",
};

const METHOD: Record<string, string> = {
  "exact-source-adapter":
    "read from the provider's pricing page by an exact-source adapter",
  "manual-source-review": "checked by hand against the provider's pricing page",
  "reviewed-snapshot-sha256":
    "reviewed against a hashed snapshot of the pricing page",
};

const FRESHNESS: Record<string, string> = {
  fresh: "fresh",
  "source-checked": "source checked",
};

/**
 * Ledger conditions as readers see them. Some name the ledger's own field
 * for the reference identity; the card says what that field points to.
 */
const ledgerWords = (text: string) =>
  text.replace(/\bpricingReferenceModelId\b/g, "the reference identity");

/** Tier fields beyond input, cached input and output, in reading order. */
const EXTRA: [key: string, label: string, kind: "rate" | "words" | "date"][] = [
  ["cacheWrite", "Cache write", "rate"],
  ["cacheWrite5m", "Cache write, 5 min", "rate"],
  ["cacheWrite1h", "Cache write, 1 hour", "rate"],
  ["cacheStoragePerMTokenHour", "Cache storage per 1M tokens per hour", "rate"],
  ["serviceTier", "Service tier", "words"],
  ["context", "Context", "words"],
  ["peak", "Peak", "words"],
  ["offPeak", "Off-peak", "words"],
  ["effectiveFrom", "Effective from", "date"],
  ["effectiveThrough", "Effective through", "date"],
];
const KNOWN = new Set([
  "id",
  "label",
  "currency",
  "input",
  "cachedInput",
  "output",
  "conditions",
  ...EXTRA.map(([key]) => key),
]);
const humanKey = (key: string) =>
  key
    .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

/** The extra fields a tier records, each printed as recorded. */
function tierDetails(tier: PricingTier, currency: string) {
  const details: string[] = [];
  for (const [key, label, kind] of EXTRA) {
    const value = tier[key];
    if (value === undefined || value === null || value === "") continue;
    if (kind === "rate" && typeof value === "number")
      details.push(`${label} ${currency} ${rate(value)}`);
    else if (kind === "date" && typeof value === "string")
      details.push(`${label} ${formatDay(value)}`);
    else details.push(`${label}: ${String(value)}`);
  }
  for (const [key, value] of Object.entries(tier)) {
    if (KNOWN.has(key) || value === undefined || value === null) continue;
    if (typeof value === "object") continue;
    details.push(`${humanKey(key)}: ${String(value)}`);
  }
  return details;
}

/** One static figure: the rate, then "per 1M tokens". Never animated. */
function Figure({
  label,
  value,
  currency,
  unit,
  hang = false,
}: {
  label: string;
  value: number | null;
  currency: string;
  unit: string;
  /** Print the currency code in the hang lane, on this figure's baseline. */
  hang?: boolean;
}) {
  return (
    <div className="mc-rate-cell">
      <dt className="mc-rate-label">{label}</dt>
      <dd className="mc-rate-value">
        {hang && (
          <span className="mc-rate-currency" aria-hidden="true">
            {currency}
          </span>
        )}
        {value === null ? (
          <span className="mc-rate-none">Not published</span>
        ) : (
          <>
            <span className="sr-only">
              {SPOKEN_CURRENCY[currency] ?? currency}{" "}
            </span>
            <span className="mc-rate-figure">{rate(value)}</span>{" "}
            <span className="mc-rate-unit">{unit}</span>
          </>
        )}
      </dd>
    </div>
  );
}

function Tiers({ pricing, currency }: { pricing: Pricing; currency: string }) {
  if (!pricing.tiers.length) return null;
  const cell = (value: number | null) =>
    value === null ? (
      <span className="mc-rate-none">Not published</span>
    ) : (
      rate(value)
    );
  return (
    <table className="mc-rate-tiers">
      <caption className="mc-rate-tiers-caption">
        {pricing.tiers.length === 1
          ? "The published tier"
          : `All ${pricing.tiers.length} published tiers`}
        , {currency} {pricing.unit ?? "per 1M tokens"}
      </caption>
      <thead>
        <tr>
          <th scope="col">Tier</th>
          <th scope="col">Input</th>
          <th scope="col">Cached input</th>
          <th scope="col">Output</th>
        </tr>
      </thead>
      <tbody>
        {pricing.tiers.map((tier) => {
          const details = tierDetails(tier, tier.currency || currency);
          const ownConditions =
            tier.conditions && tier.conditions !== pricing.conditions
              ? ledgerWords(tier.conditions)
              : null;
          return (
            <tr key={tier.id} className="mc-rate-tier">
              <th scope="row">
                <span className="mc-rate-tier-label">{tier.label}</span>
                {(details.length > 0 || ownConditions) && (
                  <span className="mc-rate-tier-details">
                    {details.join(" · ")}
                    {details.length > 0 && ownConditions ? " · " : ""}
                    {ownConditions}
                  </span>
                )}
              </th>
              <td>{cell(tier.input)}</td>
              <td>{cell(tier.cachedInput)}</td>
              <td>{cell(tier.output)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Verification, freshness, source and the snapshot the card is built on. */
function Footer({ pricing, modelId }: { pricing: Pricing; modelId: string }) {
  const method = pricing.verificationMethod
    ? (METHOD[pricing.verificationMethod] ??
      pricing.verificationMethod.replace(/-/g, " "))
    : null;
  const freshness = pricing.freshness;
  const live: FigureDestination = {
    view: "live",
    label: "Fetch & pricing",
    params: { liveTab: "pricing", priceModel: modelId },
  };
  return (
    <footer className="mc-rate-footer">
      {pricing.verifiedAt && (
        <p>
          {/* A verified rate was verified; any other state was checked. */}
          {pricing.state === "verified" ? "Verified" : "Checked"}{" "}
          {formatDay(pricing.verifiedAt)}
          {method ? `, ${method}` : ""}.
          {freshness && (
            <>
              {" "}
              Ledger status:{" "}
              {FRESHNESS[freshness.status] ??
                freshness.status.replace(/-/g, " ")}
              {freshness.checkedAt
                ? ` as of ${formatDay(freshness.checkedAt)}`
                : ""}
              .
            </>
          )}
          {pricing.stale && (
            <span className="mc-rate-stale"> Marked stale in the ledger.</span>
          )}
        </p>
      )}
      <p>
        {pricing.sourceUrl && (
          <>
            <a href={pricing.sourceUrl} target="_blank" rel="noreferrer">
              Provider pricing source
              <span className="sr-only"> (opens in a new tab)</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </a>
            {" · "}
          </>
        )}
        Baseline snapshot {formatDay(pricing.snapshotDate)}
        {/* Live pricing lists only identities the ledger holds; for any
            other, the link would open an empty list. */}
        {pricing.state !== "not-in-ledger" && (
          <>
            {" · "}
            <a
              className="mc-rate-live"
              href={hrefFor(live)}
              onClick={(event) => {
                // A plain click opens Live pricing in place, keeping the
                // app and this card's model; a modified click keeps the
                // real link for a new tab.
                if (!inApp(event)) return;
                event.preventDefault();
                window.dispatchEvent(
                  new CustomEvent<FigureDestination>(
                    "unibench:open-destination",
                    { detail: live },
                  ),
                );
              }}
            >
              live status in Fetch &amp; pricing
            </a>
          </>
        )}
      </p>
    </footer>
  );
}

/**
 * The rate card. A verified rate prints its standard input, cached input
 * and output as static figures with the currency code hanging in the hang
 * lane (CNY stays CNY), then every tier as a hairline row. Every other state
 * says in words why there is no rate, and a configuration that points to
 * another identity's rates shows that identity as a link on a ghost plane:
 * never its digits, because a price never transfers between identities.
 */
export function McRateCard({ card }: { card: ModelCard }) {
  const pricing = card.pricing;
  const modelId = card.identity.id;
  const currency = pricing.currency ?? "";
  const unit = pricing.unit ?? "per 1M tokens";
  const checked = formatDay(pricing.verifiedAt ?? pricing.snapshotDate);

  let body;
  if (pricing.state === "verified") {
    const standard = pricing.standard;
    body = (
      <>
        {standard && (
          <div className="mc-rate-plate">
            <dl className="mc-rate-figures">
              <Figure
                label="Input"
                value={standard.input}
                currency={currency}
                unit={unit}
                hang
              />
              <Figure
                label="Cached input"
                value={standard.cachedInput}
                currency={currency}
                unit={unit}
              />
              <Figure
                label="Output"
                value={standard.output}
                currency={currency}
                unit={unit}
              />
            </dl>
          </div>
        )}
        <p className="mc-rate-note">
          Standard rates in {currency}
          {currency === "CNY" ? ", as published; never converted" : ""}.
          {pricing.conditions ? ` ${ledgerWords(pricing.conditions)}` : ""}
        </p>
        <Tiers pricing={pricing} currency={currency} />
      </>
    );
  } else if (pricing.state === "unavailable" && pricing.reference) {
    const reference = pricing.reference;
    body = (
      <>
        <p className="mc-rate-state">Not a separate API SKU.</p>
        <div className="mc-rate-reference">
          <p className="mc-rate-reference-label">
            Reference — not this identity's price
          </p>
          <p className="mc-rate-reference-link">
            Reference identity:{" "}
            {/* The link's name stays "<Name> model card"; the reference's
                pricing state is said beside it. */}
            <ModelCardLink modelId={reference.modelId} />{" "}
            <span className="mc-rate-reference-state">
              (
              {reference.state === "verified"
                ? "verified"
                : reference.state.replace(/-/g, " ")}
              )
            </span>
            <span className="mc-rate-reference-arrow" aria-hidden="true">
              {" "}
              →
            </span>
          </p>
        </div>
        {pricing.conditions && (
          <p className="mc-rate-note">{ledgerWords(pricing.conditions)}</p>
        )}
      </>
    );
  } else if (pricing.state === "not-published") {
    body = (
      <>
        <p className="mc-rate-state">
          The provider has not published a rate (checked {checked}).
        </p>
        {pricing.conditions && (
          <p className="mc-rate-note">{ledgerWords(pricing.conditions)}</p>
        )}
      </>
    );
  } else if (pricing.state === "not-in-ledger") {
    body = <p className="mc-rate-state">Not in the pricing ledger.</p>;
  } else {
    // Why there is no rate, in the same words as the pricing ledger's row
    // (a base checkpoint, an internal configuration, an unreconciled
    // billing identity), never one sentence for every kind.
    const gap = rateGap({
      priceStatus: pricing.state,
      conditions: pricing.conditions,
      verifiedAt: pricing.verifiedAt,
    });
    const words = gap?.words ?? "No official API rate is recorded";
    body = (
      <>
        <p className="mc-rate-state">
          {words}
          {/[.!?]$/.test(words) ? "" : "."}
        </p>
        {/* A reason the ledger has no fixed words for is its conditions,
            verbatim, already said above. */}
        {pricing.conditions && gap?.kind !== "other" && (
          <p className="mc-rate-note">{ledgerWords(pricing.conditions)}</p>
        )}
      </>
    );
  }

  return (
    <section
      className="mc-section mc-rate-section"
      aria-labelledby="mc-h-price"
    >
      <h2 className="mc-section-head" id="mc-h-price">
        Price
      </h2>
      <div className="mc-rate" data-state={pricing.state}>
        {body}
        <Footer pricing={pricing} modelId={modelId} />
      </div>
    </section>
  );
}
