import type { ReactNode } from "react";
import { FrameLine } from "./FrameLine";

/**
 * Empty, unknown and error states (docs/COSMIC.md §2.6.16): a bracketed
 * plate with a frame line ("NO MATCH", "NOT IN SNAPSHOT"), a "> " prompt
 * sentence that names the reason in words ("No benchmark matches 'xyz'."),
 * and at most one action. The frame is decoration; the reason is the text
 * a reader and a screen reader get.
 */
export function EmptyPanel({
  frame,
  reason,
  action,
  children,
  role,
  className = "",
}: {
  frame: string;
  reason: ReactNode;
  action?: { label: string; onClick: () => void };
  children?: ReactNode;
  role?: "status" | "alert";
  className?: string;
}) {
  return (
    <div
      className={`cs-empty cs-bracketed ${className}`.trim()}
      data-run="empty"
      role={role}
    >
      <FrameLine label={frame} />
      <p className="cs-prompt">{reason}</p>
      {children}
      {action && (
        <button type="button" className="cs-button" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}

/**
 * Lazy view loading: an ASCII spinner "| / - \" that turns while a view's
 * chunk really loads (an allowed loop: progress during a real load) and
 * stands still under reduced motion. The words say what is loading.
 */
export function LoadingPanel({ words }: { words: string }) {
  return (
    <div
      className="cs-empty cs-bracketed cs-loading"
      data-run="empty"
      role="status"
    >
      <FrameLine label="LOADING" />
      <p>
        <span className="cs-spinner" aria-hidden="true" /> {words}
      </p>
    </div>
  );
}
