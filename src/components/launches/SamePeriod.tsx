import { memo, useRef } from "react";
import type { CSSProperties } from "react";
import { providerColor } from "../../lib/modelScores";
import type { Period } from "../../lib/releases";
import { ChipToolbar, Pick } from "./Controls";
import {
  totalSurveyWords,
  unitWord,
  type CompareChoice,
  type Comparison,
  type CompareRow,
  type PeriodTable,
  type Toggles,
} from "./ledgerModel";

/** A column's height in whole 4px LCD cells (C-15), never a printed share. */
const COLUMN_H = 160;
const cells = (count: number, max: number) =>
  max > 0 ? Math.floor(((count / max) * COLUMN_H) / 4) * 4 : 0;

/** Chapter 03's controls: the period, what it is compared with, and complete periods only. */
export function CompareControls({
  choice,
  comparison,
  onChoice,
}: {
  choice: CompareChoice;
  comparison: Comparison;
  onChoice: (next: CompareChoice) => void;
}) {
  const set = (patch: Partial<CompareChoice>) =>
    onChoice({ ...choice, ...patch });
  const periods: [Period, string][] = [
    ["quarter", "Quarter"],
    ["year", "Year"],
    ["month", "Month"],
  ];
  return (
    <div className="rl-controls">
      <ChipToolbar
        label="Period"
        chips={periods.map(([period, label]) => ({
          id: period,
          label,
          pressed: choice.period === period,
          onPress: () => set({ period, current: null }),
        }))}
      />
      <ChipToolbar
        label="Against"
        chips={[
          {
            id: "last-year",
            label: "Same period a year earlier",
            pressed: choice.against === "last-year",
            onPress: () => set({ against: "last-year", current: null }),
          },
          {
            id: "previous",
            label: "Previous period",
            pressed: choice.against === "previous",
            onPress: () => set({ against: "previous", current: null }),
          },
        ]}
      />
      <ChipToolbar
        label="Periods"
        chips={[
          {
            id: "complete",
            label: "Complete periods only",
            pressed: choice.completeOnly,
            onPress: () =>
              set({ completeOnly: !choice.completeOnly, current: null }),
          },
        ]}
      />
      {choice.completeOnly && comparison.choices.length > 0 && (
        <Pick
          label="Compared period"
          value={
            choice.current ?? comparison.currentKey ?? comparison.choices[0].key
          }
          options={comparison.choices.map((c) => ({
            value: c.key,
            label: c.label,
          }))}
          onChange={(current) => set({ current })}
        />
      )}
    </div>
  );
}

/**
 * (a) Placements per period: one series of counts, so ember LCD columns in
 * [data-single-series]. The partial period is outlined and labelled
 * "through <day>"; unverified dates, when included, are a hollow cap; a
 * period in which any provider is not or partly surveyed carries a fixed
 * 8px dashed cap whose height is not a count. The columns are not buttons:
 * their counts and survey words are in the list after them.
 */
