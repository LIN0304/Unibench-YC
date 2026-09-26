"""Conservative, source-specific public token-price adapters. No network or writes.

An adapter accepts a complete official document, validates identities and table
headers, then returns a new ledger. Unsupported or changed layouts fail closed;
the caller must preserve the previous ledger and mark its affected rows stale.
"""

from copy import deepcopy
from datetime import datetime, timezone
from html.parser import HTMLParser
import hashlib
import json
import math
import re


_OPENAI_CONDITIONS = {
    'gpt-6-astra': ('openai-context-conditions', 'gpt-6-astra'),
    'gpt-5-6-sol': ('openai-context-sol', 'gpt-5.6-sol'),
    'gpt-5-6-terra': ('openai-context-terra', 'gpt-5.6-terra'),
    'gpt-5-6-luna': ('openai-context-luna', 'gpt-5.6-luna'),
}


def condition_sources(source):
    """Fixed supplemental documents needed to verify advertised live conditions."""
    model_ids = source.get('pricedModelIds', source.get('modelIds', []))
    if source.get('id') == 'openai-api-pricing':
        return [dict(id=identifier, url=f'https://developers.openai.com/api/docs/models/{api_id}', modelIds=[model_id])
                for model_id, (identifier, api_id) in _OPENAI_CONDITIONS.items() if model_id in model_ids]
    if source.get('id') == 'anthropic-api-pricing':
        linked = [model_id for model_id in model_ids if model_id in ('claude-fable-5-1', 'claude-mythos-5-1')]
        return [dict(id='anthropic-context-conditions', url='https://platform.claude.com/docs/en/build-with-claude/context-windows', modelIds=linked)] if linked else []
    if source.get('id') in ('qwen-api-pricing', 'qwen-flash-api-pricing'):
        return [dict(id='qwen-billing-conditions', url='https://platform.qianwenai.com/docs/developer-guides/getting-started/pricing', modelIds=model_ids[:])]
    return []


class PriceDocument(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self.table_tiers = []
        self.parts = []
        self.table = None
        self.row = None
        self.cell = None
        self.skip = []
        self.island_tier = None
        self.heading_ids = {}
        self.table_headings = []

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag in ('script', 'style', 'sup', 'del', 's'):
            self.skip.append(tag)
        if self.skip:
            return
        if tag in ('h1', 'h2', 'h3'):
            self.heading_ids[tag] = attr.get('id', '')
        if tag == 'astro-island' and 'TextTokenPricingTables' in attr.get('opts', ''):
            try:
                self.island_tier = json.loads(attr['props'])['tier'][1]
            except (ValueError, KeyError, IndexError, TypeError) as error:
                raise ValueError('OpenAI pricing tier metadata changed') from error
        if tag == 'table':
            if self.table is not None:
                raise ValueError('Nested pricing tables are unsupported')
            self.table = []
            self.table_tiers.append(self.island_tier)
            self.table_headings.append(dict(self.heading_ids))
        elif tag == 'tr' and self.table is not None:
            self.row = []
        elif tag in ('td', 'th') and self.row is not None:
            self.cell = []

    def handle_endtag(self, tag):
        if self.skip:
            if tag == self.skip[-1]:
                self.skip.pop()
            return
        if tag == 'astro-island':
            self.island_tier = None
        elif tag in ('td', 'th') and self.cell is not None:
            self.row.append(' '.join(' '.join(self.cell).split()))
            self.cell = None
        elif tag == 'tr' and self.row is not None:
            self.table.append(self.row)
            self.row = None
        elif tag == 'table' and self.table is not None:
            self.tables.append(self.table)
            self.table = None

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)
            if self.cell is not None:
                self.cell.append(data)

    @property
    def text(self):
        return ' '.join(' '.join(self.parts).split())


def money(value):
    """Only accept one explicitly denominated USD token rate, never a prefix."""
    if value in ('-', '—', 'Not available'):
        return None
    if value in ('Free', 'Free of charge'):
        return 0.0
    match = re.fullmatch(r'\$\s*(\d+(?:\.\d+)?)(?:\s*/\s*(?:MTok|M tokens))?', value)
    if not match:
        raise ValueError(f'Ambiguous token-price cell: {value[:100]}')
    result = float(match[1])
    if not math.isfinite(result):
        raise ValueError('Non-finite token price')
    return result


def unique_row(table, label, columns):
    matches = [row for row in table if row and row[0] == label]
    if len(matches) != 1 or len(matches[0]) != columns:
        raise ValueError(f'Missing, duplicate or changed exact pricing row: {label}')
    return matches[0]


def unique_table(document, header):
    matches = [table for table in document.tables if table and table[0] == header]
    if len(matches) != 1:
        raise ValueError(f'Missing or ambiguous pricing header: {header}')
    return matches[0]


def tier(identifier, label, input_rate, cached, output_rate, conditions, **extra):
    return dict(id=identifier, label=label, currency='USD', input=input_rate,
                cachedInput=cached, output=output_rate, conditions=conditions, **extra)


