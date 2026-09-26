# Original atlas recovery

The complete **Frontier Benchmark Atlas — September 6, 2026** was recovered from the user-referenced ChatGPT conversation `6a9ce0e4-ecf8-83ee-afbe-f020329a0463`, titled **Browse Frontier Benchmarks**.

The conversation reader returned no attachments and a truncated prose response. Local artifact discovery did not locate the requested September atlas. The original atlas was subsequently found as complete, visible HTML source in the user's existing Chrome session. It was transferred through a temporary form bound to `127.0.0.1`, parsed as inert HTML and JSON, and saved locally. The temporary receiver has been stopped.

The recovered files are:

- `data/raw/benchmark_atlas.original.html`: complete original interface source, including its embedded `atlas-data` JSON.
- `data/raw/atlas.json`: the parsed original JSON object; no benchmark records, report rows, or source notes were invented or replaced.
- `data/raw/source-recovery-verification.json`: artifact hashes, recovery method, exact counts, and validation results.
- `scripts/recover-catalog.py`: deterministic extraction and validation from the preserved HTML.

| Original collection | Recovered count |
| --- | ---: |
| Typed benchmark records | 527 |
| Release/report benchmark mentions | 288 |
| Model-release or evaluation-report groups | 15 |
| Source platforms/hubs | 27 |
| Original limitations | 12 |
| Distinct benchmark-reference URLs | 446 |
| Report-only records | 66 |

The benchmark IDs are exactly `B0001` through `B0527`. All 288 crosswalk rows point to recovered benchmark IDs. The raw record fields, including empty values, original categories, evidence status, retrieval dates, protocol caveats, and source notes, remain intact.

The SHA-256 of the preserved original HTML is `3fe7a49908535190f4f386889671f31351eddcbce9d3508b35c09f669f6e6edc`. Browser form transfer may normalize HTML line endings; this is a content recovery, not a claim of byte identity with the original downloadable file. Embedded JSON values are preserved.

The initial partial prose extraction was removed after complete recovery. It is not part of the app's dataset. No model scores were present in the original catalog, no benchmarks were executed during recovery, and inherited source-retrieval statuses were not promoted to current independent verification.

To reproduce the extraction and integrity checks from the original HTML, run `python3 scripts/recover-catalog.py` from the repository root. The script rejects missing catalog records, missing crosswalk or report collections, duplicate IDs, unresolved catalog references, unsafe URL schemes, and mismatches in the original reference/evidence counts.
