#!/bin/bash
# Build-only worktree (no servers): HEAD, plus optionally the PIN-LAZY files
# from a source directory and the P-LAZY-4 stub patch; then a production build
# into dist-ab. Harness only.
#   mkbuild.sh <name> head|unit <src-dir-for-unit-files>
set -euo pipefail
R=/home/user/Unibench-YC
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
NAME=${1:?name}; KIND=${2:?kind}; SRC=${3:-$R}
W="$S/$NAME"
[ -e "$W" ] && { echo "$W exists" >&2; exit 1; }
git -C "$R" worktree add --detach "$W" HEAD >/dev/null
if [ "$KIND" = unit ]; then
  for f in src/App.tsx src/lib/motion.ts src/main.tsx src/components/LazyView.tsx src/components/lazy-view.css \
           scripts/check-budgets.mjs vite.config.ts docs/COSMIC.md tests/lazy-view.test.ts \
           tests/e2e/reveal-late.spec.ts tests/e2e/reveal-revisit.spec.ts tests/e2e/reveal-lazy-isolation.spec.ts; do
    mkdir -p "$W/$(dirname "$f")"; cp -a "$SRC/$f" "$W/$f"
  done
  git -C "$W" apply "$R/.cache/redesign/build/PIN-LAZY/draft-stubs.patch"
fi
ln -s "$R/node_modules" "$W/node_modules"
python3 - "$W/vite.config.ts" "$R" <<'PY'
import sys
p, r = sys.argv[1], sys.argv[2]
s = open(p).read()
s = s.replace("plugins: [react()],", 'plugins: [react()],\n  cacheDir: ".vite-cache",', 1)
s = s.replace("server: {", 'server: {\n    fs: { allow: [process.cwd(), "%s/node_modules"] },' % r, 1)
open(p, "w").write(s)
PY
git -C "$W" update-index --assume-unchanged vite.config.ts
cd "$W"
python3 scripts/build-pulse-reference.py > .build-pulse.log 2>&1 || true
nice -n 5 npx vite build --outDir dist-ab > .build-ab.log 2>&1
tail -3 .build-ab.log
git -C "$W" status --short | head -30