def validate_condition_documents(source, documents, checked_at):
    """Reject missing, stale or changed supplementary billing conditions."""
    verified = []
    openai_rates = {}
    for dependency in condition_sources(source):
        response = (documents or {}).get(dependency['url'])
        if not isinstance(response, dict):
            raise ValueError(f"Missing current billing-condition document: {dependency['id']}")
        body = response.get('body')
        if not isinstance(body, bytes) or not body or len(body) > 4 * 1024 * 1024:
            raise ValueError('Invalid or oversized billing-condition document')
        if 'html' not in str(response.get('contentType', '')).lower():
            raise ValueError('Billing-condition document is not HTML')
        if not isinstance(response.get('checkedAt'), str) or not isinstance(checked_at, str):
            raise ValueError('Invalid billing-condition retrieval timestamp')
        try:
            retrieved = datetime.fromisoformat(response['checkedAt'].replace('Z', '+00:00'))
            reference = datetime.fromisoformat(checked_at.replace('Z', '+00:00'))
            if retrieved.tzinfo is None or reference.tzinfo is None or not -30 <= (reference - retrieved).total_seconds() <= 180:
                raise ValueError('Billing-condition document was not retrieved with this price check')
            doc = PriceDocument()
            doc.feed(body.decode('utf-8', errors='strict'))
            doc.close()
        except (KeyError, TypeError, UnicodeDecodeError) as error:
            raise ValueError('Invalid billing-condition document metadata') from error
        if dependency['id'].startswith('openai-context'):
            model_id = dependency['modelIds'][0]
            title = {
                'gpt-6-astra': 'GPT-6 Astra', 'gpt-5-6-sol': 'GPT-5.6 Sol',
                'gpt-5-6-terra': 'GPT-5.6 Terra', 'gpt-5-6-luna': 'GPT-5.6 Luna'}[model_id]
            html = body.decode('utf-8')
            if not re.search(r'<title\b[^>]*>\s*' + re.escape(title + ' Model | OpenAI API') + r'\s*</title>', html):
                raise ValueError('OpenAI condition-document model identity changed')
            context = ('Prompts with more than 272K input tokens are priced at 2x input and cache rates and 1.5x output for the full request.'
                       if model_id == 'gpt-6-astra' else 'Prompts with >272K input tokens are priced at 2x input and 1.5x output for the full request.')
            if context not in doc.text or 'Cache writes are billed at 1.25x the uncached input token rate.' not in doc.text:
                raise ValueError('OpenAI context threshold or cache-write billing condition changed')
            block = exact_match(r'(Prompts with (?:more than |>).*?) Modalities', doc.text, 'OpenAI billing-condition paragraph')
            expected = ('c63b2795843c766387bb5a692c37b0e49886a01d066a5c4ef260f8309c9be78e'
                        if model_id == 'gpt-6-astra' else '8f29309ac80b73b278d93915f08d9aa00ddea164744f073713509b9c07840ec1')
            if hashlib.sha256(block.encode()).hexdigest() != expected:
                raise ValueError('OpenAI billing-condition paragraph changed; review new exceptions before refreshing')
            values = exact_match(r'Text tokens Per 1M tokens Input \$(\d+(?:\.\d+)?) Cached input \$(\d+(?:\.\d+)?)(?: Cache writes \$(\d+(?:\.\d+)?))? Output \$(\d+(?:\.\d+)?)', doc.text, 'OpenAI model-page prices')
            openai_rates[model_id] = [float(value) if value else None for value in values]
            if model_id == 'gpt-5-6-sol' and 'promotional pricing is available at least through November 21, 2026.' not in doc.text:
                raise ValueError('OpenAI Sol promotional pricing period changed')
        elif dependency['id'] == 'anthropic-context-conditions':
            supported = exact_match(r'Context window sizes by model .*?(Claude Fable 5\.1, .*?) have a 1M-token context window\.', doc.text, 'Claude 1M model set')
            if 'Claude Mythos 5.1' not in supported or "For every model with a 1M-token context window, 1M is the default: you don't need a beta header, and long-context requests are billed at standard pricing" not in doc.text:
                raise ValueError('Claude 1M context eligibility or pricing condition changed')
            block = exact_match(r'(Context window sizes by model .*?) A single request can include', doc.text, 'Claude context billing paragraph')
            if hashlib.sha256(block.encode()).hexdigest() != '27bc7fe50db3344cf4797419b832b04fbcae4b958fad2f97c9bef2b5be967375':
                raise ValueError('Claude context billing paragraph changed; manual review required')
        elif dependency['id'] == 'qwen-billing-conditions':
            required = ['按百万 token 计费，输入和输出分别计价。', 'Batch 折扣和缓存折扣不能同时用于同一请求。',
                        '输入和输出 token 单价均按实时推理价格的 50% 计费。',
                        '该请求的所有 token 均按匹配到的阶梯单价结算。']
            if any(text not in doc.text for text in required):
                raise ValueError('Qwen token denominator, request-tier or batch/cache billing conditions changed')
            block = exact_match(r'(按百万 token 计费，输入和输出分别计价。.*?)(?=\u200b 图像生成)', doc.text, 'Qwen text billing paragraph')
            if hashlib.sha256(block.encode()).hexdigest() != '65127220a2104ee7e52a36feed98fbe305c8823a5d250fcced5c23196a428a8b':
                raise ValueError('Qwen text billing paragraph changed; review new exceptions before refreshing')
        verified.append(dict(url=dependency['url'], modelIds=dependency['modelIds'], verifiedAt=response['checkedAt'],
                             sha256=hashlib.sha256(body).hexdigest(), scope='Billing conditions fetched and validated with the current price check.'))
    return verified, openai_rates


