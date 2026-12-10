import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { motionMs } from "../../lib/motion";

/**
 * A native modal dialog. Opening shows it at once (its entrance is CSS);
 * closing marks it data-leaving, lets the exit play, and then closes it on a
 * timer of --motion-disclose. The timer, not animationend, ends the exit:
 * under reduced motion no animation runs and the timer is 0, so the dialog
 * is simply gone. Reopening while it leaves cancels the timer and it stays
 * open. Focus returns to whatever opened it.
 */
export function MonitorDialog({
  open,
  title,
  onClose,
  children,
  className = "",
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const previous = useRef<Element | null>(null);
  // Content stays mounted while the dialog leaves, so the exit shows it.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      delete dialog.dataset.leaving;
      if (!dialog.open) {
        previous.current = document.activeElement;
        dialog.showModal();
      }
      return;
    }
    if (!dialog.open) return;
    dialog.dataset.leaving = "";
    const timer = window.setTimeout(
      () => {
        delete dialog.dataset.leaving;
        dialog.close();
        setPresent(false);
        const back = previous.current;
        if (back instanceof HTMLElement && back.isConnected)
          back.focus({ preventScroll: true });
      },
      motionMs("--motion-disclose", 200),
    );
    return () => window.clearTimeout(timer);
  }, [open]);
  // Unmounting while open (a view change) still closes the native dialog.
  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`monitor-dialog ${className}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="monitor-dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          aria-label={`Close ${title.toLowerCase()}`}
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {present && children}
    </dialog>
  );
}
