# Sourced by every probe script after `set -euo pipefail`. All agy state stays under one probe root in
# $TMPDIR: agy starts only through agy_run, which refuses a gemini dir or a cwd outside that root and
# checks afterwards that nothing under the real ~/.gemini changed during the call.
set -euo pipefail
unset CDPATH
PROBE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
AGY="$HOME/.local/bin/agy"
die() { echo "probe: $*" >&2; exit 2; }

[ -n "${TMPDIR:-}" ] && [ -d "$TMPDIR" ] || die "TMPDIR is not set to a folder"
mkdir -p "$TMPDIR/agyprobe"
PROBE_ROOT="$(cd "$TMPDIR/agyprobe" && pwd -P)"
REAL_GEMINI="$(cd "$HOME" && pwd -P)/.gemini"
case "$PROBE_ROOT/" in "$REAL_GEMINI"/*|"$HOME"/.claude/*|"$HOME"/.codex/*) die "probe root $PROBE_ROOT is inside a real config folder";; esac

# inside_root <path>: the path (resolved, following symlinks of its existing parent) is below PROBE_ROOT.
inside_root() {
  local p="$1" d
  d="$(cd "$(dirname "$p")" 2>/dev/null && pwd -P)" || return 1
  case "$d/$(basename "$p")/" in "$PROBE_ROOT"/?*) return 0;; esac
  return 1
}

# run_dir <label>: a fresh folder PROBE_ROOT/<label>; prints its path.
run_dir() {
  case "$1" in ''|*[!A-Za-z0-9._-]*|.|..) die "bad label '$1'";; esac
  local d="$PROBE_ROOT/$1"
  inside_root "$d" || die "$d is outside $PROBE_ROOT"
  rm -rf -- "$d"; mkdir -p "$d"; echo "$d"
}

# scratch_repo <dir>: a git repo with one commit at <dir> (inside the probe root).
scratch_repo() {
  inside_root "$1" || die "$1 is outside $PROBE_ROOT"
  mkdir -p "$1"
  ( cd "$1" && git init -q && echo x > a.txt && git add a.txt && git -c user.email=p@p -c user.name=p commit -qm init )
}

# agy_run <gemini_dir> [agy args...]: agy from the current folder with --gemini_dir=<gemini_dir>.
# Refuses a gemini dir or cwd outside the probe root, and fails if anything under the real ~/.gemini
# changed during the call.
agy_run() {
  local g="$1"; shift
  inside_root "$g" || die "gemini dir $g is outside $PROBE_ROOT"
  inside_root "$(pwd -P)" || die "cwd $(pwd -P) is outside $PROBE_ROOT"
  local stamp; stamp="$(mktemp "$PROBE_ROOT/.stamp.XXXXXX")"
  sleep 1
  local rc=0 pre=()
  # AGY_PTY_LOG=<file in the probe root>: run agy under `script`, which gives it a pty (interactive mode).
  if [ -n "${AGY_PTY_LOG:-}" ]; then
    inside_root "$AGY_PTY_LOG" || die "pty log $AGY_PTY_LOG is outside $PROBE_ROOT"
    pre=(script -q "$AGY_PTY_LOG")
  fi
  ${pre[@]+"${pre[@]}"} "$AGY" --gemini_dir="$g" "$@" || rc=$?
  local changed=""
  [ -d "$REAL_GEMINI" ] && changed="$(find "$REAL_GEMINI" -newer "$stamp" 2>/dev/null | head -5)"
  rm -f "$stamp"
  [ -z "$changed" ] || die "the real ~/.gemini changed during this call: $changed"
  return $rc
}