def openai_prices(doc, model_ids):
    required = ['Prices per 1M tokens.',
                'Regional processing (data residency) endpoints are charged a 10% uplift',
                'Fast mode is unavailable for GPT-6 Astra with EU data residency.']
    if any(text not in doc.text for text in required):
        raise ValueError('OpenAI billing unit or reviewed regional conditions changed')
    header = ['Model', 'Input', 'Cached input', 'Cache writes', 'Output',
              'Input', 'Cached input', 'Cache writes', 'Output']
    tables = {}
    for table, mode in zip(doc.tables, doc.table_tiers):
        if mode in ('standard', 'batch', 'flex', 'fast') and len(table) > 1 and table[1] == header:
            if mode in tables:
                raise ValueError('Duplicate OpenAI service tier')
            if table[0] != ['', 'Short context', 'Long context']:
                raise ValueError('OpenAI context column labels changed')
            tables[mode] = table
    if set(tables) != {'standard', 'batch', 'flex', 'fast'}:
        raise ValueError('OpenAI requires all four labeled service tiers')
    updates = {}
    for model_id in model_ids:
        api_id = {'gpt-5-6-sol': 'gpt-5.6-sol', 'gpt-5-6-terra': 'gpt-5.6-terra',
                  'gpt-5-6-luna': 'gpt-5.6-luna'}.get(model_id, model_id)
        tiers = []
        baseline = list(map(money, unique_row(tables['standard'], api_id, 9)[1:5]))
        supporting = doc.condition_rates.get(model_id)
        if supporting is None or any(value is not None and not math.isclose(value, baseline[index]) for index, value in enumerate(supporting)):
            raise ValueError('OpenAI pricing page and model-document rates disagree')
        for mode in ('standard', 'batch', 'flex', 'fast'):
            row = unique_row(tables[mode], api_id, 9)
            for context, offset in (('short', 1), ('long', 5)):
                inp, cache, write, out = map(money, row[offset:offset + 4])
                if None in (inp, cache, write, out) or not math.isclose(write, inp * 1.25):
                    raise ValueError('OpenAI cache-write rate contradicts the validated billing rule')
                if context == 'long' and (not math.isclose(inp, money(row[1]) * 2) or not math.isclose(out, money(row[4]) * 1.5)):
                    raise ValueError('OpenAI long-context rates contradict the validated billing rule')
                condition = 'Direct API; short context up to 272K input tokens, long context above 272K. Regional processing adds 10%; GPT-6 Astra Fast mode is unavailable with EU data residency. Tool charges are separate.'
                if model_id == 'gpt-5-6-sol':
                    condition += ' Sol promotional rates are available at least through November 21, 2026.'
                tiers.append(tier(f'{mode}-{context}', f'{mode.title()} · {context} context', inp, cache, out, condition,
                    cacheWrite=write, serviceTier=mode, context=context))
        updates[model_id] = tiers
    return updates


def anthropic_prices(doc, model_ids):
    if 'All prices are in USD.' not in doc.text or 'MTok = Million tokens.' not in doc.text:
        raise ValueError('Anthropic currency or token denominator changed')
    table = unique_table(doc, ['Model', 'Base input tokens', '5m cache writes', '1h cache writes', 'Cache hits and refreshes', 'Output tokens'])
    batch = unique_table(doc, ['Model', 'Batch input', 'Batch output'])
    labels = {'claude-fable-5-1': 'Claude Fable 5.1',
              'claude-mythos-5-1': 'Claude Mythos 5.1 ( limited availability )',
              'claude-fable-5': 'Claude Fable 5', 'claude-mythos-5': 'Claude Mythos 5 ( limited availability )',
              'claude-opus-5': 'Claude Opus 5', 'claude-opus-4-8': 'Claude Opus 4.8',
              'claude-opus-4-7': 'Claude Opus 4.7', 'claude-sonnet-5': 'Claude Sonnet 5',
              'claude-haiku-4-5': 'Claude Haiku 4.5'}
    updates = {}
    for model_id in model_ids:
        if model_id not in labels:
            raise ValueError('Unreviewed Anthropic model mapping')
        row = unique_row(table, labels[model_id], 6)
        inp, write5, write1, cache, out = map(money, row[1:])
        batch_row = unique_row(batch, labels[model_id], 3)
        condition = 'Direct Claude API. Cache writes are separate from cache reads. Context limits depend on the model. Mythos requires limited-availability access. Tool charges are separate.'
        if model_id in ('claude-fable-5-1', 'claude-mythos-5-1'):
            condition += ' Fable/Mythos 5.1 support 1M context at standard rates.'
        updates[model_id] = [tier('standard', 'Standard', inp, cache, out, condition,
                                    cacheWrite5m=write5, cacheWrite1h=write1),
            tier('batch', 'Batch', money(batch_row[1]), None, money(batch_row[2]),
                 'Asynchronous Batch API. This table does not state a cached-input rate for this tier.')]
    return updates


