#!/bin/bash
# srv.sh stop-dev|start-dev|stop-preview|start-preview <copy-name> <vite-port> <backend-port>
# Stops only a Vite process whose cwd is inside the named copy (and whose
# command line names the port); starts dev or preview for that copy.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
ACT=${1:?}; W="$S/${2:?}"; VP=${3:?}; BP=${4:?}
stopmatch() {
  for p in /proc/[0-9]*; do
    c=$(readlink "$p/cwd" 2>/dev/null || true)
    case "$c" in "$W"|"$W"/*) ;; *) continue ;; esac
    cmd=$(tr '\0' ' ' < "$p/cmdline" 2>/dev/null || true)
    case "$cmd" in *vite*"$1"*--port\ $VP*) echo "stop ${p#/proc/}: $cmd"; kill "${p#/proc/}" 2>/dev/null || true ;; esac
  done
}
case "$ACT" in
  stop-dev) stopmatch "--host" ;;
  stop-preview) stopmatch "preview" ;;
  start-dev)
    ( cd "$W" && ATLAS_BACKEND_PORT=$BP setsid nohup npx vite --host 127.0.0.1 --port "$VP" --strictPort > .logs/vite.log 2>&1 < /dev/null & ) ;;
  start-preview)
    ( cd "$W" && ATLAS_BACKEND_PORT=$BP setsid nohup nice -n -15 npx vite preview --outDir ${OUTDIR:-dist-ab} --host 127.0.0.1 --port "$VP" --strictPort > .logs/preview.log 2>&1 < /dev/null & ) ;;
esac
case "$ACT" in start-*)
  for i in $(seq 1 60); do curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$VP/" && { echo "up on $VP"; exit 0; }; sleep 1; done
  echo "not up on $VP"; exit 1 ;;
esac
