import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  X,
} from "lucide-react";
import type { Benchmark } from "../lib/catalog";
import { atlas, byId, downloadFile } from "../lib/catalog";
import {
  MAX_TESTS,
  STARTING_SETS,
  allDomains,
  cohortId,
  factsOf,
  linksOf,
  mentionsOf,
  openingReports,
  openingRows,
  reportsOf,
  resultsOf,
  sharedModels,
  skillsIn,
} from "../lib/compareLab";
import type { ResultRow } from "../lib/compareLab";
import { useFlip } from "../lib/flip";
import type { FlipItem, FlipOptions } from "../lib/flip";
import { formatDay } from "../lib/modelCardLayout";
import { scoreSourceById } from "../lib/modelScores";
import { isOlder, recentWords } from "../lib/modelRange";
import { CompanyMark } from "./CompanyMark";
import { FollowLine } from "./compare/FollowLine";
import { TestPicker } from "./compare/TestPicker";
import "./comparison.css";

/*
 * The Comparison lab: up to six tests, one column each, one table. Results
 * lead, because they are what a reader came for; skills, reports and the
 * record follow. A column's names and numbers always come from the one
 * report it names, and nothing is ranked across columns.
 */

/** A column narrower than this many pixels no longer reads as a column. */
const NARROWEST = 160;

/**
 * A test that stays keeps its identity when another is added or removed:
 * its whole column moves together to its new place.
 */
const COLUMNS: FlipOptions = {
  items: (table) =>
    [...table.querySelectorAll<HTMLElement>("thead th[data-column]")].map(
      (th): FlipItem => ({
        id: th.dataset.column!,
        el: th,
        moving: () =>
          table.querySelectorAll<HTMLElement>(
            `[data-column="${CSS.escape(th.dataset.column!)}"]`,
          ),
      }),
    ),
  measure: "rect",
  axis: "x",
  holdChange: true,
};

const COUNT = ["none", "one", "two", "three", "four", "five", "six"];
const counted = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const listed = (words: string[]) =>
  words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

const csvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replace(/"/g, '""')}"`;

function exportComparison(tests: Benchmark[]) {
  const snapshot = String(atlas.stats.snapshot_date);
  const rows = [
    [
      "benchmark_id",
      "benchmark_name",
      "domain",
      "inferred_membership",
      "report_mentions",
      "distinct_reports",
      "score_cohorts",
      "snapshot",
    ],
    ...tests.flatMap((b) => {
      const named = atlas.crosswalk.filter((row) => row.catalog_id === b.id);
      return allDomains.map((domain) => [
        b.id,
        b.name,
        domain.label,
        b.classification.domains.includes(domain.id),
        named.length,
        new Set(named.map((row) => row.release)).size,
        reportsOf(b.id).length || "none_mapped",
        snapshot,
      ]);
    }),
  ];
  downloadFile(
    "unibench-benchmark-comparison.csv",
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n"),
    "text/csv;charset=utf-8",
  );
}

type ComparisonProps = {
  items: Benchmark[];
  onToggle: (id: string) => void;
  onSet: (ids: string[]) => void;
  onInspect: (id: string) => void;
  onBrowse: () => void;
};

/** An outside link: the arrow stays on the line of the last word. */
function Outside({ href, children }: { href: string; children: string }) {
  const at = children.lastIndexOf(" ") + 1;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children.slice(0, at)}
      <span className="cx-out">
        {children.slice(at)}
        <ArrowUpRight size={14} aria-hidden="true" />
      </span>
    </a>
  );
}

/** How the tests fit: labels beside, labels over, or one test under another. */
type Fit = "beside" | "over" | "stacked";
function useFit(tests: number): [Fit, (node: HTMLElement | null) => void] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  if (tests > 1 && width / tests < NARROWEST) return ["stacked", setNode];
  // Names beside the columns need room for four columns, or for fewer.
  const room = tests > 3 ? 1000 : 900;
  return [width < room || tests > 4 ? "over" : "beside", setNode];
}

export function ComparisonView({
  items,
  onToggle,
  onSet,
  onInspect,
  onBrowse,
}: ComparisonProps) {
  const tests = items.slice(0, MAX_TESTS);
  const key = tests.map((b) => b.id).join(" ");
  const [picking, setPicking] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [allSkills, setAllSkills] = useState(false);
  // The report a reader stepped a column to; the others open by the rule.
  const [turned, setTurned] = useState<Record<string, string>>({});
  // The model followed through the columns, and the one under the pointer.
  const [followed, setFollowed] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const [fit, measure] = useFit(tests.length);
  const scores = useRef<HTMLTableRowElement>(null);
  const emptyHeading = useRef<HTMLHeadingElement>(null);
  useFlip(table, key, COLUMNS);

  // Removing a test removes the focused button with it: its neighbour's
  // button takes focus, or the empty page's heading when none is left.
  const focusNext = useRef<string | null>(null);
  useLayoutEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (next === null) return;
    if (!next) emptyHeading.current?.focus();
    else
      table.current
        ?.querySelector<HTMLElement>(`[data-remove="${CSS.escape(next)}"]`)
        ?.focus({ preventScroll: true });
  }, [key]);

  const columns = useMemo(() => {
    const opening = openingReports(tests.map((b) => b.id));
    return tests.map((test) => {
      const reports = reportsOf(test.id);
      const wanted = turned[test.id] ?? opening.get(test.id);
      const at = Math.max(
        0,
        reports.findIndex((c) => cohortId(c) === wanted),
      );
      const report = reports[at];
      return {
        test,
        reports,
        at,
        report,
        results: report ? resultsOf(report) : null,
        mentions: mentionsOf(test.id),
        links: linksOf(test),
      };
    });
  }, [key, turned]);

  const picker = (
    <TestPicker
      open={picking}
      chosen={tests.map((b) => b.id)}
      onToggle={onToggle}
      onSet={onSet}
      onBrowse={onBrowse}
      onClose={() => setPicking(false)}
    />
  );

  if (!tests.length)
    return (
      <section className="cx" aria-label="Benchmark comparison">
        <div className="cx-start">
          <h2 ref={emptyHeading} tabIndex={-1}>
            Start with a set
          </h2>
          <ul>
            {STARTING_SETS.map((set) => (
              <li key={set.label}>
                <button type="button" onClick={() => onSet(set.ids)}>
                  <strong>{set.label}</strong>
                  <span>
                    {listed(set.ids.map((id) => byId.get(id)?.name ?? id))}
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="button"
            onClick={() => setPicking(true)}
          >
            <Plus size={16} aria-hidden="true" /> Choose your own
          </button>
        </div>
        {picker}
      </section>
    );

  const remove = (id: string) => {
    const index = tests.findIndex((b) => b.id === id);
    focusNext.current = tests[index + 1]?.id ?? tests[index - 1]?.id ?? "";
    onToggle(id);
  };
  const everyone = tests.length === 2 ? "Both" : `All ${COUNT[tests.length]}`;
  const covered = allDomains.filter((domain) =>
    tests.some((b) => b.classification.domains.includes(domain.id)),
  );
  const shared = covered.filter((domain) =>
    tests.every((b) => b.classification.domains.includes(domain.id)),
  );
  const facts = factsOf(tests);
  const shown = columns.flatMap((c) => (c.results ? [c.results] : []));
  const models = sharedModels(shown);
  const following = models.find((m) => m.modelId === (pointed ?? followed));
  const folds = shown.some((r) => openingRows(r).length < r.rows.length);
  const follow = (id: string) => setFollowed((now) => (now === id ? null : id));

  const cells = (value: (column: (typeof columns)[number]) => ReactNode) =>
    columns.map((column) => (
      <td key={column.test.id} role="cell" data-column={column.test.id}>
        <span className="cx-of" aria-hidden="true">
          {column.test.name}
        </span>
        {value(column)}
      </td>
    ));
  const row = (label: ReactNode, body: ReactNode, id?: string) => (
    <tr role="row" key={id}>
      <th role="rowheader" scope="row">
        {label}
      </th>
      {body}
    </tr>
  );
  const group = (title: string, note: ReactNode, tool?: ReactNode) => (
    <tr role="row" className="cx-group">
      <th role="columnheader" scope="colgroup" colSpan={tests.length + 1}>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
        {tool}
      </th>
    </tr>
  );

  const result = (line: ResultRow, index: number, fromZero: boolean) => {
    const joins = models.some((m) => m.modelId === line.modelId);
    const body = (
      <>
        <CompanyMark provider={line.provider} size={16} />
        <span className="cx-model">{line.name}</span>
        <span
          className="cx-value"
          data-missing={line.value === null || undefined}
        >
          {line.text}
        </span>
        {line.at !== null && (
          <i
            className={fromZero ? "cx-bar" : "cx-bar at"}
            style={{ "--at": line.at, "--i": index } as CSSProperties}
            aria-hidden="true"
          />
        )}
      </>
    );
    return (
      <li
        key={line.modelId}
        data-model={line.modelId}
        data-best={line.best || undefined}
        data-on={following?.modelId === line.modelId || undefined}
      >
        {joins ? (
          <button
            type="button"
            aria-pressed={followed === line.modelId}
            onClick={() => follow(line.modelId)}
            onPointerEnter={(event) =>
              event.pointerType === "mouse" && setPointed(line.modelId)
            }
            onPointerLeave={() => setPointed(null)}
          >
            {body}
          </button>
        ) : (
          <div>{body}</div>
        )}
      </li>
    );
  };

  return (
    <section
      className="cx"
      aria-label="Benchmark comparison"
      ref={measure}
      data-n={tests.length}
      data-over={fit === "beside" ? undefined : ""}
      data-stacked={fit === "stacked" ? "" : undefined}
      data-following={following ? "" : undefined}
      style={{ "--n": tests.length } as CSSProperties}
    >
      <div className="cx-top">
        <p>
          {tests.length === 1 ? (
            "Add another test to see them side by side."
          ) : shared.length ? (
            <>
              {everyone} check{" "}
              <strong>
                {listed(shared.map((domain) => domain.label.toLowerCase()))}
              </strong>
              .
            </>
          ) : (
            "No skill is checked by every one of these tests."
          )}
        </p>
        <div>
          <button
            type="button"
            className="button"
            onClick={() => exportComparison(tests)}
          >
            <Download size={16} aria-hidden="true" /> Export
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => setPicking(true)}
          >
            <Plus size={16} aria-hidden="true" /> Add a test
          </button>
        </div>
      </div>

      <table className="cx-table" role="table" ref={table}>
        <caption className="sr-only">
          {listed(tests.map((b) => b.name))}: published results, skills, reports
          and record.
        </caption>
        <thead role="rowgroup">
          <tr role="row">
            <td role="cell" className="cx-corner">
              {counted(tests.length, "test", "tests")}
            </td>
            {tests.map((b) => (
              <th
                key={b.id}
                role="columnheader"
                scope="col"
                data-column={b.id}
                aria-label={b.name}
              >
                <button
                  type="button"
                  className="cx-name"
                  onClick={() => onInspect(b.id)}
                  aria-label={`Inspect ${b.name} in the catalog`}
                >
                  {b.name}
                </button>
                <button
                  type="button"
                  className="cx-icon"
                  data-remove={b.id}
                  onClick={() => remove(b.id)}
                  aria-label={`Remove ${b.name} from comparison`}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </th>
            ))}
          </tr>
        </thead>

        <tbody role="rowgroup" className="cx-scores">
          {group(
            "Scores",
            `Each test has its own scale, so a score on one says nothing about another. Opens on models from the last ${recentWords} of the copied reports.`,
            models.length > 0 && (
              <div
                className="cx-follow"
                role="group"
                aria-label="Follow a model through the tests"
              >
                <span aria-hidden="true">Follow a model</span>
                {models.map((m) => (
                  <button
                    type="button"
                    className="cx-chip"
                    key={m.modelId}
                    aria-pressed={followed === m.modelId}
                    onClick={() => follow(m.modelId)}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            ),
          )}
          {row(
            "Report",
            cells(({ test, reports, at, report }) => {
              const source = report && scoreSourceById.get(report.sourceId);
              if (!report || !source)
                return (
                  <p className="cx-quiet">No published scores here yet.</p>
                );
              const turn = (by: number) =>
                setTurned((now) => ({
                  ...now,
                  [test.id]: cohortId(reports[at + by]),
                }));
              return (
                <div className="cx-report">
                  <Outside href={source.url}>{source.name}</Outside>
                  <p>
                    {report.publishedAt
                      ? formatDay(report.publishedAt)
                      : "Undated"}
                  </p>
                  {reports.length > 1 && (
                    <div role="group" aria-label={`Report for ${test.name}`}>
                      <button
                        type="button"
                        className="cx-icon"
                        disabled={at === 0}
                        aria-label="Newer report"
                        onClick={() => turn(-1)}
                      >
                        <ChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <span aria-live="polite">
                        {at + 1} of {reports.length}
                      </span>
                      <button
                        type="button"
                        className="cx-icon"
                        disabled={at === reports.length - 1}
                        aria-label="Older report"
                        onClick={() => turn(1)}
                      >
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            }),
            "report",
          )}
          <tr role="row" ref={scores} className="cx-results">
            <th role="rowheader" scope="row">
              Results
              {folds && (
                <button
                  type="button"
                  className="cx-link"
                  aria-expanded={showAll}
                  onClick={() => setShowAll(!showAll)}
                >
                  {showAll ? "Show fewer" : "Show all"}
                </button>
              )}
            </th>
            {cells(({ test, report, results, links }) => {
              if (!report || !results)
                return links[0] ? (
                  <a
                    className="cx-link"
                    href={links[0].url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${links[0].label} of ${test.name}`}
                  >
                    See its {links[0].label.toLowerCase()}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                ) : (
                  <span className="cx-quiet">—</span>
                );
              const opening = openingRows(results);
              const lines = results.rows.filter(
                (line) =>
                  showAll ||
                  opening.includes(line) ||
                  line.modelId === following?.modelId,
              );
              const hidden = results.rows.filter((r) => !lines.includes(r));
              const old = hidden.filter((r) => isOlder(r.modelId)).length;
              return (
                <>
                  <p className="cx-scale">{results.scale}</p>
                  <ol key={cohortId(report)}>
                    {lines.map((line, i) => result(line, i, results.fromZero))}
                  </ol>
                  {hidden.length > 0 && (
                    <p className="cx-quiet">
                      {counted(hidden.length, "more model", "more models")}
                      {old > 0 &&
                        (old === hidden.length ? ", older" : `, ${old} older`)}
                    </p>
                  )}
                  {results.note && <p className="cx-quiet">{results.note}.</p>}
                </>
              );
            })}
            <td role="presentation" className="cx-threads">
              <FollowLine
                root={scores}
                modelId={following?.modelId ?? null}
                layout={`${key} ${showAll} ${columns.map((c) => c.at).join()}`}
              />
            </td>
          </tr>
        </tbody>

        <tbody role="rowgroup">
          {group(
            "Skills",
            "Assigned from each test's record. A dash means not assigned.",
            <button
              type="button"
              className="cx-link"
              aria-pressed={allSkills}
              onClick={() => setAllSkills(!allSkills)}
            >
              {allSkills ? "Only theirs" : `All ${allDomains.length} skills`}
            </button>,
          )}
          {(allSkills ? allDomains : covered).map((domain) =>
            row(
              <>
                {domain.label}
                {tests.length > 1 && shared.includes(domain) && (
                  <small>{everyone}</small>
                )}
              </>,
              cells(({ test }) => {
                const skills = skillsIn(test, domain.id);
                if (!skills)
                  return (
                    <span
                      className="cx-no"
                      role="img"
                      aria-label="Not assigned"
                    >
                      —
                    </span>
                  );
                return (
                  <div className="cx-yes">
                    <i aria-hidden="true" />
                    <span>
                      {skills.length ? skills.join(", ") : "Assigned"}
                    </span>
                  </div>
                );
              }),
              domain.id,
            ),
          )}
        </tbody>

        <tbody role="rowgroup">
          {group("Reports", null)}
          {row(
            "With results",
            cells(({ test, reports }) => (
              <button
                type="button"
                className="cx-count"
                onClick={() => onInspect(test.id)}
                aria-label={`${reports.length ? counted(reports.length, "report", "reports") : "No reports"} with results for ${test.name}: inspect in the catalog`}
              >
                <strong>{reports.length}</strong>{" "}
                {reports.length === 1 ? "report" : "reports"}
              </button>
            )),
            "with",
          )}
          {row(
            "Named in releases",
            cells(({ mentions }) =>
              mentions.length ? (
                <ul className="cx-names">
                  {mentions.map(({ name, url }) => (
                    <li key={name}>
                      {url ? <Outside href={url}>{name}</Outside> : name}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="cx-quiet">None found</span>
              ),
            ),
            "named",
          )}
        </tbody>

        <tbody role="rowgroup">
          {group("Record", null)}
          {facts.differ.map((fact) =>
            row(
              fact.label,
              tests.map((b, i) => (
                <td key={b.id} role="cell" data-column={b.id}>
                  <span className="cx-of" aria-hidden="true">
                    {b.name}
                  </span>
                  {fact.values[i]}
                </td>
              )),
              fact.label,
            ),
          )}
          {row(
            "Links",
            cells(({ links }) => (
              <ul className="cx-names">
                {links.map(({ label, url }) => (
                  <li key={label}>
                    <Outside href={url}>{label}</Outside>
                  </li>
                ))}
              </ul>
            )),
            "links",
          )}
          {facts.same.length > 0 && (
            <tr role="row" className="cx-same">
              <th role="rowheader" scope="row">
                Same for {everyone.toLowerCase()}
              </th>
              <td role="cell" colSpan={tests.length}>
                <dl>
                  {facts.same.map(({ label, value }) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="cx-foot">
        Catalog of {formatDay(String(atlas.stats.snapshot_date))}. Scores are
        the ones each report published; UniBench does not run the tests.
      </p>
      <p className="sr-only" role="status">
        {followed && following
          ? `${following.name}: ${columns
              .flatMap(({ test, results }) => {
                const line = results?.rows.find(
                  (r) => r.modelId === following.modelId,
                );
                return line ? [`${test.name} ${line.text}`] : [];
              })
              .join(", ")}`
          : ""}
      </p>
      {picker}
    </section>
  );
}
