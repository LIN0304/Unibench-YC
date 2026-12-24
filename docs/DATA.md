# Data contract and provenance

UniBench uses the complete original **Frontier Benchmark Atlas** research snapshot dated **2026-09-06**. Its 527 rows represent typed catalog records, including benchmark families, versions, tracks, implementations, suites, indices, and provider-only evaluations. They are not 527 independent benchmark families.

## Preserved original source

The app imports `data/raw/atlas.json`. Its original collections contain 527 benchmark records, 288 release/report benchmark mentions, 15 release/report groups, 27 source hubs, original summary statistics, and 12 research limitations. The recovered HTML, machine-readable integrity proof, and reproducible extraction script are described in `research/source-recovery.md`.

Each benchmark retains its original ID, name, family, version or track, category, entity kind, source URLs, discovery platform, verification status, availability, notes, checked date, release-appearance count, and release names. Empty strings remain empty. The original crosswalk retains reported labels, source URLs, conditions, source sections, target catalog IDs, and the author's link-relation qualification.

The original `release_appearances` field counts crosswalk **mentions**, including multiple conditions within the same report. It does not count distinct reports. For example, Humanity's Last Exam — Full has 11 captured mentions across 7 distinct reports. Distinct report counts require deduplication by the crosswalk's `release` field.

There are 446 distinct nonempty benchmark-reference URLs across 461 records. The other 66 records are explicitly report-only. A report-only row can have an evidence-report URL without an independent benchmark-reference URL.

## Ontology annotations

`src/data/ontology.ts` defines the navigation domains, capability leaves, independent facets, and comparison conditions. `src/data/classify.ts` adds inferred annotations to original records without replacing their raw source fields. `src/lib/catalog.ts` combines them for search, filtering, comparison, inspection, and export.

Original categories sometimes describe the source collection broadly. For example, the original Vals AIME row is categorized as professional/agentic. The ontology can assign mathematics based on a recognizable identity while keeping the original category available. Assignments show their inference status and rationale; they are not new claims of task execution or independent benchmark verification.

One record may belong to several domains and capabilities. Domain coverage counts therefore overlap. Summing overlapping bars or capability counts can exceed the number of filtered records. A primary-domain view supplies a partition when a non-overlapping distribution is required.

Report-chart drill-downs preserve the current cohort as a set of original catalog IDs before applying the clicked report and domain. This prevents replacing a domain or report filter from expanding the selected slice beyond the count shown in the chart. The URL's `cohort` field contains comma-separated IDs; an empty field means unrestricted, while the nonempty `none` sentinel preserves a cohort with zero records. All remaining filters still combine by intersection.

## What comparison means

The snapshot contains **no numeric model-performance scores**. Release crosswalks state that reports mention evaluations; they do not contain standardized score observations. Every chart of records, categories, or release coverage displays catalog counts. A zero in those charts means zero matching catalog records under the selected query, not zero model capability.

Release/report comparisons retain tool/no-tool, version, subset, budget, and report qualifications where the source provided them. Different labels or matched benchmark names do not establish numerical comparability. `comparisonDimensions` defines the identity, metric, scorer, protocol, agent scaffold, tool policy, budget, sampling, environment, and population conditions required for future performance data. Missing conditions remain unknown.

## Evidence and freshness

Original statuses are `page-retrieved` (375), `search-indexed-primary` (80), `source-linked` (6), and `report-only` (66). These describe the original research snapshot. They do not assert that links were rechecked today, that the code or tasks are fully open, that a model score was reproduced, or that a benchmark passed a security review.

The dashboard is an offline source snapshot with links to primary or reporting evidence. There is no background data refresh. A new snapshot should preserve source dates and original records, rerun extraction and tests, and document additions, removals, identity changes, and protocol changes.

## Exports and validation

Filtered JSON exports include the selected annotated records, their original source fields, linked release mentions, a snapshot date, export time, and explicit classification/score notices. CSV exports include record identity, family, version, kind, source, ontology assignments, evidence state, reference/evidence URLs, and checked date. External links accept only HTTP(S) URLs; spreadsheet exports protect formula-like text.

Run `cargo run --release -p unibench -- recover-catalog` to validate all original record IDs, counts, crosswalk references, URL schemes, report-only status, and reference counts. Run `npm test` for catalog integrity, ontology membership, composed filtering, coverage semantics, missing-data behavior, safe links, and export behavior. Browser interaction and responsive-layout verification are a separate check and cannot be inferred from these data tests.
