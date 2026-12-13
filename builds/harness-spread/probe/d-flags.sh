#!/bin/bash
# d-flags.sh: which spellings of the gemini-dir flag print mode accepts. Every call names a dir in the
# probe root. (The first round also tried ANTIGRAVITY_GEMINI_DIR with no flag; that run fell back to the
# real ~/.gemini, so it is not repeated: probe.md d.)
set -euo pipefail
source "$(dirname "$0")/common.sh"
R="$(run_dir dflags)"; mkdir -p "$R/ws"; cd "$R/ws"
export CMUX_ANTIGRAVITY_HOOKS_DISABLED=1
try() { # try <label> <args...>: agy with exactly these args (no added --gemini_dir); fails if ~/.gemini changed
  local l="$1"; shift
  local stamp; stamp="$(mktemp "$PROBE_ROOT/.stamp.XXXXXX")"; sleep 1
  echo "== $l"; local rc=0
  "$AGY" "$@" --print-timeout 120s -p "Reply with exactly: OK" > "$R/$l.out" 2>&1 || rc=$?
  head -2 "$R/$l.out" | sed "s#$PROBE_ROOT#<probe>#g"; echo "exit=$rc"
  [ -z "$(find "$REAL_GEMINI" -newer "$stamp" 2>/dev/null | head -1)" ] || die "the real ~/.gemini changed during $l"
  rm -f "$stamp"
}
try underscore-equals "--gemini_dir=$R/g1"
try underscore-space --gemini_dir "$R/g2"
try hyphen-equals "--gemini-dir=$R/g3"
for g in g1 g2 g3; do printf '%s created: ' $g; [ -d "$R/$g/antigravity-cli" ] && echo yes || echo no; done