def deepseek_prices(doc, model_ids):
    if any(model_id not in ('deepseek-v4-1-flash', 'deepseek-v4-pro-0813') for model_id in model_ids):
        raise ValueError('Unreviewed DeepSeek identity mapping')
    table = unique_table(doc, ['MODEL', 'deepseek-flash', 'deepseek-v4-pro'])
    if unique_row(table, 'MODEL VERSION', 3)[1:] != ['DeepSeek-V4.1-Flash', 'DeepSeek-V4-Pro-0813']:
        raise ValueError('DeepSeek API alias points to a different checkpoint; review required')
    reviewed_schedules = {
        'Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday (all other hours are off-peak).',
        'Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays. All other hours are off-peak, including weekends and Chinese public holidays in full.',
    }
    schedules = re.findall(r'Off-peak rates are half of the peak rates\. (.*?) \(\d+\) For more details on concurrency limits,', doc.text)
    if len(schedules) != 1 or schedules[0] not in reviewed_schedules:
        raise ValueError('DeepSeek peak-hour billing conditions changed')
    condition = schedules[0]
    relevant = [row for row in table if any(cell.startswith('$') for cell in row)]
    labels = [
        ['PRICING', '1M INPUT TOKENS (CACHE HIT)', 'OFF-PEAK'], ['PEAK'],
        ['1M INPUT TOKENS (CACHE MISS)', 'OFF-PEAK'], ['PEAK'],
        ['1M OUTPUT TOKENS', 'OFF-PEAK'], ['PEAK']]
    if len(relevant) != 6 or any(row[:-2] != label for row, label in zip(relevant, labels)):
        raise ValueError('DeepSeek billing matrix layout changed')
    updates = {}
    for model_id in model_ids:
        index = -2 if model_id == 'deepseek-v4-1-flash' else -1
        cache_off, cache_peak, input_off, input_peak, output_off, output_peak = [money(row[index]) for row in relevant]
        updates[model_id] = [tier('peak', 'Peak · weekday UTC windows', input_peak, cache_peak, output_peak, condition),
                            tier('off-peak', 'Off-peak', input_off, cache_off, output_off, condition)]
    return updates


def zai_prices(doc, model_ids):
    if 'All prices are in USD.' not in doc.text or 'Prices per 1M tokens.' not in doc.text:
        raise ValueError('Z.ai currency or token denominator changed')
    header = ['Model', 'Input', 'Cached Input', 'Cached Input Storage', 'Output']
    tables = [t for t in doc.tables if t and t[0] == header]
    table = [row for t in tables for row in t[1:]]
    labels = {'glm-5-3': 'GLM-5.3', 'glm-5-3-flash': 'GLM-5.3-Flash', 'glm-5-2': 'GLM-5.2', 'glm-5-1': 'GLM-5.1'}
    updates = {}
    for model_id in model_ids:
        if model_id not in labels:
            raise ValueError('Unreviewed Z.ai model mapping')
        row = unique_row(table, labels[model_id], 5)
        updates[model_id] = [tier('standard', 'Standard', money(row[1]), money(row[2]), money(row[4]),
            f'Direct Z.ai API; cached input storage: {row[3]}. Tool charges are separate.')]
    return updates


def exact_match(pattern, text, label):
    matches = re.findall(pattern, text)
    if len(matches) != 1:
        raise ValueError(f'Missing or ambiguous {label} pricing statement')
    return matches[0]


