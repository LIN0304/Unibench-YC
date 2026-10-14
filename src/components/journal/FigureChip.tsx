import { useState } from "react";
import type { CSSProperties, MouseEvent } from "react";
import { ArrowUpRight } from "lucide-react";
import type { FigureDestination, LiveFigure } from "../../lib/journalFigures";
import { resolveFigure } from "../../lib/journalFigures";
import type { FigureKind } from "../../lib/markdown";
import { EvidenceMark } from "../evidence/EvidenceMark";

export type OpenDestination = (to: FigureDestination) => void;

export const hrefFor = (to: FigureDestination) =>
  `/dashboard?${new URLSearchParams({ view: to.view, ...to.params })}${to.hash ?? ""}`;

/** Plain left clicks stay in the app; modified clicks open a new tab. */
export const inApp = (event: MouseEvent) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

const CARD = 264;

interface Placement {
  align: "center" | "start" | "end";
  side: "above" | "below";
  /** Half the chip's width: where the card grows from when not centred. */
  x: number;
}

/**
 * A number in prose that carries its evidence: the value, what it counts and
 * where it came from, one click from the workspace that holds its records.
 */
export function FigureChip({
  kind,
  figureKey,
  onOpen,
}: {
  kind: FigureKind;
  figureKey: string;
  onOpen: OpenDestination;
}) {
  const figure = resolveFigure(kind, figureKey);
  const [placement, setPlacement] = useState<Placement>({
    align: "center",
    side: "above",
    x: 24,
  });
  if (!figure)
    return <span className="jr-fig-missing">[figure unavailable]</span>;
  // Keep the card inside the viewport, whichever edge the chip is near, and
  // let it grow out of the chip itself.
  const place = (target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const middle = rect.left + rect.width / 2;
    const next: Placement = {
      side: rect.top < 220 ? "below" : "above",
      align:
        middle - CARD / 2 < 12
          ? "start"
          : middle + CARD / 2 > window.innerWidth - 12
            ? "end"
            : "center",
      x: Math.round(rect.width / 2),
    };
    setPlacement((current) =>
      current.side === next.side &&
      current.align === next.align &&
      current.x === next.x
        ? current
        : next,
    );
  };
  return (
    <a
      className={`jr-fig is-${figure.kind}${figure.missing ? " is-missing" : ""}`}
      href={hrefFor(figure.to)}
      aria-label={describe(figure)}
      onMouseEnter={(e) => place(e.currentTarget)}
      onFocus={(e) => place(e.currentTarget)}
      onClick={(e) => {
        if (!inApp(e)) return;
        e.preventDefault();
        onOpen(figure.to);
      }}
    >
      {/* The glyph says what kind of figure this is: one exact cell in its
          provider's ink, drawn by what the report printed (filled, hollow,
          dashed, slashed), a count of one kind of cell in that kind's mark,
          or four squares for any other count. */}
      {figure.state ? (
        <span className="jr-fig-cell is-mark" aria-hidden="true">
          <EvidenceMark
            state={figure.state}
            size={8}
            ink={figure.kind === "obs" ? figure.color : undefined}
          />
        </span>
      ) : (
        <span className="jr-fig-cell" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      <span className="jr-fig-value">{figure.text}</span>
      <span
        className="jr-fig-card"
        data-align={placement.align}
        data-side={placement.side}
        style={{ "--fig-x": `${placement.x}px` } as CSSProperties}
        aria-hidden="true"
      >
        <b>{figure.text}</b>
        <span>{figure.label}</span>
        <small>{figure.detail}</small>
        <em>
          Open in {figure.to.label} <ArrowUpRight size={13} />
        </em>
      </span>
    </a>
  );
}

const describe = (figure: LiveFigure) =>
  `${figure.text}: ${figure.label}. ${figure.detail} Opens ${figure.to.label}.`;
