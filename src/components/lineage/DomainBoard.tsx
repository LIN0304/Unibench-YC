import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import type { LineageGraph } from "../../lib/benchmarkGraph";
import { layoutDomainBoard } from "../../lib/lineageLayout";
import { domainCountWords, plural, recordsWord } from "./words";

/*
 * L1, a domain's board (rebuilt SPEC §3.2): an HTML list, one row per
 * family (multi-version families first, then by records), each row a
 * button in one roving group (Up/Down, Home/End; Enter opens the family's
 * dossier; Escape goes back to the Universe, handled by the frame). The
 * rows render in chunks: the first ones (always including the row focus
 * lands on) in the commit that opens the board, the rest in a transition.
 * Records whose primary domain differs are shown as ghosts in that
 * domain's ink, beside its name.
 */

type Move =
  | "enter-forward"
  | "enter-back"
  | "leave-forward"
  | "leave-back"
  | undefined;

const FIRST_ROWS = 24;
const BEAD_GAP = 28;

export function DomainBoard({
  graph,
  domain,
  focus,
  colors,
  domainLabel,
  leaving = false,
  move,
  origin,
  onOpenFamily,
  onBack,
}: {
  graph: LineageGraph;
  domain: string;
  /** The family row to focus (the one a dossier was opened from). */
  focus?: string;
  colors: Map<string, string>;
  domainLabel: Map<string, string>;
  leaving?: boolean;
  move?: Move;
  origin?: string;
  onOpenFamily: (familyId: string, origin?: string) => void;
  onBack: () => void;
}) {
  const recordDomain = useMemo(
    () =>
      new Map(
        graph.nodes
          .filter((n) => n.kind === "record")
          .map((n) => [n.id, n.domain]),
      ),
    [graph],
  );
  const board = useMemo(
    () =>
      layoutDomainBoard(graph, domain, (id) => recordDomain.get(id) ?? domain),
    [graph, domain, recordDomain],
  );
  const familyById = useMemo(
    () => new Map(graph.families.map((f) => [f.id, f])),
    [graph],
  );
  const view = graph.domains.find((d) => d.id === domain);
  const start = Math.max(
    0,
    focus ? board.rows.findIndex((r) => r.familyId === focus) : 0,
  );
  const [shown, setShown] = useState(
    Math.min(board.rows.length, Math.max(FIRST_ROWS, start + 1)),
  );
  const [active, setActive] = useState(start);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (shown >= board.rows.length) return;
    startTransition(() => setShown(board.rows.length));
  }, [shown, board.rows.length]);
  // Focus moves in the commit that opens the board: the row it was opened
  // for, else the first. A board still inside its 200 ms exit when it is
  // opened again is the same board coming back (a fast Escape from a
  // dossier): focus moves then too.
  useLayoutEffect(() => {
    if (leaving) return;
    setActive(start);
    const row =
      list.current?.querySelectorAll<HTMLButtonElement>("button.lg-row")[start];
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
    // Only on opening: a later re-render never takes focus back.
  }, [leaving]);
  const onKey = (event: KeyboardEvent<HTMLOListElement>) => {
    const buttons =
      list.current?.querySelectorAll<HTMLButtonElement>("button.lg-row");
    if (!buttons?.length) return;
    let next = active;
    if (event.key === "ArrowDown")
      next = Math.min(active + 1, buttons.length - 1);
    else if (event.key === "ArrowUp") next = Math.max(active - 1, 0);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    else return;
    event.preventDefault();
    setActive(next);
    buttons[next].focus();
  };
  const heading = view
    ? `${view.label}: ${domainCountWords(view.families.length, view.counts.records)}`
    : domain;
  return (
    <section
      className="lg-level lg-board"
      aria-labelledby="lg-board-title"
      data-move={move}
      inert={leaving || undefined}
      aria-hidden={leaving || undefined}
      style={{ "--lg-origin": origin ?? "50% 0" } as CSSProperties}
    >
      <div className="lg-level-bar">
        <button type="button" className="lg-back" onClick={onBack}>
          Back to Universe
        </button>
      </div>
      <h3 id="lg-board-title" className="lg-level-title">
        {heading}
      </h3>
      <div
        className="lg-level-scroll"
        role="region"
        aria-label={`${view?.label ?? domain}: every family`}
        tabIndex={0}
      >
        <ol className="lg-board-rows" ref={list} onKeyDown={onKey}>
          {board.rows.slice(0, shown).map((row, i) => {
            const family = familyById.get(row.familyId)!;
            const ghosts = new Map<string, number>();
            for (const ghost of row.crossDomain)
              ghosts.set(ghost.domain, (ghosts.get(ghost.domain) ?? 0) + 1);
            const n = family.versions.length;
            const parts = [
              recordsWord(family.records.length),
              n ? plural(n, "version", "versions") : "",
              family.tracks.length
                ? plural(family.tracks.length, "track", "tracks")
                : "",
              family.implementations.length
                ? plural(family.implementations.length, "port", "ports")
                : "",
            ].filter(Boolean);
            const chainIds = new Set(family.chain);
            return (
              <li key={row.familyId} data-family-row={row.familyId}>
                <button
                  type="button"
                  className="lg-row"
                  tabIndex={i === active ? 0 : -1}
                  onFocus={() => setActive(i)}
                  onClick={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    const frame = event.currentTarget
                      .closest(".lg-frame")
                      ?.getBoundingClientRect();
                    onOpenFamily(
                      row.familyId,
                      frame
                        ? `${Math.round(box.left - frame.left + box.width / 2)}px ${Math.round(box.top - frame.top + box.height / 2)}px`
                        : undefined,
                    );
                  }}
                  style={{ "--i": Math.min(i, 8) } as CSSProperties}
                >
                  <span className="lg-row-name">{family.label}</span>
                  {n > 0 && (
                    <svg
                      className="lg-row-chain"
                      width={16 + (n - 1) * BEAD_GAP}
                      height="16"
                      viewBox={`0 0 ${16 + (n - 1) * BEAD_GAP} 16`}
                      aria-hidden="true"
                      style={{ color: colors.get(family.domain) }}
                    >
                      {family.versions
                        .slice(1)
                        .map((v, k) =>
                          chainIds.has(v.id) &&
                          chainIds.has(family.versions[k].id) ? (
                            <path
                              key={v.id}
                              className="lg-row-link"
                              d={`M${8 + k * BEAD_GAP + 7} 8H${8 + (k + 1) * BEAD_GAP - 7}M${8 + (k + 1) * BEAD_GAP - 11} 5L${8 + (k + 1) * BEAD_GAP - 7} 8L${8 + (k + 1) * BEAD_GAP - 11} 11`}
                            />
                          ) : null,
                        )}
                      {family.versions.map((v, k) => {
                        // An order chain, not a date axis: the bead says only
                        // whether its date is confirmed (filled), rests on one
                        // source or is disputed (hollow), or is missing (grey
                        // ring); no C-17 data-mark, as in the Universe.
                        const check = v.released?.date
                          ? v.released.check
                          : "undated";
                        const mark =
                          check === "confirmed"
                            ? "confirmed-day"
                            : check === "undated"
                              ? "undated"
                              : "hollow-day";
                        return (
                          <circle
                            key={v.id}
                            data-series={
                              mark === "undated" ? undefined : family.domain
                            }
                            className={`lg-row-bead is-${mark}`}
                            cx={8 + k * BEAD_GAP}
                            cy="8"
                            r="4"
                            data-status={check}
                          />
                        );
                      })}
                    </svg>
                  )}
                  <span className="lg-row-counts">{parts.join(" · ")}</span>
                  {ghosts.size > 0 && (
                    <span className="lg-row-ghosts">
                      {[...ghosts.entries()].map(([other, count]) => (
                        <span key={other} className="lg-ghost">
                          <i
                            className="lg-ghost-ink"
                            data-series={other}
                            style={{ background: colors.get(other) }}
                            aria-hidden="true"
                          />
                          {`${recordsWord(count)} primarily ${domainLabel.get(other) ?? other}`}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
