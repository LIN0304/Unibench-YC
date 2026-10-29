#!/bin/bash
# Make a clean copy for judging a unit: a detached worktree at HEAD under the
# scratchpad, plus the listed files copied from the main tree, plus a
# harness-only Vite config (own cache dir, fonts allowed from the shared
# node_modules) that is never committed. Then start its own backend and Vite.
#
#   clean-copy.sh <name> <vite-port> <backend-port> [--base <rev>] [file ...]
#   clean-copy.sh --stop <name>      (kills only processes whose cwd is the copy, removes it)
#
# Prints the copy's path and ATLAS_TEST_BASE_URL. Ports must be unique per copy;
# never use 4317/4318 (the shared servers).
set -euo pipefail
R=/home/user/Unibench-YC
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
mkdir -p "$S"

if [ "${1:-}" = "--stop" ]; then
  W="$S/${2:?name}"
  for p in /proc/[0-9]*; do
    c=$(readlink "$p/cwd" 2>/dev/null || true)
    case "$c" in "$W"|"$W"/*) kill "${p#/proc/}" 2>/dev/null || true ;; esac
  done
  sleep 1
  git -C "$R" worktree remove --force "${W:?}" 2>/dev/null || rm -rf "${W:?}"
  git -C "$R" worktree prune
  echo "stopped and removed $W"
  exit 0
fi

NAME=${1:?name}; VP=${2:?vite port}; BP=${3:?backend port}; shift 3
BASE=HEAD
if [ "${1:-}" = "--base" ]; then BASE=${2:?rev}; shift 2; fi
W="$S/$NAME"
[ -e "$W" ] && { echo "$W exists; stop it first" >&2; exit 1; }
git -C "$R" worktree add --detach "$W" "$BASE" >/dev/null
for f in "$@"; do
  if [ -e "$R/$f" ]; then mkdir -p "$W/$(dirname "$f")"; cp -a "$R/$f" "$W/$f";
  else rm -f "$W/$f"; fi   # a file the unit deletes
done
ln -s "$R/node_modules" "$W/node_modules"
# Harness-only Vite config: own dep cache, and the shared node_modules allowed.
python3 - "$W/vite.config.ts" "$R" <<'PY'
import sys
p, r = sys.argv[1], sys.argv[2]
s = open(p).read()
s = s.replace("plugins: [react()],", 'plugins: [react()],\n  cacheDir: ".vite-cache",', 1)
s = s.replace("server: {", 'server: {\n    fs: { allow: [process.cwd(), "%s/node_modules"] },' % r, 1)
open(p, "w").write(s)
PY
git -C "$W" update-index --assume-unchanged vite.config.ts
mkdir -p "$W/.logs"
( cd "$W" && ATLAS_UI_PORT=$VP setsid nohup python3 -m backend.service --port "$BP" > .logs/backend.log 2>&1 & )
( cd "$W" && ATLAS_BACKEND_PORT=$BP setsid nohup npx vite --host 127.0.0.1 --port "$VP" --strictPort > .logs/vite.log 2>&1 & )
for i in $(seq 1 60); do
  curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$VP/" && break; sleep 2
done
echo "copy: $W"
echo "ATLAS_TEST_BASE_URL=http://127.0.0.1:$VP"