def narrative_prices(doc, model_ids):
    updates = {}
    for model_id in model_ids:
        if model_id == 'kimi-k3':
            cache, inp, out = exact_match(r'Pricing is \$(\d+(?:\.\d+)?)/MTok for cache-hit input, \$(\d+(?:\.\d+)?)/MTok for cache-miss input, and \$(\d+(?:\.\d+)?)/MTok for output\.', doc.text, 'Kimi K3')
            if 'Kimi K3' not in doc.text:
                raise ValueError('Kimi identity missing')
            updates[model_id] = [tier('standard', 'Standard', float(inp), float(cache), float(out),
                'Direct Kimi API; cache-hit input and cache-miss input billed separately. No assumed cache-hit rate is used.')]
        elif model_id == 'hy4-preview':
            inp, out, cache = exact_match(r'API pricing is set at USD (\d+(?:\.\d+)?) per million input tokens, USD (\d+(?:\.\d+)?) per million output tokens and USD (\d+(?:\.\d+)?) per million tokens for cache hits\.', doc.text, 'Tencent Hy4')
            if 'Hy4 preview' not in doc.text:
                raise ValueError('Tencent Hy4 identity missing')
            updates[model_id] = [tier('standard', 'Standard', float(inp), float(cache), float(out),
                'Official Tencent release lists USD API rates. Temporary free access in WorkBuddy/CodeBuddy is separate from API billing.')]
        elif model_id == 'grok-4-6':
            inp, out = exact_match(r'Pricing starts at \$(\d+(?:\.\d+)?) per million input tokens and \$(\d+(?:\.\d+)?) per million output tokens\. Additionally, there is a fast variant which is twice the price\.', doc.text, 'Grok 4.6')
            if 'Grok 4.6' not in doc.text:
                raise ValueError('Grok identity missing')
            updates[model_id] = [tier('standard', 'Standard', float(inp), None, float(out),
                'Release-page starting rates. Cached-input price is not stated here; partner pricing excluded.'),
                tier('fast', 'Fast variant', float(inp) * 2, None, float(out) * 2,
                'Official release states the Fast variant is twice the standard price; rates explicitly derived as 2 × standard.')]
        else:
            raise ValueError('Unreviewed narrative pricing model')
    return updates


def qwen_prices(doc, model_ids):
    if len(model_ids) != 1 or model_ids[0] not in ('qwen3-8-max-0902', 'qwen3-8-flash'):
        raise ValueError('Unreviewed Qwen pricing identity')
    model_id = model_ids[0]
    api_id = 'qwen3.8-max-0902' if model_id == 'qwen3-8-max-0902' else 'qwen3.8-flash'
    if api_id not in doc.text:
        raise ValueError('Exact Qwen pricing snapshot identity missing')
    section = exact_match(r'定价 模型 内置工具 (.*?) 速率限制与上下文', doc.text, 'Qwen token section')
    remainder = re.sub(r'(?:输入(?:（缓存命中）|（Batch File）)?|输出(?:（Batch File）)?|显式缓存创建|显式缓存命中) ¥ \d+(?:\.\d+)? /M tokens', '', section)
    remainder = re.sub(r'(?:输入|输出)（Batch Chat\) 限时5折 ¥ \d+(?:\.\d+)? ¥ \d+(?:\.\d+)? /M tokens', '', remainder)
    if remainder.strip():
        raise ValueError('New or changed Qwen billing caveat, tier or promotion end date requires review')
    def rate(label):
        return float(exact_match(re.escape(label) + r' ¥ (\d+(?:\.\d+)?) /M tokens', section, label))
    inp, out, cache = rate('输入'), rate('输出'), rate('输入（缓存命中）')
    write, explicit = rate('显式缓存创建'), rate('显式缓存命中')
    def cny(*args, **kwargs):
        return dict(tier(*args, **kwargs), currency='CNY')
    tiers = [cny('standard', 'Standard · CNY', inp, cache, out,
        'Official model-specific RMB rates. No USD conversion. Implicit and explicit caching are separate; tools may add charges.', cacheWrite=write),
        cny('explicit-cache', 'Explicit cache · CNY', inp, explicit, out,
        'Explicit cache-hit rate; cache creation is charged separately.', cacheWrite=write)]
    if model_id == 'qwen3-8-flash':
        tiers.append(cny('batch-file', 'Batch File · CNY', rate('输入（Batch File）'), None, rate('输出（Batch File）'),
            'Published Batch File pricing. Batch and cache discounts cannot be combined.'))
        inp_old, inp_new = exact_match(r'输入（Batch Chat\) 限时5折 ¥ (\d+(?:\.\d+)?) ¥ (\d+(?:\.\d+)?) /M tokens', section, 'Qwen Batch Chat input')
        out_old, out_new = exact_match(r'输出（Batch Chat\) 限时5折 ¥ (\d+(?:\.\d+)?) ¥ (\d+(?:\.\d+)?) /M tokens', section, 'Qwen Batch Chat output')
        if float(inp_new) != float(inp_old) / 2 or float(out_new) != float(out_old) / 2:
            raise ValueError('Qwen promotion label contradicts rates')
        tiers.append(cny('batch-chat', 'Batch Chat · promotional CNY', float(inp_new), None, float(out_new),
            'Limited-time 50% discount shown on the official model page; no end date published. Batch and cache discounts cannot be combined.'))
    return {model_id: tiers}


