# Extending UniBench

This guide covers the common additions: a model's benchmark scores, a release in Frontier discovery, a provider, a price and a dashboard workspace. For each one it lists what to change, in order.

Most additions touch more than one file. Each extension point is either a typed registry, so a missing entry is a type error, or is guarded by a test or by `npm run check:data`. When a check fails, it names the next file to change. Every path ends with:

```sh
npm run verify
npm run test:e2e
```

## A model's benchmark scores

A new report, such as a model card, release post or technical report, needs no code when its scores are in HTML tables. Write a release spec. [data/releases/README.md](../data/releases/README.md) covers the format and the steps:

1. Retain the snapshot and its `.meta.json` under `data/frontier/raw/<date>/`.
2. Run `unibench import-release --tables <snapshot>` to print the tables as the importer reads them.
3. Write `data/releases/<name>.json`, then run `unibench import-release --spec <spec>`.
4. Register any new provider (see [A provider](#a-provider)).
5. Run `npm run registry` and `npm run build:pulse`.
6. Raise the pinned observation totals that the release README lists.

The importer keeps every published cell as it is, reports any cell it cannot read by row and column, and builds nothing until the whole spec checks out.

Some reports need judgement that a spec cannot record: paired values in one cell, scores given only in prose, or values read from a chart. Those need a dedicated importer. Model it on `import-deepseek`, which splits paired HLE cells, or on `import-frontier`, which pins chart transcriptions to image hashes. Both are in `crates/unibench/src/pipeline/`. Record the review in [FRONTIER_SCORE_SOURCES.md](FRONTIER_SCORE_SOURCES.md) or [SCORE_SOURCES.md](SCORE_SOURCES.md).

Model identity follows the same rules in every importer:

- one `id` is one model or configuration in every dataset;
- harnesses, checkpoints and reasoning settings that a report keeps apart stay separate ids;
- an unknown date stays `null`.

## A release in Frontier discovery

Frontier discovery lists reviewed releases from `data/frontier/registry.json`. That file is separate from the score data.

1. Retain the release page under `data/frontier/raw/<date>/`, as for a report.
2. Add an entry to `models`, with these fields:
   - `id`, `name`, `provider`, `releasedAt`;
   - `status: "verified-release"`;
   - `sourceUrl` and `sourceTitle`;
   - `verifiedAt` (the retrieval time);
   - `scoreModelIds`;
   - `notes`;
   - `rawPath` and `sha256`;
   - optionally `releaseDateSourceUrl` and `releaseDateRawPath`, when the release date comes from another page.
3. `scoreModelIds` alone connects a release to score observations. List only exact model ids from `data/scores`. Leave it empty for a release with no imported scores: name similarity never attaches scores.
4. Each entry's `sourceUrl` becomes a fixed release source, and the Pulse page embeds the registry. Run `npm run registry` and `npm run build:pulse`.

[FRONTIER_INTEGRATION.md](FRONTIER_INTEGRATION.md) and [the Frontier workspace notes](../src/components/frontier/README.md) describe how releases and evidence meet.

## A provider

Every provider named in `data/scores`, `data/frontier/registry.json` and `data/pricing` needs an entry in `src/lib/providers.ts`. The entry holds a chart colour, and optionally a mark, a brand or initials.

1. Add `"<name as the data spells it>": { color: "#rrggbb" }`. Spellings of one company share one entry.
2. For artwork, put the SVG at `public/company-marks/<mark>.svg`, set `mark: "<mark>"`, and record it in `public/company-marks/provenance.json` under `assets`, with `id`, `url`, `sha256` and `bytes`. Without artwork, the mark shows `initials`, or by default the name's first two letters.
3. Copy the colour into the `PROVIDER` table of `public/continuum/integration.js`. The Pulse page is a static script with its own copy.

`tests/providers.test.ts` fails, naming the provider and the files that use it, until all three steps match.

## A price

Token prices are a reviewed baseline plus fixed official sources; [data/pricing/README.md](../data/pricing/README.md) covers both.

1. Add the reviewed rates to `data/pricing/models.json`.
2. Add the official page to `data/pricing/sources.json`, with `modelIds`, and with `pricedModelIds` for the API SKUs an adapter may update.
3. For live refresh, add a source-specific adapter to `crates/unibench/src/backend/pricing.rs` that validates names, tables, currency, token denominator and billing conditions before changing a rate.
4. Run `npm run registry` and `npm run build:pulse`: each pricing source joins the fixed source registry, and the Pulse page embeds prices.

Missing prices stay `null`, never zero, and no currency is converted.

## A dashboard workspace

The compiler leads you through most of these steps. Each table it checks is keyed by the list of views, so a missing entry is a type error.

1. **Route.** In `src/lib/routes.ts`, add the `?view=` name to `dashboardViews`; its position there is its place in route order. Then list the modules it renders, as paths under `src/`, in `viewModules`.
2. **Loader.** In `src/lib/workspaces.ts`, add a loader for each new module path. The workspace loads on demand, before the view switches. `vite.config.ts` reads `viewModules`, so it needs no change.
3. **Shell.** In `src/workspaceRegistry.tsx`:
   - Give it a `Workspace` entry. Required: `label`, `icon`, `description`, `layout` (`"catalog"` or `"instrument"`) and `compareTray` (whether the model comparison tray shows). Optional: `status`, `actions`, `pageClass`, `keepAlive`, `ownHeading`, `tabCount` and `badge`.
   - Place it in one of the `workspaceGroups`.
   - `tests/workspace-registry.test.ts` checks that the view is in exactly one group, with a unique label and a description.
4. **Mount.** In `src/App.tsx`, read the module from `workspaces["<path>"]`. Then add the view to `mounts`, with the props it needs from the shell.
5. **Styles.** Import the stylesheet in `src/dashboard.tsx`, with the other workspace sheets and before the dashboard's own layers. Import it only there, never from the workspace's own code: a sheet that loads with on-demand code would apply in load order, not in the dashboard's cascade. The build checks that the dashboard's sheets keep the order of `dashboard.tsx`.
6. **Tests.** Add unit tests for the workspace's data functions under `tests/`, and a browser test under `tests/e2e/` for its main path, keyboard use included.

The workspace data rules apply to every view: show the source of every value, keep missing values missing, and never average across benchmarks or reports.
