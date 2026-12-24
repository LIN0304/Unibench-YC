# Release specs

A release spec adds one retained official report, such as a model card, release post or technical report, to the score data without new code. `unibench import-release` reads every `data/releases/<name>.json` and writes `data/scores/<name>.json`, which the dashboard loads with every other score dataset. `npm run check:data` runs `unibench import-release --check`, which fails when a dataset no longer matches its spec.

The importer never infers, converts or combines values. Each published cell becomes one observation that keeps its text, its row and column labels, and its position in the table. A cell the spec marks as missing stays `null`.

## Add a report

1. **Retain the snapshot.** Save the page's HTML under `data/frontier/raw/<retrieval date>/<name>.html`:

   ```sh
   curl --fail --location --output data/frontier/raw/2026-12-16/example-card.html https://example.org/model-card
   sha256sum data/frontier/raw/2026-12-16/example-card.html
   ```

   Beside it, write `<name>.meta.json` with at least the page's address, the retrieval time with its time zone, and the SHA-256:

   ```json
   {
     "url": "https://example.org/model-card",
     "retrievedAt": "2026-12-16T09:30:00Z",
     "sha256": "<the sha256sum output>"
   }
   ```

   The existing snapshots also record `id`, `finalUrl`, `status`, `contentType`, `bytes` and `rawPath`; record them too. Keep the bytes as fetched: the spec is reviewed against them, and the importer refuses any other bytes. The importer reads the tables in the HTML as served. A page that builds its tables with JavaScript has none to read.

2. **List its tables.**

   ```sh
   cargo run --release -p unibench -- import-release --tables data/frontier/raw/2026-12-16/example-card.html
   ```

   This prints every table row as the importer reads it. Rows are numbered the same way in error messages and in each observation's `sourceRow`. Copy header cells and row labels from this output exactly.