def minimax_prices(doc, model_ids):
    if 'Pricing is 1.5x standard.' not in doc.text:
        raise ValueError('MiniMax Priority conditions changed')
    tables = [t for t in doc.tables if t and t[0] == ['Model', 'Input', 'Output', 'Prompt caching Read']]
    if len(tables) != 2:
        raise ValueError('MiniMax Standard/Priority table layout changed')
    updates = {}
    for model_id in model_ids:
        if model_id == 'minimax-m3':
            tiers = []
            for mode, table in zip(('standard', 'priority'), tables):
                if len(table) != 3 or any(len(row) != 4 or not row[0].startswith('MiniMax-M3 ') for row in table[1:]):
                    raise ValueError('MiniMax M3 identity or context table changed')
                for context, row in zip(('short', 'long'), table[1:]):
                    expected = '≤ 512k input tokens' if context == 'short' else '> 512k input tokens'
                    if expected not in row[0] or 'Permanent 50% off' not in row[0]:
                        raise ValueError('MiniMax M3 context/promotion conditions changed')
                    inp, out, cache = map(money, row[1:])
                    tiers.append(tier(f'{mode}-{context}', f'{mode.title()} · {"≤" if context == "short" else ">"}512K input', inp, cache, out,
                        'Published permanent 50% discount; source labels distinguish ≤512K and >512K input-token request tiers. Priority is 1.5× Standard. Cache-write rate for M3 is not published.'))
            for regular, priority in zip(tiers[:2], tiers[2:]):
                for key in ('input', 'cachedInput', 'output'):
                    if not math.isclose(priority[key], regular[key] * 1.5):
                        raise ValueError('MiniMax Priority ratio contradicts table')
            updates[model_id] = tiers
        elif model_id == 'minimax-m2-7':
            table = [row for t in doc.tables if t and t[0] == ['Model', 'Input', 'Output', 'Prompt caching Read', 'Prompt caching Write'] for row in t[1:]]
            row = unique_row(table, 'MiniMax-M2.7', 5)
            inp, out, cache, write = map(money, row[1:])
            updates[model_id] = [tier('standard', 'Standard', inp, cache, out, 'Direct MiniMax API. Cache-write price is separate.', cacheWrite=write)]
        else:
            raise ValueError('Unreviewed MiniMax identity')
    return updates


def xiaomi_prices(doc, model_ids):
    if 'Billing Unit: China：RMB / M tokens; Overseas: dollar / M tokens' not in doc.text:
        raise ValueError('Xiaomi billing currency or denominator changed')
    cache_condition = exact_match(r'Cache Write: (.*?) ASR series models', doc.text, 'Xiaomi cache-write condition')
    if cache_condition != 'Limited-time Free':
        raise ValueError('Xiaomi cache-write promotion changed')
    tables = [t for t in doc.tables if t and t[0] == ['MiMo-V2.5 Series', 'Input (Cache Hit)', 'Input (Cache Miss)', 'Output']]
    if len(tables) != 2:
        raise ValueError('Xiaomi regional price tables changed')
    updates = {}
    for model_id in model_ids:
        api_id = {'mimo-v2-5-pro': 'mimo-v2.5-pro', 'mimo-v2-5': 'mimo-v2.5'}.get(model_id)
        if not api_id:
            raise ValueError('Unreviewed Xiaomi identity')
        china = unique_row(tables[0], api_id, 4)
        overseas = unique_row(tables[1], api_id, 4)
        cache, inp, out = map(money, overseas[1:])
        ccache, cinp, cout = [float(exact_match(r'¥(\d+(?:\.\d+)?)', cell, 'Xiaomi CNY rate')) for cell in china[1:]]
        updates[model_id] = [tier('overseas', 'Overseas USD token rates', inp, cache, out,
            'USD token table on the official English pricing page; cache-hit and miss input rates are separate. Region-specific RMB table is a distinct tier. Cache writes are currently described as Limited-time Free.'),
            dict(tier('china', 'China RMB token rates', cinp, ccache, cout, 'Official RMB table; no FX conversion.'), currency='CNY')]
    return updates


def tinker_prices(doc, model_ids):
    if 'All prices are per million tokens.' not in doc.text or 'Serverless Inference (Beta)' not in doc.text:
        raise ValueError('Tinker billing denominator or service status changed')
    table = unique_table(doc, ['Model', 'Tinker ID', 'Context', 'Prefill (Input)', 'Sample (Output)'])
    updates = {}
    for model_id in model_ids:
        label = {'inkling-small': 'Inkling-Small', 'inkling': 'Inkling'}.get(model_id)
        if not label:
            raise ValueError('Unreviewed Tinker identity')
        row = unique_row(table, label, 5)
        if row[1] != f'thinkingmachines/{label}:peft:262144:sampling-nvfp4' or row[2] != '256K':
            raise ValueError('Tinker serving configuration changed')
        inp, cache = exact_match(r'\$(\d+(?:\.\d+)?) \$(\d+(?:\.\d+)?) \(cached\)', row[3], 'Tinker input/cache')
        updates[model_id] = [tier('serverless-beta', 'Serverless inference · beta', float(inp), float(cache), money(row[4]),
            'Tinker Serverless Inference (Beta), 256K context, sampling-nvfp4 service. Training prefill/sample/train prices are separate; provider does not recommend intensive production use during beta.')]
    return updates


