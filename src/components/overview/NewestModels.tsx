import { ArrowRight } from "lucide-react";
import { FrameLine } from "../../cosmic";
import {
  priceWords,
  sinceExact,
  sinceWords,
  useLiveModels,
} from "../../lib/liveModels";
import { CompanyMark } from "../CompanyMark";

const SHOWN = 5;

/**
 * The newest language models on a public API, live (src/lib/liveModels.ts);
 * Model releases lists every type. The five lines hold their place while the
 * list loads, so nothing below them moves; a host without the live endpoint
 * shows no card at all.
 */
export function NewestModels({ onOpenAll }: { onOpenAll: () => void }) {
  const { status, feed } = useLiveModels();
  if (!feed && status === "failed") return null;
  const models = feed?.models
    .filter((model) => model.kind === "text")
    .slice(0, SHOWN);
  return (
    <section
      className="ov-card ov-newest cs-bracketed"
      aria-labelledby="ov-newest-title"
      aria-busy={!models}
    >
      <header className="ov-card-head">
        <div>
          <FrameLine
            className="ov-card-frame"
            label={
              feed ? `LIVE :: ${feed.models.length} MODELS` : "LIVE :: READING"
            }
          />
          <h2 id="ov-newest-title" className="cs-display cs-h2">
            Newest language models
          </h2>
        </div>
        <button className="ov-link" onClick={onOpenAll}>
          All models <ArrowRight size={15} aria-hidden="true" />
        </button>
      </header>
      <ol>
        {models
          ? models.map((model) => (
              <li key={model.id}>
                <CompanyMark provider={model.company} size={20} />
                <a href={model.url} target="_blank" rel="noreferrer">
                  {model.name}
                </a>
                <span>{model.company}</span>
                <span data-missing={!model.price || undefined}>
                  {priceWords(model.price)}
                </span>
                <time
                  dateTime={model.since ?? undefined}
                  title={sinceExact(model.since)}
                >
                  {sinceWords(model.since)}
                </time>
              </li>
            ))
          : Array.from({ length: SHOWN }, (_, index) => (
              <li key={index} aria-hidden="true" />
            ))}
      </ol>
    </section>
  );
}
