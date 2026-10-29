#!/bin/bash
# Snapshot the whole working tree (tracked, untracked and the orchestration notes
# under .cache) to the backup branch, without touching HEAD or the real index.
# The real branch only ever receives verified commits; this branch is a safety net.
set -euo pipefail
R=/home/user/Unibench-YC
B=claude/exciting-hawking-5f3ppd-wip
cd "$R"
IDX=$(mktemp)
trap 'rm -f "$IDX"' EXIT
cp .git/index "$IDX"
export GIT_INDEX_FILE="$IDX"
git add -A -- .
# Text notes, specs, scripts and reports under .cache; no media, no big dumps, and
# never the raw transcript extract (recovered-raw.md stays local).
find .cache -type f -size -1500k \
  \( -name '*.md' -o -name '*.json' -o -name '*.js' -o -name '*.mjs' -o -name '*.cjs' \
     -o -name '*.ts' -o -name '*.tsx' -o -name '*.css' -o -name '*.py' -o -name '*.sh' \
     -o -name '*.txt' -o -name '*.patch' -o -name '*.diff' \) \
  -not -path '*/node_modules/*' -not -name 'recovered-raw.md' -print0 | xargs -0 -r git add -f --
TREE=$(git write-tree)
MSG="wip snapshot $(date -u +%Y-%m-%dT%H:%MZ) on $(git rev-parse --short HEAD) (unverified; backup only)"
C=$(git commit-tree "$TREE" -p HEAD -m "$MSG")
for i in 1 2 3 4; do
  if git push -q --force origin "$C:refs/heads/$B"; then echo "pushed $C to $B"; exit 0; fi
  sleep $((2**i))
done
echo "push failed" >&2; exit 1
