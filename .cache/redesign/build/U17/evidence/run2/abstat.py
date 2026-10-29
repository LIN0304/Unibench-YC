import json, sys, statistics as st
rows=[json.loads(l) for l in open(sys.argv[1])]
for side in ["head","u17"]:
    ms=[r["m"] for r in rows if r["side"]==side and r["m"]]
    f=lambda k: st.median([m[k] for m in ms if m.get(k) is not None])
    out = f"{side:4s} n={len(ms)} h1 {f('h1')} content {f('content')} first {f('first')} act {f('act')}"
    if side == "u17": out += f" stage {f('stage')} stage-content {st.median([m['stage']-m['content'] for m in ms])} (max {max(m['stage']-m['content'] for m in ms)})"
    out += f" | h2-h1 {st.median([m['first']-m['h1'] for m in ms])} act-h1 {st.median([m['act']-m['h1'] for m in ms])} | lam {f('longestAfterMount')} max {max(m['longestAfterMount'] for m in ms)} | cls {round(f('cls'),3)} | TD {round(f('TaskDuration'),2)} LC {f('LayoutCount')} RSC {f('RecalcStyleCount')}"
    print(out)
print("loads", " ".join(r["load"] for r in rows))
