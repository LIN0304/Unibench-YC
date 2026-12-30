/*
 * One model, everything known about it at once. A number nobody published
 * says so; it is never left out silently and never a zero.
 */
import { ArrowUpRight, X } from "lucide-react";
import {
  RECENT,
  beatenBy,
  dayWords,
  dollars,
  pricePages,
  recent,
  tests,
  timeWords,
} from "./data";
import type { SpaceModel } from "./data";

/** "All run at max", or which tests ran at another setting. */
export function settingWords(model: SpaceModel): string {
  const groups = new Map<string, string[]>();
  for (const { id, label } of tests) {
    const setting = model.scores[id]?.[2];
    if (setting)
      groups.set(setting, [
        ...(groups.get(setting) ?? []),
        label.toLowerCase(),
      ]);
  }
  const all = [...groups].sort((a, b) => b[1].length - a[1].length);
  if (!all.length) return "";
  if (all.length === 1) return `All run at the setting “${all[0][0]}”.`;
  return `Run at “${all[0][0]}”; ${all
    .slice(1)
    .map(([setting, labels]) => `${labels.join(" and ")} at “${setting}”`)
    .join(", ")}.`;
}

export function Card({
  model,
  added,
  onAdd,
  onClose,
  onOpen,
}: {
  model: SpaceModel;
  added: boolean;
  /** Only an older model is added or taken out. */
  onAdd?: () => void;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const page = model.price && pricePages[model.price[1]];
  const better =
    model.day < RECENT.from ? beatenBy(model, "maths", recent) : undefined;
  return (
    <section className="space-card" aria-label={model.name} tabIndex={-1}>
      <header>
        <h3>{model.name}</h3>
        {onAdd && (
          <button className="cs-button" aria-pressed={added} onClick={onAdd}>
            {added ? "Added" : "Add it"}
          </button>
        )}
        <button aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="space-card-text">
        <p>
          {model.maker}, {dayWords(model.day)}
          {model.open && ". Anyone can download it"}.
        </p>
        {model.source ? (
          <p>
            Epoch AI has not run it yet, so it has no score here.{" "}
            <a href={model.source} target="_blank" rel="noopener noreferrer">
              Read about it
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </p>
        ) : (
          <p>
            {model.price && page ? (
              <>
                <strong>{dollars(model.price[0])}</strong> for a million tokens
                written (
                <a href={page.url} target="_blank" rel="noopener noreferrer">
                  {page.name}’s page
                  <ArrowUpRight size={13} aria-hidden="true" />
                </a>
                , {dayWords(Date.parse(page.readAt) / 86_400_000, true)}).
              </>
            ) : (
              "No price found on its maker’s page."
            )}{" "}
            {better && (
              <span data-better="">
                {better.name} does hard maths at least as well for{" "}
                {dollars(better.price![0])}.
              </span>
            )}
          </p>
        )}
        <dl>
          {tests.map(({ id, label }) => {
            const score = model.scores[id];
            return (
              <div key={id} data-none={score ? undefined : ""}>
                <dt>{label}</dt>
                <dd>
                  {score ? (
                    <>
                      <strong>{score[0]}%</strong>
                      {score[1] ? <small> ±{score[1]}</small> : null}
                    </>
                  ) : (
                    "Not tested"
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
        <p>
          {settingWords(model)}
          {model.minutes &&
            ` METR: finishes tasks that take an expert ${timeWords(model.minutes[0])} half the time (between ${timeWords(model.minutes[1])} and ${timeWords(model.minutes[2])}).`}
        </p>
        {model.id && (
          <button className="space-link" onClick={() => onOpen(model.id!)}>
            Every report on it
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
