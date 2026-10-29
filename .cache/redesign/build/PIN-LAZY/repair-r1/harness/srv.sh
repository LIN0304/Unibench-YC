#!/bin/bash
# srv.sh stop-dev | start-dev   (the pinlazy-r1 copy's Vite dev server on 5000)
# Stops only processes whose cwd is inside the copy and whose command line
# runs vite on port 5000 (never the backend on 5001).
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
W="$S/pinlazy-r1"
case "${1:?}" in
  stop-dev)
    for p in /proc/[0-9]*; do
      c=$(readlink "$p/cwd" 2>/dev/null || true)
      case "$c" in "$W"|"$W"/*) ;; *) continue ;; esac
      cmd=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null || true)
      case "$cmd" in *vite*--port\ 5000*|*esbuild*--service*) echo "stop ${p#/proc/}: ${cmd:0:120}"; kill "${p#/proc/}" 2>/dev/null || true ;; esac
    done ;;
  start-dev)
    ( cd "$W" && ATLAS_BACKEND_PORT=5001 setsid nohup npx vite --host 127.0.0.1 --port 5000 --strictPort > .logs/vite.log 2>&1 < /dev/null > /dev/null & ) > /dev/null 2>&1
    for i in $(seq 1 60); do curl -s -o /dev/null --max-time 3 "http://127.0.0.1:5000/" && { echo "up on 5000"; exit 0; }; sleep 1; done
    echo "not up on 5000"; exit 1 ;;
esac
