# Brief: each test file runs in its own decoy HOME

Worktree: /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-test-decoy-home (branch test-decoy-home, off main @ efcc89d). Work only here. One PR.

## Goal (what must be true when you are done)
1. `node tests/run.mjs <group>` (group runs, including `offline` with `--jobs N`) can pass while other programs on this Mac write to the real home (~/.claude/projects, project CLAUDE.md files, ~/.claude/skills/*, ~/.grok, ~/.agent-config-studio/usage-snapshot.json). Today the offline group failed 6 times in a row only on the real-home tripwire, every time from an outside writer.
2. The suite still catches a test that writes to its home, and now names the file that did it: each test file gets its own fresh, empty decoy HOME; after that file exits, a non-empty decoy fails that file by name (list what was left).
3. A source or test that finds the home without $HOME stays fatal: a new guard in tests/guards.mjs fails on any use of `userInfo().homedir` (and `getpwuid`), in source and tests. (`os.userInfo().username` is used legitimately at lib/usage/claude.js:56 and tools/ask-model.mjs:528 — do not flag `.username`.)
4. run.mjs, which still has the real HOME, snapshots the real home before and after a group run (reuse tests/real-home.mjs) and prints any differences as "not attributable to a test" notes WITHOUT failing.

## Suggested approach (from the advisor; say before building if you see a problem)
- In tests/run.mjs, for group runs only: per child, mkdtemp a decoy HOME, set HOME to it, and unset CODEX_HOME, GROK_HOME, CLAUDE_CONFIG_DIR, ZDOTDIR, WT_HOME (the other variables source uses to locate config: lib/paths.js, lib/usage/grok.js:23, lib/agent.js, bin/install-worktree.mjs). After the child exits, fail it if the decoy is not empty; remove the decoy.
- tests/real-home.mjs:65 binds `HOME = os.homedir()`, which follows $HOME, so the 65 files that call assertRealHomesUnchanged will watch their own decoy with no edit. Leave those imports alone.
- Fix tests that leak into their inherited HOME by giving them their own temp HOME: known ones are tests/phase2a.mjs (tests/SUITE:82, writes ~/.agent-config-studio/history) and tests/models-agy.mjs (writes .agent-config-studio/history into its inherited HOME despite its header). First run the offline group with the decoy runner to get the full leak list (the advisor could only run it sandboxed, so its list is a lower bound; check tests/usage-seats.mjs, which starts the real codex). Then drop `serial` marks in tests/SUITE whose only stated reason was a real-home write.
- Negative control in tests/run-jobs.mjs (it already runs fixture trees via --root): a fixture file that writes into $HOME must turn the run red, naming that file.

## Read first (what the orchestrator already knows)
- tests/real-home.mjs header (lines 1-55): what the tripwire watches and why; its CLI-catalog exceptions.
- tests/run.mjs, tests/SUITE header (lane format, `serial` marks), RUNBOOK.md "Testing".
- The six outside writers seen: new ~/.claude/projects/<slug> from other sessions; edits to a project CLAUDE.md/AGENTS.md by another session; ~/.claude/skills/synced/<id>/.last-complete-round (Claude Code skill sync); a new folder under ~/Documents/Projects/<project>; ~/.claude/skills/anti-sleep/.lid-awake-until; ~/.grok/models_cache.json created by a real ACS usage reading (not a test).
- Repo rules: never weaken a test to make code pass; existing-test changes are reviewed for weakening. The known trade-off of this design, which you must not paper over: locally, a write that reaches the real home WITHOUT $HOME (hardcoded absolute path, a CLI ignoring HOME) goes from fatal to guard + note. Say it in your report.

## Off limits
- verify.sh and `node tests/run.mjs --local` behaviour: unchanged in this PR (four files there need the real home: tests/skill-usage.mjs, tests/models-scripts.mjs, tests/models-backup.mjs, live tests/phase1.mjs). Single-file runs (`node tests/x.mjs`) unchanged.
- Do not edit the 65 assertRealHomesUnchanged call sites, lib/, bin/, server.js, packs/, any CLAUDE.md/AGENTS.md/SKILL.md, or the review gate.
- Never write to the real home in tests. No push, no PR, no reviews, no other model's CLI.

## Checks to run (exactly these, in the foreground, and wait for each to finish)
- node tests/run-jobs.mjs
- node tests/guards.mjs
- node tests/phase2a.mjs
- node tests/models-agy.mjs
- node tests/run.mjs guards
- node tests/run.mjs offline --jobs 4
The offline group takes about 3 minutes. If it fails only on a "not attributable" note, that is not a failure; if a file fails on its decoy, fix that test's HOME (inside scope) and rerun.

## Commits (two, exactly these messages, in this order)
- git add -A
- git commit -m "Give leaking tests their own temp HOME"   (only the test fixes for leaking files and the SUITE serial-mark cleanup)
- git commit -m "Run each test file in its own decoy HOME and fail on anything left in it"   (run.mjs, the run-jobs negative control, the guards.mjs homedir guard)
If the split is impossible because a fix depends on the runner, put everything in the second commit and say why.

## When to stop and come back
- More than 5 offline files legitimately need the real home under the decoy (not leaks): stop and list them with the reason.
- A fix needs new decision logic beyond the above (e.g. a new allowlist of paths, a new SUITE mark): stop and propose it.

## Report
Files changed per commit; the full leak list the decoy run found and how each was fixed; test results; the trade-off sentence; and the sibling check:

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
