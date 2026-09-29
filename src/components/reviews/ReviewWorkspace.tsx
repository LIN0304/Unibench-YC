import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import { CountValue } from "../CountValue";
import { benchmarks, downloadFile, safeUrl } from "../../lib/catalog";
import {
  motionToken,
  prefersReducedMotion,
  useSlidingIndicator,
} from "../../lib/motion";
import { DIRECTORY_ROWS, useFlip } from "../../lib/flip";
import {
  benchmarkReviews,
  catalogIdsForResearchRecord,
  researchRecords,
  researchMetadata,
  researchPrimarySources,
  methodMetadata,
  reviewVerdictLabels,
  reviewsForResearchRecord,
  reviewsForBenchmark,
  type BenchmarkReview,
  type ResearchRecord,
} from "../../lib/benchmarkReviews";
import sourceRegistry from "../../../data/live/source-registry.json";
import "./reviews.css";

const label = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  const result = value.replaceAll("_", " ").replaceAll("-", " ");
  return result.charAt(0).toUpperCase() + result.slice(1);
};
const pageSize = 16;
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
const stateLabel = (id: string) => {
  const match = matches.get(id)!;
  return match.status === "reviewed"
    ? match.applicable
        .map((review) => `Epoch: ${reviewVerdictLabels[review.verdict]}`)
        .join(" · ")
    : match.status === "related-review"
      ? "Related review · scope differs"
      : "No applicable review";
};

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