def google_prices(doc, model_ids):
    if model_ids != ['gemini-3-8-flash']:
        raise ValueError('Unreviewed Gemini pricing identity')
    tables = {}
    for table, heading in zip(doc.tables, doc.table_headings):
        if heading.get('h2') == 'gemini-3.8-flash' and heading.get('h3') in ('standard', 'batch', 'flex', 'priority'):
            mode = heading['h3']
            if mode in tables or table[0] != ['', 'Free Tier', 'Paid Tier, per 1M tokens in USD']:
                raise ValueError('Gemini mode, currency or denominator changed')
            tables[mode] = table
    if set(tables) != {'standard', 'batch', 'flex', 'priority'}:
        raise ValueError('Gemini requires all four exact mode tables')
    tiers = []
    pattern = r'\$(\d+(?:\.\d+)?) through December 31, 2026\. \$(\d+(?:\.\d+)?) starting January 1, 2027\.'
    for mode in ('standard', 'batch', 'flex', 'priority'):
        table = tables[mode]
        inp = exact_match('^' + pattern + '$', unique_row(table, 'Input price', 3)[2], 'Gemini input')
        out = exact_match('^' + pattern + '$', unique_row(table, 'Output price (including thinking tokens)', 3)[2], 'Gemini output')
        cache = exact_match('^' + pattern + r' \$(\d+(?:\.\d+)?) / 1,000,000 tokens per hour \(storage price\) through December 31, 2026\. \$(\d+(?:\.\d+)?) / 1,000,000 tokens per hour \(storage price\) starting January 1, 2027\.$',
                            unique_row(table, 'Context caching price', 3)[2], 'Gemini cache')
        for year, index in ((2026, 0), (2027, 1)):
            storage = float(cache[index + 2])
            period = 'through 2026-12-31' if year == 2026 else 'from 2027-01-01'
            note = f'Paid Gemini API; {period}. Cache storage costs ${storage:g} per 1M tokens/hour; tools and grounding add separate charges.'
            dates = {'effectiveThrough': '2026-12-31'} if year == 2026 else {'effectiveFrom': '2027-01-01'}
            tiers.append(tier(f'{mode}-{year}', f'{mode.title()} · {period}', float(inp[index]), float(cache[index]), float(out[index]), note,
                              cacheStoragePerMTokenHour=storage, **dates))
    if doc.checked_at[:10] >= '2027-01-01':
        tiers = [tiers[1], tiers[0], *tiers[2:]]
    return {'gemini-3-8-flash': tiers}


def mistral_prices(doc, model_ids):
    if model_ids != ['mistral-medium-3-5'] or 'Mistral Medium 3.5' not in doc.text or 'Price USD EUR' not in doc.text:
        raise ValueError('Unreviewed Mistral identity')
    found = []
    for chunk in re.findall(r'self\.__next_f\.push\((\[.*?\])\)</script>', doc.raw_html):
        try:
            payload = json.loads(chunk)[1]
        except (ValueError, IndexError, TypeError):
            continue
        if not isinstance(payload, str):
            continue
        for match in re.finditer(r'"pricing":', payload):
            try:
                value, length = json.JSONDecoder().raw_decode(payload[match.end():])
            except ValueError:
                continue
            if not isinstance(value, dict):
                continue
            if not payload[match.end() + length:].startswith(',"isRetired":false'):
                raise ValueError('Mistral model retirement status changed')
            found.append(value)
    if len(found) != 1:
        raise ValueError('Mistral structured pricing missing or ambiguous')
    value = found[0]
    if value.get('free') is not False or value.get('type') != 'custom':
        raise ValueError('Mistral billing method changed')
    prices = []
    for key in ('input', 'output'):
        rows = value.get(key)
        if not isinstance(rows, list) or len(rows) != 1 or rows[0].get('denominator') != '/M Tokens':
            raise ValueError('Mistral billing tier or denominator changed')
        amount = rows[0].get('price')
        if isinstance(amount, bool) or not isinstance(amount, (int, float)) or not math.isfinite(amount) or amount < 0:
            raise ValueError('Invalid Mistral price')
        prices.append(amount)
    return {'mistral-medium-3-5': [tier('standard', 'Standard', prices[0], None, prices[1],
        'La Plateforme USD pricing. Cached-input rate is not stated on the reviewed model page; EUR tab is not converted.')]}


ADAPTERS = {'openai-api-pricing': openai_prices, 'anthropic-api-pricing': anthropic_prices,
            'deepseek-api-pricing': deepseek_prices, 'zai-api-pricing': zai_prices,
            'moonshot-api-pricing': narrative_prices, 'spacexai-api-pricing': narrative_prices,
            'tencent-api-pricing': narrative_prices, 'qwen-api-pricing': qwen_prices,
            'qwen-flash-api-pricing': qwen_prices, 'minimax-api-pricing': minimax_prices,
            'xiaomi-api-pricing': xiaomi_prices, 'tinker-api-pricing': tinker_prices,
            'google-api-pricing': google_prices, 'mistral-api-pricing': mistral_prices}


