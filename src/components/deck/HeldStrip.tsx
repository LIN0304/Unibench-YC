/*
 * The one place that names a model nobody outside can use yet: that it
 * exists, who has it and who says so. It has no numbers and leads nowhere
 * else on the site.
 */
import { ArrowUpRight, Lock } from "lucide-react";
import { PUBLIC_DAYS, held, today } from "../../lib/publicModels";
import "./deck.css";

/** Announced this recently; the older ones no longer count as coming. */
const from = (day: number) =>
  new Date((day - PUBLIC_DAYS * 2) * 86_400_000).toISOString().slice(0, 10);

export function HeldStrip() {
  const since = from(today());
  const list = held.filter(({ date }) => `${date}-31` >= since);
  if (!list.length) return null;
  return (
    <details className="deck-held">
      <summary>
        <Lock size={15} aria-hidden="true" />
        <span>{list.length} announced, not open to the public yet</span>
      </summary>
      <p>
        Their makers let only chosen partners use them, so they are not in our
        charts, counts or lists.
      </p>
      <ul>
        {list.map(({ name, maker, access, source }) => (
          <li key={name}>
            <strong>{name}</strong>
            <span>
              {maker}. {access}.{" "}
              <a href={source} target="_blank" rel="noopener noreferrer">
                Source
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
