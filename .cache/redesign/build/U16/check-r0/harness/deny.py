"""U16 checker: SPEC §6.6 item 2 deny-list over every collected word (words-*.json, families.csv)."""
import json, re, sys, collections
files = sys.argv[1:]
texts = []  # (where, text)
def walk(where, value):
    if isinstance(value, str):
        texts.append((where, value))
    elif isinstance(value, list):
        for i, v in enumerate(value):
            walk(f"{where}[{i}]", v)
    elif isinstance(value, dict):
        for k, v in value.items():
            walk(f"{where}.{k}", v)
for f in files:
    if f.endswith(".csv"):
        texts.append((f, open(f).read()))
    else:
        walk(f.rsplit("/", 1)[-1], json.load(open(f)))
DENY = [
    ("monitor-words", r"\b(now|currently|today|still (on|served|available)|no longer served|as of today|monitored|every 6 hours|installed|checked through|docs sources|API docs|NOT CHECKED|live|awaiting|pending|fully covered)\b"),
    ("benchmarks-near-number", r"(\b\d[\d,]*\b\W+(\w+\W+){0,3}benchmarks?\b)|(\bbenchmarks?\b\W+(\w+\W+){0,3}\d[\d,]*\b)"),
    ("models-near-75-252-502", r"(\b(75|252|502)\b\W+(\w+\W+){0,3}models?\b)|(\bmodels?\b\W+(\w+\W+){0,3}(75|252|502)\b)"),
    ("models-any", r"\bmodels?\b"),
    ("observations", r"\bobservations?\b"),
    ("cells", r"\bcells?\b"),
    ("sources-counted", r"\b\d[\d,]*\s+sources\b"),
    ("share-words", r"%|percent|\bshare\b|average|\bmean\b|median"),
    ("checked", r"\bcheck(ed|s)?\b"),
    ("as-of", r"\bas of\b"),
    ("undefined-null-nan", r"\b(undefined|null|NaN|Infinity)\b|\[object"),
    ("zero-dash", r"(^|\s)—(\s|$)"),
]
hits = collections.defaultdict(collections.Counter)
for where, text in texts:
    for line in re.split(r"\n+", text):
        for name, pattern in DENY:
            for m in re.finditer(pattern, line, flags=re.I):
                s = max(0, m.start() - 70)
                ctx = line[s : m.end() + 70].strip()
                hits[name][ctx] += 1
for name, _ in DENY:
    items = hits.get(name, {})
    print(f"=== {name}: {len(items)} distinct")
    for ctx, n in sorted(items.items(), key=lambda x: -x[1])[:60]:
        print(f"  [{n}] {ctx}")
