/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type { RefObject } from "react";
import { getModelCard, identityName } from "../../lib/modelCardData";

export function ModelCard(p: {
  modelId: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onOpenModelCard: (
    id: string,
    o?: { observationId?: string; shared?: HTMLElement | null },
  ) => void;
  onOpenScores: (modelId: string) => void;
  onOpenSource: (sourceId: string, metricId?: string, modelId?: string) => void;
}) {
  const { card } = getModelCard(p.modelId);
  return (
    <article className="mc" data-model-card={p.modelId}>
      <h1 className="page-title mc-title" ref={p.titleRef} tabIndex={-1}>
        {identityName(p.modelId) ?? "Model not found"}
      </h1>
      {!card && <p className="mc-pending">This model card is being built.</p>}
    </article>
  );
}
