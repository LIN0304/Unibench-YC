import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { MAX_TESTS, STARTING_SETS, findTests } from "../../lib/compareLab";

/** Rows drawn before the reader is asked to type more. */
const SHOWN = 40;

/**
 * Choosing tests without leaving the page: a search over the whole catalog,
 * tests with published results first. A row adds or removes its test at
 * once, so the table behind is always the answer.
 */
export function TestPicker({
  open,
  chosen,
  onToggle,
  onSet,
  onBrowse,
  onClose,
}: {
  open: boolean;
  chosen: string[];
  onToggle: (id: string) => void;
  onSet: (ids: string[]) => void;
  onBrowse: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const title = useId();
  const [query, setQuery] = useState("");
  const found = useMemo(() => (open ? findTests(query) : []), [open, query]);
  const full = chosen.length >= MAX_TESTS;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setQuery("");
      el.showModal();
      // A dialog opens on its first button; the search is what it is for.
      search.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="cx-picker"
      aria-labelledby={title}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="cx-picker-body">
        <header>
          <h2 id={title}>Choose tests</h2>
          <span aria-live="polite">
            {chosen.length} of {MAX_TESTS}
          </span>
          <button
            type="button"
            className="cx-icon"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <label className="cx-search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            value={query}
            placeholder="Name, maker or skill"
            aria-label="Search tests"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {!query && (
          <div className="cx-sets" role="group" aria-label="Ready-made sets">
            {STARTING_SETS.map((set) => (
              <button
                type="button"
                className="cx-chip"
                key={set.label}
                onClick={() => onSet(set.ids)}
              >
                {set.label}
              </button>
            ))}
          </div>
        )}
        <ul className="cx-found">
          {found.slice(0, SHOWN).map(({ test, reports }) => {
            const on = chosen.includes(test.id);
            return (
              <li key={test.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={!on && full}
                  onClick={() => onToggle(test.id)}
                >
                  <i aria-hidden="true">
                    {on ? <Check size={14} /> : <Plus size={14} />}
                  </i>
                  <span>
                    <strong>{test.name}</strong>
                    <small>{test.category || test.source}</small>
                  </span>
                  <em>
                    {reports
                      ? `${reports} ${reports === 1 ? "report" : "reports"}`
                      : "No scores here yet"}
                  </em>
                </button>
              </li>
            );
          })}
          {!found.length && <li className="cx-none">No test matches that.</li>}
          {found.length > SHOWN && (
            <li className="cx-none">
              {found.length - SHOWN} more. Keep typing to narrow them down.
            </li>
          )}
        </ul>
        <footer>
          <button type="button" className="cx-link" onClick={onBrowse}>
            Browse the full catalog
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => dialog.current?.close()}
          >
            Done
          </button>
        </footer>
      </div>
    </dialog>
  );
}
