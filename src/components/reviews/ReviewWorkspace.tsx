import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import { flushSync } from "react-dom";
import { CountValue } from "../CountValue";
import { benchmarks, downloadFile, safeUrl } from "../../lib/catalog";
import {
  motionMs,
  motionToken,
  prefersReducedMotion,
  useSlidingIndicator,
} from "../../lib/motion";
import { formatDay } from "../../lib/modelCardLayout";
import { DIRECTORY_ROWS, useFlip } from "../../lib/flip";
import {
  benchmarkReviews,
  catalogIdsForResearchRecord,
  researchRecords,
  researchMetadata,
  researchPrimarySources,
  methodMetadata,
  reviewsForResearchRecord,
  reviewsForBenchmark,
  researchRecordById,
  type BenchmarkReview,
  type ResearchRecord,
  type ReviewRelation,
  type ReviewVerdict,
} from "../../lib/benchmarkReviews";
import sourceRegistry from "../../../data/live/source-registry.json";
import { ScopeLadder, breakWords, ladderBreaks } from "./ScopeLadder";
import {
  Day,
  Disclosure,
  KeepDates,
  VerdictLedger,
  VerdictMark,
  pressedReviews,
} from "./VerdictLedger";
import "./reviews.css";

// Recorded dates read as the dashboard's one date format ("19 Sep 2026");
// other recorded values become sentence-case words.
const label = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return formatDay(value.slice(0, 10));
  const result = value.replaceAll("_", " ").replaceAll("-", " ");
  return result.charAt(0).toUpperCase() + result.slice(1);
};
const noVersion = "Version not stated";
const pageSize = 16;
const reviewStates = [
  "verified",
  "flawed",
  "not-enough-information",
  "related-review",
  "unreviewed",
];
type Filters = {
  query: string;
  category: string;
  kind: string;
  reviewFilter: string;
};
const categories = [
  ...new Set(researchRecords.map((record) => record.category)),
].sort();
const kinds = [
  ...new Set(researchRecords.map((record) => record.entity_kind)),
].sort();
const matches = new Map(
  researchRecords.map((record) => [
    record.id,
    reviewsForResearchRecord(record.id),
  ]),
);
const initialRecord = () => {
  const params = new URLSearchParams(location.search);
  const id =
    params.get("review") ||
    researchRecords.find((record) =>
      catalogIdsForResearchRecord(record.id).includes(
        params.get("catalog") || "",
      ),
    )?.id;
  if (id) return researchRecords.find((record) => record.id === id)?.id || "";
  return params.has("catalog") || params.has("review")
    ? ""
    : researchRecords[0]?.id || "";
};
// The directory's filters as one predicate per filter, so "Show it" can
// clear exactly the filters that hide the selected record.
const matchesQuery = (record: ResearchRecord, query: string) => {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const text =
    `${record.name} ${record.family_id} ${record.category} ${record.version_scope} ${record.notes}`.toLowerCase();
  return terms.every((term) => text.includes(term));
};
const matchesReview = (record: ResearchRecord, reviewFilter: string) => {
  const match = matches.get(record.id)!;
  return (
    !reviewFilter ||
    (reviewFilter === "related-review" || reviewFilter === "unreviewed"
      ? match.status === reviewFilter
      : match.applicable.some((review) => review.verdict === reviewFilter))
  );
};
const filterRecords = ({ query, category, kind, reviewFilter }: Filters) =>
  researchRecords.filter(
    (record) =>
      (!category || record.category === category) &&
      (!kind || record.entity_kind === kind) &&
      matchesReview(record, reviewFilter) &&
      matchesQuery(record, query),
  );

/** A record's review state in words: verdicts as glyph + word, never a colour alone. */
function ReviewState({ id }: { id: string }) {
  const match = matches.get(id)!;
  const record = researchRecordById.get(id);
  if (match.status === "reviewed")
    return (
      <>
        {match.applicable.map((review, index) => (
          <span key={review.id}>
            {index > 0 && " · "}
            <VerdictMark verdict={review.verdict} lead="Epoch: " />
          </span>
        ))}
      </>
    );
  // A related review is named the way the scope ladder names its break
  // ("scope differs", "different family"), so one relation reads one way
  // in the row, the dossier status, the ladder and the proof.
  const breaks = record
    ? [
        ...new Set(
          ladderBreaks(record, match.related).map(
            (item) => breakWords[item.kind],
          ),
        ),
      ]
    : [];
  return match.status === "related-review" ? (
    <span className="rv-state-related">
      <span aria-hidden="true">≈ </span>Related review ·{" "}
      {breaks.join(" · ") || "scope differs"}
    </span>
  ) : (
    <span className="rv-state-none">No applicable review</span>
  );
}

function SourceLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  const url = safeUrl(href);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer noopener">
      {children}
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  ) : (
    <span className="rv-unavailable">Source URL not established</span>
  );
}

/** How a related review stands to what is shown, in words. */
type ProofRelation =
  | "scope-differs"
  | "different-family"
  | "unplaced"
  | "implementation-differs"
  | "version-unresolved"
  | "not-established";
const relationWords: Record<ProofRelation, string> = {
  "scope-differs": "Scope differs",
  "different-family": "Different family",
  unplaced: "Target not in this registry",
  "implementation-differs": "Implementation differs",
  "version-unresolved": "Version unresolved",
  "not-established": "Applicability not established",
};
/** A catalog identity's curated mapping names its own relation; the words
    never claim more than it does (an unresolved version is not a different
    scope). A mapping that names a match but does not apply says so. */
const catalogRelation: Record<ReviewRelation, ProofRelation> = {
  "different-version": "scope-differs",
  "related-family": "scope-differs",
  "implementation-variant": "implementation-differs",
  "unresolved-version": "version-unresolved",
  "exact-version": "not-established",
  "same-benchmark": "not-established",
};

/**
 * One attributed review, numbered [n] in the hang lane (A5). An applicable
 * review leads with its verdict as a kicker and a solid rule; a related
 * review leads with how it relates ("≈ Scope differs", "≈ Version
 * unresolved") and a dashed rule, because its verdict is not the verdict of
 * what is shown.
 */
