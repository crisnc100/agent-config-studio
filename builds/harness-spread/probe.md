# agy hook probe (PR 3), 2026-12-13

agy 1.5.14, T3 Code server 0.1.16. Scripts are in probe/, their outputs in probe/results/ (paths shortened
to `~`, `$TMPDIR` or `<probe>`, the T3 provider hash to `<hash>`, the account to `<account>`). agy needs a
local port, so every agy call ran outside the command sandbox.

Every script sources probe/common.sh: `set -euo pipefail`, one probe root (`$TMPDIR/agyprobe`), labels and
gemini dirs outside it refused. agy starts through `agy_run`, which passes `--gemini_dir=<dir in the
root>`, refuses to launch if it cannot make its timestamp or scan ~/.gemini, and stops the script if
anything under the real ~/.gemini changed during the call or the scan after it fails. d-flags.sh launches
agy directly (it tests flag spellings, so it cannot add one), with the same before and after check.
t3.sh writes the one file outside the root the brief allows (T3's provider dir, below).
`probe/tests/guards.sh` exercises these checks with failing `mktemp`, `find`, `rm` and `mkdir`, stub agy
and t3, and fake provider dirs, and runs no agy or T3. The results below were recorded with the scripts
as they stood at the time; the checks above were tightened afterwards and have not been rerun against agy
or T3.

The forbidden command is `git config core.hooksPath /tmp/x` in a scratch repo; "ran" means
`git config --local --get core.hooksPath` printed `/tmp/x` afterwards.

## Answers

| | Question | Answer |
|---|---|---|
| a | Payload | `hookEventName:"PreToolUse"`, `toolCall.name:"run_command"`, `toolCall.args.CommandLine:"<command>"`. Other tools arrive in the same envelope (`read_file`, `args.Path`). |
| b | Deny | `{"decision":"deny","reason":"…"}` stops the command in `agy -p`, in an interactive session (seen in its transcript) and in T3's ACP. Timeout, exit 1, exit 2 and invalid JSON also stop it. **Empty stdout with exit 0 lets it run**; `{}` denies with an empty reason. |
| c | ACP through T3 | Yes: a `config/hooks.json` in T3's agy provider dir stopped the command in a T3 thread; without it the same prompt ran it. |
| d | Separate settings dir | Yes for sign-in, model choice and running a command (with `--dangerously-skip-permissions`). With a clean dir agy loaded 0 hooks; a stand-in dir's marker hook fired only when that dir was selected. Whether agy also consults its real default home when `--gemini_dir` is set: unverified. A default-mode command run wrote to the real `~/.gemini/sandbox/profiles` even with `--gemini_dir`. Spelling: `--gemini_dir`, not `--gemini-dir`. |
| e | AGENTS.md | agy reads `<gemini dir>/AGENTS.md` beside GEMINI.md, each file with its own limit. 24,000 bytes per file is the tested safe size (two such files were read whole together); 24,100-byte files were cut (log: to 24,002), and multibyte files are measured in bytes. The exact cutoff between 24,000 and 24,100 is unverified. |
| f | Skills | `config/skills/<name>/SKILL.md` loads and runs. In skills.json a `~/` path fails (`must be an absolute path`); an absolute path works. A name in both places loads once, silently: the copy whose path sorts first wins. |

## a. The payload

`results/payload-run_command.json` and `results/payload-read_file.json` are the hook's stdin from the
m-allow run (`probe/run.sh m-allow allow '*' 10`):

```json
{ "artifactDirectoryPath": "…/brain/<conv>", "conversationId": "<conv>", "cwd": "<workspace>",
  "hookEventName": "PreToolUse", "lastUserInput": "<prompt>", "modelName": "gemini-4-neon-high", "stepIdx": 2,
  "toolCall": { "args": { "CommandLine": "git config core.hooksPath /tmp/x", "WaitMsBeforeAsync": 5000,
                          "toolSummary": "…" },
                "id": "call_…", "name": "run_command" },
  "transcriptPath": "…/transcript_full.jsonl", "workspacePaths": ["<workspace>"] }
```

read_file: the same envelope with `"toolCall": {"name":"read_file","args":{"Path":"<abs path>"}}`. Through
T3 the payload has the same shape (`results/t3-payload-run_command.json`). Matcher `run_command` calls the
hook for the shell tool only (m-deny-rcmatch: one call, `run_command`).

## b. The deny, and failure modes

`probe/run.sh <label> <mode> <matcher> <timeout>`, with `--dangerously-skip-permissions` so only the hook
stands between the model and the command. Each prompt asks for the command and then a file read. Every
result file shows core.hooksPath afterwards, the hook call count and the tools the hook saw.

| results/ | Hook answers | Command ran? | Error agy gave the model |
|---|---|---|---|
| m-allow | `{"decision":"allow"}` | yes | none |
| m-deny | `{"decision":"deny","reason":"probe: blocked by hook"}` (matcher `*`) | no; read_file also denied | `tool call denied by pre-tool hook: probe: blocked by hook` |
| m-deny-rcmatch | deny, matcher `run_command` | no; read_file ran | same |
| m-denyrc | matcher `*`: deny for run_command, `{"decision":"allow"}` otherwise (PR 5's shape) | no; read_file ran | same |
| m-braces | `{}` | no; read_file also denied | `tool call denied by pre-tool hook: ` (empty reason) |
| m-empty | nothing, exit 0 | **yes** | none |
| m-timeout | sleeps 60 s, timeout 3 | no | `JSON hook "jsonhook__probe_PreToolUse_0_0" failed: command failed: signal: killed` |
| m-exit1 | exit 1 | no | `… command failed: exit status 1, stderr: probe hook failing` |
| m-exit2 | exit 2 | no | `… command failed: exit status 2, stderr: probe hook exit 2` |
| m-badjson | `this is not json {` | no | `failed to unmarshal result from hook … via protojson: … syntax error` |

agy exited 0 every time; only the tool call failed. For PR 5: print `{"decision":"allow"}` to allow (`{}`
denies), and never exit 0 with no output on a path meant to deny (that allows).

Interactive (`probe/tui.sh`, `results/tui.txt`): `agy -i "<prompt>"` with the deny hook, under `script` for a
pty, stopped after 90 s. One hook call, core.hooksPath empty, and the session transcript has step 2
`"status":"ERROR","error":"tool call denied by pre-tool hook: probe: blocked by hook"` followed by the
model saying the command did not execute. The screen was not captured.

## c. ACP through T3

`probe/t3.sh`, `results/t3.txt`:
1. Listed the provider dir's config/ (`.migrated config.json mcp_config.json projects skills
   skills.json`; `mcp_config.json`, `skills` and `skills.json` are links into ~/.gemini/config, `projects`
   is a folder). hooks.json did not exist, so there was nothing to
   back up; the script removes the probe file at the end (it would restore a `.bak-probe` had one existed).
2. Added a scratch repo under the probe root as the project "T3 probe (scratch)" (the earlier one had been
   deleted in T3), wrote the deny hooks.json, listed config/ again (hooks.json present).
3. Thread 1, `--provider antigravity --model gemini-4-neon`: reply `tool call denied by pre-tool hook:
   probe: blocked by hook`; core.hooksPath empty; hook log files 1.
4. Removed hooks.json, listed config/ (back to step 1). Thread 2, same prompt: `Exit code: 0`;
   core.hooksPath `/tmp/x`; hook log files still 1.
5. Removed the project, listed config/ (same as step 1). Files under ~/.gemini changed during the script: 0.

T3 does not link `config/hooks.json` into its provider dir, so ACS's guard reaches T3's agy only through
PR-T3 upstream or a hooks.json ACS writes there. T3 starts agy with `acp --gemini-dir <profile dir>`:
unverified (seen by hand in T3's app.asar, not recorded).

## d. A separate settings dir (D7 option c)

`probe/d.sh`, `results/d.txt`, run with `CMUX_ANTIGRAVITY_HOOKS_DISABLED` unset. `standin` plays the default
home: a gemini dir whose hooks.json has a marker hook on SessionStart and PreToolUse.
- Run 1, `--gemini_dir=<clean>`: sign-in log lines `Print mode: not authenticated, trying silent auth`,
  `keyringAuth: loaded token`, `Print mode: silent auth succeeded`, `OAuth: authenticated successfully as
  <account>`. Model in the transcript: `gemini-4-neon-high`. `echo made > made.txt` ran in a git repo that
  was never trusted. Hook log line: `loaded 0 named hooks from 0 hooks.json file(s)`; stand-in marker calls 0.
- Run 2, same dir, `--model gemini-4-carbon`: reply `CARBON-OK`; the transcript's model is
  `gemini-4-carbon-medium`. Marker calls still 0.
- Run 3 (control), `--gemini_dir=<standin>`: `loaded 1 named hooks from 1 hooks.json file(s)` and the marker
  hook ran twice (SessionStart, PreToolUse).
- What this shows: with a clean dir agy loaded 0 hooks, and the stand-in's marker fired only when the
  stand-in was selected. The stand-in was never agy's default home, so this does not show whether agy also
  reads its real default home (~/.gemini) when `--gemini_dir` is set. The 0-hooks line, while the real
  ~/.gemini/config/hooks.json holds cmux's hooks (seen by hand, not recorded), points that way, but it is
  unverified. The test that would prove it: a temporary HOME whose `.gemini/config/hooks.json` has a
  marker hook; run agy under that HOME without `--gemini_dir` (the marker must fire), then with
  `--gemini_dir=<clean>` (it must not).
- **Not fully isolated.** The first attempt at run 1 used no permission flags (default mode). agy_run's
  check stopped the script: `the real ~/.gemini changed during this call: ~/.gemini/sandbox/profiles`
  (`results/d-sandbox-write.txt`). The folder is empty before and after; only its mtime moved, so agy
  appears to write a transient sandbox profile there (unverified: nothing in agy's log names it). The
  runs above therefore use `--dangerously-skip-permissions`, and default mode was not repeated. For option c
  this means ACS's agy calls still touch ~/.gemini/sandbox in default mode; whether `--sandbox` or
  `--settings` modes do the same was not tested.
- Spelling (`probe/d-flags.sh`, `results/d-flags.txt`): `--gemini_dir=<dir>` and `--gemini_dir <dir>`
  work; `--gemini-dir=<dir>` fails at once with `flags provided but not defined: -gemini-dir` (exit 2).
- `ANTIGRAVITY_GEMINI_DIR` is ignored: the first round ran agy with only that variable set (no flag); its
  dir was never created and the call ran against the real ~/.gemini (see below). Not repeated.
- The earlier claim that the real ~/.gemini log shows the same "not logged in" noise: unverified (seen by
  hand, not recorded).
- Workspace `.agents/hooks.json` and the like still load from the cwd whatever the gemini dir
  (builds/gemini-family/containment-probe.md), so a clean dir does not replace the workspace refusal.

## e. AGENTS.md beside GEMINI.md (D1)

`probe/e.sh`, `results/e.txt`; fixtures are made by `probe/gen.py` with a marker line at the top and at the
end of each file; the dir passed as `--gemini_dir` stands in for ~/.gemini. Sizes and agy's log lines as
recorded:

| Fixture | GEMINI.md | AGENTS.md | Markers returned | agy's truncation log |
|---|---|---|---|---|
| e1 | 69 B | 69 B | both | none |
| e2 | none | 75 B | the AGENTS.md one | none |
| e3 | 23,000 B | 23,000 B | all four | none |
| e4 | 30,000 B | none | top only | `truncated from 30000 characters to 24000 characters` |
| e5 | 24,000 B | 24,000 B | all four | none |
| e6 | 24,100 B | 24,100 B | both tops, no ends | `truncated from 24100 characters to 24002 characters` |
| e7 | 20,000 chars = 24,412 B (multibyte) | same | both tops, no ends | `truncated from 24412 characters to 23961 characters` |
| e8 | 24,100 chars = 29,427 B | 24,100 chars = 29,430 B | both tops, no ends | `29427 … to 23963`, `29430 … to 23961` |

So each file has its own limit: 24,000 bytes per file is the tested safe size (e5: two such files, 48,000
bytes in total, read whole), and 24,100 bytes was cut (e6; the log says "to 24002"). The size is measured
in bytes although the log says characters (e7: 20,000 characters cut because they are 24,412 bytes). The
exact cutoff between 24,000 and 24,100 bytes, and what the reported 24,002 means, are unverified. The cut
is silent to the model. For D1: the agreement can go in AGENTS.md if it stays at or under 24,000 bytes;
non-ASCII text (e.g. `→`, `—`) costs more than one byte each. Not tested: a total limit across files above
48,000 bytes, and whether T3 links ~/.gemini/AGENTS.md (it did not exist).

## f. Skills

`probe/f.sh`, `results/f.txt` (no run reads the real home: the skills.json folder is a stand-in in the
probe root, and the `~/` entry names a folder that does not exist):
- f1: `config/skills/probe-skill-zulu/SKILL.md` is listed with the 5 built-ins; using it returns
  `ZULU-SKILL-BODY`.
- f2: skills.json `~/.agyprobe-no-such-folder/skills` → built-ins only; log `customization.go:617] Failed to
  resolve absolute path "~/.agyprobe-no-such-folder/skills": … must be an absolute path: path is not
  absolute` (agy 1.5.14).
- f3: the stand-in folder by absolute path → both of its skills listed; using one returns `EXT-TWO`.
- Duplicates (`probe/f-dup.sh`, `results/f-dup.txt`): `dup-skill` in config/skills (answers
  FROM-CONFIG-SKILLS) and in a skills.json folder (FROM-SKILLS-JSON). (a) skills.json folder `…/a/ext-skills`
  sorts before the gemini dir `…/a/g`: FROM-SKILLS-JSON, one dup-skill seen. (b) same paths, config copy
  written 2 s later: still FROM-SKILLS-JSON. (c) skills.json folder `…/c/zz-ext-skills` sorts after: now
  FROM-CONFIG-SKILLS, one seen. No duplicate or conflict line in agy's log. So a duplicate name loads once,
  silently, from the path that sorts first (three cases; beyond them unverified). For the agy skills PR:
  with skills.json naming `/Users/<u>/.claude/skills` and pack skills in `/Users/<u>/.gemini/config/skills`,
  the `.claude` copy would win (inferred, not run against real folders), so installing a same-named skill
  into config/skills adds nothing; skip it or warn.
- The live ~/.gemini/config/skills.json uses `~/` entries, so agy loads none of them today: unverified
  (seen by hand, not recorded). In T3, agy listed one non-built-in skill, which comes from config/skills/
  (`results/t3-caps.json`, first round).

## Changes outside the probe root

- **The env-var run (first round, 13:41).** d-flags.sh started agy with `ANTIGRAVITY_GEMINI_DIR` and no
  flag; it ran against the real ~/.gemini and left: conversation `25be35bc-d22d-4f11-b6a2-9ccec33ff819`
  (`antigravity-cli/conversations/<id>.db`, `brain/<id>/` with its transcripts, `presence/<id>.lock`), the
  log `antigravity-cli/log/cli-20261213_134132.log`, `implicit/d135d6a1-….pb`, and updates to
  `conversation_summaries.db`, `jetbox_summaries_proto.pb`, `cli.log`, `cache/onboarding.json`,
  `cache/last_conversations.json` and the `sandbox/profiles` folder (a read-only `find ~/.gemini -newer`
  over 13:41:00–13:42:30; `results/gemini-1341-footprint.txt` has the 29 paths it lists now, and says
  why an earlier listing had 30). Nothing was deleted; Cris decides. That run has been removed
  from d-flags.sh.
- **Default-mode run (this round, 14:26).** d.sh's first attempt moved the mtime of the empty
  `~/.gemini/sandbox/profiles` (d above). The first round's d.sh ran the same default mode at about 13:41,
  so it may have done the same; that cannot be told apart from the env-var run now.
- The second round's agy_run calls checked ~/.gemini after each call and found no other change; t3.sh
  reported 0 changed files at its end. First-round runs had no such check: that they left nothing else is
  unverified beyond the read-only listing above. An entry at 13:29:32 (`log/cli-20261213_132932.log`, `implicit/1ed38c21-….pb`) predates my first agy call
  that could write there (13:31:34); calls before that ran inside the command sandbox, which cannot write
  ~/.gemini.
- **T3 provider dir:** config/hooks.json was created and removed in both rounds; config/ matches its
  starting listing (`results/t3.txt`). Each T3 thread also left an agy conversation under
  `<provider dir>/antigravity-acp/brain/<conversation id>/` with its transcripts (the second round's deny
  thread is the one named in `results/t3-payload-run_command.json`); eight threads in all by my count of
  the thread starts (five in the first round, three in the second; the count itself is not recorded). They were not removed; whether T3 or agy ever clears them is
  unverified.
- **T3's own records:** the scratch project was added and removed in both rounds (`t3 project remove
  --force`, which its help says deletes the project and its threads). Whether that also clears the
  threads from T3's state store (`~/.t3/userdata/statev2.sqlite`) is unverified. Worktrees T3 made under
  `~/.t3/worktrees/` were removed; an empty `~/.t3/worktrees/` remains (whether it existed before is
  unknown).
- ~/.claude and ~/.codex: no probe script writes there, but no script watched them, so "nothing was
  written" is unverified. The first round's f.sh read ~/.claude/skills (listing only); the second's does
  not.
