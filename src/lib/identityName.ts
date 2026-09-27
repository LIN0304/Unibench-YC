/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type { IdentityNameParts } from "./modelCard.types";

export function splitIdentityName(name: string): IdentityNameParts {
  return { base: name, separator: "", config: null };
}

/** Length used for --mc-chars (minimum 8). */
export function longestSegment(parts: IdentityNameParts): number {
  return Math.max(8, parts.base.length, parts.config?.length ?? 0);
}
