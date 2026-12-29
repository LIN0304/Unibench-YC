"""Source-backed release discovery must not manufacture benchmark identities."""
import hashlib
import json
from pathlib import Path
import unittest

from backend.pricing import PriceDocument
from backend.sources import load_sources

ROOT = Path(__file__).resolve().parents[1]
NEW_MODELS = {
    'gemini-3-8-live': ('2026-09-15', 'Gemini 3.8 Live'),
    'gemini-3-8-live-extended-thinking': ('2026-09-15', 'Gemini 3.8 Live Extended Thinking'),
    'qwen3-8-omni-flash': ('2026-09-18', 'qwen3.8-omni-flash'),
    'qwen3-8-livetranslate-flash-realtime': ('2026-09-17', 'qwen3.8-livetranslate-flash-realtime'),
    'qwen-mt-uni': ('2026-09-16', 'qwen-mt-uni'),
    'happyoyster-1-0-adventure': ('2026-09-18', 'happyoyster-1.0-adventure'),
}


class ReleaseRegistryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.registry = json.loads((ROOT / 'data/frontier/registry.json').read_text())
        cls.entries = {entry['id']: entry for entry in cls.registry['models']}

    def test_new_releases_retain_official_capture_hashes_and_correct_source_dates(self):
        for identifier, (day, label) in NEW_MODELS.items():
            with self.subTest(identifier=identifier):
                row = self.entries[identifier]
                path = ROOT / row['rawPath']
                meta = json.loads(path.with_suffix('.meta.json').read_text())
                content = path.read_bytes()
                self.assertEqual(hashlib.sha256(content).hexdigest(), row['sha256'])
                self.assertEqual(meta['sha256'], row['sha256'])
                self.assertEqual(meta['retrievedAt'], row['verifiedAt'])
                self.assertEqual(meta['url'], row['sourceUrl'])
                self.assertEqual(meta['httpStatus'], 200)
                self.assertEqual(row['releasedAt'], day)
                document = PriceDocument()
                document.feed(content.decode())
                if row['provider'] == 'Google':
                    self.assertIn('Sep 15, 2026', document.text)
                    self.assertIn('Updated September 17, 2026', document.text)
                    self.assertIn(label, document.text)
                else:
                    section = document.text.split(f'2026年9月{int(day[-2:])}日', 1)[1].split('2026年', 1)[0]
                    self.assertIn(label, section)

    def test_unimported_releases_have_no_fake_scores_or_inherited_billing(self):
        datasets = [json.loads(path.read_text()) for path in (ROOT / 'data/scores').glob('*.json')]
        observations = [row for dataset in datasets for row in dataset['observations']]
        priced = {row['modelId'] for row in json.loads((ROOT / 'data/pricing/models.json').read_text())['models']}
        for identifier in NEW_MODELS:
            with self.subTest(identifier=identifier):
                row = self.entries[identifier]
                self.assertEqual(row['scoreModelIds'], [])
                self.assertNotIn(identifier, priced)
                self.assertFalse(any(observation['modelId'] == identifier for observation in observations))
                self.assertIn('No benchmark observations or billing rates are imported', row['notes'])

    def test_discovery_and_older_verification_dates_stay_separate(self):
        older = [row for row in self.registry['models'] if row['id'] not in NEW_MODELS]
        pinned_path = ROOT / 'data/frontier/raw/2026-09-12/registry-reviewed.json'
        pinned = json.loads(pinned_path.read_text())
        # The capture keeps the name a company had that day.
        then = {'SpaceXAI': 'SpaceXSI'}
        self.assertEqual(older, [{**row, 'provider': then.get(row['provider'], row['provider'])} for row in pinned['models']])
        historical_audit = json.loads((ROOT / 'data/frontier/freshness-audit.json').read_text())
        self.assertEqual(historical_audit['releaseRegistry']['path'], str(pinned_path.relative_to(ROOT)))
        self.assertEqual(historical_audit['releaseRegistry']['sha256'], hashlib.sha256(pinned_path.read_bytes()).hexdigest())
        self.assertEqual(historical_audit['releaseRegistry']['entries'], len(pinned['models']))
        self.assertTrue(older)
        self.assertTrue(all(row['verifiedAt'].startswith('2026-09-12') for row in older))
        self.assertEqual(self.registry['verifiedAt'], max(row['verifiedAt'] for row in self.registry['models']))
        self.assertIn('Mixed-date', self.registry['scope'])
        self.assertIn('not an exhaustive global model inventory', self.registry['scope'])

    def test_every_discovery_entry_is_bound_to_a_registered_fixed_source(self):
        sources, _, _ = load_sources(ROOT)
        for identifier in NEW_MODELS:
            row = self.entries[identifier]
            matches = [source for source in sources if source['kind'] == 'release' and identifier in source['relatedIds']]
            self.assertEqual(len(matches), 1)
            self.assertEqual(matches[0]['url'], row['sourceUrl'])


if __name__ == '__main__':
    unittest.main()
