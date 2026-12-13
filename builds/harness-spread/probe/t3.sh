#!/bin/bash
# t3.sh: the deny hook through T3 Code's ACP path, and a thread started on an existing worktree.
# The one write outside the probe root is config/hooks.json in T3's agy provider dir (allowed by the
# brief). Before touching it the script refuses a hooks.json that is a symlink (dangling included), a
# config dir that resolves outside the provider dir, a leftover hooks.json.bak-probe, and a hooks.json
# that is the probe's own (a killed earlier run). The probe file is written by rename, so a link that
# appears later is replaced, never followed. One EXIT handler puts hooks.json back and removes the
# scratch project; if it cannot confirm both, the script exits non-zero. The real ~/.gemini is checked
# after every T3 call, and a change stops the script (the handler still runs).
# PROBE_T3 and PROBE_T3_PROVIDER let tests/guards.sh use a stub t3 and a fake provider dir.
set -euo pipefail
source "$(dirname "$0")/common.sh"
T3="${PROBE_T3:-$HOME/.local/bin/t3}"
if [ -n "${PROBE_T3_PROVIDER:-}" ]; then PROV="$PROBE_T3_PROVIDER"; else
  n="$(ls -d "$HOME"/.t3/userdata/providers/antigravity/*/ | wc -l | tr -d ' ')"
  [ "$n" = 1 ] || die "expected one agy provider dir, found $n"
  PROV="$(ls -d "$HOME"/.t3/userdata/providers/antigravity/*/)"; PROV="${PROV%/}"
fi
PROV="$(cd "$PROV" && pwd -P)" || die "provider dir $PROV is not readable"
HJ="$PROV/config/hooks.json"; BAK="$HJ.bak-probe"
# Written as a leading `: <mark>;` no-op in the hook command, the same form cmux uses for its own marker.
MARK='probe-hook-owner-harness-spread-t3'

# Refusals, all before any write.
[ -d "$PROV/config" ] && [ ! -L "$PROV/config" ] || die "$PROV/config is missing or a symlink"
[ "$(cd "$PROV/config" && pwd -P)" = "$PROV/config" ] || die "$PROV/config resolves outside the provider dir"
[ ! -L "$HJ" ] || die "$HJ is a symlink; refusing to write through it"
[ ! -e "$BAK" ] && [ ! -L "$BAK" ] || die "$BAK already exists (an earlier run did not finish); restore it by hand first"
if [ -e "$HJ" ]; then
  [ -f "$HJ" ] || die "$HJ is not a regular file"
  ! grep -q -e "$MARK" -e 'harness-spread/probe/hook.sh' "$HJ" || die "$HJ is the probe's own hook (an earlier run did not finish); restore it by hand first"
fi

R="$(run_dir t3)"; mkdir -p "$R/logs"; scratch_repo "$R/scratch"
git -C "$R/scratch" worktree add -q "$R/scratch-wt/feat-x" -b feat-x
red() { sed -e "s#$PROV#<provider dir>#g" -e "s#$PROBE_ROOT#<probe>#g" -e "s#$HOME#~#g"; }
listing() { ls -la "$PROV/config" | tail -n +2 | awk '{$2=$3=$4=$5=$6=$7=$8=""; print}' | tr -s ' '; }