export const PeriodColumns = memo(function PeriodColumns({
  table,
  toggles,
  compared,
}: {
  table: PeriodTable;
  toggles: Toggles;
  compared: (string | null)[];
}) {
  const max = Math.max(
    1,
    ...table.totals.map(
      (t) => t.confirmed + (toggles.unverified ? t.unverified : 0),
    ),
  );
  const word = unitWord(toggles, 2);
  const yearOf = (key: string) => key.slice(0, 4);
  // Columns grow with their chapter's arrival; a change of period after
  // that regrows them, briefly (steps(8), 240ms).
  const firstPeriod = useRef(table.period);
  const regrow = table.period !== firstPeriod.current;
  return (
    <figure className="rl-figure">
      <figcaption className="cs-label">
        {word[0].toUpperCase() + word.slice(1)} placed per {table.period},
        confirmed
        {toggles.unverified ? " (unverified as hollow caps)" : ""}
      </figcaption>
      <div className="rl-cols-scroll table-scroll">
        <ol
          key={table.period}
          className={`rl-cols rl-cols-${table.period}`}
          data-single-series=""
          data-count=""
          data-regrow={regrow ? "" : undefined}
          aria-hidden="true"
        >
          {table.spans.map((span, i) => {
            const total = table.totals[i];
            const partly = totalSurveyWords(total);
            const unverified = toggles.unverified ? total.unverified : 0;
            const first =
              i === 0 || yearOf(table.spans[i - 1].key) !== yearOf(span.key);
            const short =
              table.period === "year"
                ? span.key
                : table.period === "quarter"
                  ? span.label.slice(0, 2)
                  : span.label.slice(0, 3);
            return (
              <li
                key={span.key}
                className={span.partial ? "is-partial" : undefined}
                data-tip={`${span.label}${span.through ? ` (${span.through})` : ""}: ${total.confirmed} ${unitWord(toggles, total.confirmed)}${unverified ? ` + ${unverified} unverified` : ""}${partly ? `\n${partly}` : ""}`}
                data-tip-align={
                  i < 2
                    ? "start"
                    : i > table.spans.length - 3
                      ? "end"
                      : undefined
                }
              >
                <span className="rl-col-n cs-num">{total.confirmed}</span>
                <span className="rl-col">
                  {partly && <i className="rl-col-survey" />}
                  {unverified > 0 && (
                    <i
                      className="rl-col-unverified"
                      style={{ height: cells(unverified, max) || 4 }}
                    />
                  )}
                  <i
                    className="rl-col-lcd"
                    data-zero={total.confirmed === 0 ? "" : undefined}
                    style={{ height: cells(total.confirmed, max) }}
                  />
                </span>
                <span
                  className="rl-col-label"
                  aria-current={
                    compared.includes(span.key) ? "true" : undefined
                  }
                >
                  {short}
                  {table.period !== "year" && (
                    <small>{first ? yearOf(span.key) : " "}</small>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="rl-note">
        Columns count confirmed dates. A dashed cap marks a period in which a
        provider was not or only partly surveyed; its height is not a count.
        {table.spans.some((s) => s.partial)
          ? ` The last column runs ${table.spans.find((s) => s.partial)!.through} and is outlined.`
          : ""}
      </p>
      <dl className="cs-sr">
        {table.spans.map((span, i) => {
          const total = table.totals[i];
          const partly = totalSurveyWords(total);
          return (
            <div key={span.key}>
              <dt>
                {span.label}
                {span.through ? ` (${span.through})` : ""}
              </dt>
              <dd>
                {total.confirmed} {unitWord(toggles, total.confirmed)}
                {toggles.unverified ? `, ${total.unverified} unverified` : ""}
                {partly ? `; ${partly}` : ""}
              </dd>
            </div>
          );
        })}
      </dl>
    </figure>
  );
});

/**
 * (b) Same period, compared: one row per provider, a filled square for the
 * earlier period and a filled circle for the current one, in the provider's
 * ink, joined by a rule; the signed difference in words. Providers left out
 * keep their row with a dashed band and the reason. Each row is a button:
 * it shows that provider in Every entry.
 */
export const Dumbbells = memo(function Dumbbells({
  comparison,
  toggles,
  onProvider,
}: {
  comparison: Comparison;
  toggles: Toggles;
  onProvider: (provider: string) => void;
}) {
  const { currentLabel: now, previousLabel: then } = comparison;
  const max = Math.max(
    1,
    ...comparison.compared.flatMap((row) => [
      row.current.count,
      row.previous.count,
    ]),
  );
  const name = (row: CompareRow) => {
    const a = `${row.current.count} ${unitWord(toggles, row.current.count)}`;
    return row.compared
      ? `${row.provider}: ${a} in ${now}, ${row.previous.count} in ${then}, ${row.words}. Shows ${row.provider} in Every entry.`
      : `${row.provider}: not compared, ${row.words[0].toLowerCase()}${row.words.slice(1)}. ${a} found in ${now}, ${row.previous.count} in ${then}. Shows ${row.provider} in Every entry.`;
  };
  return (
    <figure className="rl-figure">
      <figcaption className="rl-db-head">
        <span className="cs-label">Same period, compared</span>
        <span aria-hidden="true">
          <i className="rl-db-key is-then" /> {then} ·{" "}
          <i className="rl-db-key is-now" /> {now}
        </span>
      </figcaption>
      <ol className="rl-db">
        {comparison.rows.map((row) => {
          const ink = providerColor(row.provider);
          return (
            <li key={row.provider}>
              <button
                type="button"
                className={row.compared ? "rl-db-row" : "rl-db-row is-left-out"}
                aria-label={name(row)}
                onClick={() => onProvider(row.provider)}
                style={{ "--ink": ink } as CSSProperties}
              >
                <span className="rl-db-name">
                  <i
                    className="rl-ink"
                    data-series={row.provider}
                    aria-hidden="true"
                  />
                  {row.provider}
                </span>
                <span className="rl-db-track" aria-hidden="true">
                  {row.compared ? (
                    <>
                      <i
                        className="rl-db-rule"
                        style={
                          {
                            "--a":
                              Math.min(row.current.count, row.previous.count) /
                              max,
                            "--b":
                              Math.max(row.current.count, row.previous.count) /
                              max,
                          } as CSSProperties
                        }
                      />
                      <i
                        className="rl-db-mark is-then"
                        data-series={row.provider}
                        style={
                          { "--v": row.previous.count / max } as CSSProperties
                        }
                      />
                      <i
                        className="rl-db-mark is-now"
                        data-series={row.provider}
                        style={
                          { "--v": row.current.count / max } as CSSProperties
                        }
                      />
                    </>
                  ) : (
                    <i className="rl-db-band" />
                  )}
                </span>
                <span className="rl-db-words">{row.words}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="rl-note">
        The axis runs 0 to {max} {unitWord(toggles, max)}; the rule joins the
        two counts. A row is a button: it shows that provider in Every entry.
      </p>
      {/* Hidden in a block: a table ignores the 1px width of .cs-sr and
          would widen the page at 320px. */}
      <div className="cs-sr">
        <table>
          <caption>Same period, compared</caption>
          <thead>
            <tr>
              <th scope="col">Provider</th>
              <th scope="col">{now}</th>
              <th scope="col">{then}</th>
              <th scope="col">Difference</th>
              <th scope="col">Survey state</th>
            </tr>
          </thead>
          <tbody>
            {comparison.rows.map((row) => (
              <tr key={row.provider}>
                <th scope="row">{row.provider}</th>
                <td>{row.current.count}</td>
                <td>{row.previous.count}</td>
                <td>{row.compared ? row.words : "Not compared"}</td>
                <td>
                  {row.compared ? `Surveyed in ${then} and ${now}` : row.words}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
});

/** Period keys a comparison stands on, for the LOCK underline on their column heads. */
export const comparedKeys = (comparison: Comparison) => [
  comparison.currentKey,
  comparison.previousKey,
];

/** "Q3 2026 VS Q3 2025" for the frame line. */
export const compareFrame = (comparison: Comparison) =>
  comparison.ok
    ? `${comparison.currentLabel} VS ${comparison.previousLabel}`.toUpperCase()
    : "NOTHING TO COMPARE";
