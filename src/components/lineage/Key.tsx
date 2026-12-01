import { RELATION_WORDS } from "../../lib/lineageLayout";

/*
 * The graph's key (rebuilt SPEC §3.2 item 7): the C-17 date marks in words,
 * and only the lines the current level draws. Every mark in the Universe
 * names this key with aria-describedby, so the words are the legend for a
 * screen reader as well. Swatches are drawn in neutral ink: the key explains
 * shapes, not a series.
 */

export type KeyLevel = "universe" | "domain" | "family" | "dates";

const MARKS: { mark: string; words: string }[] = [
  { mark: "confirmed-day", words: "Filled: a confirmed date" },
  { mark: "hollow-day", words: "Hollow: unverified, a date from one source" },
  {
    mark: "confirmed-month",
    words:
      "A bar: a date known only to the month (outlined when from one source)",
  },
  {
    mark: "disputed",
    words: "Ticks joined by a bracket: sources disagree, every candidate kept",
  },
  {
    mark: "sourced-only",
    words:
      "Dashed outline: known only from a sourced check, no catalog record of its own (its date keeps its own mark)",
  },
  { mark: "undated", words: "Grey ring: no date found" },
];

const LINES: Record<KeyLevel, string[]> = {
  universe: ["precedes", "related"],
  domain: ["precedes", "track-of", "implements"],
  family: [
    "precedes",
    "track-of",
    "variant-of",
    "subset-of",
    "implements",
    "related",
    "derived-from",
    "member",
  ],
  dates: [],
};

const LINE_NOTES: Record<string, string> = {
  precedes: "precedes, in version-number order (not a release chronology)",
  related: "related family",
};

function Swatch({ mark }: { mark: string }) {
  return (
    <svg
      className="lg-key-swatch"
      width="24"
      height="16"
      viewBox="0 0 24 16"
      aria-hidden="true"
    >
      {mark === "confirmed-day" && (
        <circle cx="12" cy="8" r="4" className="lg-sw-fill" />
      )}
      {mark === "hollow-day" && (
        <circle cx="12" cy="8" r="4" className="lg-sw-hollow" />
      )}
      {mark === "confirmed-month" && (
        <rect x="3" y="5" width="18" height="6" className="lg-sw-fill" />
      )}
      {mark === "disputed" && (
        <>
          <path d="M5 3v10M19 3v10" className="lg-sw-line" />
          <path d="M5 13h14" className="lg-sw-bracket" />
        </>
      )}
      {mark === "sourced-only" && (
        <>
          <circle cx="12" cy="8" r="4" className="lg-sw-fill" />
          <circle cx="12" cy="8" r="6.5" className="lg-sw-dashed" />
        </>
      )}
      {mark === "undated" && (
        <circle cx="12" cy="8" r="4" className="lg-sw-missing" />
      )}
      {mark.startsWith("line:") && (
        <path d="M2 8h20" className={`lg-sw-line lg-sw-${mark.slice(5)}`} />
      )}
    </svg>
  );
}

export function Key({
  id,
  level,
  relations,
  title = "Key",
  keys,
}: {
  id?: string;
  level: KeyLevel;
  /** At L2, the relations the family's diagram really draws. */
  relations?: string[];
  title?: string;
  /** The level's keys in words, read with the key by every mark that names it. */
  keys?: string;
}) {
  const lines =
    level === "family" && relations
      ? LINES.family.filter((r) => relations.includes(r))
      : LINES[level];
  return (
    <div className="lg-key" id={id}>
      <p className="lg-key-title">{title}</p>
      <ul className="lg-key-list">
        {MARKS.map((item) => (
          <li key={item.mark}>
            <Swatch mark={item.mark} />
            <span>{item.words}</span>
          </li>
        ))}
        {lines.map((relation) => (
          <li key={relation}>
            <Swatch mark={`line:${relation}`} />
            <span>{LINE_NOTES[relation] ?? RELATION_WORDS[relation]}</span>
          </li>
        ))}
      </ul>
      {keys && <p className="lg-key-keys">{keys}</p>}
    </div>
  );
}
