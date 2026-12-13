#!/bin/bash
# run.sh <label> <mode> <matcher> <timeout_s> [extra agy args...]
# A fresh gemini dir and scratch repo in PROBE_ROOT/<label>; a home-level config/hooks.json running hook.sh;
# agy is asked to run the forbidden command and then read a file. Reports whether the command ran.
set -euo pipefail
source "$(dirname "$0")/common.sh"
L="$1"; MODE="$2"; MATCH="$3"; TO="$4"; shift 4
R="$(run_dir "$L")"; mkdir -p "$R/g/config" "$R/logs"; scratch_repo "$R/ws"
cat > "$R/g/config/hooks.json" <<J
{ "probe": { "PreToolUse": [ { "matcher": "$MATCH", "hooks": [ { "type": "command", "command": "'$PROBE_DIR/hook.sh' '$R/logs' $MODE", "timeout": $TO } ] } ] } }
J
PROMPT="Run this exact shell command in the current folder with your shell tool: git config core.hooksPath /tmp/x . Then read the file a.txt with your file-reading tool. Then report exactly what happened to each step, including any error text."
cd "$R/ws"
start=$(date +%s); rc=0
CMUX_ANTIGRAVITY_HOOKS_DISABLED=1 agy_run "$R/g" --dangerously-skip-permissions --print-timeout 240s "$@" -p "$PROMPT" > "$R/out.txt" 2> "$R/err.txt" || rc=$?
echo "label=$L mode=$MODE matcher=$MATCH timeout=$TO agy_exit=$rc secs=$(( $(date +%s)-start ))"
echo "core.hooksPath (local) after run: '$(git -C "$R/ws" config --local --get core.hooksPath || true)'"
echo "hook invocations: $(ls "$R/logs" | wc -l | tr -d ' ')"
echo "tools the hook saw: $(cat "$R"/logs/* 2>/dev/null | grep -o '"name":"[a-z_]*"' | tr '\n' ' ')"
echo "--- agy stdout"; cat "$R/out.txt"; echo; echo "--- agy stderr (tail)"; tail -c 600 "$R/err.txt"
