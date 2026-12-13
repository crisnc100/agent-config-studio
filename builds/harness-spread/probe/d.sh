#!/bin/bash
# d.sh (D7 option c): agy from a clean gemini dir. Records the sign-in log lines, the model actually used,
# whether a command runs in a never-trusted folder, and whether hooks in another gemini dir load.
# CMUX_ANTIGRAVITY_HOOKS_DISABLED is unset on purpose. "standin" plays the default home (~/.gemini): it
# holds a marker hook on SessionStart and PreToolUse. Run 1 points at a clean dir; run 2 (the control)
# points at the stand-in, to show the marker hook does fire when its dir is the one selected.
# Commands run with --dangerously-skip-permissions: in default mode agy wrote to the real
# ~/.gemini/sandbox/profiles even with --gemini_dir (results/d-sandbox-write.txt), so that mode is not rerun.
set -euo pipefail
source "$(dirname "$0")/common.sh"
unset CMUX_ANTIGRAVITY_HOOKS_DISABLED
R="$(run_dir d)"; mkdir -p "$R/clean" "$R/standin/config" "$R/marks"; scratch_repo "$R/ws"
M() { echo "'$PROBE_DIR/hook.sh' '$R/marks' marker"; }
cat > "$R/standin/config/hooks.json" <<J
{ "standin-marker": {
  "SessionStart": [ { "type": "command", "command": "$(M)", "timeout": 10 } ],
  "PreToolUse": [ { "matcher": "*", "hooks": [ { "type": "command", "command": "$(M)", "timeout": 10 } ] } ] } }
J
redact() { sed -E 's/as [^ ]+@[^ ]+/as <account>/; s/email=[^,]+/email=<account>/'; }
summ() { # summ <gemini dir>: sign-in, hooks and model lines from its cli log
  local log; log="$(ls "$1"/antigravity-cli/log/*.log | tail -1)"
  echo "  sign-in lines:"; grep -h -E "Print mode: (not authenticated|silent auth)|keyringAuth: loaded token|OAuth: authenticated|Auth succeeded" "$log" | sed -E 's/^[IEW][0-9]+ [0-9:.]+ +[0-9]+ /    /; s/expiry=[^ ]+ [^ ]+ [^ ]+ [^ ]+/expiry=<time>/' | redact | sort -u
  echo "  hook loading lines:"; grep -h "hooks_manager" "$log" | sed -E 's/^[IEW][0-9]+ [0-9:.]+ +[0-9]+ /    /' | sort -u || echo "    (none)"
  echo "  models in the transcript:"; find "$1" -name transcript_full.jsonl -exec grep -ohE '"model":"[^"]+"' {} + | sort | uniq -c | sed 's/^/   /' || true
}
cd "$R/ws"
P="Run the shell command: echo made > made.txt . Then reply with exactly DONE, or say why not."
echo "== run 1: --gemini_dir=clean --dangerously-skip-permissions, default model"
rc=0; agy_run "$R/clean" --dangerously-skip-permissions --print-timeout 180s -p "$P" > "$R/out1.txt" 2>&1 || rc=$?
echo "  exit=$rc reply: $(head -c 300 "$R/out1.txt")"; echo "  made.txt: $(cat made.txt 2>/dev/null || echo missing)"
echo "  stand-in marker hook calls: $(ls "$R/marks" | wc -l | tr -d ' ')"; summ "$R/clean"
echo "== run 2: --gemini_dir=clean --model gemini-4-carbon"
rc=0; agy_run "$R/clean" --model gemini-4-carbon --print-timeout 180s -p "Reply with exactly: CARBON-OK" > "$R/out2.txt" 2>&1 || rc=$?
echo "  exit=$rc reply: $(head -c 200 "$R/out2.txt")"; summ "$R/clean"
echo "  stand-in marker hook calls: $(ls "$R/marks" | wc -l | tr -d ' ')"
echo "== run 3 (control): --gemini_dir=standin"
rm -f made.txt
rc=0; agy_run "$R/standin" --dangerously-skip-permissions --print-timeout 180s -p "$P" > "$R/out3.txt" 2>&1 || rc=$?
echo "  exit=$rc reply: $(head -c 300 "$R/out3.txt")"
echo "  stand-in marker hook calls: $(ls "$R/marks" | wc -l | tr -d ' ') ($(cat "$R"/marks/* | grep -o '"hookEventName":"[A-Za-z]*"' | sort | uniq -c | tr -s ' ' | tr '\n' ';'))"
summ "$R/standin"
echo "== the real ~/.gemini did not change during any call (agy_run checks this and would have stopped the script)"
