/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type { CardRoute, IdentitySummary, ModelCard } from "./modelCard.types";
import type { ModelCardInputs } from "./modelCard";
import { frontierModelById } from "./modelScores";
import releaseRegistry from "../../data/frontier/registry.json";

export const cardInputs: ModelCardInputs = {};

export function getModelCard(id: string): {
  route: CardRoute;
  card: ModelCard | null;
} {
  return { route: { kind: "unknown", id }, card: null };
}

/** Display name for a score identity or a registry-only release. */
export function identityName(id: string): string | null {
  const model = frontierModelById.get(id);
  if (model) return model.name;
  const entry = (releaseRegistry.models as { id: string; name: string }[]).find(
    (release) => release.id === id,
  );
  return entry?.name ?? null;
}

export const identitySummaries = new Map<string, IdentitySummary>();
