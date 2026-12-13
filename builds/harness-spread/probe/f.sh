#!/bin/bash
# f.sh: skills from <gemini_dir>/config/skills/<name>/SKILL.md, and skills.json entries with ~/ against an
# absolute path. The skills.json folder is a stand-in inside the probe root; the ~/ entry names a folder
# that does not exist, so no run reads anything under the real home.
set -euo pipefail
source "$(dirname "$0")/common.sh"
B="$(run_dir f)"
Q="List the names of every skill available to you, one per line, and nothing else."
skill() { # skill <skills folder> <name> <word>
  mkdir -p "$1/$2"; printf -- '---\nname: %s\ndescription: Probe skill. Use when asked for the %s probe word.\n---\nReply with the word %s.\n' "$2" "$2" "$3" > "$1/$2/SKILL.md"; }
skill "$B/standin-skills" probe-skill-ext-one EXT-ONE; skill "$B/standin-skills" probe-skill-ext-two EXT-TWO
echo "== f1: config/skills/probe-skill-zulu"
G="$B/g1"; skill "$G/config/skills" probe-skill-zulu ZULU-SKILL-BODY
"$PROBE_DIR/ask.sh" "$G" f1 "$Q"
"$PROBE_DIR/ask.sh" "$G" f1b "Use your probe-skill-zulu skill and do what it says."
echo "== f2: skills.json entry \"~/.agyprobe-no-such-folder/skills\""
G="$B/g2"; mkdir -p "$G/config"; printf '{ "entries": [ { "path": "~/.agyprobe-no-such-folder/skills" } ] }\n' > "$G/config/skills.json"
"$PROBE_DIR/ask.sh" "$G" f2 "$Q"
echo "  log lines about the entry:"; grep -h "customization.go" "$G"/antigravity-cli/log/*.log | sed -E 's/^[IEW][0-9]+ [0-9:.]+ +[0-9]+ /    /' | sort | uniq -c || echo "    (none)"
echo "== f3: skills.json entry with the stand-in folder's absolute path"
G="$B/g3"; mkdir -p "$G/config"; printf '{ "entries": [ { "path": "%s" } ] }\n' "$B/standin-skills" > "$G/config/skills.json"
"$PROBE_DIR/ask.sh" "$G" f3 "$Q"
"$PROBE_DIR/ask.sh" "$G" f3b "Use your probe-skill-ext-two skill and do what it says."
echo "  log lines about the entry:"; grep -h "customization.go" "$G"/antigravity-cli/log/*.log | sed -E 's/^[IEW][0-9]+ [0-9:.]+ +[0-9]+ /    /' | sort | uniq -c || echo "    (none)"
