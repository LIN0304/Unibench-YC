import { useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import {
  frontierMathNote,
  isoWords,
  reviewRecordFor,
  shelfWords,
  tierNotes,
  versionWords,
  type FamilyView,
  type LineageGraph,
} from "../../lib/benchmarkGraph";
import { L2, RELATION_WORDS, layoutFamily } from "../../lib/lineageLayout";
import { Key } from "./Key";
import type { Level } from "./lineageState";
import { KIND_WORDS, dateWhy, dossierCounts, unplacedHead } from "./words";

/*
 * L2, a family's dossier (rebuilt SPEC §3.2 item 6): what the family is,
 * its own date and why it is drawn as it is, its versions in their curated
 * order, its tracks and ports, the versions the history mentions without a
 * sourced check (words only, never a node), counts with their units, and
 * every catalog record with a link to the catalog inspector. The diagram
 * is drawn 1:1, so its 12 px words stay 12 px; every edge carries its word
 * ("track of", "variant of", "port", "formerly", "member record").
 */

type Move =
  | "enter-forward"
  | "enter-back"
  | "leave-forward"
  | "leave-back"
  | undefined;

/** A node's plate width: its label at 12 px mono, inside its column. */
const plateWidth = (label: string) =>
  Math.min(L2.slot - 18, label.length * 7.2 + 16);
const clip = (label: string) => {
  const room = Math.floor((L2.slot - 34) / 7.2);
  return label.length > room ? `${label.slice(0, room - 1)}…` : label;
};

export function FamilyDossier({
  graph,
  family,
  domainLabel,
  colors,
  releaseWords,
  leaving = false,
  move,
  origin,
  onBack,
  onOpenRecord,
  onOpenReview,
  narrow = false,
}: {
  graph: LineageGraph;
  family: FamilyView;
  domainLabel: Map<string, string>;
  colors: Map<string, string>;
  releaseWords: string;
  leaving?: boolean;
  move?: Move;
  origin?: string;
  onBack: (level: Level) => void;
  onOpenRecord: (recordId: string, event?: { preventDefault(): void }) => void;
  onOpenReview: (
    researchRecord: string,
    event?: { preventDefault(): void },
  ) => void;
  narrow?: boolean;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const layout = useMemo(() => layoutFamily(family, graph), [family, graph]);
  const records = useMemo(
    () =>
      graph.nodes.filter(
        (n) => n.kind === "record" && n.familyId === family.id,
      ),
    [graph, family.id],
  );
  const relationOf = useMemo(() => {
    const versionLabel = new Map(
      family.versions.map((v) => [v.nodeId, v.label]),
    );
    const words = new Map<string, string>();
    for (const edge of graph.edges) {
      if (!records.some((r) => r.id === edge.source)) continue;
      if (edge.type === "version-of")
        words.set(
          edge.source,
          versionLabel.has(edge.target)
            ? `record of version ${versionLabel.get(edge.target)}`
            : edge.source === family.hubRecord
              ? "member record (the family's hub)"
              : "member record",
        );
      else if (edge.type === "implements")
        words.set(edge.source, edge.rationale);
      else if (edge.type === "track-of" || edge.type === "subset-of")
        words.set(
          edge.source,
          edge.rationale
            .replace(/^track: /, "track ")
            .replace(/^variant: /, "variant "),
        );
    }
    return words;
  }, [graph, records, family]);
  // Focus lands on the dossier's heading in the commit that opens it, and
  // again when a dossier still inside its 200 ms exit is opened again.
  useLayoutEffect(() => {
    if (!leaving) title.current?.focus({ preventScroll: true });
    // Only on opening.
  }, [leaving]);
  const domain = domainLabel.get(family.domain) ?? family.domain;
  const note = family.id === "frontiermath" ? frontierMathNote(graph) : null;
  const relations = [...new Set(layout.links.map((l) => l.relation))];
  const node = new Map(layout.nodes.map((n) => [n.id, n]));
  const ink = colors.get(family.domain);
  const openNotes = family.unresolved.filter(
    (u) => !/^Unverified version:/.test(u),
  );
  return (
    <section
      className="lg-level lg-dossier"
      aria-labelledby="lg-dossier-title"
      data-dossier={family.id}
      data-move={move}
      inert={leaving || undefined}
      aria-hidden={leaving || undefined}
      style={{ "--lg-origin": origin ?? "50% 0" } as CSSProperties}
    >
      <div className="lg-level-bar">
        {!narrow && (
          <button
            type="button"
            className="lg-back"
            onClick={() =>
              onBack({
                kind: "domain",
                domain: family.domain,
                focus: family.id,
              })
            }
          >
            Back to {domain}
          </button>
        )}
        <button
          type="button"
          className="lg-back"
          onClick={() =>
            onBack({ kind: "universe", focus: `domain:${family.domain}` })
          }
        >
          Back to Universe
        </button>
      </div>
      <div
        className="lg-level-scroll"
        role="region"
        aria-label={`${family.label}: family dossier`}
        tabIndex={0}
      >
        <h3
          id="lg-dossier-title"
          className="lg-level-title"
          tabIndex={-1}
          ref={title}
        >
          {family.label}
        </h3>
        <dl className="lg-facts">
          <div>
            <dt>Domain</dt>
            <dd>
              <i
                className="lg-ink-square"
                data-series={family.domain}
                style={{ background: ink }}
                aria-hidden="true"
              />
              {domain}
            </dd>
          </div>
          <div>
            <dt>Kind</dt>
            <dd>{KIND_WORDS[family.kind]}</dd>
          </div>
          {family.maintainer && (
            <div>
              <dt>Maintainer</dt>
              <dd>{family.maintainer}</dd>
            </div>
          )}
          {family.homepage && (
            <div>
              <dt>Homepage</dt>
              <dd>
                <a href={family.homepage} target="_blank" rel="noreferrer">
                  {family.homepage.replace(/^https?:\/\//, "")}
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt>Release date</dt>
            <dd>
              {releaseWords}
              {family.released?.date &&
                family.released.check !== "confirmed" && (
                  <> — {dateWhy(family.released)}</>
                )}
            </dd>
          </div>
          <div>
            <dt>Counts</dt>
            <dd>{dossierCounts(family)}</dd>
          </div>
          {family.orderBasis && (
            <div>
              <dt>Version order</dt>
              <dd>{family.orderBasis}</dd>
            </div>
          )}
        </dl>
        {(family.unplacedVersions.length > 0 || note) && (
          <section
            className="lg-shelf"
            aria-labelledby={`lg-shelf-${family.id}`}
          >
            <h4 id={`lg-shelf-${family.id}`}>{unplacedHead}</h4>
            {note && <p className="lg-shelf-note">{note}</p>}
            <ul className="lg-plates">
              {family.unplacedVersions.map((version) => (
                <li key={version.label} className="lg-plate-word">
                  {shelfWords(version)}
                </li>
              ))}
            </ul>
            {tierNotes(family).map((words) => (
              <p key={words} className="lg-shelf-note">
                {words}
              </p>
            ))}
          </section>
        )}
        <div
          className="lg-diagram table-scroll"
          role="region"
          aria-label={`${family.label}: diagram (the same in the lists below)`}
          tabIndex={0}
        >
          <svg
            className="lg-family-svg"
            width={layout.width}
            height={layout.height}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            aria-hidden="true"
            style={{ color: ink }}
          >
            {layout.links.map((link) => {
              const a = node.get(link.from),
                b = node.get(link.to);
              if (!a || !b) return null;
              const ax = a.x + plateWidth(a.label) / 2,
                bx = b.x + plateWidth(b.label) / 2;
              const horizontal = Math.abs(a.y - b.y) < 1;
              const path = horizontal
                ? `M${a.x + plateWidth(a.label)} ${a.y}H${b.x - 2}`
                : `M${ax} ${a.y - 13}L${bx} ${b.y + 13}`;
              const wx = horizontal
                ? (a.x + plateWidth(a.label) + b.x) / 2
                : ax + 8;
              const wy = horizontal ? a.y - 6 : a.y - 22;
              return (
                <g
                  key={`${link.from}>${link.to}`}
                  className={`lg-edge lg-edge-${link.stroke}`}
                >
                  <path className="lg-edge-line" d={path} />
                  {horizontal && (
                    <path
                      className="lg-edge-head"
                      d={`M${b.x - 9} ${b.y - 4}L${b.x - 2} ${b.y}L${b.x - 9} ${b.y + 4}`}
                    />
                  )}
                  <text
                    className="lg-edge-word"
                    x={wx}
                    y={wy}
                    textAnchor={horizontal ? "middle" : "start"}
                  >
                    {RELATION_WORDS[link.relation]}
                  </text>
                </g>
              );
            })}
            {layout.nodes.map((n) => (
              <g
                key={n.id}
                className={`lg-node lg-node-${n.kind}`}
                data-series={family.domain}
              >
                <rect
                  x={n.x}
                  y={n.y - 13}
                  width={plateWidth(n.label)}
                  height="26"
                />
                <text x={n.x + 8} y={n.y + 1}>
                  {clip(n.label)}
                </text>
              </g>
            ))}
          </svg>
        </div>
        {family.versions.length > 0 && (
          <>
            <h4>Versions{family.ordered ? ", in their curated order" : ""}</h4>
            <ol className="lg-dossier-list">
              {family.versions.map((version) => (
                <li key={version.id}>
                  <span>{versionWords(version)}</span>
                  {version.released?.date &&
                    version.released.check !== "confirmed" && (
                      <span className="lg-why">
                        {" "}
                        — {dateWhy(version.released)}
                      </span>
                    )}
                  {(version.released?.candidates ?? []).some(
                    (c) => !c.sourceUrl,
                  ) && (
                    <span className="lg-why">
                      {" "}
                      (no source recorded for{" "}
                      {(version.released?.candidates ?? [])
                        .filter((c) => !c.sourceUrl)
                        .map((c) => isoWords(c.date, c.precision))
                        .join(", ")}
                      )
                    </span>
                  )}
                  {version.sourcedOnly && (
                    <span className="lg-why">
                      {" "}
                      — known only from a sourced check, no catalog record of
                      its own
                    </span>
                  )}
                  {!family.chain.includes(version.id) && family.ordered && (
                    <span className="lg-why"> — outside the curated order</span>
                  )}
                  {version.reviewIds.map((id) => {
                    const record = reviewRecordFor(id);
                    return record ? (
                      <a
                        key={id}
                        className="lg-inline-link"
                        href={`?view=reviews&review=${encodeURIComponent(record)}`}
                        onClick={(event) => onOpenReview(record, event)}
                      >
                        {" "}
                        Benchmark intelligence review
                      </a>
                    ) : null;
                  })}
                </li>
              ))}
            </ol>
          </>
        )}
        {family.tracks.length > 0 && (
          <>
            <h4>Tracks</h4>
            <ul className="lg-dossier-list">
              {family.tracks.map((track) => (
                <li key={track.id}>
                  {track.label} ·{" "}
                  {
                    RELATION_WORDS[
                      track.relation === "subset-of"
                        ? "subset-of"
                        : track.relation === "variant-of"
                          ? "variant-of"
                          : "track-of"
                    ]
                  }{" "}
                  {track.version ? `version ${track.version}` : family.label}
                  {track.released?.date
                    ? ` · ${isoWords(track.released.date, track.released.precision)} — ${dateWhy(track.released)}`
                    : ""}
                  {track.note ? ` · ${track.note}` : ""}
                </li>
              ))}
            </ul>
          </>
        )}
        {family.implementations.length > 0 && (
          <>
            <h4>Ports</h4>
            <ul className="lg-dossier-list">
              {family.implementations.map((port, k) => (
                <li key={`${port.label}-${k}`}>
                  {port.label} port
                  {port.version ? ` · version ${port.version}` : ""}
                  {port.track ? ` · track ${port.track}` : ""}
                  {port.released?.date
                    ? family.kind === "implementation-only"
                      ? ` · the benchmark's own date (${(port.released.dateKind ?? "").replace(/-/g, " ")}): ${isoWords(port.released.date, port.released.precision)} — ${dateWhy(port.released)}`
                      : ` · ${isoWords(port.released.date, port.released.precision)} — ${dateWhy(port.released)}`
                    : ""}
                </li>
              ))}
            </ul>
          </>
        )}
        <h4>Catalog records</h4>
        <ul className="lg-dossier-list">
          {records.map((record) => (
            <li key={record.id}>
              <a
                className="lg-inline-link"
                href={`?view=explore&selected=${encodeURIComponent(record.id)}`}
                onClick={(event) => onOpenRecord(record.id, event)}
              >
                {record.id} · {record.label}
              </a>{" "}
              — {relationOf.get(record.id) ?? "member record"}
            </li>
          ))}
        </ul>
        {openNotes.length > 0 && (
          <>
            <h4>Open notes from the build</h4>
            <ul className="lg-dossier-list">
              {openNotes.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </>
        )}
        <Key level="family" relations={relations} title="Key to this diagram" />
      </div>
    </section>
  );
}