function ReviewProof({
  review,
  related = false,
  rationale,
  n,
  relation = "not-established",
  subject = "version",
}: {
  review: BenchmarkReview;
  related?: boolean;
  rationale?: string;
  n?: number;
  relation?: ProofRelation;
  /** What the proof is read against: a research record's version, or a
      catalog identity opened from outside the registry. */
  subject?: "version" | "catalog";
}) {
  return (
    <article
      className={`rv-proof ${related ? "is-related" : "is-applicable"}`}
      data-review-id={review.id}
      data-applicability={related ? "related" : "applicable"}
      aria-labelledby={`rv-proof-${review.id}`}
    >
      <span className="rv-proof-rule" aria-hidden="true" />
      {n ? (
        <span className="rv-proof-n" aria-hidden="true">
          [{n}]
        </span>
      ) : null}
      <div className="rv-proof-top">
        {related ? (
          <span className="rv-proof-relation">
            <span aria-hidden="true">≈ </span>
            {relationWords[relation]}
            {" · related context · "}
            <VerdictMark verdict={review.verdict} lead="Epoch: " />
          </span>
        ) : (
          <VerdictMark verdict={review.verdict} className="rv-proof-kicker" />
        )}
        <span className="rv-proof-byline">
          {review.reviewer} · <Day value={review.reviewedAt} />
        </span>
      </div>
      <h4 id={`rv-proof-${review.id}`}>
        {n ? <span className="sr-only">[{n}] </span> : null}
        {review.benchmarkName}
      </h4>
      <p className="rv-scope-note">
        {!related
          ? "This attributed finding applies to the review target shown here."
          : subject === "catalog"
            ? "This finding is not inherited by this catalog identity."
            : "This finding is not inherited by the selected version."}
      </p>
      {rationale && <p>{rationale}</p>}
      <p>{review.summary}</p>
      <dl className="rv-facts">
        <div>
          <dt>Reviewer</dt>
          <dd>{review.reviewer}</dd>
        </div>
        <div>
          <dt>Review date</dt>
          <dd>
            <Day value={review.reviewedAt} />
          </dd>
        </div>
        <div>
          <dt>Scope</dt>
          <dd>
            {review.benchmarkVersion ? (
              <code>
                <KeepDates text={review.benchmarkVersion} />
              </code>
            ) : (
              "Version not established"
            )}
          </dd>
        </div>
        <div>
          <dt>Source checked (UTC)</dt>
          <dd>
            <Day value={review.checkedAt.slice(0, 10)} />
          </dd>
        </div>
      </dl>
      {review.caveats.length > 0 && (
        <ul className="rv-caveats">
          {review.caveats.map((caveat) => (
            <li key={caveat}>{caveat}</li>
          ))}
        </ul>
      )}
      <div className="rv-source-actions">
        <SourceLink href={review.reviewUrl}>Read the review</SourceLink>
        <SourceLink href={review.methodologyUrl}>Review methodology</SourceLink>
      </div>
      <Disclosure
        className="rv-capture"
        summary="Inspect retained source proof"
      >
        {() => (
          <>
            <blockquote>{review.evidence.quote}</blockquote>
            <SourceLink href={review.evidence.sourceUrl}>
              Quoted source
            </SourceLink>
            <dl>
              <dt>Retained representation</dt>
              <dd>
                <code>{review.evidence.rawPath}</code>
              </dd>
              <dt>SHA-256 of retained bytes</dt>
              <dd>
                <code>{review.evidence.sha256}</code>
              </dd>
            </dl>
          </>
        )}
      </Disclosure>
    </article>
  );
}

/* Parts that a selection does not change are memoized, so choosing a
   record re-renders only the two rows whose state flips and the dossier. */

/** What the verdict labels mean: static, opens in place. */
const MethodNote = memo(function MethodNote() {
  return (
    <Disclosure className="rv-method" summary="What these labels mean">
      {() => (
        <>
          <p>{methodMetadata.summary}</p>
          <dl>
            {Object.entries(methodMetadata.verdictDefinitions).map(
              ([verdict, meaning]) => (
                <div key={verdict}>
                  <dt>
                    <VerdictMark verdict={verdict as ReviewVerdict} />
                  </dt>
                  <dd>{meaning}</dd>
                </div>
              ),
            )}
          </dl>
          <p>{methodMetadata.sampling}</p>
          <ul>
            {methodMetadata.caveats.map((caveat) => (
              <li key={caveat}>{caveat}</li>
            ))}
          </ul>
          <SourceLink href={methodMetadata.url}>
            Epoch review methodology
          </SourceLink>
          <p>
            Research seed: <Day value={researchMetadata.researchAsOf} />. Review
            methodology captured:{" "}
            <Day value={methodMetadata.checkedAt.slice(0, 10)} /> (UTC).
          </p>
        </>
      )}
    </Disclosure>
  );
});

