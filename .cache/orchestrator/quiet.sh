#!/bin/bash
# Quiet-window protocol: one agent at a time may hold the machine quiet for
# timing measurements (performance A/B, longest-task bounds). Everyone else
# waits before starting heavy work (vite build, vitest, Playwright, servers).
#
#   quiet.sh acquire <who> [minutes]   wait for any other holder, then hold the flag
#                                      (default and maximum hold: 40 minutes)
#   quiet.sh release <who>             drop the flag if <who> holds it
#   quiet.sh wait [<who>]              block while someone else holds a live flag;
#                                      returns after at most 9 minutes (call again
#                                      if it says "still quiet")
#   quiet.sh status                    show the holder, if any
#
# A flag past its expiry is stale and is ignored (and removed), so a holder that
# dies cannot block the machine for long.
set -u
F=/tmp/claude-0/QUIET.flag
mkdir -p /tmp/claude-0
now() { date -u +%s; }
live() {
  [ -f "$F" ] || return 1
  exp=$(sed -n 's/^expires=//p' "$F" 2>/dev/null)
  [ -n "$exp" ] && [ "$exp" -gt "$(now)" ] && return 0
  rm -f "$F"; return 1
}
holder() { sed -n 's/^who=//p' "$F" 2>/dev/null; }

cmd=${1:-status}; who=${2:-}
case "$cmd" in
  acquire)
    [ -n "$who" ] || { echo "usage: quiet.sh acquire <who> [minutes]" >&2; exit 2; }
    mins=${3:-40}; [ "$mins" -gt 40 ] && mins=40
    start=$(now)
    while live && [ "$(holder)" != "$who" ]; do
      [ $(( $(now) - start )) -ge 540 ] && { echo "still quiet: held by $(holder); call acquire again"; exit 3; }
      sleep 20
    done
    printf 'who=%s\nsince=%s\nexpires=%s\n' "$who" "$(date -u +%FT%TZ)" "$(( $(now) + mins * 60 ))" > "$F"
    echo "acquired by $who for $mins min"
    ;;
  release)
    if live && [ "$(holder)" = "$who" ]; then rm -f "$F"; echo "released by $who"; else echo "not held by $who"; fi
    ;;
  wait)
    start=$(now)
    while live && [ "$(holder)" != "$who" ]; do
      [ $(( $(now) - start )) -ge 540 ] && { echo "still quiet: held by $(holder); call wait again"; exit 3; }
      sleep 20
    done
    echo "clear"
    ;;
  status)
    if live; then cat "$F"; else echo "no live flag"; fi
    ;;
  *) echo "usage: quiet.sh acquire|release|wait|status [who] [minutes]" >&2; exit 2 ;;
esac
