import copy
import hashlib
import json
import re
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.pricing import parse_prices, money, condition_sources

RAW = ROOT / 'data/pricing/raw/2026-09-12'
SOURCES = {s['id']: s for s in json.loads((ROOT / 'data/pricing/sources.json').read_text())['sources']}
LEDGER = json.loads((ROOT / 'data/pricing/models.json').read_text())


def body(source_id):
    return (RAW / f'{source_id}.html').read_bytes()


def condition_docs(source, checked_at='2026-09-12T12:00:00+00:00'):
    return {d['url']: dict(body=body(d['id']), contentType='text/html', checkedAt=checked_at)
            for d in condition_sources(source)}


class PricingParserTests(unittest.TestCase):
    def run_adapter(self, source_id, content=None, ledger=None, docs=None):
        source = dict(SOURCES[source_id], checkedAt='2026-09-12T12:00:00+00:00')
        return parse_prices(source, content if content is not None else body(source_id), 'text/html', ledger or LEDGER,
                            condition_documents=condition_docs(source) if docs is None else docs)

    def test_entire_catalog_has_explicit_pricing_state_and_source(self):
        model_ids = set()
        for path in (ROOT / 'data/scores').glob('*.json'):
            model_ids.update(m['id'] for m in json.loads(path.read_text()).get('models', []))
        self.assertEqual(model_ids, {m['modelId'] for m in LEDGER['models']})
        self.assertEqual(len(model_ids), len(LEDGER['models']))
        for row in LEDGER['models']:
            source = SOURCES[row['sourceId']]
            self.assertIn(row['modelId'], source['modelIds'])
            self.assertEqual(row['sourceUrl'], source['url'])
            self.assertEqual(hashlib.sha256(body(source['id'])).hexdigest(), row['sha256'])
            self.assertEqual(source['expectedSha256'], row['sha256'])
            if row['priceStatus'] == 'verified':
                self.assertIsNotNone(row['input'])
                self.assertIsNotNone(row['output'])
                self.assertGreater(len(row['tiers']), 0)
            else:
                self.assertIsNone(row['input'])
                self.assertIsNone(row['cachedInput'])
                self.assertIsNone(row['output'])
            if '-harness-' in row['modelId']:
                self.assertEqual(row['pricingReferenceModelId'], 'deepseek-v4-1-flash')
                self.assertIsNone(row['input'])

    def test_every_source_can_confirm_its_complete_reviewed_snapshot(self):
        previous = copy.deepcopy(LEDGER)
        for source_id in SOURCES:
            with self.subTest(source_id=source_id):
                result = self.run_adapter(source_id)
                self.assertEqual(len(result['models']), len(LEDGER['models']))
                for before, after in zip(LEDGER['models'], result['models']):
                    for field in ('input', 'cachedInput', 'output', 'priceStatus'):
                        self.assertEqual(before[field], after[field])
                    self.assertEqual([{k: v for k, v in tier.items() if k != 'conditions'} for tier in before['tiers']],
                                     [{k: v for k, v in tier.items() if k != 'conditions'} for tier in after['tiers']])
        self.assertEqual(LEDGER, previous)

    def test_actual_openai_price_change_updates_normalized_rates_and_clears_stale(self):
        initial = copy.deepcopy(LEDGER)
        row = next(m for m in initial['models'] if m['modelId'] == 'gpt-6-astra')
        row['stale'] = True
        def double_prices(value):
            return re.sub(rb'\$(\d+(?:\.\d+)?)', lambda match: ('$' + format(float(match[1]) * 2, '.10g')).encode(), value)
        changed = double_prices(body('openai-api-pricing'))
        docs = condition_docs(SOURCES['openai-api-pricing'])
        for document in docs.values():
            document['body'] = double_prices(document['body'])
        result = self.run_adapter('openai-api-pricing', changed, initial, docs)
        updated = next(m for m in result['models'] if m['modelId'] == 'gpt-6-astra')
        self.assertEqual(updated['input'], 20)
        self.assertEqual(updated['output'], 100)
        self.assertFalse(updated['stale'])
        self.assertEqual(updated['freshness']['status'], 'fresh')
        self.assertEqual(updated['sha256'], hashlib.sha256(changed).hexdigest())
        self.assertTrue(row['stale'])
        self.assertEqual(row['input'], 10)

    def test_deepseek_alias_change_cannot_reprice_old_checkpoint(self):
        changed = body('deepseek-api-pricing').replace(b'DeepSeek-V4.1-Flash', b'DeepSeek-V4.2-Flash')
        with self.assertRaisesRegex(ValueError, 'different checkpoint'):
            self.run_adapter('deepseek-api-pricing', changed)

    def test_peak_and_off_peak_prices_preserve_billing_schedule(self):
        result = self.run_adapter('deepseek-api-pricing')
        row = next(m for m in result['models'] if m['modelId'] == 'deepseek-v4-1-flash')
        self.assertEqual([(t['input'], t['cachedInput'], t['output']) for t in row['tiers']], [(.3, .006, 1.2), (.15, .003, .6)])
        self.assertIn('Monday through Friday', row['conditions'])
        changed = body('deepseek-api-pricing').replace(b'01:00 - 04:00', b'00:00 - 04:00')
        with self.assertRaisesRegex(ValueError, 'billing conditions'):
            self.run_adapter('deepseek-api-pricing', changed)

    def test_current_deepseek_schedule_preserves_public_holiday_exception_and_rates(self):
        current = ROOT / 'data/pricing/raw/2026-09-20'
        payload = (current / 'deepseek-api-pricing.html').read_bytes()
        metadata = json.loads((current / 'deepseek-api-pricing.meta.json').read_text())
        self.assertEqual(hashlib.sha256(payload).hexdigest(), metadata['sha256'])
        self.assertEqual(metadata['url'], SOURCES['deepseek-api-pricing']['url'])
        source = dict(SOURCES['deepseek-api-pricing'], checkedAt=metadata['retrievedAt'])
        result = parse_prices(source, payload, metadata['contentType'], LEDGER)
        for model_id, expected in [
            ('deepseek-v4-1-flash', [(.3, .006, 1.2), (.15, .003, .6)]),
            ('deepseek-v4-pro-0813', [(1.32, .044, 3.96), (.66, .022, 1.98)]),
        ]:
            row = next(model for model in result['models'] if model['modelId'] == model_id)
            self.assertEqual([(tier['input'], tier['cachedInput'], tier['output']) for tier in row['tiers']], expected)
            self.assertIn('excluding Chinese public holidays', row['conditions'])
            self.assertTrue(all('including weekends and Chinese public holidays in full' in tier['conditions'] for tier in row['tiers']))
            self.assertEqual(row['verifiedAt'], metadata['retrievedAt'])
            self.assertEqual(row['sha256'], metadata['sha256'])
            self.assertFalse(row['stale'])
        for old, new in [
            (b'excluding Chinese public holidays', b'including Chinese public holidays'),
            (b'holidays in full.', b'holidays in full. Certain accounts have different hours.'),
            (b'half of the peak rates', b'one third of the peak rates'),
        ]:
            changed = payload.replace(old, new)
            self.assertNotEqual(changed, payload)
            with self.subTest(change=new), self.assertRaisesRegex(ValueError, 'billing conditions'):
                parse_prices(source, changed, metadata['contentType'], LEDGER)

    def test_changed_denominator_currency_and_region_fail_closed(self):
        for source_id, old, new in [
            ('openai-api-pricing', b'Prices per 1M tokens.', b'Prices per 1K tokens.'),
            ('openai-api-pricing', b'10% uplift', b'20% uplift'),
            ('zai-api-pricing', b'All prices are in USD.', b'All prices are in EUR.'),
            ('anthropic-api-pricing', b'MTok = Million tokens.', b'MTok = Thousand tokens.')]:
            with self.subTest(source_id=source_id, old=old):
                changed = body(source_id).replace(old, new)
                self.assertNotEqual(changed, body(source_id))
                with self.assertRaises(ValueError):
                    self.run_adapter(source_id, changed)

    def test_changed_manual_document_requires_review_and_preserves_existing_prices(self):
        previous = copy.deepcopy(LEDGER)
        with self.assertRaisesRegex(ValueError, 'Manual price review'):
            self.run_adapter('meta-model-commercial-status', body('meta-model-commercial-status') + b'<!-- changed -->')
        self.assertEqual(LEDGER, previous)

    def test_extended_adapters_update_actual_values_from_changed_official_sources(self):
        cases = [
            ('moonshot-api-pricing', b'$3.00/MTok', b'$3.50/MTok', 'kimi-k3', 3.5),
            ('tencent-api-pricing', b'USD 0.834', b'USD 0.900', 'hy4-preview', .9),
            ('spacexai-api-pricing', b'$2 per million input', b'$3 per million input', 'grok-4-6', 3),
            ('xiaomi-api-pricing', b'$0.435', b'$0.440', 'mimo-v2-5-pro', .44),
            ('google-api-pricing', b'$0.75 through December', b'$0.80 through December', 'gemini-3-8-flash', .8),
        ]
        for source_id, old, new, model_id, expected in cases:
            with self.subTest(source_id=source_id):
                changed = body(source_id).replace(old, new)
                self.assertNotEqual(changed, body(source_id))
                result = self.run_adapter(source_id, changed)
                self.assertEqual(next(m for m in result['models'] if m['modelId'] == model_id)['input'], expected)

    def test_qwen_currency_and_cache_modes_remain_distinct(self):
        result = self.run_adapter('qwen-api-pricing')
        row = next(m for m in result['models'] if m['modelId'] == 'qwen3-8-max-0902')
        self.assertEqual((row['currency'], row['input'], row['output']), ('CNY', 12, 36))
        self.assertEqual(row['cachedInput'], 1.5)
        self.assertEqual(row['tiers'][1]['cachedInput'], 1)
        self.assertEqual(row['tiers'][1]['cacheWrite'], 15)
        changed = body('qwen-api-pricing').replace('¥'.encode(), '$'.encode())
        with self.assertRaises(ValueError):
            self.run_adapter('qwen-api-pricing', changed)

    def test_tinker_uses_serverless_not_training_sampling_rates(self):
        result = self.run_adapter('tinker-api-pricing')
        row = next(m for m in result['models'] if m['modelId'] == 'inkling-small')
        self.assertEqual((row['input'], row['cachedInput'], row['output']), (.3, .06, 1.2))
        changed = body('tinker-api-pricing').replace(b':sampling-nvfp4', b':sampling-bf16')
        with self.assertRaisesRegex(ValueError, 'serving configuration'):
            self.run_adapter('tinker-api-pricing', changed)

    def test_minimax_preserves_input_context_and_priority_tiers(self):
        result = self.run_adapter('minimax-api-pricing')
        row = next(m for m in result['models'] if m['modelId'] == 'minimax-m3')
        self.assertEqual([t['input'] for t in row['tiers']], [.3, .6, .45, .9])
        self.assertEqual([t['output'] for t in row['tiers']], [1.2, 2.4, 1.8, 3.6])
        changed = body('minimax-api-pricing').replace(b'512k input', b'256k input')
        with self.assertRaises(ValueError):
            self.run_adapter('minimax-api-pricing', changed)

    def test_google_published_future_rate_does_not_become_current_early(self):
        result = self.run_adapter('google-api-pricing')
        row = next(m for m in result['models'] if m['modelId'] == 'gemini-3-8-flash')
        self.assertEqual(row['input'], .75)
        source = dict(SOURCES['google-api-pricing'], checkedAt='2027-01-01T00:00:00+00:00')
        future = parse_prices(source, body('google-api-pricing'), 'text/html', LEDGER)
        row = next(m for m in future['models'] if m['modelId'] == 'gemini-3-8-flash')
        self.assertEqual(row['input'], 1.5)
        self.assertEqual(row['tiers'][0]['effectiveFrom'], '2027-01-01')

    def test_successful_source_check_clears_old_errors_without_pricing_harnesses(self):
        initial = copy.deepcopy(LEDGER)
        harness = next(m for m in initial['models'] if '-harness-' in m['modelId'])
        harness.update(stale=True, freshness=dict(status='stale', error='previous failure'))
        result = self.run_adapter('deepseek-api-pricing', ledger=initial)
        row = next(m for m in result['models'] if m['modelId'] == harness['modelId'])
        self.assertFalse(row['stale'])
        self.assertEqual(row['freshness']['status'], 'source-checked')
        self.assertNotIn('error', row['freshness'])
        self.assertIsNone(row['input'])
        self.assertEqual(row['verifiedAt'], harness['verifiedAt'])

    def test_unsupported_identity_or_wrong_provider_never_mutates_ledger(self):
        previous = copy.deepcopy(LEDGER)
        source = dict(SOURCES['openai-api-pricing'], pricedModelIds=['gpt-5-6-sol-ultra'])
        with self.assertRaises(ValueError):
            parse_prices(source, body('openai-api-pricing'), 'text/html', LEDGER)
        source = dict(SOURCES['openai-api-pricing'], provider='Other')
        with self.assertRaises(ValueError):
            parse_prices(source, body('openai-api-pricing'), 'text/html', LEDGER, condition_documents=condition_docs(source))
        self.assertEqual(previous, LEDGER)

    def test_missing_stale_or_wrong_condition_document_fails_closed(self):
        source = SOURCES['openai-api-pricing']
        with self.assertRaisesRegex(ValueError, 'Missing current billing-condition'):
            self.run_adapter(source['id'], docs={})
        docs = condition_docs(source)
        first = next(iter(docs))
        docs[first]['checkedAt'] = '2026-09-11T12:00:00+00:00'
        with self.assertRaisesRegex(ValueError, 'not retrieved with this price check'):
            self.run_adapter(source['id'], docs=docs)
        docs = condition_docs(source)
        docs[first]['body'] = body('openai-context-sol')
        with self.assertRaisesRegex(ValueError, 'model identity changed'):
            self.run_adapter(source['id'], docs=docs)

    def test_current_context_breakpoint_change_rejects_unchanged_price_table(self):
        docs = condition_docs(SOURCES['openai-api-pricing'])
        url = 'https://developers.openai.com/api/docs/models/gpt-6-astra'
        docs[url]['body'] = docs[url]['body'].replace(b'272K', b'300K')
        previous = copy.deepcopy(LEDGER)
        with self.assertRaisesRegex(ValueError, 'context threshold'):
            self.run_adapter('openai-api-pricing', docs=docs)
        self.assertEqual(previous, LEDGER)

    def test_current_cache_write_rule_and_model_page_prices_must_agree(self):
        source = SOURCES['openai-api-pricing']
        docs = condition_docs(source)
        url = 'https://developers.openai.com/api/docs/models/gpt-6-astra'
        docs[url]['body'] = docs[url]['body'].replace(b'1.25x the uncached', b'1.5x the uncached')
        with self.assertRaisesRegex(ValueError, 'cache-write billing condition'):
            self.run_adapter('openai-api-pricing', docs=docs)
        docs = condition_docs(source)
        docs[url]['body'] = docs[url]['body'].replace(b'$10.00', b'$11.00')
        with self.assertRaisesRegex(ValueError, 'model-document rates disagree'):
            self.run_adapter('openai-api-pricing', docs=docs)

    def test_claude_context_premium_and_qwen_discount_changes_are_not_silent(self):
        for source_id, old, new in [
            ('anthropic-api-pricing', b'long-context requests are billed at', b'long-context requests are billed at premium instead of'),
            ('qwen-api-pricing', 'Batch 折扣和缓存折扣不能同时用于同一请求。'.encode(), 'Batch 折扣和缓存折扣可以同时用于同一请求。'.encode()),
        ]:
            with self.subTest(source_id=source_id):
                docs = condition_docs(SOURCES[source_id])
                for document in docs.values():
                    changed = document['body'].replace(old, new)
                    self.assertTrue(changed != document['body'], 'Condition fixture mutation did not change bytes')
                    document['body'] = changed
                with self.assertRaises(ValueError):
                    self.run_adapter(source_id, docs=docs)

    def test_new_qwen_promotion_end_date_requires_review(self):
        changed = body('qwen-flash-api-pricing').replace('限时5折'.encode(), '限时5折 至2026年9月30日'.encode())
        self.assertNotEqual(changed, body('qwen-flash-api-pricing'))
        with self.assertRaisesRegex(ValueError, 'promotion end date'):
            self.run_adapter('qwen-flash-api-pricing', changed)

    def test_xiaomi_cache_promotion_and_mistral_currency_are_guarded(self):
        for source_id, old, new in [
            ('xiaomi-api-pricing', b'Limited-time Free', b'$0.10 / M tokens'),
            ('mistral-api-pricing', b'USD', b'CAD'),
        ]:
            with self.subTest(source_id=source_id):
                changed = body(source_id).replace(old, new)
                self.assertNotEqual(changed, body(source_id))
                with self.assertRaises(ValueError):
                    self.run_adapter(source_id, changed)

    def test_condition_provenance_is_from_current_bytes_and_exact_model(self):
        result = self.run_adapter('openai-api-pricing')
        for row in result['models']:
            if row['modelId'] not in SOURCES['openai-api-pricing']['pricedModelIds']:
                continue
            self.assertEqual(len(row['conditionsSources']), 1)
            dependency = next(d for d in condition_sources(SOURCES['openai-api-pricing']) if row['modelId'] in d['modelIds'])
            evidence = row['conditionsSources'][0]
            self.assertEqual(evidence['url'], dependency['url'])
            self.assertEqual(evidence['sha256'], hashlib.sha256(body(dependency['id'])).hexdigest())
            self.assertEqual(evidence['verifiedAt'], '2026-09-12T12:00:00+00:00')

    def test_appended_billing_exception_is_rejected_even_when_old_rule_remains(self):
        for source_id, old, new in [
            ('openai-api-pricing', b'1.25x the uncached input token rate.', b'1.25x the uncached input token rate. Enterprise requests incur another surcharge.'),
            ('qwen-api-pricing', 'Batch 折扣和缓存折扣不能同时用于同一请求。'.encode(), 'Batch 折扣和缓存折扣不能同时用于同一请求。企业请求例外。'.encode()),
        ]:
            with self.subTest(source_id=source_id):
                docs = condition_docs(SOURCES[source_id])
                for document in docs.values():
                    document['body'] = document['body'].replace(old, new)
                with self.assertRaisesRegex(ValueError, 'paragraph changed'):
                    self.run_adapter(source_id, docs=docs)

    def test_zero_unknown_and_malformed_cells_are_distinct(self):
        self.assertEqual(money('$0.00'), 0)
        self.assertEqual(money('Free'), 0)
        self.assertIsNone(money('-'))
        for value in ('$10 $20', '$-1', '$NaN', '$1 per 1K tokens', '1.00', '$inf'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                money(value)

    def test_input_bounds_and_non_html_are_rejected(self):
        for content, mime in [(b'', 'text/html'), (b'x' * (5 * 1024 * 1024 + 1), 'text/html'), (b'{}', 'application/json')]:
            with self.assertRaises(ValueError):
                parse_prices(SOURCES['openai-api-pricing'], content, mime, LEDGER)


if __name__ == '__main__':
    unittest.main()
