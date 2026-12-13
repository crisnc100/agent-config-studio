#!/bin/bash
# tests/guards.sh: the probe's safety checks with failing tools and bad provider dirs. Runs no agy and no
# t3: PROBE_AGY and PROBE_T3 point at stubs that only leave a "launched" file, and HOME, TMPDIR and the
# T3 provider dir are fake folders under one new temp folder. Exits non-zero if any case fails.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd -P)"
T="$(mktemp -d "${TMPDIR:-/tmp}/probe-guards.XXXXXX")"; T="$(cd "$T" && pwd -P)"
mkdir -p "$T/home/.gemini/config" "$T/tmp" "$T/bin"
printf '#!/bin/sh\ntouch "%s/launched-agy"\n' "$T" > "$T/bin/agy"
printf '#!/bin/sh\ntouch "%s/launched-t3"\nexit 1\n' "$T" > "$T/bin/t3"
# One folder per failing tool, put first on PATH for one case only.
for c in mktemp find rm mkdir; do mkdir -p "$T/stubs-$c"; printf '#!/bin/sh\necho "stub %s: failing" >&2\nexit 1\n' "$c" > "$T/stubs-$c/$c"; done
# find that works once (the scan before launch) and fails after
mkdir -p "$T/stubs-findonce"
printf '#!/bin/sh\nif [ -e "%s/find-used" ]; then echo "stub find: failing" >&2; exit 1; fi\ntouch "%s/find-used"\nexec /usr/bin/find "$@"\n' "$T" "$T" > "$T/stubs-findonce/find"
chmod +x "$T"/bin/* "$T"/stubs-*/*
export HOME="$T/home" TMPDIR="$T/tmp" PROBE_AGY="$T/bin/agy" PROBE_T3="$T/bin/t3"
fails=0
check() { # check <name> <expect: stop|ok> <launched file that must not exist or ""> <bash code>
  local name="$1" want="$2" mustnot="$3" code="$4" rc=0
  rm -f "$T"/launched-* "$T/find-used"
  bash -c "$code" > "$T/out.txt" 2>&1 || rc=$?
  local launched=no; [ -n "$mustnot" ] && [ -e "$T/$mustnot" ] && launched=yes
  local verdict=PASS
  if [ "$want" = stop ] && { [ "$rc" = 0 ] || [ "$launched" = yes ] || grep -q -e "caller went on" -e "got R=" "$T/out.txt"; }; then verdict=FAIL; fi
  if [ "$want" = ok ] && [ "$rc" != 0 ]; then verdict=FAIL; fi
  [ "$verdict" = PASS ] || fails=$((fails+1))
  local last; last="$(grep '^probe' "$T/out.txt" | tail -1 || true)"; [ -n "$last" ] || last="$(tail -1 "$T/out.txt")"
  printf '%s  %-58s exit=%s launched=%s | %s\n' "$verdict" "$name" "$rc" "$launched" "$(echo "$last" | sed "s#$T#<t>#g")"
}
SRC="set -euo pipefail; source '$HERE/common.sh'; R=\"\$(run_dir case)\"; mkdir -p \"\$R/g\"; cd \"\$R\""
check "agy_run: mktemp fails"                 stop launched-agy "$SRC; PATH='$T/stubs-mktemp':\$PATH; rc=0; agy_run \"\$R/g\" -p x || rc=\$?; echo \"caller went on, rc=\$rc\""
check "agy_run: find fails before launch"     stop launched-agy "$SRC; PATH='$T/stubs-find':\$PATH; rc=0; agy_run \"\$R/g\" -p x || rc=\$?; echo \"caller went on, rc=\$rc\""
check "agy_run: find fails after launch"      stop ""           "$SRC; PATH='$T/stubs-findonce':\$PATH; rc=0; agy_run \"\$R/g\" -p x || rc=\$?; echo \"caller went on, rc=\$rc\""
check "agy_run: ~/.gemini changes during call" stop ""          "$SRC; printf '#!/bin/sh\ntouch \"$T/home/.gemini/config/x\"\n' > '$T/bin/agy-writes'; chmod +x '$T/bin/agy-writes'; AGY='$T/bin/agy-writes'; rc=0; agy_run \"\$R/g\" -p x || rc=\$?; echo \"caller went on, rc=\$rc\""
check "agy_run: control, nothing fails"       ok   ""           "$SRC; rc=0; agy_run \"\$R/g\" -p x || rc=\$?; echo \"caller went on, rc=\$rc\""
check "run_dir: rm fails on an old dir"       stop ""           "set -euo pipefail; source '$HERE/common.sh'; mkdir -p \"\$PROBE_ROOT/old/x\"; PATH='$T/stubs-rm':\$PATH; R=\"\$(run_dir old)\"; echo \"got R=\$R\""
check "run_dir: mkdir fails"                  stop ""           "set -euo pipefail; source '$HERE/common.sh'; PATH='$T/stubs-mkdir':\$PATH; R=\"\$(run_dir new)\"; echo \"got R=\$R\""
# t3.sh refusals: each fake provider dir is checked before anything is written or t3 is called.
prov() { local p="$T/prov-$1"; rm -rf "$p"; mkdir -p "$p/config"; echo '{}' > "$p/config/config.json"; echo "$p"; }
P="$(prov link)";     ln -s "$T/home/.gemini/config/hooks.json" "$P/config/hooks.json"
check "t3.sh: hooks.json is a symlink (dangling)" stop launched-t3 "PROBE_T3_PROVIDER='$P' '$HERE/t3.sh'"
P="$(prov link2)";    echo '{"x":{}}' > "$T/home/.gemini/config/real-hooks.json"; ln -s "$T/home/.gemini/config/real-hooks.json" "$P/config/hooks.json"
check "t3.sh: hooks.json is a symlink to a real file" stop launched-t3 "PROBE_T3_PROVIDER='$P' '$HERE/t3.sh'"
P="$(prov bak)";      echo '{}' > "$P/config/hooks.json.bak-probe"
check "t3.sh: hooks.json.bak-probe already exists" stop launched-t3 "PROBE_T3_PROVIDER='$P' '$HERE/t3.sh'"
P="$(prov own)";      echo '{ "probe": { "PreToolUse": [ { "matcher": "run_command", "hooks": [ { "type": "command", "command": ": probe-hook-owner-harness-spread-t3; x", "timeout": 10 } ] } ] } }' > "$P/config/hooks.json"
check "t3.sh: hooks.json is the probe's own" stop launched-t3 "PROBE_T3_PROVIDER='$P' '$HERE/t3.sh'"
P="$T/prov-cfglink";  rm -rf "$P"; mkdir -p "$P" "$T/elsewhere"; ln -s "$T/elsewhere" "$P/config"
check "t3.sh: config/ is a symlink out of the provider dir" stop launched-t3 "PROBE_T3_PROVIDER='$P' '$HERE/t3.sh'"
P="$(prov clean)"
check "t3.sh: control, clean dir reaches t3 (stub fails), cleans up" stop "" "PROBE_T3_PROVIDER='$P' '$HERE/t3.sh'"
echo "  control dir after the run: $(ls -A "$P/config" | tr '\n' ' ')(t3 stub called: $([ -e "$T/launched-t3" ] && echo yes || echo no))"
# A t3 stub that plays the whole run: project add, threads, project remove. STUB_MODE picks a failure.
cat > "$T/bin/t3-play" <<S
#!/bin/sh
echo "\$*" >> "$T/t3-calls"
case "\$1 \$2" in
  "project add") echo "Added project 11111111-2222-3333-4444-555555555555 (T3 probe (scratch)) at x." ;;
  "thread start") [ "\${STUB_MODE:-}" = badjson ] && { echo "not json"; exit 0; }; [ "\${STUB_MODE:-}" = homewrite ] && touch "$T/home/.gemini/config/y"; echo '{"status":"completed","reply":"stub"}' ;;
  "project remove") [ "\${STUB_MODE:-}" = removefail ] && { echo "refused" >&2; exit 1; }; echo "Removed project 11111111-2222-3333-4444-555555555555 (T3 probe (scratch))." ;;
