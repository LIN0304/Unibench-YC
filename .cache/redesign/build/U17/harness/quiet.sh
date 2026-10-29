#!/bin/bash
# U17's pending-quiet performance checks (SPEC §6.4, R-17, R-18, A-U17-13), for a quiet machine
# (1-minute load < 4). Self-contained: makes two port-free worktrees at the current HEAD,
#   head: HEAD + PIN-LAZY's build files (if HEAD lacks them) + both U0 stubs (P-LAZY-4)
#   unit: HEAD + PIN-LAZY's build files (same) + U17's files from the main tree (+ the lineage stub
#         when HEAD still has U0's lineage stub)
# builds both (production), measures N interleaved runs per mode (head first in each pair, a fresh
# browser per run, served through page.route), prints medians and verdicts, and removes the
# worktrees.   quiet.sh [N=6] [modes="deep rail dash"]
set -u
R=/home/user/Unibench-YC
H=$R/.cache/redesign/build/U17/harness
D=$R/.cache/redesign/build/PIN-LAZY
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
N=${1:-6}; MODES=${2:-"deep rail dash"}
OUT=$S/u17-quiet-$(date -u +%Y%m%dT%H%M%S).jsonl
PINLAZY="src/App.tsx src/lib/motion.ts src/main.tsx src/components/LazyView.tsx src/components/lazy-view.css scripts/check-budgets.mjs vite.config.ts"
U17="src/components/launches src/cosmic/pages/launches.css data/releases/survey-gaps.json"
echo "load at start: $(cut -d' ' -f1-3 /proc/loadavg) (SPEC §6.4 wants < 4)"
make_copy() {
  local W=$1 side=$2
  [ -e "$W" ] && { git -C "$R" worktree remove --force "${W:?}" 2>/dev/null || rm -rf "${W:?}"; }
  git -C "$R" worktree add --detach "$W" HEAD >/dev/null 2>&1 || return 1
  if [ ! -e "$W/src/components/LazyView.tsx" ]; then
    for f in $PINLAZY; do cp -a "$R/$f" "$W/$f"; done
  fi
  if grep -q "Arriving in this build" "$W/src/components/lineage/BenchmarkGraphView.tsx"; then
    cp -a "$D/draft-stubs/src/components/lineage/BenchmarkGraphView.tsx" "$W/src/components/lineage/"
  fi
  if [ "$side" = head ]; then
    if grep -q "Arriving in this build" "$W/src/components/launches/ModelReleasesView.tsx"; then
      cp -a "$D/draft-stubs/src/components/launches/ModelReleasesView.tsx" "$W/src/components/launches/"
    fi
  else
    for f in $U17; do rm -rf "${W:?}/$f"; mkdir -p "$W/$(dirname "$f")"; cp -a "$R/$f" "$W/$f"; done
  fi
  ln -s "$R/node_modules" "$W/node_modules"
  python3 - "$W/vite.config.ts" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
s = s.replace("plugins: [react()],", 'plugins: [react()],\n  cacheDir: ".vite-cache",', 1)
open(p, "w").write(s)
PY
  ( cd "$W" && npm run build:pulse >/dev/null 2>&1 && npx vite build --outDir dist-q > "$W/build.log" 2>&1 ) || { echo "build failed in $W"; return 1; }
}
A=$S/u17q-head; B=$S/u17q-unit
make_copy "$A" head || exit 1
make_copy "$B" unit || exit 1
: > "$OUT"
for mode in $MODES; do
  for i in $(seq 1 "$N"); do
    for side in head unit; do
      dist=$A/dist-q; [ "$side" = unit ] && dist=$B/dist-q
      extra=""; [ "$mode" = deep ] && [ "$side" = unit ] && extra="year,quarter,unit,models,unverified,unverified-off,previews,previews-off,provider,provider-off,sort,sort-off"
      line=$(nice -n -15 timeout 180 node "$H/measure.mjs" "$dist" "$mode" $extra)
      echo "{\"side\":\"$side\",\"mode\":\"$mode\",\"run\":$i,\"load\":\"$(cut -d' ' -f1 /proc/loadavg)\",\"m\":${line:-null}}" >> "$OUT"
    done
  done
done
python3 "$H/verdict.py" "$OUT"
echo "runs: $OUT"
git -C "$R" worktree remove --force "${A:?}"; git -C "$R" worktree remove --force "${B:?}"; git -C "$R" worktree prune
