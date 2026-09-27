/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type { CardResult, ModelCard } from "../../lib/modelCard.types";

export function McInspector(p: {
  card: ModelCard;
  result: CardResult | null;
  mode: "rail" | "sheet";
  onClose: () => void;
  onOpenSource: (sourceId: string, metricId?: string, modelId?: string) => void;
}) {
  void p;
  return null;
}
