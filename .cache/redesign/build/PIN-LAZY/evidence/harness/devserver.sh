#!/bin/bash
# Stops or starts the clean copy's Vite dev server (port 5000) and nothing
# else: a process is stopped only when its cwd is inside the copy and its
# command line is Vite's. The copy's backend (5001) keeps running.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
W=$S/pinlazy
case "${1:?stop|start}" in
  stop)
    for p in /proc/[0-9]*; do
      c=$(readlink "$p/cwd" 2>/dev/null || true)
      case "$c" in "$W"|"$W"/*) ;; *) continue ;; esac
      cmd=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null || true)
      case "$cmd" in *vite*--port\ 5000*) echo "stop ${p#/proc/}: $cmd"; kill "${p#/proc/}" 2>/dev/null || true ;; esac
    done ;;
  start)
    ( cd "$W" && ATLAS_BACKEND_PORT=5001 setsid nohup npx vite --host 127.0.0.1 --port 5000 --strictPort > .logs/vite.log 2>&1 < /dev/null & ) 
    for i in $(seq 1 60); do curl -s -o /dev/null --max-time 3 http://127.0.0.1:5000/ && { echo "vite up"; exit 0; }; sleep 2; done
    echo "vite did not come up"; exit 1 ;;
esac
