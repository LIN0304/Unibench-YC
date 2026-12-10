import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { FamilySummary } from "../../lib/benchmarkGraph";
import {
  KIND_WORDS,
  domainCountWords,
  familiesWord,
  recordsWord,
} from "./words";

/*
 * Chapter 01 below a 700 px container (rebuilt SPEC §3.2): the Universe as
 * an outline, 15 domain headings ("50 families · 103 records", or "No
 * families yet"), each with its families and their words: kind, versions,
 * release date and records. It is this width's list equivalent of the
 * graph and of the family table, which are not in the DOM here (never both
 * trees at one width, C-12.5). It reads families.json alone, so it is in
 * the first paint; the families after the first `count` arrive in a
 * transition.
 *
 * Each domain's families sit one disclosure under its heading, as the
 * graph keeps them one level under their sector: all 363 open at once ran
 * to some 36,000 px on a phone, with the later chapters out of reach. The
 * closed lists stay in the DOM (and in find-in-page).
 */

export function OutlineList({
  summary,
  count,
  focus,
  onOpenFamily,
  onSettled,
}: {
  summary: FamilySummary;
  /** Families rendered in the first commit; the rest follow in a transition. */
  count: number;
  /** Back from a dossier: the family (or domain) to open its list at and focus. */
  focus?: { domain?: string; family?: string };
  onOpenFamily: (familyId: string) => void;
  onSettled: () => void;
}) {
  const [shown, setShown] = useState(count);
  useEffect(() => {
    if (shown >= summary.rows.length) onSettled();
    else startTransition(() => setShown(summary.rows.length));
  }, [shown, summary.rows.length, onSettled]);
  // Every domain heading, empty ones included (no family yet), in ontology order.
  const byDomain = useMemo(() => {
    const rows = summary.rows.slice(0, shown);
    return summary.domains.map((domain) => ({
      domain,
      rows: rows.filter((row) => row.domain === domain.id),
    }));
  }, [summary, shown]);
  // Focus goes back to the family the dossier was opened from, once, as
  // soon as its row has rendered (its list opened first).
  const box = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const domainOf = useMemo(
    () => new Map(summary.rows.map((row) => [row.id, row.domain])),
    [summary],
  );
  const openDomain = focus?.family ? domainOf.get(focus.family) : focus?.domain;
  useLayoutEffect(() => {
    if (restored.current || !focus || !box.current) return;
    const target = focus.family
      ? box.current.querySelector<HTMLElement>(
          `li[data-family="${CSS.escape(focus.family)}"] button`,
        )
      : box.current.querySelector<HTMLElement>(
          `[data-outline-domain="${CSS.escape(focus.domain ?? "")}"] summary`,
        );
    if (!target) return;
    restored.current = true;
    target.focus();
  }, [focus, shown]);
  return (
    <div
      className="lg-outline"
      role="region"
      aria-label="Every family, under its capability domain"
      ref={box}
    >
      {byDomain.map(({ domain, rows }) => (
        <section
          key={domain.id}
          className="lg-outline-domain"
          aria-labelledby={`lg-outline-${domain.id}`}
          data-outline-domain={domain.id}
        >
          <h3 id={`lg-outline-${domain.id}`} className="lg-outline-head">
            <i
              className="lg-ink-square"
              data-series={domain.families ? domain.id : undefined}
              style={{ background: domain.color }}
              aria-hidden="true"
            />
            {domain.label}
          </h3>
          <p
            className={`lg-outline-count${domain.families ? "" : " cs-missing"}`}
          >
            {domainCountWords(domain.families, domain.records)}
          </p>
          {domain.families > 0 && (
            <details
              className="lg-outline-more"
              open={openDomain === domain.id || undefined}
            >
              <summary>
                List the {familiesWord(domain.families)}
                <span className="cs-sr"> in {domain.label}</span>
              </summary>
              <ol className="lg-outline-families">
                {rows.map((row) => (
                  <li key={row.id} data-family={row.id}>
                    <button
                      type="button"
                      className="lg-outline-family"
                      onClick={() => onOpenFamily(row.id)}
                    >
                      {row.family}
                    </button>
                    <p className="lg-outline-words">
                      {[
                        KIND_WORDS[row.kind],
                        recordsWord(row.records),
                        row.versions || "no versions",
                      ].join(" · ")}
                    </p>
                    <p
                      className={`lg-outline-words${row.release.kind === "undated" ? " cs-missing" : ""}`}
                    >
                      {row.release.kind === "own"
                        ? `Release date ${row.release.words}`
                        : row.release.words}
                    </p>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
