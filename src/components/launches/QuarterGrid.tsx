import { memo } from "react";
import type { CSSProperties } from "react";
import { providerColor } from "../../lib/modelScores";
import { unitWord, type PeriodTable, type Toggles } from "./ledgerModel";

/**
 * (c) Releases per provider and quarter: a table that is its own equivalent
 * (SPEC §3.3). Each cell prints its count over an ember LCD fill scaled to
 * the grid's largest cell (one series, [data-single-series]). A quarter a
 * provider was not surveyed in prints "—" over the missing hatch, never 0;
 * a partly surveyed one keeps its count over a dashed under-rule and says
 * so; a surveyed zero prints 0. The current quarter is outlined and marked
 * "through <day>". The two quarters being compared wear the cursor's dashed
 * underline on their column heads. A row header is a button: it shows that
 * provider in Every entry.
 */
export const QuarterGrid = memo(function QuarterGrid({
  table,
  toggles,
  compared,
  onProvider,
}: {
  table: PeriodTable;
  toggles: Toggles;
  compared: (string | null)[];
  onProvider: (provider: string) => void;
}) {
  const max = Math.max(
    1,
    ...[...table.cells.values()].flatMap((row) =>
      row.map((cell) => cell.confirmed),
    ),
  );
  const word = unitWord(toggles, 2);
  const first = table.spans[0]?.label;
  const last = table.spans.at(-1);
  return (
    <div className="table-scroll rl-grid-scroll">
      <table className="cs-table rl-grid" data-single-series="" data-count="">
        <caption>
          Confirmed {word} per provider and quarter. “—” is a quarter not
          surveyed; an under-ruled count was only partly surveyed.
        </caption>
        <thead>
          <tr>
            <th scope="col">Provider</th>
            {table.spans.map((span) => (
              <th
                key={span.key}
                scope="col"
                className={span.partial ? "is-partial" : undefined}
                aria-current={compared.includes(span.key) ? "true" : undefined}
              >
                {span.label.slice(0, 2)}
                <small>{span.label.slice(3)}</small>
                {span.through && <small>{span.through}</small>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.providers.map((provider) => {
            const row = table.cells.get(provider)!;
            const total = row.reduce((n, cell) => n + cell.confirmed, 0);
            return (
              <tr key={provider}>
                <th scope="row">
                  <button
                    type="button"
                    className="rl-grid-provider"
                    onClick={() => onProvider(provider)}
                    aria-label={`${provider}: ${total} ${unitWord(toggles, total)} with confirmed dates from ${first} to ${last?.label}${last?.through ? ` (${last.through})` : ""}. Shows ${provider} in Every entry.`}
                  >
                    <i
                      className="rl-ink"
                      data-series={provider}
                      aria-hidden="true"
                      style={{ backgroundColor: providerColor(provider) }}
                    />
                    {provider}
                  </button>
                </th>
                {row.map((cell, i) => {
                  const span = table.spans[i];
                  if (cell.state === "not-surveyed")
                    return (
                      <td key={span.key} data-num="" data-survey="not-surveyed">
                        <span aria-hidden="true">—</span>
                        <span className="cs-sr">Not surveyed</span>
                      </td>
                    );
                  return (
                    <td
                      key={span.key}
                      data-num=""
                      data-survey={cell.state}
                      className={span.partial ? "is-partial" : undefined}
                    >
                      <i
                        className="rl-fill"
                        aria-hidden="true"
                        style={
                          { "--share": cell.confirmed / max } as CSSProperties
                        }
                      />
                      <span className="rl-cell-n">{cell.confirmed}</span>
                      {cell.state === "partly-surveyed" && (
                        <span className="cs-sr">, partly surveyed</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});
