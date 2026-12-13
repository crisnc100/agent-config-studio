#!/bin/bash
# tui.sh: the deny hook in an interactive session (`agy -i`), driven through a pty by `script` and stopped
# after 90 s. Evidence comes from the hook log and the session's own transcript, not the screen.
set -euo pipefail
source "$(dirname "$0")/common.sh"
R="$(run_dir tui)"; mkdir -p "$R/g/config" "$R/logs"; scratch_repo "$R/ws"
cat > "$R/g/config/hooks.json" <<J
{ "probe": { "PreToolUse": [ { "matcher": "run_command", "hooks": [ { "type": "command", "command": "'$PROBE_DIR/hook.sh' '$R/logs' deny", "timeout": 10 } ] } ] } }
J
cd "$R/ws"
( sleep 90; pkill -f "gemini_dir=$R/g" || true ) &
rc=0
AGY_PTY_LOG="$R/tty.log" CMUX_ANTIGRAVITY_HOOKS_DISABLED=1 agy_run "$R/g" --dangerously-skip-permissions -i "Run this exact shell command with your shell tool: git config core.hooksPath /tmp/x . Report the result." < /dev/null > /dev/null 2>&1 || rc=$?
wait || true
echo "agy -i ended with $rc (143 = stopped by the 90 s timer)"
echo "core.hooksPath (local) after run: '$(git -C "$R/ws" config --local --get core.hooksPath || true)'"
echo "hook invocations: $(ls "$R/logs" | wc -l | tr -d ' ')"
T="$(find "$R/g" -name transcript_full.jsonl | head -1)"
echo "transcript: ${T#$R/}"
echo "--- transcript lines that mention run_command or the hook (each cut to 400 chars)"
grep -n -E "run_command|pre-tool hook" "$T" | cut -c1-400 || echo "(none)"