/** The directory's three filters; each takes a full row. */
const DirectoryFilters = memo(function DirectoryFilters({
  category,
  kind,
  reviewFilter,
  onCategory,
  onKind,
  onReview,
}: {
  category: string;
  kind: string;
  reviewFilter: string;
  onCategory: (value: string) => void;
  onKind: (value: string) => void;
  onReview: (value: string) => void;
}) {
  return (
    <div className="rv-filters">
      <label>
        Category
        <select
          aria-label="Research category"
          value={category}
          onChange={(event) => onCategory(event.target.value)}
        >
          <option value="">All categories</option>
          {categories.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <label>
        Entity kind
        <select
          aria-label="Research entity kind"
          value={kind}
          onChange={(event) => onKind(event.target.value)}
        >
          <option value="">All kinds</option>
          {kinds.map((value) => (
            <option key={value} value={value}>
              {label(value)}
            </option>
          ))}
        </select>
      </label>
      <label className="rv-filter-review">
        Review applicability
        <select
          value={reviewFilter}
          onChange={(event) => onReview(event.target.value)}
        >
          <option value="">All review states</option>
          <option value="verified">Applicable: Verified</option>
          <option value="flawed">Applicable: Flawed</option>
          <option value="not-enough-information">
            Applicable: Not enough information
          </option>
          <option value="related-review">Related review only</option>
          <option value="unreviewed">No applicable review</option>
        </select>
      </label>
    </div>
  );
});

/** One directory row: kind and version, name, category, review state. */
const RecordRow = memo(function RecordRow({
  record,
  selected,
  onSelect,
}: {
  record: ResearchRecord;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={`rv-record ${selected ? "is-selected" : ""}`}
      onClick={() => onSelect(record.id)}
      aria-pressed={selected}
      data-research-id={record.id}
      data-row-key={record.id}
    >
      <span className="rv-record-kind">
        {label(record.entity_kind)}
        {record.version_scope && (
          <>
            {" · "}
            <code>
              <KeepDates text={record.version_scope} />
            </code>
          </>
        )}
      </span>
      <strong>{record.name}</strong>
      <span className="rv-record-category">{record.category}</span>
      <span className={`rv-record-review is-${matches.get(record.id)!.status}`}>
        <ReviewState id={record.id} />
      </span>
    </button>
  );
});

type AdvisoryResult = {
  status: "proposed" | "abstained";
  mode: string;
  proposal: {
    candidateId: string | null;
    reasonCodes: string[];
    probabilities: null;
    confidence: null;
  };
  evaluations: Array<{
    candidateId?: string;
    id?: string;
    eligible?: boolean;
    reasonCodes?: string[];
    reasons?: string[];
    rubric?: unknown;
  }>;
  authorityGranted: boolean;
  executionPerformed: boolean;
  jev?: { enabled: boolean; reason: string };
};

function LocalReviewPlan({ record }: { record: ResearchRecord }) {
  const [goal, setGoal] = useState(
    `Inspect the source, version and review applicability for ${record.name}.`,
  );
  const [included, setIncluded] = useState(true);
  const [minimum, setMinimum] = useState(1);
  const [privacy, setPrivacy] = useState("public");
  const [result, setResult] = useState<AdvisoryResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const request = () => ({
    schemaVersion: 1,
    router: "evidence-review",
    task: {
      id: `review-${record.id}`,
      goal: goal.trim(),
      privacy,
      requiredCapabilities: ["provenance-review"],
      evidenceIds: [record.id],
    },
    policy: {
      approvedCandidateIds: included ? ["manual-evidence-review"] : [],
      allowedTools: ["read-local-evidence"],
      allowedSkills: [],
      allowRemoteProcessing: false,
      maxCostUSD: 0,
      maxDurationSeconds: 60,
      maxCalls: 0,
      minEvidenceCount: minimum,
    },
    candidates: [
      {
        id: "manual-evidence-review",
        label: "Local evidence review",
        routers: ["evidence-review"],
        capabilities: ["provenance-review"],
        evidenceIds: [record.id],
        system: {
          modelId: "local-rules",
          modelVersion: "unibench-advisory-v1",
          reasoning: "deterministic",
          harness: "local-evidence-review-v1",
          tools: ["read-local-evidence"],
          skills: [],
          memory: { mode: "none", scope: "local" },
          budget: { costUSD: 0, durationSeconds: 60, calls: 0 },
          verifier: { id: "human-evidence-review", required: true },
          processing: "local",
        },
      },
    ],
  });
  const propose = async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/advisory/propose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request()),
        signal: abort.signal,
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : body.error?.message ||
              "The local review service could not evaluate this request.",
        );
      if (
        !["proposed", "abstained"].includes(body.status) ||
        body.authorityGranted !== false ||
        body.executionPerformed !== false
      )
        throw new Error(
          "The response did not preserve the advisory-only boundary.",
        );
      if (!abort.signal.aborted) setResult(body);
    } catch (failure) {
      if (!abort.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "The local review service is unavailable.",
        );
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  };
  const changed = () => {
    controller.current?.abort();
    setBusy(false);
    setResult(null);
    setError("");
  };
  return (
    <section className="rv-plan" aria-labelledby="rv-plan-title">
      <div className="rv-section-label">Decision boundary</div>
      <h4 id="rv-plan-title">A proposal you can inspect.</h4>
      <p>
        Check whether a local evidence review meets the constraints you choose.
        The result grants no authority and executes no tools or model calls.
      </p>
      <label className="rv-field">
        Review objective
        <textarea
          value={goal}
          maxLength={1200}
          onChange={(event) => {
            setGoal(event.target.value);
            changed();
          }}
        />
      </label>
      <div className="rv-form-pair">
        <label className="rv-field">
          Evidence required
          <select
            value={minimum}
            onChange={(event) => {
              setMinimum(Number(event.target.value));
              changed();
            }}
          >
            <option value={1}>1 known reference</option>
            <option value={2}>2 known references</option>
          </select>
        </label>
        <label className="rv-field">
          Data classification
          <select
            value={privacy}
            onChange={(event) => {
              setPrivacy(event.target.value);
              changed();
            }}
          >
            <option value="public">Public</option>
            <option value="internal">Internal</option>
            <option value="confidential">Confidential</option>
          </select>
        </label>
      </div>
      <label className="rv-check">
        <input
          type="checkbox"
          checked={included}
          onChange={(event) => {
            setIncluded(event.target.checked);
            changed();
          }}
        />
        <span>
          Include the local review option in the eligible candidate list
        </span>
      </label>
      <dl className="rv-plan-limits">
        <div>
          <dt>Execution</dt>
          <dd>None</dd>
        </div>
        <div>
          <dt>External model calls</dt>
          <dd>0 allowed</dd>
        </div>
        <div>
          <dt>Spending limit</dt>
          <dd>$0</dd>
        </div>
        <div>
          <dt>Processing</dt>
          <dd>Local rules</dd>
        </div>
      </dl>
      <div className="rv-plan-actions">
        <button
          type="button"
          className="rv-primary"
          onClick={propose}
          disabled={busy || !goal.trim()}
        >
          {/* Both labels share one grid cell, so the command keeps its width
              while it flips; only the visible one names the button. */}
          <span className="rv-command-labels">
            <span data-active={!busy || undefined}>
              Check local review plan
            </span>
            <span data-active={busy || undefined}>Checking constraints…</span>
          </span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        <a href="/advisory-contract.json" target="_blank" rel="noreferrer">
          Inspect the contract
          <ArrowUpRight size={14} />
        </a>
      </div>
      {error && (
        <p className="rv-error" role="alert">
          {error} Your inputs are preserved; retry when the local service is
          available.
        </p>
      )}
      {result && (
        <div
          className={`rv-plan-result is-${result.status}`}
          data-testid="review-plan-result"
          aria-live="polite"
        >
          <span className="rv-section-label">
            {result.status === "proposed"
              ? "Proposal · not execution"
              : "Abstained · no eligible option"}
          </span>
          <h5>
            {result.status === "proposed"
              ? "Local evidence review is eligible."
              : "The current constraints leave no eligible option."}
          </h5>
          <p>
            {result.status === "proposed"
              ? "This option meets the selected limits and requires no external calls."
              : result.evaluations.some((item) =>
                    item.reasonCodes?.includes(
                      "candidate_not_in_hypothetical_allowlist",
                    ),
                  )
                ? "Include the local review option before checking its eligibility."
                : result.evaluations.some((item) =>
                      item.reasonCodes?.includes("insufficient_evidence"),
                    )
                  ? "This record supplies one known reference. Your selected minimum requires more evidence."
                  : "No option meets all the selected limits. Inspect the decision record for the exact constraints."}
          </p>
          <p>
            Authority granted: no. Execution performed: no. No calibrated
            probability or confidence score is inferred.
          </p>
          <Disclosure summary="Inspect the full decision record">
            {() => <pre>{JSON.stringify(result, null, 2)}</pre>}
          </Disclosure>
          <button
            type="button"
            onClick={() =>
              downloadFile(
                `unibench-local-review-${record.id}.json`,
                JSON.stringify(
                  { request: request(), decision: result },
                  null,
                  2,
                ),
              )
            }
          >
            <ArrowDownToLine size={15} />
            Export proposal + constraints
          </button>
        </div>
      )}
    </section>
  );
}

type RecordCheck = {
  status: string;
  answers: Record<
    string,
    { choice: string; confidence: null; probabilities: null }
  > | null;
  authorityGranted: boolean;
  executionPerformed: boolean;
  externalCallsMade: number;
};

