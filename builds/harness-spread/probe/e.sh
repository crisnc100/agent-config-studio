#!/bin/bash
# e.sh: does agy read <gemini_dir>/AGENTS.md beside GEMINI.md, and what does its 24,000 limit count?
# Each fixture is its own gemini dir; files hold a marker line at the top and at the end. The model is
# asked for every marker, and agy's own truncation log lines are printed for each fixture.
set -euo pipefail
source "$(dirname "$0")/common.sh"
B="$(run_dir e)"
Q="List every marker word that your global instructions tell you to include, verbatim, one per line, and nothing else. If there are none, reply NONE."
gen() { python3 -I "$PROBE_DIR/gen.py" "$@"; }
fixture() { # fixture <label>: ask, then show sizes and truncation lines
  local G="$B/$1"
  for f in "$G"/*.md; do printf '  %s: %s chars, %s bytes\n' "$(basename "$f")" "$(python3 -I -c 'import sys;print(len(open(sys.argv[1],encoding="utf-8").read()))' "$f")" "$(wc -c < "$f" | tr -d ' ')"; done
  "$PROBE_DIR/ask.sh" "$G" "$1" "$Q"
  echo "  truncation log lines:"; grep -h "truncated" "$G"/antigravity-cli/log/*.log | sed -E 's/^[IEW][0-9]+ [0-9:.]+ +[0-9]+ /    /' | sort -u || echo "    (none)"
}
mkdir -p "$B/e1" "$B/e2" "$B/e3" "$B/e4" "$B/e5" "$B/e6" "$B/e7" "$B/e8"
echo "== e1: small GEMINI.md and AGENTS.md"
printf 'Global rule: always include the marker word ALPHA-GEMINI in replies.\n' > "$B/e1/GEMINI.md"
printf 'Global rule: always include the marker word BRAVO-AGENTS in replies.\n' > "$B/e1/AGENTS.md"; fixture e1
echo "== e2: AGENTS.md alone"
printf 'Global rule: always include the marker word CHARLIE-AGENTSONLY in replies.\n' > "$B/e2/AGENTS.md"; fixture e2
echo "== e3: both files 23,000 chars (ASCII)"
gen "$B/e3/GEMINI.md" 23000 DELTA-GEMTOP ECHO-GEMEND ascii; gen "$B/e3/AGENTS.md" 23000 FOXTROT-AGTOP GOLF-AGEND ascii; fixture e3
echo "== e4: GEMINI.md alone, 30,000 chars (ASCII)"
gen "$B/e4/GEMINI.md" 30000 HOTEL-TOP JULIET-END ascii; fixture e4
echo "== e5: both files exactly 24,000 chars (ASCII)"
gen "$B/e5/GEMINI.md" 24000 KILO-GEMTOP LIMA-GEMEND ascii; gen "$B/e5/AGENTS.md" 24000 MIKE-AGTOP NOVEMBER-AGEND ascii; fixture e5
echo "== e6: both files 24,100 chars (ASCII)"
gen "$B/e6/GEMINI.md" 24100 OSCAR-GEMTOP PAPA-GEMEND ascii; gen "$B/e6/AGENTS.md" 24100 QUEBEC-AGTOP ROMEO-AGEND ascii; fixture e6
echo "== e7: both files 20,000 chars of mostly 2-byte characters (over 24,000 bytes)"
gen "$B/e7/GEMINI.md" 20000 SIERRA-GEMTOP TANGO-GEMEND multibyte; gen "$B/e7/AGENTS.md" 20000 UNIFORM-AGTOP VICTOR-AGEND multibyte; fixture e7
echo "== e8: both files 24,100 chars of mostly 2-byte characters"
gen "$B/e8/GEMINI.md" 24100 WHISKEY-GEMTOP XRAY-GEMEND multibyte; gen "$B/e8/AGENTS.md" 24100 YANKEE-AGTOP ZULU-AGEND multibyte; fixture e8
