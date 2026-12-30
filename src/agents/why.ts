/* Why a kind of work goes to the model it goes to, in a sentence. */
import type { Kind, Route } from "./routing";

export const ruleWords = { best: "Best score", value: "Best value" } as const;

export function whyOf(
  { why, source, good, models }: Route,
  { name }: Kind,
  /** The cheapest good one is asked for. */
  value: boolean,
  /** The owner named who gets what nobody has a score for. */
  named = false,
): string {
  const own = source === "yours";
  switch (why) {
    case "lead":
      return `Nobody has a score for “${name}” yet, so ${named ? "your lead" : "the planner"} gets it.`;
    case "eyes":
      return `${good.length} are too close to call. This one did not make what it checks.`;
    case "close":
      return `${good.length} ${own ? "have the same score" : "are too close to call"}, so the companies share the work.`;
    case "cheap": {
      const below =
        Math.max(...models.map(({ score }) => score ?? 0)) -
        (models[0].score ?? 0);
      return `${below ? `${below} point${below === 1 ? "" : "s"} below the best` : "As good as the best"} at “${name}”, and the cheapest that is good enough.`;
    }
    default:
      return value
        ? `Best at “${name}”. Nobody cheaper comes close.`
        : `Best at “${name}”, by ${own ? "your own scores" : "a public test"}.`;
  }
}
