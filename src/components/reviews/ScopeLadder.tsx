import { memo, useRef, type CSSProperties } from "react";
import { useSlidingIndicator } from "../../lib/motion";
import {
  researchRecordById,
  researchRecords,
  reviewsForResearchRecord,
  type BenchmarkReview,
  type ResearchRecord,
  type ReviewMatch,
} from "../../lib/benchmarkReviews";
import { Day, Disclosure, KeepDates, VerdictMark } from "./VerdictLedger";

/**
 * How a related review meets the ladder. It never joins the selected
 * record's tick: a review of another version in this family breaks at the
 * ladder ("≈ scope differs"), a review whose target sits in another family
 * has no tick here at all ("≈ different family"), and a review whose target
 * is not in the registry is said to be so.
 */
export type LadderBreak = {
  review: BenchmarkReview;
  kind: "scope-differs" | "different-family" | "unplaced";
  targets: ResearchRecord[];
};

/** The same words wherever a break is named: ladder, table, directory row. */
export const breakWords: Record<LadderBreak["kind"], string> = {
  "scope-differs": "scope differs",
  "different-family": "different family",
  unplaced: "target not in this registry",
};

/** The records that share a family id, in registry order. */
export function familyRecords(record: ResearchRecord): ResearchRecord[] {
  return researchRecords.filter((item) => item.family_id === record.family_id);
}

export function ladderBreaks(
  record: ResearchRecord,
  related: ReviewMatch[],
): LadderBreak[] {
  return related.map(({ review }) => {
    const targets = review.researchRecordIds
      .map((id) => researchRecordById.get(id))
      .filter((item): item is ResearchRecord => Boolean(item));
    const kind = !targets.length
      ? "unplaced"
      : targets.some((item) => item.family_id === record.family_id)
        ? "scope-differs"
        : "different-family";
    return { review, kind, targets };
  });
}

const targetNames = (targets: ResearchRecord[]) =>
  targets.map((item) => item.name).join(", ");

/** "[1] " when the review is also a numbered proof in the Scope tab. */
function SourceNumber({ n }: { n?: number }) {
  return n ? <span className="rv-ladder-n">[{n}]</span> : null;
}

function BreakWords({
  item,
  numbers,
}: {
  item: LadderBreak;
  numbers: Map<string, number>;
}) {
  return (
    <>
      <span className="rv-ladder-break-mark">
        <span aria-hidden="true">≈ </span>
        {breakWords[item.kind]}
      </span>{" "}
      <SourceNumber n={numbers.get(item.review.id)} />{" "}
      <VerdictMark verdict={item.review.verdict} lead="Epoch: " />{" "}
      <span className="rv-ladder-break-target">
        {item.targets.length
          ? item.kind === "different-family"
            ? `is for ${targetNames(item.targets)} (family ${item.targets[0].family_id}), not this record`
            : `is for ${targetNames(item.targets)}, not this version`
          : `is for ${item.review.benchmarkName}`}
      </span>
    </>
  );
}

/**
 * The scope ladder (B1 head, joints by version): one tick per record in the
 * selected record's family, in registry order, labelled with its version
 * scope verbatim. Each review hangs by a hairline from the tick of the
 * version it applies to; a related review of another version breaks at the
 * ladder and draws no line, so no verdict ever reaches a version it was not
 * given for. The selected version carries the amber cursor, which glides
 * when another version is chosen on the ladder itself (useSlidingIndicator);
 * chosen anywhere else, it jumps, so only the control the reader used
 * moves. A different family replaces the whole ladder. A table in a
 * disclosure says the same thing row by row. A singleton family is one
 * line.
 */
