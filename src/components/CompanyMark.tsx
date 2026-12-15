import type { CSSProperties } from "react";
import { providerOf } from "../lib/providers";
// Styles: company-mark.css, which dashboard.tsx loads in cascade order.

export function CompanyMark({
  provider,
  size = 24,
  className = "",
  decorative = false,
}: {
  provider: string;
  size?: number;
  className?: string;
  /** The provider name is visible next to the mark, so the mark is not announced. */
  decorative?: boolean;
}) {
  // Artwork, brand and initials come from the provider registry.
  const entry = providerOf(provider);
  const mark = entry?.mark;
  const label = mark
    ? `${entry?.brand ?? provider} brand mark${entry?.brand ? `; source provider: ${provider}` : ""}`
    : `${provider || "Unknown"} · text identifier, artwork unavailable`;
  return (
    <span
      className={`company-mark ${mark ? "has-artwork" : "text-identifier"} ${className}`}
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label, title: label })}
      style={
        {
          "--mark-size": `${size}px`,
          ...(mark
            ? { "--mark-url": `url('/company-marks/${mark}.svg')` }
            : {}),
        } as CSSProperties
      }
    >
      {mark ? (
        <span aria-hidden="true" />
      ) : (
        <span aria-hidden="true">
          {entry?.initials ??
            (provider === "Unknown" ? "?" : provider.slice(0, 2).toUpperCase())}
        </span>
      )}
    </span>
  );
}
