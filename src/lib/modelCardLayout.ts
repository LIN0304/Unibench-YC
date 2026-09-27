/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type { ModelCard } from "./modelCard.types";

export interface DatelineLayout {
  width: number;
}
export interface FamilyLayout {
  width: number;
}

export function datelineLayout(card: ModelCard, width: number): DatelineLayout {
  void card;
  return { width };
}

export function familyLayout(card: ModelCard, width: number): FamilyLayout {
  void card;
  return { width };
}