esac
S
chmod +x "$T/bin/t3-play"
play() { # play <name> <mode> <expect exit: zero|nonzero> <hooks.json before: none|existing>
  local P; P="$(prov "play-$2-$4")"; rm -f "$T/t3-calls"; local rc=0
  [ "$4" = existing ] && echo '{"user":{"Stop":[]}}' > "$P/config/hooks.json"
  PROBE_T3="$T/bin/t3-play" STUB_MODE="$2" PROBE_T3_PROVIDER="$P" "$HERE/t3.sh" > "$T/out.txt" 2>&1 || rc=$?
  local removed=no; grep -q "^project remove" "$T/t3-calls" && removed=yes
  local left; left="$(ls -A "$P/config" | grep -v -e '^config.json$' -e '^hooks.json$' | tr '\n' ' ' || true)"
  if [ "$4" = existing ]; then [ "$(cat "$P/config/hooks.json")" = '{"user":{"Stop":[]}}' ] || left="$left hooks.json-changed"
  else [ ! -e "$P/config/hooks.json" ] || left="$left hooks.json"; fi
  local verdict=PASS
  { [ "$3" = zero ] && [ "$rc" != 0 ]; } && verdict=FAIL
  { [ "$3" = nonzero ] && [ "$rc" = 0 ]; } && verdict=FAIL
  [ -z "$left" ] || verdict=FAIL
  [ "$removed" = yes ] || verdict=FAIL
  [ "$verdict" = PASS ] || fails=$((fails+1))
  printf '%s  %-58s exit=%s project-remove-called=%s left-in-config=[%s] | %s\n' "$verdict" "$1" "$rc" "$removed" "$left" "$(grep '^probe' "$T/out.txt" | tail -1 | sed "s#$T#<t>#g" || true)"
}
play "t3.sh: full stub run, no hooks.json before"            ok         zero    none
play "t3.sh: full stub run, user hooks.json before"          ok         zero    existing
play "t3.sh: thread returns bad JSON mid-run"                badjson    nonzero existing
play "t3.sh: project remove fails"                           removefail nonzero none
play "t3.sh: a thread changes ~/.gemini"                     homewrite  nonzero existing
for d in "$T"/prov-*; do [ -L "$d/config" ] && continue; [ -z "$(ls -A "$d/config" | grep -v -e '^config.json$' -e '^hooks.json$' -e '^hooks.json.bak-probe$')" ] || { echo "FAIL  leftover files in $d/config"; fails=$((fails+1)); }; done
echo "real hooks.json target untouched: $(cat "$T/home/.gemini/config/real-hooks.json")"
echo "failures: $fails"; rm -rf "$T"; [ "$fails" = 0 ]