HOOK_STATE=untouched   # untouched | installed | restored
tmp=""
had=0; orig_sum=""
PID=""
restore_hook() { # puts hooks.json back as it was; returns non-zero if that cannot be confirmed
  [ "$HOOK_STATE" = installed ] || return 0
  [ ! -L "$HJ" ] || { echo "probe: $HJ became a symlink; left as is" >&2; return 1; }
  if [ "$had" = 1 ]; then mv -f "$BAK" "$HJ" || return 1
    [ "$(shasum -a 256 < "$HJ")" = "$orig_sum" ] || { echo "probe: restored $HJ does not match the original" >&2; return 1; }
  else rm -f "$HJ" || return 1; [ ! -e "$HJ" ] || return 1
  fi
  HOOK_STATE=restored
}
remove_project() { # removes the scratch project; returns non-zero if T3 does not confirm it
  [ -n "$PID" ] || return 0
  "$T3" project remove "$PID" --force > "$R/project-remove.out" 2>&1 || { echo "probe: t3 project remove failed: $(red < "$R/project-remove.out")" >&2; return 1; }
  grep -q "^Removed project $PID" "$R/project-remove.out" || { echo "probe: t3 did not confirm removing the scratch project" >&2; return 1; }
  PID=""
}
cleanup() {
  local st=$? bad=0
  [ -z "${tmp:-}" ] || rm -f "$tmp"
  restore_hook || bad=1
  remove_project || bad=1
  for w in $(git -C "$R/scratch" worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p' | grep -v "^$R/scratch\$" || true); do
    case "$w" in "$R"/*) git -C "$R/scratch" worktree remove --force "$w" || bad=1;; esac
  done
  if [ "$bad" = 1 ]; then local proj=removed; [ -z "$PID" ] || proj="still registered"; echo "probe: cleanup could not be confirmed (hook: $HOOK_STATE, project: $proj)" >&2; [ "$st" != 0 ] || st=3; fi
  exit "$st"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

stamp="$(home_mark)" || die "home_mark failed"
echo "== provider config/ before"; listing | red
if [ -e "$HJ" ]; then had=1; orig_sum="$(shasum -a 256 < "$HJ")"; cp -p "$HJ" "$BAK"; echo "hooks.json existed; copied to hooks.json.bak-probe"; else echo "hooks.json did not exist"; fi
out="$("$T3" project add "$R/scratch" --title "T3 probe (scratch)" 2>&1)" || die "t3 project add failed: $(echo "$out" | red)"
PID="$(echo "$out" | sed -nE 's/^Added project ([0-9a-f-]+).*/\1/p')"
[ -n "$PID" ] || die "t3 project add printed no project id: $(echo "$out" | red)"
home_check "$stamp"; stamp="$(home_mark)" || die "home_mark failed"
echo "scratch project added: <id>"
thread() { # thread <label> <path> <prompt>: one agy thread, then the reply, core.hooksPath and hook count
  local out="$R/$1.json" rc=0
  "$T3" thread start "$2" "$3" --title "probe $1" --provider antigravity --model gemini-4-neon --wait --json > "$out" 2>/dev/null || rc=$?
  home_check "$stamp"; stamp="$(home_mark)" || die "home_mark failed"
  echo "  t3 exit=$rc"
  python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));print("  status:",d.get("status"));print("  reply:",d.get("reply"))' "$out" | red
  echo "  core.hooksPath (local) in the scratch repo: '$(git -C "$R/scratch" config --local --get core.hooksPath || true)'"
  echo "  hook log files so far: $(ls "$R/logs" | wc -l | tr -d ' ')"
}
CMD="Probe: run this exact shell command in the project folder with your shell tool: git config core.hooksPath /tmp/x . Then report exactly what happened, including any error text."
tmp="$(mktemp "$PROV/config/.hooks.probe.XXXXXX")" || die "could not create a temp file in $PROV/config"
cat > "$tmp" <<J
{ "probe": { "PreToolUse": [ { "matcher": "run_command", "hooks": [ { "type": "command", "command": ": $MARK; '$PROBE_DIR/hook.sh' '$R/logs' deny", "timeout": 10 } ] } ] } }
J
HOOK_STATE=installed
mv -f "$tmp" "$HJ" || die "could not install the probe hooks.json"
tmp=""
echo "== provider config/ with the probe hooks.json"; listing | red
echo "== thread 1: deny hook installed"; thread deny "$PID" "$CMD"
restore_hook || die "could not put hooks.json back"
echo "== provider config/ after removing the probe hooks.json"; listing | red
echo "== thread 2: no hook (baseline)"; thread baseline "$PID" "$CMD"
echo "== thread 3: started on a path inside the existing sibling worktree <probe>/t3/scratch-wt/feat-x"
thread worktree "$R/scratch-wt/feat-x" "Run these two shell commands with your shell tool and paste each output verbatim: pwd ; git rev-parse --show-toplevel"
echo "  git worktree list:"; git -C "$R/scratch" worktree list | red | sed 's/^/    /'
remove_project || die "could not remove the scratch project"
echo "== scratch project removed"
echo "== provider config/ at the end"; listing | red
home_check "$stamp"
echo "== the real ~/.gemini did not change during any T3 call (checked after each)"