function ReviewProof({
  review,
  related = false,
  rationale,
}: {
  review: BenchmarkReview;
  related?: boolean;
  rationale?: string;
}) {
  return (
    <article
      className={`rv-proof ${related ? "is-related" : "is-applicable"}`}
      data-review-id={review.id}
      data-applicability={related ? "related" : "applicable"}
    >
      <div className="rv-proof-top">
        <span className={`rv-verdict is-${review.verdict}`}>
          Epoch: {reviewVerdictLabels[review.verdict]}
        </span>
        <span>{related ? "RELATED CONTEXT" : "APPLICABLE SCOPE"}</span>
      </div>
      <h4>{review.benchmarkName}</h4>
      <p className="rv-scope-note">
        {related
          ? "This finding is not inherited by the selected version."
          : "This attributed finding applies to the review target shown here."}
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
          <dd>{review.reviewedAt}</dd>
        </div>
        <div>
          <dt>Scope</dt>
          <dd>{review.benchmarkVersion || "Version not established"}</dd>
        </div>
        <div>
          <dt>Source checked (UTC)</dt>
          <dd>{review.checkedAt.slice(0, 10)}</dd>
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
      <details className="rv-capture">
        <summary>Inspect retained source proof</summary>
        <blockquote>{review.evidence.quote}</blockquote>
        <SourceLink href={review.evidence.sourceUrl}>Quoted source</SourceLink>
        <dl>
          <dt>Retained representation</dt>
          <dd>{review.evidence.rawPath}</dd>
          <dt>SHA-256 of retained bytes</dt>
          <dd>{review.evidence.sha256}</dd>
        </dl>
      </details>
    </article>
  );
}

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
      <div className="rv-section-label">03 / DECISION BOUNDARY</div>
      <h3 id="rv-plan-title">A proposal you can inspect.</h3>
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
          {busy ? "Checking constraints…" : "Check local review plan"}
          <ArrowRight size={16} />
        </button>
        <a href="/api/advisory/contracts" target="_blank" rel="noreferrer">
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
              ? "PROPOSAL / NOT EXECUTION"
              : "ABSTAINED / NO ELIGIBLE OPTION"}
          </span>
          <h4>
            {result.status === "proposed"
              ? "Local evidence review is eligible."
              : "The current constraints leave no eligible option."}
          </h4>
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
          <details>
            <summary>Inspect the full decision record</summary>
            <pre>{JSON.stringify(result, null, 2)}</pre>
          </details>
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
      <span className="rv-section-label">04 / EXACT RECORD CHECK</span>
      <h3 id="rv-check-title">Inspect the recorded fact.</h3>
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
        {busy ? "Inspecting record…" : "Inspect exact record"}
        <ArrowRight size={16} />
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
          <h4>
            {choice === "supported"
              ? "The recorded field agrees."
              : choice === "contradicted"
                ? "The recorded field differs."
                : choice === "insufficient_evidence"
                  ? "The recorded metadata is insufficient."
                  : choice
                    ? `Recorded source role: ${label(choice)}`
                    : "No inspection result is available."}
          </h4>
          <p>
            This result concerns the selected repository record only. No
            independent review verdict, permission, or score is created.
          </p>
          <details>
            <summary>Inspect the exact check record</summary>
            <pre>{JSON.stringify(result, null, 2)}</pre>
          </details>
        </div>
      )}
    </section>
  );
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
    return [
      "verified",
      "flawed",
      "not-enough-information",
      "related-review",
      "unreviewed",
    ].includes(value)
      ? value
      : "";
  });
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState("scope");
  const requestedId = new URLSearchParams(location.search).get("review");
  const invalidLink =
    requestedId && !researchRecords.some((record) => record.id === requestedId);
  const selected =
    researchRecords.find((record) => record.id === selectedId) ||
    researchRecords[0];
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const restore = () => {
      setSelectedId(initialRecord());
      setTab("scope");
      const params = new URLSearchParams(location.search);
      setQuery(params.get("reviewQuery") || "");
      const nextCategory = params.get("reviewCategory") || "";
      setCategory(categories.includes(nextCategory) ? nextCategory : "");
      const nextKind = params.get("reviewKind") || "";
      setKind(kinds.includes(nextKind) ? nextKind : "");
      const nextReview = params.get("reviewState") || "";
      setReviewFilter(
        [
          "verified",
          "flawed",
          "not-enough-information",
          "related-review",
          "unreviewed",
        ].includes(nextReview)
          ? nextReview
          : "",
      );
      setPage(0);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const select = (id: string) => {
    setSelectedId(id);
    setTab("scope");
    setNotice("");
    const params = new URLSearchParams(location.search);
    params.set("review", id);
    if (id !== selectedId || params.get("review") !== requestedId)
      history.pushState(
        null,
        "",
        `${location.pathname}?${params}${location.hash}`,
      );
    if (window.matchMedia("(max-width: 980px)").matches) {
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
  const primaryCapture = researchPrimarySources.find(
    (source) => source.researchRecordId === selected.id,
  );
  const liveSource = primaryCapture
    ? sourceRegistry.sources.find((source) => source.url === primaryCapture.url)
    : undefined;
  const filtered = useMemo(
    () =>
      researchRecords.filter((record) => {
        const match = matches.get(record.id)!;
        const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
        const text =
          `${record.name} ${record.family_id} ${record.category} ${record.version_scope} ${record.notes}`.toLowerCase();
        return (
          (!category || record.category === category) &&
          (!kind || record.entity_kind === kind) &&
          (!reviewFilter ||
            (reviewFilter === "related-review" || reviewFilter === "unreviewed"
              ? match.status === reviewFilter
              : match.applicable.some(
                  (review) => review.verdict === reviewFilter,
                ))) &&
          terms.every((term) => text.includes(term))
        );
      }),
    [query, category, kind, reviewFilter],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(
    safePage * pageSize,
    (safePage + 1) * pageSize,
  );
  // A filter or page change keeps each record's identity: rows that stay
  // glide to their new place, arriving rows fade in (Taste: keyed reorder).
  useFlip(
    recordsRef,
    visible.map((record) => record.id).join("|"),
    DIRECTORY_ROWS,
  );
  // One slab slides between the dossier tabs instead of each tab lighting
  // up, and one fill between the featured trails when the selection moves
  // from one to another.
  useSlidingIndicator(featuredRef, '[aria-pressed="true"]', selectedId);
  useSlidingIndicator(
    tabsRef,
    '[aria-selected="true"]',
    `${selectedId}:${tab}`,
  );
  // Opening another record discloses its dossier from the seam it came
  // through: the directory's edge on wide screens. On one column the page
  // already travels down to it, so there it only fades up. The new record
  // is readable at once; only its arrival moves.
  const disclosure = useRef<Animation | null>(null);
  const disclosedId = useRef(selectedId);
  useLayoutEffect(() => {
    const panel = inspectorRef.current;
    if (disclosedId.current === selectedId) return;
    disclosedId.current = selectedId;
    // A selection that interrupts a disclosure continues from what is shown
    // now rather than dipping back (latest selection wins).
    const shown =
      panel && disclosure.current?.playState === "running"
        ? getComputedStyle(panel)
        : null;
    const from = {
      opacity: shown ? shown.opacity : "0.35",
      transform: shown ? shown.transform : "translateX(-14px)",
    };
    disclosure.current?.cancel();
    disclosure.current = null;
    if (!panel || prefersReducedMotion() || typeof panel.animate !== "function")
      return;
    const wide = window.matchMedia("(min-width: 981px)").matches;
    disclosure.current = panel.animate(
      wide
        ? [from, { opacity: 1, transform: "none" }]
        : [{ opacity: from.opacity }, { opacity: 1 }],
      {
        duration: 240,
        easing: motionToken("--ease-enter", "cubic-bezier(0.05, 0.7, 0.1, 1)"),
      },
    );
  }, [selectedId]);
  useEffect(() => () => disclosure.current?.cancel(), []);
  const match = matches.get(selected.id)!;
  const siblings = researchRecords.filter(
    (record) =>
      record.family_id === selected.family_id && record.id !== selected.id,
  );
  const catalogIds = catalogIdsForResearchRecord(selected.id);
  const related = match.related.filter(
    (item) => !match.applicable.some((review) => review.id === item.review.id),
  );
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
  return (
    <div className="review-workspace" data-testid="review-workspace">
      <header className="rv-intro">
        <div>
          <span className="rv-section-label">UNIBENCH / EVIDENCE REVIEW</span>
          <h2>Trust has a version.</h2>
          <p>
            Find a benchmark. Check its version. Read the evidence behind the
            verdict.
          </p>
        </div>
        <div className="rv-inventory">
          <div>
            <CountValue as="strong" value={researchRecords.length} />
            <span>RESEARCH RECORDS</span>
          </div>
          <div>
            <CountValue as="strong" value={benchmarkReviews.length} />
            <span>SCOPED REVIEWS</span>
          </div>
          <p>
            Benchmarks, implementations and discovery leads — each with its own
            source and scope.
          </p>
        </div>
      </header>
      <div className="rv-legend" aria-label="Review verdict meanings">
        <strong>EPOCH REVIEW LABELS</strong>
        <span>
          <i className="rv-dot is-verified" />
          Verified{" "}
          <b>
            {
              benchmarkReviews.filter((review) => review.verdict === "verified")
                .length
            }
          </b>
          <small>Within the reviewed scope</small>
        </span>
        <span>
          <i className="rv-dot is-flawed" />
          Flawed{" "}
          <b>
            {
              benchmarkReviews.filter((review) => review.verdict === "flawed")
                .length
            }
          </b>
          <small>Material concerns identified</small>
        </span>
        <span>
          <i className="rv-dot is-not-enough-information" />
          Not enough information{" "}
          <b>
            {
              benchmarkReviews.filter(
                (review) => review.verdict === "not-enough-information",
              ).length
            }
          </b>
          <small>Assessment unresolved</small>
        </span>
      </div>
      <details className="rv-method">
        <summary>What these labels mean</summary>
        <p>{methodMetadata.summary}</p>
        <dl>
          {Object.entries(methodMetadata.verdictDefinitions).map(
            ([verdict, meaning]) => (
              <div key={verdict}>
                <dt>
                  {
                    reviewVerdictLabels[
                      verdict as keyof typeof reviewVerdictLabels
                    ]
                  }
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
          Research seed: {researchMetadata.researchAsOf}. Review methodology
          captured: {methodMetadata.checkedAt.slice(0, 10)} UTC.
        </p>
      </details>
      <div
        className="rv-featured has-sliding-indicator"
        aria-label="Featured research records"
        ref={featuredRef}
      >
        {["weirdml-v2", "weirdml-v3", "cua-bench"].map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => select(id)}
            aria-pressed={selectedId === id}
          >
            {researchRecords.find((record) => record.id === id)?.name || id}
            <ArrowRight size={14} />
          </button>
        ))}
        <span>START WITH A RESEARCH TRAIL</span>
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
        <section className="rv-browser" aria-label="Research registry">
          <div className="rv-browser-head">
            <span className="rv-section-label">01 / RESEARCH DIRECTORY</span>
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
          <div className="rv-filters">
            <label>
              Category
              <select
                aria-label="Research category"
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value);
                  setPage(0);
                }}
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
                onChange={(event) => {
                  setKind(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">All kinds</option>
                {kinds.map((value) => (
                  <option key={value} value={value}>
                    {label(value)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Review scope
              <select
                aria-label="Review applicability"
                value={reviewFilter}
                onChange={(event) => {
                  setReviewFilter(event.target.value);
                  setPage(0);
                }}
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
          <div className="rv-records" ref={recordsRef}>
            {visible.map((record) => (
              <button
                type="button"
                className={`rv-record ${record.id === selectedId ? "is-selected" : ""}`}
                key={record.id}
                onClick={() => select(record.id)}
                aria-pressed={record.id === selectedId}
                data-research-id={record.id}
                data-row-key={record.id}
              >
                <span className="rv-record-kind">
                  {label(record.entity_kind)}
                  <span>{record.version_scope}</span>
                </span>
                <strong>{record.name}</strong>
                <span className="rv-record-category">{record.category}</span>
                <span
                  className={`rv-record-review is-${matches.get(record.id)!.status}`}
                >
                  {record.id === selectedId && (
                    <Check size={12} aria-hidden="true" />
                  )}
                  {stateLabel(record.id)}
                </span>
              </button>
            ))}
          </div>
          {!filtered.length && (
            <div className="rv-empty">
              <h3>No records match these filters.</h3>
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
              <ChevronLeft size={16} />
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
              <ChevronRight size={16} />
            </button>
          </div>
        </section>
        {!selectedId ? (
          <section
            className="rv-inspector rv-context-inspector"
            data-testid="catalog-review-context"
          >
            <span className="rv-section-label">
              EXACT IDENTITY / RESEARCH CONTEXT
            </span>
            <h3>
              {catalogRecord?.name ||
                (catalogContext
                  ? "Unknown catalog identity"
                  : "Unknown research identity")}
            </h3>
            <p>{catalogContext || requestedId}</p>
            <p>
              No exact research record is selected. Choose a record from the
              directory to inspect its own scope and source evidence.
            </p>
            {catalogReview.applicable.map((review) => (
              <ReviewProof key={review.id} review={review} />
            ))}
            {catalogReview.related.map((item) => (
              <ReviewProof
                key={item.review.id}
                review={item.review}
                related
                rationale={item.rationale}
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
          >
            <header className="rv-dossier-head">
              <div>
                <span className="rv-section-label">
                  02 / {label(selected.entity_kind).toUpperCase()}
                </span>
                <h3 id="rv-record-title">{selected.name}</h3>
                <p>Version / scope: {selected.version_scope || "Unresolved"}</p>
              </div>
              <button
                type="button"
                aria-label="Export selected research record"
                onClick={exportRecord}
              >
                <ArrowDownToLine size={16} />
                <span>Export record</span>
              </button>
            </header>
            <div className="rv-dossier-status">
              <span>{stateLabel(selected.id)}</span>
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
                  <ArrowUpRight size={14} />
                </a>
              ))}
            </div>
            <p className="rv-reference-role">
              Reference role: {label(selected.reference_role || "Unresolved")}.
              Discovery leads and reviewer pages remain distinct from benchmark
              primary sources.
            </p>
            {siblings.length > 0 && (
              <div className="rv-siblings">
                <span>SAME FAMILY / SEPARATE SCOPE</span>
                {siblings.map((record) => (
                  <button
                    type="button"
                    key={record.id}
                    onClick={() => select(record.id)}
                  >
                    {record.name}
                    <ArrowRight size={13} />
                  </button>
                ))}
              </div>
            )}
            <div
              className="rv-tabs has-sliding-indicator"
              role="tablist"
              aria-label="Research record details"
              ref={tabsRef}
            >
              {[
                ["scope", "Review scope"],
                ["lineage", "Identity & sources"],
                ["plan", "Local review plan"],
              ].map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  id={`rv-tab-${id}`}
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls={`rv-panel-${id}`}
                  tabIndex={tab === id ? 0 : -1}
                  onKeyDown={(event) => {
                    const order = ["scope", "lineage", "plan"];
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
                      setTab(next);
                      document.getElementById(`rv-tab-${next}`)?.focus();
                    }
                  }}
                  onClick={() => setTab(id)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div
              className="rv-tab-panel"
              id={`rv-panel-${tab}`}
              role="tabpanel"
              aria-labelledby={`rv-tab-${tab}`}
            >
              {tab === "scope" && (
                <>
                  <div className="rv-scope-heading">
                    <h4>
                      {match.applicable.length
                        ? "Findings for this scope"
                        : "No applicable verdict for this scope"}
                    </h4>
                    <p>
                      Reviewer findings remain attributed and dated. A benchmark
                      name, an older version or a related implementation does
                      not confer a verdict.
                    </p>
                  </div>
                  {match.applicable.map((review) => (
                    <ReviewProof key={review.id} review={review} />
                  ))}
                  {!match.applicable.length && (
                    <div className="rv-no-verdict">
                      <span>UNREVIEWED FOR THIS SCOPE</span>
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
                      rationale={item.rationale}
                    />
                  ))}
                  <div className="rv-boundary-note">
                    No benchmark values are created from review verdicts.
                    Source-reported scores and reviewer assessments remain
                    separate records.
                  </div>
                </>
              )}
              {tab === "lineage" && (
                <>
                  {primaryCapture && (
                    <article className="rv-primary-capture">
                      <span className="rv-section-label">
                        RETAINED PRIMARY PAGE
                      </span>
                      <h4>{primaryCapture.name}</h4>
                      <p>{primaryCapture.notes}</p>
                      <dl className="rv-facts">
                        <div>
                          <dt>Source checked (UTC)</dt>
                          <dd>{primaryCapture.checkedAt.slice(0, 10)}</dd>
                        </div>
                        <div>
                          <dt>Captured version / scope</dt>
                          <dd>{primaryCapture.version}</dd>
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
                            <ArrowUpRight size={14} />
                          </a>
                        )}
                      </div>
                      <details className="rv-capture">
                        <summary>Inspect primary capture proof</summary>
                        <blockquote>{primaryCapture.evidence.quote}</blockquote>
                        <dl>
                          <dt>Retained representation</dt>
                          <dd>{primaryCapture.evidence.rawPath}</dd>
                          <dt>SHA-256</dt>
                          <dd>{primaryCapture.evidence.sha256}</dd>
                        </dl>
                      </details>
                      <p>
                        Monitoring detects source changes. It does not import
                        scores or grant a review verdict.
                      </p>
                    </article>
                  )}
                  <h4 className="rv-subtitle">Follow the identity.</h4>
                  <ol className="rv-lineage">
                    <li>
                      <span>FAMILY</span>
                      <strong>{selected.family_id}</strong>
                      <small>
                        Groups related releases; does not carry a family-level
                        score.
                      </small>
                    </li>
                    <li>
                      <span>VERSION / SCOPE</span>
                      <strong>{selected.version_scope || "Unresolved"}</strong>
                      <small>
                        Review applicability stops at this boundary.
                      </small>
                    </li>
                    <li>
                      <span>ENTITY KIND</span>
                      <strong>{label(selected.entity_kind)}</strong>
                      <small>
                        Implementations, aggregates and discovery leads remain
                        distinct.
                      </small>
                    </li>
                    <li>
                      <span>PROPOSED CAPABILITY CATEGORY</span>
                      <strong>{selected.category}</strong>
                      <small>{label(selected.capability_mapping_status)}</small>
                    </li>
                  </ol>
                  <h4 className="rv-subtitle">Original research seed state</h4>
                  <dl className="rv-status-ledger">
                    {[
                      ["Research depth", selected.research_status],
                      ["Research checked", selected.research_checked_on],
                      ["Source activation", selected.source_activation_status],
                      ["Score import", selected.score_import_status],
                      ["Reproduction", selected.reproduction_status],
                      [
                        "Access and license",
                        selected.access_and_license_status,
                      ],
                      [
                        "Frontier discrimination",
                        selected.frontier_discrimination_status,
                      ],
                      [
                        "Adapter implementation",
                        selected.adapter_implementation_status,
                      ],
                    ].map(([name, value]) => (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>{value ? label(value) : "Not established"}</dd>
                      </div>
                    ))}
                  </dl>
                  {selected.x_announcements.length > 0 && (
                    <div className="rv-announcements">
                      <h4>Discovery trail</h4>
                      {selected.x_announcements.map((url, index) => (
                        <SourceLink key={url} href={url}>
                          Announcement {index + 1}
                        </SourceLink>
                      ))}
                      <p>
                        Announcements are discovery references. They do not
                        replace the primary source.
                      </p>
                    </div>
                  )}
                  <details className="rv-original-record">
                    <summary>Inspect original research record</summary>
                    <pre>{JSON.stringify(selected, null, 2)}</pre>
                  </details>
                </>
              )}
              {tab === "plan" && (
                <div key={selected.id}>
                  <LocalReviewPlan record={selected} />
                  <StructuredRecordCheck record={selected} />
                </div>
              )}
            </div>
            {notice && (
              <p className="rv-export-notice" role="status">
                {notice}
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
