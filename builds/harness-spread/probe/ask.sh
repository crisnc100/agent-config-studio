#!/bin/bash
# ask.sh <gemini_dir> <label> <prompt>: one print-mode agy call from an empty workspace next to the gemini dir.
set -euo pipefail
source "$(dirname "$0")/common.sh"
G="$1"; L="$2"; P="$3"
case "$L" in ''|*[!A-Za-z0-9._-]*) die "bad label '$L'";; esac
inside_root "$G" || die "$G is outside $PROBE_ROOT"
W="$(dirname "$G")/ws-$L"; rm -rf -- "$W"; mkdir -p "$W"; cd "$W"
rc=0; CMUX_ANTIGRAVITY_HOOKS_DISABLED=1 agy_run "$G" --print-timeout 240s -p "$P" > "$W.out" 2> "$W.err" || rc=$?
echo "[$L] agy_exit=$rc"; cat "$W.out"; echo; head -c 400 "$W.err"
