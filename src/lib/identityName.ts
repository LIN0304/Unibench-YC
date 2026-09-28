/*
 * Split an identity name into its base model and its configuration, so a
 * card can set "DeepSeek V4.1 Flash" large and " · Codex" as a second line.
 * The split is lossless: base + separator + config is always the name.
 */
import type { IdentityNameParts } from "./modelCard.types";

const TRAILING_PARENTHETICAL = /^(.*\S)( \()([^()]*\))$/;

export function splitIdentityName(name: string): IdentityNameParts {
  // "DeepSeek V4.1 Flash · Codex": the configuration follows the first " · ".
  const dot = name.indexOf(" · ");
  if (dot > 0)
    return {
      base: name.slice(0, dot),
      separator: " · ",
      config: name.slice(dot + 3),
    };
  // "Claude Mythos (Fable 5.1, fewer safeguards)": the parenthetical is the
  // configuration; its closing bracket stays with it so nothing is dropped.
  const paren = TRAILING_PARENTHETICAL.exec(name);
  if (paren) return { base: paren[1], separator: paren[2], config: paren[3] };
  return { base: name, separator: "", config: null };
}

/** Length used for --mc-chars (minimum 8). */
export function longestSegment(parts: IdentityNameParts): number {
  return Math.max(8, parts.base.length, parts.config?.length ?? 0);
}