export const ScopeLadder = memo(function ScopeLadder({
  record,
  related,
  numbers,
  onSelect,
  glide = false,
}: {
  record: ResearchRecord;
  related: ReviewMatch[];
  numbers: Map<string, number>;
  onSelect: (id: string) => void;
  glide?: boolean;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const family = familyRecords(record);
  const breaks = ladderBreaks(record, related);
  const scopeBreaks = breaks.filter((item) => item.kind === "scope-differs");
  const otherBreaks = breaks.filter((item) => item.kind !== "scope-differs");
  const ticks = family.map((item) => ({
    record: item,
    resolution: reviewsForResearchRecord(item.id),
  }));
  useSlidingIndicator(
    railRef,
    '.rv-ladder-tick[aria-pressed="true"]',
    `${record.family_id}:${record.id}`,
  );
  if (family.length < 2)
    return (
      <div
        className="rv-ladder is-single"
        data-family={record.family_id}
        data-testid="scope-ladder"
      >
        <p className="rv-ladder-single">
          <span>Only record in this family</span>
          <span className="rv-ladder-family">
            Family · <code>{record.family_id}</code>
          </span>
        </p>
        {otherBreaks.map((item) => (
          <p
            key={item.review.id}
            className="rv-ladder-break is-outside"
            data-review-id={item.review.id}
            data-break={item.kind}
          >
            <BreakWords item={item} numbers={numbers} />
          </p>
        ))}
      </div>
    );
  const hanging = ticks.some((tick) => tick.resolution.applicable.length);
  return (
    <figure
      className="rv-ladder"
      data-family={record.family_id}
      data-testid="scope-ladder"
      style={{ "--rv-steps": family.length } as CSSProperties}
    >
      <figcaption className="rv-ladder-head">
        Family · <code>{record.family_id}</code> · each review applies only to
        its own version
      </figcaption>
      <div
        className="rv-ladder-rail has-sliding-indicator"
        ref={railRef}
        data-glide={glide ? "on" : "off"}
        role="group"
        aria-label={`Versions in the ${record.family_id} family`}
      >
        {ticks.map(({ record: item, resolution }) => (
          <div
            className="rv-ladder-step"
            key={item.id}
            data-tick={item.id}
            data-selected={item.id === record.id || undefined}
          >
            <button
              type="button"
              className="rv-ladder-tick"
              aria-pressed={item.id === record.id}
              onClick={() => onSelect(item.id)}
            >
              <span className="rv-ladder-mark" aria-hidden="true" />
              <span className="rv-ladder-name">{item.name}</span>
              {item.version_scope ? (
                <code className="rv-ladder-version">
                  <span className="sr-only">version </span>
                  <KeepDates text={item.version_scope} />
                </code>
              ) : (
                <span className="rv-ladder-version is-unstated">
                  Version not stated
                </span>
              )}
            </button>
            {(resolution.applicable.length > 0 ||
              (item.id === record.id && scopeBreaks.length > 0)) && (
              <ul className="rv-ladder-hangs">
                {resolution.applicable.map((review) => (
                  <li
                    key={review.id}
                    className="rv-ladder-hang"
                    data-review-id={review.id}
                    data-tick={item.id}
                  >
                    <span
                      className="rv-ladder-join"
                      aria-hidden="true"
                      data-tick={item.id}
                    />
                    <span className="rv-ladder-proof">
                      <SourceNumber n={numbers.get(review.id)} />{" "}
                      <VerdictMark verdict={review.verdict} /> ·{" "}
                      {review.reviewer} · <Day value={review.reviewedAt} />
                    </span>
                  </li>
                ))}
                {item.id === record.id &&
                  scopeBreaks.map((entry) => (
                    <li
                      key={entry.review.id}
                      className="rv-ladder-break"
                      data-review-id={entry.review.id}
                      data-break={entry.kind}
                      data-tick={item.id}
                    >
                      <BreakWords item={entry} numbers={numbers} />
                    </li>
                  ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {otherBreaks.map((item) => (
        <p
          key={item.review.id}
          className="rv-ladder-break is-outside"
          data-review-id={item.review.id}
          data-break={item.kind}
        >
          <BreakWords item={item} numbers={numbers} />
        </p>
      ))}
      {!hanging && !breaks.length && (
        <p className="rv-ladder-none">
          No scoped review is linked to any version in this family.
        </p>
      )}
      {/* Drawn once opened. On a narrow ladder each version stacks its
          cells under their column names. */}
      <Disclosure className="rv-ladder-table" summary="Show as table">
        {() => (
          <table>
            <caption className="sr-only">
              Versions in the {record.family_id} family and the reviews linked
              to each
            </caption>
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Record</th>
                <th scope="col">Applicable reviews</th>
                <th scope="col">Related reviews</th>
              </tr>
            </thead>
            <tbody>
              {ticks.map(({ record: item, resolution }) => (
                <tr key={item.id} data-tick={item.id}>
                  <td data-label="Version">
                    {item.version_scope ? (
                      <code>
                        <KeepDates text={item.version_scope} />
                      </code>
                    ) : (
                      "Version not stated"
                    )}
                  </td>
                  <th scope="row">
                    {item.name}
                    {item.id === record.id && (
                      <span className="rv-ladder-current"> · selected</span>
                    )}
                  </th>
                  <td data-label="Applicable reviews">
                    {resolution.applicable.length
                      ? resolution.applicable.map((review) => (
                          <span className="rv-ladder-cell" key={review.id}>
                            <SourceNumber n={numbers.get(review.id)} />{" "}
                            <VerdictMark
                              verdict={review.verdict}
                              lead="Epoch: "
                            />{" "}
                            · <Day value={review.reviewedAt} />
                          </span>
                        ))
                      : "None"}
                  </td>
                  <td data-label="Related reviews">
                    {resolution.related.length
                      ? ladderBreaks(item, resolution.related).map((entry) => (
                          <span
                            className="rv-ladder-cell"
                            key={entry.review.id}
                          >
                            ≈{" "}
                            <VerdictMark
                              verdict={entry.review.verdict}
                              lead="Epoch: "
                            />{" "}
                            for{" "}
                            {targetNames(entry.targets) ||
                              entry.review.benchmarkName}{" "}
                            · {breakWords[entry.kind]}
                          </span>
                        ))
                      : "None"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Disclosure>
    </figure>
  );
});
