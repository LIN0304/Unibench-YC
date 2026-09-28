import { useRef } from "react";
import type { ReactNode } from "react";
import { IdCard } from "lucide-react";
import { identityName } from "../../lib/modelCardData";
import { inApp } from "../journal/FigureChip";
import "./model-card-link.css";

/** Detail of the window event App listens for to open a Model Card in place. */
export interface OpenModelCardDetail {
  modelId: string;
  observationId?: string;
  shared?: HTMLElement | null;
}

export const modelCardHref = (modelId: string, observationId?: string) =>
  `/dashboard?view=model&model=${encodeURIComponent(modelId)}${
    observationId ? `&mcObs=${encodeURIComponent(observationId)}` : ""
  }`;

/**
 * The one way every surface links to a model's card. It is a real link, so
 * a modified click opens a new tab; a plain click opens the card in place
 * through the "unibench:open-model-card" event, so no surface has to thread
 * navigation props. Its accessible name is always "<Name> model card".
 */
export function ModelCardLink({
  modelId,
  children,
  className,
  observationId,
  variant = "text",
  shared = false,
  current = false,
}: {
  modelId: string;
  children?: ReactNode;
  className?: string;
  observationId?: string;
  variant?: "text" | "button" | "icon";
  shared?: boolean;
  /** The card already open: marked as the current page, and a plain click
      stays put (a modified click still opens a new tab). */
  current?: boolean;
}) {
  const nameRef = useRef<HTMLSpanElement>(null);
  const name = identityName(modelId) ?? modelId;
  const icon = variant === "icon";
  return (
    <a
      className={["mc-link", `mc-link-${variant}`, className]
        .filter(Boolean)
        .join(" ")}
      href={modelCardHref(modelId, observationId)}
      aria-current={current ? "page" : undefined}
      aria-label={icon ? `${name} model card` : undefined}
      title={icon ? `${name} model card` : undefined}
      onClick={(event) => {
        if (!inApp(event)) return;
        event.preventDefault();
        if (current) return;
        window.dispatchEvent(
          new CustomEvent<OpenModelCardDetail>("unibench:open-model-card", {
            detail: {
              modelId,
              observationId,
              shared: shared ? nameRef.current : null,
            },
          }),
        );
      }}
    >
      {icon ? (
        <IdCard size={16} aria-hidden="true" />
      ) : (
        <>
          <span className="mc-link-name" ref={nameRef}>
            {children ?? name}
          </span>
          <span className="sr-only"> model card</span>
        </>
      )}
    </a>
  );
}
