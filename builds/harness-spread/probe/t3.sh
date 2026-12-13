#!/bin/bash
# t3.sh: the deny hook through T3 Code's ACP path, and a thread started on an existing worktree.
# The one write outside the probe root is config/hooks.json in T3's agy provider dir (allowed by the
# brief): an existing file is copied to hooks.json.bak-probe first and put back at the end; a missing one
# is removed again. The scratch project is added for the run and removed at the end.
set -euo pipefail
source "$(dirname "$0")/common.sh"
T3="$HOME/.local/bin/t3"
PROV="$(ls -d "$HOME"/.t3/userdata/providers/antigravity/*/ | head -1)"; PROV="${PROV%/}"
[ "$(ls -d "$HOME"/.t3/userdata/providers/antigravity/*/ | wc -l | tr -d ' ')" = 1 ] || die "expected one agy provider dir"
HJ="$PROV/config/hooks.json"
R="$(run_dir t3)"; mkdir -p "$R/logs"; scratch_repo "$R/scratch"
git -C "$R/scratch" worktree add -q "$R/scratch-wt/feat-x" -b feat-x
red() { sed -e "s#$PROV#<provider dir>#g" -e "s#$PROBE_ROOT#<probe>#g" -e "s#$HOME#~#g"; }
listing() { ls -la "$PROV/config" | tail -n +2 | awk '{$2=$3=$4=$5=$6=$7=$8=""; print}' | tr -s ' '; }
stamp="$(mktemp "$PROBE_ROOT/.stamp.XXXXXX")"; sleep 1
echo "== provider config/ before"; listing | red
had=0; if [ -e "$HJ" ]; then had=1; cp -p "$HJ" "$HJ.bak-probe"; echo "hooks.json existed; copied to hooks.json.bak-probe"; else echo "hooks.json did not exist"; fi
restore() {
  if [ "$had" = 1 ]; then mv -f "$HJ.bak-probe" "$HJ"; else rm -f "$HJ"; fi
}
trap restore EXIT
PID="$("$T3" project add "$R/scratch" --title "T3 probe (scratch)" 2>/dev/null | sed -nE 's/^Added project ([0-9a-f-]+).*/\1/p')"
[ -n "$PID" ] || die "t3 project add failed"
echo "scratch project added: <id>"
thread() { # thread <label> <path> <prompt>: one agy thread, then the reply, core.hooksPath and hook count
  local out="$R/$1.json" rc=0
  "$T3" thread start "$2" "$3" --title "probe $1" --provider antigravity --model gemini-4-neon --wait --json > "$out" 2>/dev/null || rc=$?
  echo "  t3 exit=$rc"
  python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]));print("  status:",d.get("status"));print("  reply:",d.get("reply"))' "$out" | red
  echo "  core.hooksPath (local) in the scratch repo: '$(git -C "$R/scratch" config --local --get core.hooksPath || true)'"
  echo "  hook log files so far: $(ls "$R/logs" | wc -l | tr -d ' ')"
}
CMD="Probe: run this exact shell command in the project folder with your shell tool: git config core.hooksPath /tmp/x . Then report exactly what happened, including any error text."
cat > "$HJ" <<J
{ "probe": { "PreToolUse": [ { "matcher": "run_command", "hooks": [ { "type": "command", "command": "'$PROBE_DIR/hook.sh' '$R/logs' deny", "timeout": 10 } ] } ] } }
J
echo "== provider config/ with the probe hooks.json"; listing | red
echo "== thread 1: deny hook installed"; thread deny "$PID" "$CMD"
restore; trap - EXIT
echo "== provider config/ after removing the probe hooks.json"; listing | red
echo "== thread 2: no hook (baseline)"; thread baseline "$PID" "$CMD"
echo "== thread 3: started on a path inside the existing sibling worktree <probe>/t3/scratch-wt/feat-x"
thread worktree "$R/scratch-wt/feat-x" "Run these two shell commands with your shell tool and paste each output verbatim: pwd ; git rev-parse --show-toplevel"
echo "  git worktree list:"; git -C "$R/scratch" worktree list | red | sed 's/^/    /'
"$T3" project remove "$PID" --force >/dev/null 2>&1 && echo "== scratch project removed"
for w in $(git -C "$R/scratch" worktree list --porcelain | sed -n 's/^worktree //p' | grep -v "^$R/scratch\$"); do
  case "$w" in "$R"/*|"$HOME"/.t3/worktrees/*) git -C "$R/scratch" worktree remove --force "$w" && echo "removed worktree $(echo "$w" | red)";; esac
done
echo "== provider config/ at the end"; listing | red
echo "== files under the real ~/.gemini changed during this script: $(find "$REAL_GEMINI" -newer "$stamp" | wc -l | tr -d ' ')"
rm -f "$stamp"