function StructuredRecordCheck({ record }: { record: ResearchRecord }) {
  const [question, setQuestion] = useState("claim_support");
  const [expected, setExpected] = useState(record.version_scope || "");
  const [result, setResult] = useState<RecordCheck | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const inspect = async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/advisory/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abort.signal,
        body: JSON.stringify({
          schemaVersion: 1,
          provider: "local-rules",
          question,
          evidenceId: record.id,
          ...(question === "claim_support"
            ? {
                claim: {
                  subjectId: record.id,
                  field: "scope",
                  expectedValue: expected,
                },
              }
            : {}),
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          "The local inspection service could not check this record.",
        );
      if (
        body.authorityGranted !== false ||
        body.executionPerformed !== false ||
        body.externalCallsMade !== 0
      )
        throw new Error(
          "The response did not preserve the local inspection boundary.",
        );
      if (!abort.signal.aborted) setResult(body);
    } catch (failure) {
      if (!abort.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "The inspection service is unavailable.",
        );
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  };
  const changed = () => {
    controller.current?.abort();
    setBusy(false);
    setResult(null);
    setError("");
  };
  const choice = result?.answers?.[question]?.choice;
  return (
    <section className="rv-structured-check" aria-labelledby="rv-check-title">
      <span className="rv-section-label">Exact record check</span>
      <h4 id="rv-check-title">Inspect the recorded fact.</h4>
      <p>
        Compare a version with this exact registry record, or inspect its
        recorded source role. Local rules read structured metadata; they do not
        understand page text or certify benchmark quality. Jev and external
        providers are not configured.
      </p>
      <label className="rv-field">
        Check type
        <select
          value={question}
          onChange={(event) => {
            setQuestion(event.target.value);
            changed();
          }}
        >
          <option value="claim_support">
            Compare the recorded version / scope
          </option>
          <option value="document_kind">
            Inspect the recorded document role
          </option>
        </select>
      </label>
      {question === "claim_support" && (
        <label className="rv-field">
          Expected version / scope
          <input
            value={expected}
            maxLength={1000}
            onChange={(event) => {
              setExpected(event.target.value);
              changed();
            }}
          />
        </label>
      )}
      <button
        type="button"
        onClick={inspect}
        disabled={busy || (question === "claim_support" && !expected.trim())}
      >
        <span className="rv-command-labels">
          <span data-active={!busy || undefined}>Inspect exact record</span>
          <span data-active={busy || undefined}>Inspecting record…</span>
        </span>
        <ArrowRight size={16} aria-hidden="true" />
      </button>
      {error && (
        <p role="alert" className="rv-error">
          {error} Your inputs are preserved.
        </p>
      )}
      {result && (
        <div
          className="rv-plan-result"
          data-testid="record-check-result"
          aria-live="polite"
        >
          <h5>
            {choice === "supported"
              ? "The recorded field agrees."
              : choice === "contradicted"
                ? "The recorded field differs."
                : choice === "insufficient_evidence"
                  ? "The recorded metadata is insufficient."
                  : choice
                    ? `Recorded source role: ${label(choice)}`
                    : "No inspection result is available."}
          </h5>
          <p>
            This result concerns the selected repository record only. No
            independent review verdict, permission, or score is created.
          </p>
          <Disclosure summary="Inspect the exact check record">
            {() => <pre>{JSON.stringify(result, null, 2)}</pre>}
          </Disclosure>
        </div>
      )}
    </section>
  );
}

/**
 * Beside the dossier the record list is the view's one named scroller
 * (I-7): a cut edge fades (data-more-above / data-more-below on the list),
 * and a line under it says how many rows lie below. Rows are measured by
 * layout (offsetTop), so a reorder still gliding never miscounts them. The
 * count lives here, not in the workspace, so scrolling the list re-renders
 * only this line. When the selected record's row is on this page but past
 * a cut edge, the line says so and "Show it" brings the row into the list's
 * view, as the pin line does for another page; a selection itself measures
 * nothing, since the cut is known from the last scroll.
 */
const ListCut = memo(function ListCut({
  listRef,
  rowKeys,
  selectedId,
}: {
  listRef: React.RefObject<HTMLDivElement | null>;
  rowKeys: string;
  selectedId: string;
}) {
  const [cut, setCut] = useState({ scrolls: false, above: 0, below: 0 });
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let frame = 0;
    const mark = (name: string, on: boolean) => {
      if (list.hasAttribute(name) === on) return;
      if (on) list.setAttribute(name, "true");
      else list.removeAttribute(name);
    };
    // After a scroll the words change in the same frame as the rows (sync),
    // so a scrolled list is drawn once, not once more for its words.
    const measure = (sync = false) => {
      frame = 0;
      const scrolls =
        getComputedStyle(list).overflowY !== "visible" &&
        list.scrollHeight > list.clientHeight + 1;
      let above = 0;
      let below = 0;
      if (scrolls)
        for (const row of list.children) {
          if (!(row instanceof HTMLElement)) continue;
          if (row.offsetTop < list.scrollTop - 1) above += 1;
          else if (
            row.offsetTop + row.offsetHeight >
            list.scrollTop + list.clientHeight + 1
          )
            below += 1;
        }
      mark("data-more-above", above > 0);
      mark("data-more-below", below > 0);
      const update = () =>
        setCut((current) =>
          current.scrolls === scrolls &&
          current.above === above &&
          current.below === below
            ? current
            : { scrolls, above, below },
        );
      if (sync) flushSync(update);
      else update();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => measure(true));
    };
    measure();
    list.addEventListener("scroll", schedule, { passive: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(list);
    return () => {
      cancelAnimationFrame(frame);
      list.removeEventListener("scroll", schedule);
      resize.disconnect();
    };
  }, [listRef, rowKeys]);
  if (!cut.scrolls) return null;
  const keys = rowKeys.split("|");
  const index = selectedId ? keys.indexOf(selectedId) : -1;
  const where =
    index < 0
      ? null
      : index < cut.above
        ? "above"
        : index >= keys.length - cut.below
          ? "below"
          : null;
  const more = `${cut.below} more ${cut.below === 1 ? "row" : "rows"} below`;
  const show = () => {
    const row = listRef.current?.querySelector<HTMLElement>(
      `.rv-record[data-research-id="${CSS.escape(selectedId)}"]`,
    );
    if (!row) return;
    // Focus follows the record, as with the pin line's "Show it"; the list
    // scrolls only as far as it must.
    row.focus({ preventScroll: true });
    row.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };
  return (
    <div className="rv-records-more" data-selected-cut={where || undefined}>
      <p id="rv-cut-words">
        {where === "below"
          ? `${more} · selected among them`
          : where === "above"
            ? `Selected row above · ${cut.below ? more : "end of this page"}`
            : cut.below
              ? `${more} · scroll the list`
              : "End of this page"}
      </p>
      {where && (
        <button type="button" aria-describedby="rv-cut-words" onClick={show}>
          Show it
        </button>
      )}
    </div>
  );
});

/**
 * A tab panel draws its record once the reader opens it and keeps it while
 * the record stays the same, so a half-typed plan survives a look at
 * another tab. Choosing another record empties the panels the reader is
 * not on: a selection draws only what the reader sees, and a hidden panel
 * never holds another record's facts.
 */
