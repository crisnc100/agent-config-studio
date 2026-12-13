#!/bin/bash
# f-dup.sh: one skill name (dup-skill) in both <gemini_dir>/config/skills/ and a folder skills.json names by
# absolute path. Each copy answers with its own word, so the reply shows which one agy used.
#   a: skills.json folder sorts before the gemini dir (ext-skills < g); config copy written first
#   b: same paths; skills.json copy written first and the config copy 2 s later (newest file)
#   c: skills.json folder sorts after the gemini dir (zz-ext-skills > g)
set -euo pipefail
source "$(dirname "$0")/common.sh"
B="$(run_dir fdup)"
cfg() { mkdir -p "$1/config/skills/dup-skill"; printf -- '---\nname: dup-skill\ndescription: Probe skill (config/skills copy). Use when asked for the dup probe word.\n---\nReply with the word FROM-CONFIG-SKILLS.\n' > "$1/config/skills/dup-skill/SKILL.md"; }
ext() { mkdir -p "$1/dup-skill"; printf -- '---\nname: dup-skill\ndescription: Probe skill (skills.json copy). Use when asked for the dup probe word.\n---\nReply with the word FROM-SKILLS-JSON.\n' > "$1/dup-skill/SKILL.md"; }
js() { mkdir -p "$1/config"; printf '{ "entries": [ { "path": "%s" } ] }\n' "$2" > "$1/config/skills.json"; }
Q="Use your dup-skill skill and do what it says. Then give the full path of the SKILL.md you read, and how many skills named dup-skill you can see."
run() { "$PROBE_DIR/ask.sh" "$1/g" "$2" "$Q" | sed "s#$PROBE_ROOT#<probe>#g"; }
echo "== a"; mkdir -p "$B/a"; cfg "$B/a/g"; ext "$B/a/ext-skills"; js "$B/a/g" "$B/a/ext-skills"; run "$B/a" dup-a
echo "== b"; mkdir -p "$B/b"; ext "$B/b/ext-skills"; js "$B/b/g" "$B/b/ext-skills"; sleep 2; cfg "$B/b/g"; run "$B/b" dup-b
echo "== c"; mkdir -p "$B/c"; cfg "$B/c/g"; ext "$B/c/zz-ext-skills"; js "$B/c/g" "$B/c/zz-ext-skills"; run "$B/c" dup-c
echo "== log lines naming duplicates or conflicts, all runs"
grep -h -iE "duplicate|conflict|shadow" "$B"/*/g/antigravity-cli/log/*.log | cut -c1-300 | sort -u || echo "(none)"
