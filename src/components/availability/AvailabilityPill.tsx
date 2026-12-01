import type { ReactNode } from "react";
import {
  availabilityWords,
  type AvailabilityRow,
  type StaleInfo,
} from "../../lib/availability";
import { AvailabilityTag } from "./AvailabilityTag";
import "./availability.css";

export interface AvailabilityPillProps {
  row: AvailabilityRow | null | undefined;
  today: string;
  asOf?: string | null;
  stale?: StaleInfo | null;
  /** Shows the "API docs ↗" link to the first evidence URL. */
  showSource?: boolean;
  /** A Why? disclosure or other detail the page adds under the pill. */
  children?: ReactNode;
  className?: string;
}

/**
 * The tag plus its date line and platform note (SPEC §6.3): where a model's
 * API status is told in full, as on the Model Card cover. Every visible fact
 * comes from the committed availability data; nothing here is inferred.
 */
export function AvailabilityPill({
  row,
  today,
  asOf = null,
  stale = null,
  showSource = true,
  children,
  className,
}: AvailabilityPillProps) {
  const words = availabilityWords(row, today, { asOf, stale });
  const conflict = row?.conflict ?? [];
  return (
    <div
      className={["cs-availability-pill", className].filter(Boolean).join(" ")}
      data-availability-pill={words.status}
    >
      <AvailabilityTag
        row={row}
        today={today}
        asOf={asOf}
        stale={stale}
        extras={false}
      />
      {words.qualifiers.length ? (
        <p className="cs-availability-pill__line">
          {words.qualifiers.join(" · ")}
        </p>
      ) : null}
      {words.overlays.map((overlay) => (
        <p key={overlay} className="cs-availability-pill__overlay">
          <span aria-hidden="true">▲ </span>
          {overlay}
          {overlay === "sources disagree" && conflict.length ? (
            <>
              {": "}
              {conflict.map((url, index) => (
                <span key={url}>
                  {index ? " · " : null}
                  <a
                    className="cs-availability-pill__link"
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    source {index + 1}
                    <span aria-hidden="true"> ↗</span>
                  </a>
                </span>
              ))}
            </>
          ) : null}
        </p>
      ))}
      <p className="cs-availability-pill__note">{words.platformNote}</p>
      {showSource && row?.firstEvidenceUrl ? (
        <a
          className="cs-availability-pill__source"
          href={row.firstEvidenceUrl}
          target="_blank"
          rel="noreferrer"
        >
          API docs<span aria-hidden="true"> ↗</span>
        </a>
      ) : null}
      {children}
    </div>
  );
}