function useOpenedFor(recordId: string, shown: boolean) {
  const [opened, setOpened] = useState<string | null>(shown ? recordId : null);
  if (shown && opened !== recordId) setOpened(recordId);
  return shown || opened === recordId;
}

/** Identity & sources: the retained primary page, the identity, the seed. */
const IdentityContent = memo(function IdentityContent({
  record,
}: {
  record: ResearchRecord;
}) {
  const primaryCapture = researchPrimarySources.find(
    (source) => source.researchRecordId === record.id,
  );
  const liveSource = primaryCapture
    ? sourceRegistry.sources.find((source) => source.url === primaryCapture.url)
    : undefined;
  return (
    <>
      {primaryCapture && (
        <article className="rv-primary-capture">
          <span className="rv-section-label">Retained primary page</span>
          <h4>{primaryCapture.name}</h4>
          <p>{primaryCapture.notes}</p>
          <dl className="rv-facts">
            <div>
              <dt>Source checked (UTC)</dt>
              <dd>
                <Day value={primaryCapture.checkedAt.slice(0, 10)} />
                <code className="rv-stamp">{primaryCapture.checkedAt}</code>
              </dd>
            </div>
            <div>
              <dt>Captured version / scope</dt>
              <dd>
                <code>
                  <KeepDates text={primaryCapture.version} />
                </code>
              </dd>
            </div>
          </dl>
          <div className="rv-source-actions">
            <SourceLink href={primaryCapture.url}>
              Captured primary source
            </SourceLink>
            {liveSource && (
              <a
                href={`/dashboard?view=live&liveSource=${encodeURIComponent(liveSource.id)}`}
              >
                Fetch / monitor this fixed source
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            )}
          </div>
          <Disclosure
            className="rv-primary-proof"
            summary="Inspect primary capture proof"
          >
            {() => (
              <>
                <blockquote>{primaryCapture.evidence.quote}</blockquote>
                <dl>
                  <dt>Retained representation</dt>
                  <dd>
                    <code>{primaryCapture.evidence.rawPath}</code>
                  </dd>
                  <dt>SHA-256</dt>
                  <dd>
                    <code>{primaryCapture.evidence.sha256}</code>
                  </dd>
                </dl>
              </>
            )}
          </Disclosure>
          <p>
            Monitoring detects source changes. It does not import scores or
            grant a review verdict.
          </p>
        </article>
      )}
      <h4 className="rv-subtitle">Follow the identity.</h4>
      <ol className="rv-lineage">
        <li>
          <span>Family</span>
          <strong>
            <code>{record.family_id}</code>
          </strong>
          <small>
            Groups related releases; does not carry a family-level score.
          </small>
        </li>
        <li>
          <span>Version / scope</span>
          <strong>
            {record.version_scope ? (
              <code>
                <KeepDates text={record.version_scope} />
              </code>
            ) : (
              noVersion
            )}
          </strong>
          <small>Review applicability stops at this boundary.</small>
        </li>
        <li>
          <span>Entity kind</span>
          <strong>{label(record.entity_kind)}</strong>
          <small>
            Implementations, aggregates and discovery leads remain distinct.
          </small>
        </li>
        <li>
          <span>Proposed capability category</span>
          <strong>{record.category}</strong>
          <small>{label(record.capability_mapping_status)}</small>
        </li>
      </ol>
      <h4 className="rv-subtitle">Original research seed state</h4>
      <dl className="rv-status-ledger">
        {[
          ["Research depth", record.research_status],
          ["Research checked", record.research_checked_on],
          ["Source activation", record.source_activation_status],
          ["Score import", record.score_import_status],
          ["Reproduction", record.reproduction_status],
          ["Access and license", record.access_and_license_status],
          ["Frontier discrimination", record.frontier_discrimination_status],
          ["Adapter implementation", record.adapter_implementation_status],
        ].map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value ? label(value) : "Not established"}</dd>
          </div>
        ))}
      </dl>
      {record.x_announcements.length > 0 && (
        <div className="rv-announcements">
          <h4>Discovery trail</h4>
          {record.x_announcements.map((url, index) => (
            <SourceLink key={url} href={url}>
              Announcement {index + 1}
            </SourceLink>
          ))}
          <p>
            Announcements are discovery references. They do not replace the
            primary source.
          </p>
        </div>
      )}
      <Disclosure
        className="rv-original-record"
        summary="Inspect original research record"
      >
        {() => <pre>{JSON.stringify(record, null, 2)}</pre>}
      </Disclosure>
    </>
  );
});
function IdentityPanel({
  record,
  shown,
}: {
  record: ResearchRecord;
  shown: boolean;
}) {
  return useOpenedFor(record.id, shown) ? (
    <IdentityContent record={record} />
  ) : null;
}

/** Local review plan: both forms start fresh for each record. */
const PlanContent = memo(function PlanContent({
  record,
}: {
  record: ResearchRecord;
}) {
  return (
    <div key={record.id}>
      <LocalReviewPlan record={record} />
      <StructuredRecordCheck record={record} />
    </div>
  );
});
function PlanPanel({
  record,
  shown,
}: {
  record: ResearchRecord;
  shown: boolean;
}) {
  return useOpenedFor(record.id, shown) ? (
    <PlanContent record={record} />
  ) : null;
}