def parse_prices(source, body, content_type, previous_ledger, condition_documents=None):
    """Return a new ledger; failure never modifies previous_ledger or trusts partial rows."""
    if not isinstance(body, bytes) or not body or len(body) > 5 * 1024 * 1024:
        raise ValueError('Invalid or oversized pricing document')
    if 'html' not in content_type.lower():
        raise ValueError('Unsupported pricing document content type')
    digest = hashlib.sha256(body).hexdigest()
    checked_at = source.get('checkedAt') or datetime.now(timezone.utc).isoformat()
    verified_conditions, condition_rates = validate_condition_documents(source, condition_documents, checked_at)
    if source.get('id') not in ADAPTERS:
        # A byte-identical reviewed document can confirm manually extracted rates
        # and known absence. Any changed document requires a fresh human review.
        if digest != source.get('expectedSha256'):
            raise ValueError('Official pricing document changed; no reviewed adapter for this source. Manual price review required')
        ledger = deepcopy(previous_ledger)
        matched = [row for row in ledger.get('models', []) if row['modelId'] in source.get('modelIds', [])]
        if not matched or any(row.get('sha256') != digest or row.get('sourceUrl') != source['url'] or row['provider'] != source['provider'] for row in matched):
            raise ValueError('Reviewed price evidence does not match this exact source document')
        for row in matched:
            row.update(verifiedAt=checked_at, stale=False, verificationMethod='reviewed-snapshot-sha256',
                       freshness=dict(status='fresh', checkedAt=checked_at, lastSuccessAt=checked_at))
        ledger['lastCheckedAt'] = checked_at
        return ledger
    document = PriceDocument()
    try:
        document.raw_html = body.decode('utf-8', errors='strict')
        document.checked_at = checked_at
        document.condition_rates = condition_rates
        fragment = document.raw_html
        if source['id'] == 'google-api-pricing':
            # Later unrelated legacy sections contain malformed table markup.
            # Only the exact reviewed model section participates in this adapter.
            fragment = exact_match(r'(<h2\b[^>]*id="gemini-3\.8-flash"[^>]*>[\s\S]*?)(?=<h2\b)', fragment, 'Gemini 3.8 Flash section')
        document.feed(fragment)
        document.close()
    except (UnicodeDecodeError, RecursionError) as error:
        raise ValueError('Invalid pricing HTML') from error
    if document.table is not None or document.cell is not None:
        raise ValueError('Truncated pricing document')
    model_ids = source.get('pricedModelIds', source.get('modelIds', []))
    if not model_ids or len(model_ids) != len(set(model_ids)):
        raise ValueError('Pricing source requires unique exact model identities')
    if any(model_id not in source.get('modelIds', []) for model_id in model_ids):
        raise ValueError('Priced identity is not linked to this source')
    updates = ADAPTERS[source['id']](document, model_ids)
    ledger = deepcopy(previous_ledger)
    rows = {row['modelId']: row for row in ledger.get('models', [])}
    if any(model_id not in rows for model_id in updates):
        raise ValueError('Pricing source model absent from reviewed ledger')
    for model_id, tiers in updates.items():
        if any(t['input'] is None or t['output'] is None for t in tiers):
            raise ValueError('Published input/output rate disappeared; manual review required')
        for t in tiers:
            for key in ('input', 'cachedInput', 'output', 'cacheWrite', 'cacheWrite5m', 'cacheWrite1h', 'cacheStoragePerMTokenHour'):
                value = t.get(key)
                if value is not None and (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0):
                    raise ValueError('Invalid normalized monetary amount')
        row = rows[model_id]
        if row['provider'] != source['provider']:
            raise ValueError('Pricing source provider does not match model')
        row.update({key: tiers[0][key] for key in ('input', 'cachedInput', 'output', 'currency', 'conditions')})
        row.update(tiers=tiers, unit='per 1M tokens', priceStatus='verified', verifiedAt=checked_at,
                   sourceUrl=source['url'], sourceId=source['id'], sha256=digest,
                   verificationMethod='exact-source-adapter', adapterVersion=2, stale=False,
                   freshness=dict(status='fresh', checkedAt=checked_at, lastSuccessAt=checked_at))
        linked_conditions = [item for item in verified_conditions if model_id in item['modelIds']]
        if linked_conditions:
            row['conditionsSources'] = linked_conditions
        row.pop('rawPath', None)  # Runtime bytes belong to the caller's cache, not the bundled snapshot.
    for row in ledger.get('models', []):
        if row['modelId'] in source.get('modelIds', []) and row['modelId'] not in updates and row.get('priceStatus') != 'verified':
            # Source reachability can recover without asserting that a historical
            # checkpoint or a benchmark harness has become a priced API SKU.
            row.update(stale=False, freshness=dict(status='source-checked', checkedAt=checked_at,
                lastSuccessAt=checked_at, scope='Source retrieved; exact API price remains unavailable.'))
    ledger['lastCheckedAt'] = checked_at
    return ledger
