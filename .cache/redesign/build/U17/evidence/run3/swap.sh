#!/bin/bash
# swap.sh head|unit : serve one copy's Vite dev server on 5200 (my only two ports), both proxying to
# wt-u17's backend on 5201 (the backend serves data/, which U17 does not change). Kills only Vite
# processes whose cwd is inside the copy being stopped.
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
want=$1
for W in $S/wt-u17 $S/u17-head; do
  for p in /proc/[0-9]*; do
    c=$(readlink $p/cwd 2>/dev/null); pid=${p#/proc/}
    [ "$pid" = "$$" ] && continue
    cmd=$(tr '\0' ' ' < $p/cmdline 2>/dev/null)
    case "$c" in $W|$W/*) case "$cmd" in *vite*) kill $pid 2>/dev/null;; esac;; esac
  done
done
for i in $(seq 1 20); do curl -s -o /dev/null --max-time 1 http://127.0.0.1:5200/ || break; sleep 0.5; done
W=$S/wt-u17; [ "$want" = head ] && W=$S/u17-head
mkdir -p $W/.logs
cd $W && (ATLAS_BACKEND_PORT=5201 setsid nohup npx vite --host 127.0.0.1 --port 5200 --strictPort > .logs/vite.log 2>&1 < /dev/null &)
for i in $(seq 1 60); do curl -s -o /dev/null --max-time 3 http://127.0.0.1:5200/ && break; sleep 1; done
# Warm the module graph the way a first visit would (both copies alike).
curl -s -o /dev/null --max-time 60 "http://127.0.0.1:5200/dashboard?view=launches"
echo "$want on 5200: $(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:5200/)"