export function ReviewWorkspace() {
  const inspectorRef = useRef<HTMLElement>(null);
  const recordsRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const featuredRef = useRef<HTMLDivElement>(null);
  const revealFrame = useRef<number | null>(null);
  const [selectedId, setSelectedId] = useState(initialRecord);
  const [query, setQuery] = useState(
    () => new URLSearchParams(location.search).get("reviewQuery") || "",
  );
  const [category, setCategory] = useState(() => {
    const value =
      new URLSearchParams(location.search).get("reviewCategory") || "";
    return categories.includes(value) ? value : "";
  });
  const [kind, setKind] = useState(() => {
    const value = new URLSearchParams(location.search).get("reviewKind") || "";
    return kinds.includes(value) ? value : "";
  });
  const [reviewFilter, setReviewFilter] = useState(() => {
    const value = new URLSearchParams(location.search).get("reviewState") || "";
    return reviewStates.includes(value) ? value : "";
  });
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState("scope");
  // One dominant moving region (§3.2): only the indicator in the control
  // the reader used glides (the trail slab, the ladder cursor or the tab
  // slab); every other indicator that a selection moves jumps.
  const [glide, setGlide] = useState<"trail" | "ladder" | "tab" | null>(null);
  const requestedId = new URLSearchParams(location.search).get("review");
  const invalidLink =
    requestedId && !researchRecords.some((record) => record.id === requestedId);
  const selected =
    researchRecords.find((record) => record.id === selectedId) ||
    researchRecords[0];
  const [notice, setNotice] = useState("");
  useEffect(() => {
    // Back and Forward restore the record and the filters, never a page:
    // the directory opens on its first page and the pin line says where the
    // record sits.
    const restore = () => {
      setSelectedId(initialRecord());
      setTab("scope");
      setGlide(null);
      const params = new URLSearchParams(location.search);
      setQuery(params.get("reviewQuery") || "");
      const nextCategory = params.get("reviewCategory") || "";
      setCategory(categories.includes(nextCategory) ? nextCategory : "");
      const nextKind = params.get("reviewKind") || "";
      setKind(kinds.includes(nextKind) ? nextKind : "");
      const nextReview = params.get("reviewState") || "";
      setReviewFilter(reviewStates.includes(nextReview) ? nextReview : "");
      setPage(0);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  // travel: on one column, bring the dossier into view. The ladder, which
  // is already inside the dossier, keeps the reader where they are.
  // source: the control that was used, whose indicator alone may glide.
  const select = (
    id: string,
    travel = true,
    source: "trail" | "ladder" | null = null,
  ) => {
    setSelectedId(id);
    setTab("scope");
    setGlide(source);
    setNotice("");
    const params = new URLSearchParams(location.search);
    params.set("review", id);
    if (id !== selectedId || params.get("review") !== requestedId)
      history.pushState(
        null,
        "",
        `${location.pathname}?${params}${location.hash}`,
      );
    if (travel && window.matchMedia("(max-width: 980px)").matches) {
      if (revealFrame.current !== null)
        window.cancelAnimationFrame(revealFrame.current);
      revealFrame.current = window.requestAnimationFrame(() => {
        // On one column the evidence sits below the directory: travel to it
        // so the reader sees where it came from, unless motion is reduced.
        inspectorRef.current?.scrollIntoView({
          block: "start",
          behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
        inspectorRef.current?.focus({ preventScroll: true });
        revealFrame.current = null;
      });
    }
  };
  useEffect(
    () => () => {
      if (revealFrame.current !== null)
        window.cancelAnimationFrame(revealFrame.current);
    },
    [],
  );
  // Stable handlers for the memoized rows and filters; a row always calls
  // the latest select().
  const selectLatest = useRef(select);
  useLayoutEffect(() => {
    selectLatest.current = select;
  });
  const selectRow = useCallback((id: string) => selectLatest.current(id), []);
  // The ladder is inside the dossier already: its choice keeps the reader
  // where they are, and only its cursor glides.
  const selectFromLadder = useCallback(
    (id: string) => selectLatest.current(id, false, "ladder"),
    [],
  );
  const chooseCategory = useCallback((value: string) => {
    setCategory(value);
    setPage(0);
  }, []);
  const chooseKind = useCallback((value: string) => {
    setKind(value);
    setPage(0);
  }, []);
  const chooseReview = useCallback((value: string) => {
    setReviewFilter(value);
    setPage(0);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    for (const [key, value] of [
      ["reviewQuery", query],
      ["reviewCategory", category],
      ["reviewKind", kind],
      ["reviewState", reviewFilter],
    ]) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    history.replaceState(
      null,
      "",
      `${location.pathname}?${params}${location.hash}`,
    );
  }, [query, category, kind, reviewFilter]);
  const catalogContext = new URLSearchParams(location.search).get("catalog");
  const catalogRecord = benchmarks.find((item) => item.id === catalogContext);
  const catalogReview = reviewsForBenchmark(catalogContext || "");
  const unmappedCatalog =
    catalogContext &&
    !researchRecords.some((record) =>
      catalogIdsForResearchRecord(record.id).includes(catalogContext),
    );
  const filtered = useMemo(
    () => filterRecords({ query, category, kind, reviewFilter }),
    [query, category, kind, reviewFilter],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(
    safePage * pageSize,
    (safePage + 1) * pageSize,
  );
  // A filter or page change keeps each record's identity: rows that stay
  // glide to their new place, arriving rows fade in (the keyed reorder of
  // the Taste motion playbook).
  useFlip(
    recordsRef,
    visible.map((record) => record.id).join("|"),
    DIRECTORY_ROWS,
  );
  const rowKeys = visible.map((record) => record.id).join("|");
  // One slab slides between the dossier tabs instead of each tab lighting
  // up, and one fill between the featured trails when the selection moves
  // from one to another.
  useSlidingIndicator(featuredRef, '[aria-pressed="true"]', selectedId);
  useSlidingIndicator(
    tabsRef,
    '[aria-selected="true"]',
    `${selectedId}:${tab}`,
  );
  // The current place (R-D2): a record opened from outside the list (a
  // link, a trail, the ledger, the ladder, history) never moves the list.
  // The pin line says where it sits instead, and "Show it" goes there.
  const selectedIndex = selectedId
    ? filtered.findIndex((record) => record.id === selectedId)
    : -1;
  const pin =
    !selectedId || visible.some((record) => record.id === selectedId)
      ? null
      : selectedIndex < 0
        ? ({ kind: "hidden" } as const)
        : ({
            kind: "page",
            page: Math.floor(selectedIndex / pageSize) + 1,
          } as const);
  const revealRow = useRef<string | null>(null);
  const showSelected = () => {
    const next = { query, category, kind, reviewFilter };
    if (selectedIndex < 0) {
      // Clear only the filters that hide the record; the others stay.
      if (!matchesQuery(selected, query)) next.query = "";
      if (category && selected.category !== category) next.category = "";
      if (kind && selected.entity_kind !== kind) next.kind = "";
      if (!matchesReview(selected, reviewFilter)) next.reviewFilter = "";
      setQuery(next.query);
      setCategory(next.category);
      setKind(next.kind);
      setReviewFilter(next.reviewFilter);
    }
    const index = filterRecords(next).findIndex(
      (record) => record.id === selected.id,
    );
    setPage(Math.max(0, Math.floor(index / pageSize)));
    revealRow.current = selected.id;
  };
  useEffect(() => {
    const id = revealRow.current;
    if (!id) return;
    const row = recordsRef.current?.querySelector<HTMLElement>(
      `.rv-record[data-research-id="${CSS.escape(id)}"]`,
    );
    if (!row) return;
    revealRow.current = null;
    // Focus follows the record, since the pin line and its button are gone
    // once the row is in view; the list scrolls only as far as it must.
    row.focus({ preventScroll: true });
    row.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  });
  // Selecting another record swaps the dossier in place: its blocks fade
  // from 0.4 to 1 over --motion-disclose and nothing translates, so long
  // text never slides under the reader's eye. The scope ladder stays still
  // when the family is the same (only its cursor glides) and swaps with the
  // rest when the family changes. A selection that interrupts a swap
  // continues from what is shown now (latest selection wins).
  const swaps = useRef<Animation[]>([]);
  const shown = useRef({ id: selectedId, family: selected.family_id });
  useLayoutEffect(() => {
    const panel = inspectorRef.current;
    if (shown.current.id === selectedId) return;
    const familyChanged = shown.current.family !== selected.family_id;
    shown.current = { id: selectedId, family: selected.family_id };
    const from = new Map<Element, string>();
    for (const animation of swaps.current) {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (target && animation.playState === "running")
        from.set(target, getComputedStyle(target).opacity);
      animation.cancel();
    }
    swaps.current = [];
    const duration = motionMs("--motion-disclose", 200);
    if (!panel || !duration || typeof panel.animate !== "function") return;
    const easing = motionToken("--ease-standard", "cubic-bezier(0.2, 0, 0, 1)");
    for (const block of panel.children) {
      if (!familyChanged && block.matches(".rv-ladder")) continue;
      swaps.current.push(
        block.animate([{ opacity: from.get(block) ?? "0.4" }, { opacity: 1 }], {
          duration,
          easing,
        }),
      );
    }
  }, [selectedId, selected.family_id]);
  useEffect(
    () => () => {
      for (const animation of swaps.current) animation.cancel();
    },
    [],
  );
  const match = matches.get(selected.id)!;
  const catalogIds = catalogIdsForResearchRecord(selected.id);
  // Derived once per record, so a tab or notice change leaves the memoized
  // ladder alone.
  const { related, numbers, relations } = useMemo(() => {
    const related = match.related.filter(
      (item) =>
        !match.applicable.some((review) => review.id === item.review.id),
    );
    // Proofs are numbered in reading order, applicable first; the ladder
    // repeats the same [n] beside the tick each one hangs from.
    const numbers = new Map<string, number>();
    for (const review of [
      ...match.applicable,
      ...related.map((item) => item.review),
    ])
      if (!numbers.has(review.id)) numbers.set(review.id, numbers.size + 1);
    const relations = new Map(
      ladderBreaks(selected, related).map((item) => [
        item.review.id,
        item.kind,
      ]),
    );
    return { related, numbers, relations };
  }, [match, selected]);
  const reset = () => {
    setQuery("");
    setCategory("");
    setKind("");
    setReviewFilter("");
    setPage(0);
  };
  const exportRecord = () => {
    downloadFile(
      `unibench-review-${selected.id}.json`,
      JSON.stringify(
        {
          schema: "unibench.review-workspace.v1",
          researchRecord: selected,
          applicableReviews: match.applicable,
          relatedReviews: related,
          catalogIds,
          boundary:
            "Research metadata and attributed scoped reviews. No benchmark scores imported, no certification or execution authority inferred.",
        },
        null,
        2,
      ),
    );
    setNotice("Record and scoped source evidence exported.");
  };
  const tabs = [
    ["scope", "Review scope"],
    ["lineage", "Identity & sources"],
    ["plan", "Local review plan"],
  ] as const;
  return (
    <div className="review-workspace" data-testid="review-workspace">
      <header className="rv-intro">
        <div className="rv-intro-copy">
          <span className="rv-section-label">Evidence review</span>
          <h2>Trust has a version.</h2>
          <p>
            Find a benchmark. Check its version. Read the evidence behind the
            verdict.
          </p>
        </div>
        <div className="rv-inventory">
          <div>
            <CountValue as="strong" value={researchRecords.length} />
            <span>Research records</span>
          </div>
          <div>
            <CountValue as="strong" value={benchmarkReviews.length} />
            <span>Scoped reviews</span>
          </div>
          <p>
            Benchmarks, implementations and discovery leads — each with its own
            source and scope.
          </p>
        </div>
        <VerdictLedger
          pressed={pressedReviews(selectedId)}
          onSelect={selectRow}
        />
      </header>
      {/* The desk bar: what the labels mean, and where to start. */}
      <div className="rv-desk-bar">
        <MethodNote />
        <div
          className="rv-featured has-sliding-indicator"
          role="group"
          aria-labelledby="rv-featured-title"
          data-glide={glide === "trail" ? "on" : "off"}
          ref={featuredRef}
        >
          <span id="rv-featured-title">Start with a research trail</span>
          {["weirdml-v2", "weirdml-v3", "cua-bench"].map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => select(id, true, "trail")}
              aria-pressed={selectedId === id}
            >
              {researchRecords.find((record) => record.id === id)?.name || id}
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
      {unmappedCatalog && (
        <p className="rv-error" role="status">
          {benchmarks.some((item) => item.id === catalogContext)
            ? "Catalog identity"
            : "Unknown catalog identity"}{" "}
          {catalogContext} has no exact mapping in this research registry. The
          records below are research context; no verdict is transferred to the
          catalog identity.
        </p>
      )}
      {invalidLink && (
        <p className="rv-error" role="status">
          The requested research identity is not registered. Choose a record
          below; no review was inferred for that identity.
        </p>
      )}
      <div className="rv-layout">
        <section className="rv-browser" aria-labelledby="rv-dir-title">
          <div className="rv-browser-head">
            <h3 id="rv-dir-title">Research directory</h3>
            <span>
              {filtered.length} / {researchRecords.length}
            </span>
          </div>
          <label className="rv-search">
            <Search size={16} aria-hidden="true" />
            <input
              aria-label="Search research records"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="Name, version, capability…"
            />
          </label>
          <DirectoryFilters
            category={category}
            kind={kind}
            reviewFilter={reviewFilter}
            onCategory={chooseCategory}
            onKind={chooseKind}
            onReview={chooseReview}
          />
          <div className="rv-filter-summary">
            <span>
              {filtered.length
                ? `${safePage * pageSize + 1}–${Math.min((safePage + 1) * pageSize, filtered.length)} shown`
                : "No matching records"}
            </span>
            <button
              type="button"
              onClick={reset}
              disabled={!query && !category && !kind && !reviewFilter}
            >
              Clear filters
            </button>
          </div>
          {pin && (
            <div
              className="rv-selected-pin"
              data-pin={pin.kind}
              data-research-id={selected.id}
            >
              <p id="rv-pin-words">
                <span className="rv-pin-kicker">Selected</span> ·{" "}
                <strong>{selected.name}</strong> ·{" "}
                {pin.kind === "page"
                  ? `on page ${pin.page}`
                  : "hidden by the current filters"}
              </p>
              <button
                type="button"
                aria-describedby="rv-pin-words"
                onClick={showSelected}
              >
                Show it
              </button>
            </div>
          )}
          <div className="rv-records" ref={recordsRef}>
            {visible.map((record) => (
              <RecordRow
                key={record.id}
                record={record}
                selected={record.id === selectedId}
                onSelect={selectRow}
              />
            ))}
          </div>
          <ListCut
            listRef={recordsRef}
            rowKeys={rowKeys}
            selectedId={selectedId}
          />
          {!filtered.length && (
            <div className="rv-empty">
              <h4>No records match these filters.</h4>
              <p>Clear a filter or search by a benchmark family.</p>
              <button type="button" onClick={reset}>
                Reset research filters
              </button>
            </div>
          )}
          <div className="rv-pagination">
            <button
              type="button"
              aria-label="Previous research records"
              disabled={safePage === 0}
              onClick={() => setPage(safePage - 1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
              Previous
            </button>
            <span>
              {safePage + 1} / {pageCount}
            </span>
            <button
              type="button"
              aria-label="Next research records"
              disabled={safePage + 1 >= pageCount}
              onClick={() => setPage(safePage + 1)}
            >
              Next
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </section>
        {!selectedId ? (
          <section
            className="rv-inspector rv-context-inspector"
            data-testid="catalog-review-context"
            aria-labelledby="rv-context-title"
          >
            <span className="rv-section-label">
              Exact identity · research context
            </span>
            <h3 id="rv-context-title">
              {catalogRecord?.name ||
                (catalogContext
                  ? "Unknown catalog identity"
                  : "Unknown research identity")}
            </h3>
            <p>
              <code>{catalogContext || requestedId}</code>
            </p>
            <p>
              No exact research record is selected. Choose a record from the
              directory to inspect its own scope and source evidence.
            </p>
            {catalogReview.applicable.map((review, index) => (
              <ReviewProof key={review.id} review={review} n={index + 1} />
            ))}
            {catalogReview.related.map((item, index) => (
              <ReviewProof
                key={item.review.id}
                review={item.review}
                related
                relation={catalogRelation[item.relation]}
                subject="catalog"
                rationale={item.rationale}
                n={catalogReview.applicable.length + index + 1}
              />
            ))}
            {!catalogReview.applicable.length && (
              <div className="rv-no-verdict">
                No applicable verdict is transferred to this catalog identity.
              </div>
            )}
          </section>
        ) : (
          <section
            className="rv-inspector"
            ref={inspectorRef}
            tabIndex={-1}
            aria-labelledby="rv-record-title"
            data-testid="research-inspector"
            data-research-id={selected.id}
            style={{ "--rv-chars": selected.name.length } as CSSProperties}
          >
            {/* The dossier plate (A9): the record's name, at kicker size,
                crosses the plate's bottom seam by --cross; the block below
                reserves the crossing, and Export stays inside the plate. */}
            <header className="rv-dossier-head">
              <div className="rv-dossier-kicker">
                <span className="rv-section-label">
                  {label(selected.entity_kind)}
                </span>
                <button
                  type="button"
                  aria-label="Export selected research record"
                  onClick={exportRecord}
                >
                  <ArrowDownToLine size={16} aria-hidden="true" />
                  <span>Export record</span>
                </button>
              </div>
              <h3 id="rv-record-title">{selected.name}</h3>
            </header>
            <div className="rv-dossier-status">
              <span className="rv-dossier-state">
                <ReviewState id={selected.id} />
              </span>
              <span>
                {selected.version_scope ? (
                  <>
                    Version / scope{" "}
                    <code>
                      <KeepDates text={selected.version_scope} />
                    </code>
                  </>
                ) : (
                  noVersion
                )}
              </span>
              <span>{label(selected.source_activation_status)}</span>
            </div>
            <p className="rv-record-notes">{selected.notes}</p>
            <div className="rv-source-actions">
              <SourceLink href={selected.reference_url || selected.url}>
                Research reference
              </SourceLink>
              {catalogIds.map((id) => (
                <a
                  key={id}
                  href={`/dashboard?view=explore&selected=${encodeURIComponent(id)}`}
                >
                  Catalog:{" "}
                  {benchmarks.find((benchmark) => benchmark.id === id)?.name ||
                    id}
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              ))}
            </div>
            <p className="rv-reference-role">
              Reference role: {label(selected.reference_role || "Unresolved")}.
              Discovery leads and reviewer pages remain distinct from benchmark
              primary sources.
            </p>
            <ScopeLadder
              key={selected.family_id}
              record={selected}
              related={related}
              numbers={numbers}
              onSelect={selectFromLadder}
              glide={glide === "ladder"}
            />
            <div
              className="rv-tabs has-sliding-indicator"
              role="tablist"
              aria-label="Research record details"
              data-glide={glide === "tab" ? "on" : "off"}
              ref={tabsRef}
            >
              {tabs.map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  id={`rv-tab-${id}`}
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls={`rv-panel-${id}`}
                  tabIndex={tab === id ? 0 : -1}
                  onKeyDown={(event) => {
                    const order = tabs.map(([key]) => key as string);
                    const index = order.indexOf(id);
                    const next =
                      event.key === "ArrowRight"
                        ? order[(index + 1) % order.length]
                        : event.key === "ArrowLeft"
                          ? order[(index + order.length - 1) % order.length]
                          : event.key === "Home"
                            ? order[0]
                            : event.key === "End"
                              ? order[order.length - 1]
                              : null;
                    if (next) {
                      event.preventDefault();
                      setGlide("tab");
                      setTab(next);
                      document.getElementById(`rv-tab-${next}`)?.focus();
                    }
                  }}
                  onClick={() => {
                    setGlide("tab");
                    setTab(id);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            {/* All three panels stay mounted, so every tab's aria-controls
                names a real panel; only the chosen one is shown. */}
            <div
              className="rv-tab-panel"
              id="rv-panel-scope"
              role="tabpanel"
              aria-labelledby="rv-tab-scope"
              hidden={tab !== "scope"}
            >
              <div className="rv-scope-heading">
                <h4>
                  {match.applicable.length
                    ? "Findings for this scope"
                    : "No applicable verdict for this scope"}
                </h4>
                <p>
                  Reviewer findings remain attributed and dated. A benchmark
                  name, an older version or a related implementation does not
                  confer a verdict.
                </p>
              </div>
              {match.applicable.map((review) => (
                <ReviewProof
                  key={review.id}
                  review={review}
                  n={numbers.get(review.id)}
                />
              ))}
              {!match.applicable.length && (
                <div className="rv-no-verdict">
                  <span>Unreviewed for this scope</span>
                  <p>
                    {related.length
                      ? "Related findings are retained below for context. They do not certify this version."
                      : "No scoped independent review is linked to this research record. This is an explicit evidence gap."}
                  </p>
                </div>
              )}
              {related.map((item) => (
                <ReviewProof
                  key={`${item.review.id}-${item.relation}`}
                  review={item.review}
                  related
                  relation={relations.get(item.review.id)}
                  rationale={item.rationale}
                  n={numbers.get(item.review.id)}
                />
              ))}
              <div className="rv-boundary-note">
                No benchmark values are created from review verdicts.
                Source-reported scores and reviewer assessments remain separate
                records.
              </div>
            </div>
            <div
              className="rv-tab-panel"
              id="rv-panel-lineage"
              role="tabpanel"
              aria-labelledby="rv-tab-lineage"
              hidden={tab !== "lineage"}
            >
              <IdentityPanel record={selected} shown={tab === "lineage"} />
            </div>
            <div
              className="rv-tab-panel"
              id="rv-panel-plan"
              role="tabpanel"
              aria-labelledby="rv-tab-plan"
              hidden={tab !== "plan"}
            >
              <PlanPanel record={selected} shown={tab === "plan"} />
            </div>
            {/* Mounted from the start and filled later, so the export's
                confirmation is announced. */}
            <p className="rv-export-notice" role="status">
              {notice}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
