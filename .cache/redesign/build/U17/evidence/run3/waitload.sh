#!/bin/bash
# waitload.sh <max-1min-load> [max-seconds]: returns once the 1-minute load is below the bound.
max=$1; limit=${2:-3600}; t0=$(date +%s)
while :; do
  l=$(cut -d' ' -f1 /proc/loadavg)
  awk -v l="$l" -v m="$max" 'BEGIN{exit !(l<m)}' && { echo "load $l < $max at $(date +%T)"; exit 0; }
  [ $(( $(date +%s) - t0 )) -ge "$limit" ] && { echo "timeout: load $l at $(date +%T)"; exit 1; }
  sleep 10
done
