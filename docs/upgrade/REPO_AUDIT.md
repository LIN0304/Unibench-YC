# September 20 integration audit

This checkout is `/Users/raylin/Documents/ChatGPT/Unibench-astra`: React 19 / Vite / TypeScript with a standard-library Python loopback HTTP service. The research brief describes another historical FastAPI/SQLite layout; those paths are not assumed to exist here. All project files were untracked when work resumed. No unrelated files were reverted, no production system was changed, and no provider key was required.

| Surface | Inspected behavior | Implemented extension | Validation boundary |
| --- | --- | --- | --- |
| `src/App.tsx`, `src/components/home/` | Separate editorial home and dashboard routing | Recovered original Pulse runs at home and in Continuum studio, with exact session handoff | Later Frontier HTML preview unavailable; parity assessed against recovered Pulse only |
| `scripts/build-pulse-reference.py` | Immutable reference plus deterministic data adaptation | 1,812 original objects preserved, 2,022 current observations, 26 releases, exact source and pricing links | Generation does not reverify publisher facts |
| `data/raw/atlas.json`, `data/scores/` | 527 catalog identities; native protocol-specific observations | Kept unchanged; review data is a separate overlay | No synthetic score completion or reliability multiplier |
| `data/reviews/`, `src/lib/benchmarkReviews.ts` | New research input | 190 original records, 15 primary-source review findings, explicit applicable/related mappings | Research depth is not task reproduction or audit completeness |
| `src/components/reviews/` | New dashboard workspace | Registry filters, version/scope review, identity lineage, source proofs, local advisory plan | No prediction of real deployment quality |
| `backend/sources.py`, `backend/service.py` | Fixed-source fetcher, bounded jobs, SSE, official pricing adapters | 529 registered entries, review/research source scopes, 24-hour price freshness, local advisory routes | Polling detects bytes; it does not automatically parse every changing leaderboard |
| `backend/advisory.py` | No existing real routing/execution provider | Typed deterministic advisory proposals and structured evidence pilots | Jev disabled; external executor and paid experiments absent |
| Existing model/atlas/monitor workspaces | Evidence exploration and deterministic local scenarios | Preserved; benchmark inspector links to review scope | Scenario arithmetic is not measured latency, invoice cost or success probability |

## Owned additions

```
research/benchmark-upgrade/  Recovered original research inputs and hashes
data/reviews/                Immutable research seeds and dated primary-source overlay
src/lib/benchmarkReviews.ts  Explicit review applicability and identity helpers
src/components/reviews/      Benchmark intelligence workspace
backend/advisory.py          Read-only typed proposals and semantic baseline contracts
tests/test_advisory*.py      Pure and actual HTTP-boundary checks
docs/upgrade/                Audit, acceptance state and handoff
```

The local service is loopback-only and has no tenant accounts or production execution path. Multi-tenant deployment, live provider calibration, production promotion, canaries and execution rollback from the research brief are separate unimplemented deployment workstreams; they are not implied by a passing local build.
