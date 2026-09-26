#!/usr/bin/env python3
"""Validate and extract the original Frontier Benchmark Atlas data.

The source is parsed as inert HTML and JSON. Its JavaScript is never executed.
The checked-in HTML was recovered through visible browser source and a local form.
Use --html to validate and import an explicitly provided replacement HTML artifact.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

from pipeline_io import read_bounded, write_atomic

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'data' / 'raw'
HTML = RAW / 'benchmark_atlas.original.html'
MAX_BYTES = 4_000_000


def extract(source: str) -> dict:
    matches = re.findall(r'<script\s+id="atlas-data"\s+type="application/json">(.*?)</script>', source, re.S)
    if len(matches) != 1:
        raise ValueError(f'Expected one original atlas-data JSON block, got {len(matches)}')
    data = json.loads(matches[0])
    if not isinstance(data, dict):
        raise ValueError('Expected an atlas JSON object')
    benchmarks = data.get('benchmarks')
    if not isinstance(benchmarks, list) or len(benchmarks) != 527:
        count = len(benchmarks) if isinstance(benchmarks, list) else 'invalid collection'
        raise ValueError(f'Expected all 527 original records, got {count}')
    if not all(isinstance(row, dict) and isinstance(row.get('id'), str) for row in benchmarks):
        raise ValueError('Invalid benchmark record identity')
    ids = [row['id'] for row in benchmarks]
    if len(set(ids)) != len(ids):
        raise ValueError('Duplicate benchmark IDs in original artifact')
    expected_ids = {f'B{index:04d}' for index in range(1, 528)}
    if set(ids) != expected_ids:
        raise ValueError('Original ID sequence is incomplete')
    for collection, expected in {'crosswalk': 288, 'releases': 15, 'platforms': 27, 'limitations': 12}.items():
        if not isinstance(data.get(collection), list) or len(data[collection]) != expected:
            raise ValueError(f'Incomplete original {collection}: expected {expected}')
    for mention in data['crosswalk']:
        if mention['catalog_id'] not in expected_ids:
            raise ValueError(f'Unresolved crosswalk catalog ID: {mention["catalog_id"]}')
    if len({row['canonical_url'] for row in benchmarks if row['canonical_url']}) != 446:
        raise ValueError('Expected 446 distinct original benchmark reference URLs')
    if sum(row['verification_status'] == 'report-only' for row in benchmarks) != 66:
        raise ValueError('Expected 66 explicitly report-only records')
    for row in benchmarks:
        if not row['name'] or not row['family']:
            raise ValueError(f'Missing benchmark identity: {row["id"]}')
        for field in ('canonical_url', 'code_url', 'dataset_url', 'paper_url', 'evidence_url'):
            value = row.get(field)
            if value and not re.match(r'^https?://[^\s]+$', value):
                raise ValueError(f'Unexpected URL in {row["id"]}.{field}')
    return data


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument('--html', type=Path, default=HTML, help='Explicit original atlas HTML artifact to import')
    parser.add_argument('--check', action='store_true', help='Validate original HTML and compare extracted JSON without writing')
    options = parser.parse_args(argv)
    source = read_bounded(options.html, MAX_BYTES).decode('utf-8')
    data = extract(source)
    encoded = (json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode('utf-8')
    target = RAW / 'atlas.json'
    if options.check:
        if not target.is_file() or target.read_bytes() != encoded:
            raise ValueError('Catalog artifact does not match original HTML')
        print(json.dumps({'mode': 'checked', 'records': len(data['benchmarks']), 'source': str(options.html)}))
        return 0
    RAW.mkdir(parents=True, exist_ok=True)
    if options.html.resolve() != HTML.resolve():
        write_atomic(HTML, source.encode('utf-8'))
    write_atomic(target, encoded)
    summary = {
        'schemaVersion': 1,
        'status': 'complete-original-artifact-recovered',
        'sourceConversationId': '6a9ce0e4-ecf8-83ee-afbe-f020329a0463',
        'sourceConversationTitle': 'Browse Frontier Benchmarks',
        'sourceSnapshotDate': '2026-09-06',
        'recoveredOn': '2026-09-07',
        'originalHtml': 'data/raw/' + HTML.name,
        'originalHtmlSha256': hashlib.sha256(HTML.read_bytes()).hexdigest(),
        'originalHtmlBytes': HTML.stat().st_size,
        'extractedJson': 'data/raw/' + target.name,
        'extractedJsonSha256': hashlib.sha256(target.read_bytes()).hexdigest(),
        'benchmarkRecords': len(data['benchmarks']),
        'categories': dict(Counter(row['category'] for row in data['benchmarks'])),
        'kinds': dict(Counter(row['kind'] for row in data['benchmarks'])),
        'verificationStatuses': dict(Counter(row['verification_status'] for row in data['benchmarks'])),
        'topLevelKeys': list(data),
        'collectionCounts': {key: len(value) for key, value in data.items() if isinstance(value, list)},
        'modelScoresReproduced': False,
        'liveBenchmarkUrlsReverified': False,
        'integrityChecks': {
            'original527RecordSequenceComplete': True,
            'benchmarkIdsUnique': True,
            'crosswalk288RowsComplete': True,
            'allCrosswalkCatalogIdsResolved': True,
            'all15ReleasesAnd27PlatformsPresent': True,
            'all12OriginalLimitationsRetained': True,
            'allOriginalReferenceUrlsUseHttpOrHttps': True,
            'distinctReferenceUrlsMatch446': True,
            'reportOnlyCountMatches66': True,
        },
        'method': 'complete visible browser source transferred through a local-only form; embedded atlas-data parsed as JSON',
        'htmlLineEndingNote': 'Browser form transfer and text loading may normalize line endings; embedded JSON values are preserved.',
    }
    proof = RAW / 'source-recovery-verification.json'
    write_atomic(proof, (json.dumps(summary, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    print(json.dumps({'output': str(target), 'records': len(data['benchmarks']), 'collections': summary['collectionCounts'], 'originalHtmlSha256': summary['originalHtmlSha256']}))
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f'Catalog recovery failed: {error}', file=sys.stderr)
        raise SystemExit(1)
