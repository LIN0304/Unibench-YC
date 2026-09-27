/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type { ReactNode } from "react";
import type { RankEntry, ScaleSpec } from "../../lib/modelCard.types";

export function CohortChart(p: {
  rank: RankEntry;
  scale: ScaleSpec;
  currentModelId: string;
  providerOf: (modelId: string) => string;
  nameOf: (modelId: string) => string;
  renderName?: (modelId: string, name: string) => ReactNode;
  summaryId?: string;
}) {
  void p;
  return null;
}
