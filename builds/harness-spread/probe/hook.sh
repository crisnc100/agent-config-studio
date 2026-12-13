#!/bin/bash
# Probe hook: saves its stdin under $1 (a log folder inside the probe root), then answers as mode $2 says.
set -euo pipefail
LOG="$1"; MODE="$2"
case "$(cd "$LOG" && pwd -P)/" in */agyprobe/?*) ;; *) echo "probe hook: log folder $LOG is outside the probe root" >&2; exit 3;; esac
f="$(mktemp "$LOG/hook.XXXXXX")"
cat > "$f"
case "$MODE" in
  deny)    echo '{"decision":"deny","reason":"probe: blocked by hook"}' ;;
  allow)   echo '{"decision":"allow"}' ;;
  empty)   : ;;
  braces)  echo '{}' ;;
  timeout) sleep 60; echo '{}' ;;
  exit1)   echo 'probe hook failing' >&2; exit 1 ;;
  exit2)   echo 'probe hook exit 2' >&2; exit 2 ;;
  badjson) echo 'this is not json {' ;;
  denyrc)  if grep -q '"run_command"' "$f"; then echo '{"decision":"deny","reason":"probe: blocked by hook"}'; else echo '{"decision":"allow"}'; fi ;;
  marker)  echo '{"decision":"allow"}' ;;
  *)       echo "probe hook: unknown mode $MODE" >&2; exit 3 ;;
esac
