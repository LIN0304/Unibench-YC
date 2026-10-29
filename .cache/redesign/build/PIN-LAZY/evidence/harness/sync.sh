#!/bin/bash
# Copy PIN-LAZY's owned files from the main tree into a worktree, plus the
# harness stubs (P-LAZY-4) and, with --pins, the P-LAZY-1/2 spec copies.
set -euo pipefail
R=/home/user/Unibench-YC
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
W=${1:?worktree}
shift
while read -r f; do
  [ -z "$f" ] && continue
  if [ "$f" = "vite.config.ts" ]; then
    # keep the copy's harness lines: apply only the one rule line
    python3 - "$W/vite.config.ts" <<'PY'
import sys
p=sys.argv[1]; s=open(p).read()
old='            id.includes("/src/components/lineage/") ||\n            id.includes("/src/lib/lineageLayout.ts")'
new='            id.includes("/src/components/lineage/") ||\n            id.includes("/src/lib/benchmarkGraph.ts") ||\n            id.includes("/src/lib/lineageLayout.ts")'
if new not in s:
    assert old in s, "rule not found"
    s=s.replace(old,new,1); open(p,"w").write(s)
PY
    continue
  fi
  if [ -e "$R/$f" ]; then mkdir -p "$W/$(dirname "$f")"; cp -a "$R/$f" "$W/$f"; fi
done < "$S/pinlazy-build-scripts/owned.txt"
D=$R/.cache/redesign/build/PIN-LAZY
cp -a "$D/draft-stubs/src/components/launches/ModelReleasesView.tsx" "$W/src/components/launches/"
cp -a "$D/draft-stubs/src/components/lineage/BenchmarkGraphView.tsx" "$W/src/components/lineage/"
if [ "${1:-}" = "--pins" ]; then
  for f in tests/e2e/cosmic-foundation.spec.ts tests/e2e/shell-navigation.spec.ts; do
    [ -e "$S/pinlazy-build-scripts/pins/$f" ] && cp -a "$S/pinlazy-build-scripts/pins/$f" "$W/$f"
  done
fi
echo synced "$W"
