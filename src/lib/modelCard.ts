/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type { CardResult, CardRoute, ModelCard } from "./modelCard.types";

/** Everything buildModelCard reads; the data layer defines the real shape. */
export interface ModelCardInputs {
  [key: string]: unknown;
}

export function resolveCardRoute(
  id: string,
  inputs: ModelCardInputs,
): CardRoute {
  void inputs;
  return { kind: "unknown", id };
}

export function buildModelCard(
  route: Exclude<CardRoute, { kind: "unknown" }>,
  inputs: ModelCardInputs,
): ModelCard {
  void route;
  void inputs;
  throw new Error("buildModelCard is not implemented yet");
}

export function headlinePicks(
  results: CardResult[],
  domainOrder: string[],
): CardResult[] {
  void domainOrder;
  return results.slice(0, 0);
}