3. **Write the spec** as `data/releases/<name>.json`. The file name names the dataset, so use lowercase letters and digits joined by single hyphens. See [Format](#format).

4. **Import and review.**

   ```sh
   cargo run --release -p unibench -- import-release --spec data/releases/<name>.json
   ```

   Read the new `data/scores/<name>.json` against the source: model identities, units, directions, domains and conditions.

5. **Regenerate what is derived from the score data.** Every dataset's source joins the fixed source registry, and the Pulse page embeds the scores. `npm run check:data` fails until both are rebuilt:

   ```sh
   npm run registry
   npm run build:pulse
   ```

6. **Update the pinned totals.** Several tests pin the total number of score observations on purpose, so no observation can disappear unnoticed. Raise each total by the new dataset's `observationCount` and `numericObservationCount` (recorded in its source). They are in:
   - `crates/unibench/tests/advisory.rs`;
   - `crates/unibench/tests/pulse_reference.rs`;
   - `tests/e2e/pulse-chapters.spec.ts`;
   - `tests/e2e/pulse-motion.spec.ts`;
   - `tests/e2e/journal.spec.ts`.

7. **Verify** with `npm run verify` and `npm run test:e2e`. Among other checks, the dashboard's tests require:
   - every provider to be registered in `src/lib/providers.ts` with a colour and, optionally, a mark (`tests/providers.test.ts`);
   - every dataset to agree with the others.

8. **Commit together:** the snapshot, its metadata, the spec, the dataset and the regenerated files.

## What stops an import

All of these checks run before anything is written, so a failing spec changes nothing:

- the snapshot's SHA-256 differs from `source.sha256` or from the SHA-256 in its metadata;
- the header row or a row label differs from the spec, or a row or column appears in only one of them;
- a cell does not match the value grammar, or does not fit its row's unit;
- the spec has a key the format does not define (so a misspelt key never passes as an omitted one);
- another dataset already has the source id or one of the benchmark ids;
- another dataset gives one of the model ids a different name, provider or release date (an unknown release date agrees with any);
- `data/scores/<name>.json` exists but was not built from this spec;
- in `--check` mode: a dataset differs from what its spec builds, or records a spec that no longer exists.

## Format

```json
{
  "schema": "unibench.release-spec.v1",
  "source": {
    "id": "aster-2-card-2026-01-02",
    "name": "Aster 2 model card",
    "kind": "official-model-card",
    "publishedAt": "2026-01-02",
    "notes": "The parameter table is not imported.",
    "snapshot": "data/frontier/raw/2026-01-03/aster-2-card.html",
    "sha256": "<64 lowercase hexadecimal digits>"
  },
  "models": [
    {
      "column": "Aster 2",
      "id": "aster-2",
      "name": "Aster 2",
      "provider": "Aster Labs",
      "releasedAt": "2026-01-02",
      "conditions": "Thinking mode; temperature=1.0. "
    },
    {
      "column": "Birch 1",
      "id": "birch-1",
      "name": "Birch 1",
      "provider": "Birch AI",
      "releasedAt": null
    },
    {
      "column": "Δ",
      "skip": "Difference between the two models, not a model."
    }
  ],
  "tables": [
    {
      "id": "main",
      "index": 1,
      "header": ["Benchmark", "Shots", "Aster 2", "Birch 1", "Δ"],
      "labelColumns": 2,
      "conditions": "Provider-run evaluation. ",
      "footnotes": ["*"],
      "rows": [
        { "label": "Params", "skip": "Parameter count, not a score." },
        { "label": "Quiz Bench (EM)", "domain": "knowledge" },
        {
          "label": "Puzzle Rate",
          "unit": "%",
          "conditions": "Share of puzzles solved."
        }
      ]
    }
  ]
}
```

The names above are fictional. `crates/unibench/tests/release_importer.rs` imports a table laid out the same way. It also contains a spec that reproduces the eight-harness table of the DeepSeek V4.1 Flash card exactly, record for record, as the dedicated DeepSeek importer writes it.

### `source`

| Key                | Meaning                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`               | Slug, unique among the sources of all datasets. It is part of every benchmark and observation id.                                          |
| `name`             | The report's name.                                                                                                                         |
| `kind`             | What the report is. The existing datasets use `official-model-card`, `official-model-report` and `provider release comparison table`.      |
| `publishedAt`      | Required. The publication date (`YYYY-MM-DD`) every observation records, or `null` when the source gives none. Never enter a guessed date. |
| `releaseSourceUrl` | Optional http(s) address of the release announcement, kept in the source record.                                                           |
| `notes`            | Optional prose: scope, exclusions and caveats.                                                                                             |
| `snapshot`         | The retained HTML, as a path under `data/`. Its metadata is the file beside it with the extension `.meta.json`.                            |
| `sha256`           | The SHA-256 of the snapshot bytes the spec was reviewed against, in lowercase hexadecimal.                                                 |

### `models`

Every column after the label columns needs an entry, either a model or a skipped column.

| Key          | Meaning                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `column`     | The header cell, exactly as `--tables` prints it.                                                                                            |
| `id`         | Slug. One id is one model across every dataset, so reuse an existing id only for the same model.                                             |
| `name`       | The model's display name.                                                                                                                    |
| `provider`   | The provider. A provider new to the data also needs an entry in `src/lib/providers.ts`.                                                      |
| `releasedAt` | Required. The release date, or `null` when it is unknown.                                                                                    |
| `conditions` | Optional text that starts the conditions of every cell in this column.                                                                       |
| `skip`       | Instead of the keys above: the reason a column is not a model, such as a difference column. A skipped column takes only `column` and `skip`. |

### `tables`

| Key            | Meaning                                                                                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Slug naming the table. It is part of benchmark ids, names and protocols.                                                                                                                                                                                                         |
| `index`        | The table's position among the snapshot's tables, counting from 0, as `--tables` numbers them.                                                                                                                                                                                   |
| `header`       | The header row, exactly.                                                                                                                                                                                                                                                         |
| `labelColumns` | Default 1. Any further label column, such as a shot count, is part of what a row measures. Its value joins the benchmark's id and name and every cell's conditions.                                                                                                              |
| `unit`         | Default `score`. With `%`, a cell may carry a percent sign and must lie between 0 and 100.                                                                                                                                                                                       |
| `direction`    | `higher` (the default) or `lower`: which direction is better.                                                                                                                                                                                                                    |
| `conditions`   | Text included in the conditions of every cell in the table.                                                                                                                                                                                                                      |
| `missing`      | Cells that mean "not reported". Default `["—", "–", "-"]`. An empty cell counts as missing only when this list includes `""`.                                                                                                                                                    |
| `footnotes`    | Trailing markers stripped from a value before it is read; the published text keeps them. Default none. List a marker only when it does not change what is measured: a marker that means a subset or a different setting needs a separate benchmark, which a spec cannot express. |
| `rows`         | Every row that has a value, in table order. Rows whose value cells are all empty, such as section headings, are passed over and are not listed.                                                                                                                                  |

### `rows`

| Key                 | Meaning                                                                                                                                                                                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`             | The row's first cell, exactly. A label may repeat when further label columns tell its rows apart.                                                                                                                                                                                            |
| `unit`, `direction` | Override the table's values for this row.                                                                                                                                                                                                                                                    |
| `domain`            | One of the 14 ontology domains in `src/data/ontology.ts`: coding, agents, reasoning, knowledge, science, multimodal, language, safety, professional, retrieval, efficiency, robotics, mathematics or creative. Default: the frontier importer's keyword rule, which falls back to knowledge. |
| `conditions`        | Text that ends the conditions of every cell in the row.                                                                                                                                                                                                                                      |
| `skip`              | Instead of the keys above: the reason a row is not a score, such as a parameter count. A skipped row takes only `label` and `skip`.                                                                                                                                                          |

### What a cell becomes

- **`value`**: footnote markers are stripped first; a missing marker then gives `null`. Anything else must be a number: an optional minus sign, digits, optional decimals and, in a `%` row only, an optional percent sign. Any other cell, such as `36.8 (39.1†)`, `1,402` or `~80`, stops the import and is reported by row and column. Such cells need a decision that a spec cannot record, so they need a dedicated importer (`import-deepseek` handles the card's paired HLE cells this way).
- **`displayValue`** (trimmed) and **`reportedCell`** keep the published text, including any footnote markers.
- **`conditions`**: `Source column: <column>. `, then the model's, the table's, the extra label columns' (`<header>: <cell>. `) and the row's conditions, in that order, with trailing spaces trimmed. End each fragment with `. ` or `; `.
- **`reportedModelLabel`**, **`reportedBenchmarkLabel`**, **`sourceTable`**, **`sourceRow`** and **`sourceColumn`** locate the cell in the source.
- **Identities**:
  - the benchmark id is the slug of the label, the extra label columns' values, the table id and the source id;
  - the benchmark is named `<label> · <extra label values> · <table id>`, with protocol `<source id> / <table id>`;
  - the observation id is the slug of the source id, the benchmark id and the model id.
- **`catalogIds`** link a benchmark to the benchmark catalog using the frontier importer's name matching, applied to the label without a trailing parenthetical.

A dataset lists:

- its source, with the snapshot's address and retrieval time, the spec's path and the observation counts;
- its models and benchmarks, sorted by id;
- its observations, in table, row and column order.

The output is deterministic: the same spec and snapshot always give the same bytes.
