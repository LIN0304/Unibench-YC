import type { ReactNode } from "react";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { inApp } from "../journal/FigureChip";
import { identityName } from "../../lib/modelCardData";
import type { FigureDestination } from "../../lib/journalFigures";
import type { AvailabilityRow } from "../../lib/availability";
import {
  READ_WORDS,
  evidenceSource,
  kindWords,
  nameLink,
  releaseHref,
  type Cell,
  type ReadMode,
} from "./availabilityModel";

/**
 * A model's name in an availability table (SPEC §3.4 ModelCell): its Model
 * Card when the score catalog has one, its Model releases entry when it is a
 * release-ledger model on its maker's own API, else plain text. The API id
 * follows in code when it is not the name, so two entries of one model (an
 * alias and its snapshot) never read alike.
 */
export function ModelCell({
  row,
  name,
}: {
  row: AvailabilityRow;
  name: string;
}) {
  const link = nameLink(row, (id) => Boolean(identityName(id)));
  const apiId = row.apiIds[0];
  let label: ReactNode;
  if (link === "card")
    label = <ModelCardLink modelId={row.catalogModelId!} className="av-link" />;
  else if (link === "release") {
    const id = row.modelId!;
    label = (
      <a
        className="av-link"
        href={releaseHref(id)}
        onClick={(event) => {
          if (!inApp(event)) return;
          event.preventDefault();
          // Opened in place, as every in-app destination is (App listens).
          window.dispatchEvent(
            new CustomEvent<FigureDestination>("unibench:open-destination", {
              detail: {
                view: "launches",
                label: "Model releases",
                params: { rlRelease: id },
              },
            }),
          );
        }}
      >
        {name}
        <span className="cs-sr"> in Model releases</span>
      </a>
    );
  } else label = <span className="av-name">{name}</span>;
  return (
    <span className="av-model">
      {label}
      {apiId && apiId !== name ? (
        <code className="av-api-id">{apiId}</code>
      ) : null}
    </span>
  );
}

/**
 * Where an entry's date comes from (SPEC §3.4 EvidenceLink): the first
 * evidence's host as a link, the kind of page it is, and how it was read.
 * `mode` is undefined while the per-entry record has not loaded, null when
 * the entry has no evidence. Never "API docs" for every row: a forum thread
 * or an independent page says so.
 */
export function EvidenceLink({
  row,
  mode,
}: {
  row: AvailabilityRow;
  mode: ReadMode | null | undefined;
}) {
  const source = evidenceSource(row.firstEvidenceUrl);
  if (!source)
    return <span className="cs-missing av-missing">No source recorded</span>;
  return (
    <span className="av-source">
      <a
        className="av-source-link"
        href={source.url}
        target="_blank"
        rel="noreferrer"
      >
        {source.host}
        <span className="cs-sr"> (opens in a new tab)</span>
      </a>
      <span className="av-source-how">
        {kindWords(source.kind)}
        {mode
          ? ` · ${READ_WORDS[mode]}`
          : mode === undefined
            ? " · how it was read is not loaded"
            : ""}
      </span>
    </span>
  );
}

/** "6 Nov 2024" or "Apr 2025": a date the cell keeps on one line. */
const DATE = /(\d{1,2} [A-Z][a-z]{2} \d{4}|[A-Z][a-z]{2} \d{4})/;

/**
 * A cell's words with each date held on one line, so a narrow column wraps
 * between "not before" and its date, never inside the date. The text itself
 * is unchanged (the spans add no characters). The parts sit in one span: a
 * stacked row's cell is a two-column grid (label, value), where a second
 * node of its own would start a new line under the label.
 */
function withDates(text: string): ReactNode {
  const parts = text.split(DATE);
  if (parts.length === 1) return text;
  return (
    <span>
      {parts.map((part, i) =>
        i % 2 ? (
          <span className="av-date" key={i}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}

/** A table cell's words: missing values in missing ink (R-3). */
export function CellText({ cell }: { cell: Cell }) {
  return cell.missing ? (
    <span className="cs-missing av-missing">{cell.text}</span>
  ) : (
    <>{withDates(cell.text)}</>
  );
}
