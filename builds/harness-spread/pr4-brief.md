# PR 4 brief: ACS's read-only agy calls get their own gemini dir; the pin moves to 1.5.30

Worktree: /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agy-guard (branch agy-guard, base main 74ab398).
Why: PR 5 will install ACS's agent guard into ~/.gemini/config/hooks.json. Today any hook there that is not cmux's makes
every read-only agy call (ask-model reviews/advice, review.mjs reviewer) refuse, and the live file already holds Orca's
`orca-status` hook, so Neon reviews are off now. On top, agy self-updated to 1.5.30 and both runtimes pin 1.5.14, so
every agy call (read-only and --build) refuses. Decision (Cris, 2026-12-13, after /advisor): option c for read-only
calls only. --build calls keep the real ~/.gemini and will get the guard from PR 5.

## DONE MEANS
1. Read-only agy calls in BOTH runtimes (tools/ask-model.mjs and packs/review-gate/runtime/review.mjs) pass
   `--gemini_dir=<call temp folder>/<subdir>` (underscore spelling; `--gemini-dir` fails with exit 2). The dir is made
   inside the existing per-call temp folder (`acs-agy-call-…`) and removed with it. No persistent ACS gemini dir.
2. The sandbox wall (AGY_WALL, the identical literal in both runtimes) refuses every read and write under the real
   `$HOME/.gemini`: drop the HOME/.gemini read allow-backs and replace the per-file summary write-denies with one deny
   on `$HOME/.gemini`. Reads/writes agy needs move under the call dir, which the wall already allows (CALL_TMP).
   Keep the call dir's `brain/` unreadable so the "agy reviewer cannot use subagents" row
   (packs/KNOWN-LIMITS.md:55) stays true and review behaviour does not change.
3. `agyConfigProblem` and the cmux exact-match template/regex/fixtures it uses are removed from both runtimes, with
   their callers' refusals. `agyWorkspaceFiles` (cwd customizations) and `AGY_ENV` stay exactly as they are.
4. Token and transcript paths follow the dir: `agyTokenLeft` and the after-call check look at both the real
   `~/.gemini/antigravity-cli/antigravity-oauth-token` and the call dir's equivalent; anything that reads the call's
   agy log/brain/transcript (ask-model ~:2251, review.mjs ~:2768) reads it before the call dir is removed.
5. `AGY_VERSION` is '1.5.30' in both runtimes; containment-probe.md gets a "Runs, agy 1.5.30" section (results below)
   and its How-to-re-run text stays true. The harness-spread probe's common.sh
   (builds/harness-spread/probe/common.sh) sets `AGY_CLI_DISABLE_AUTO_UPDATE=true` for every agy it starts.
6. Observable result: with a foreign hook, an MCP server and a plugin in ~/.gemini/config, `ask-model --family neon`
   (read-only) and a Neon review both answer instead of refusing, and nothing under ~/.gemini changes during either
   call (find -newer check). `--build` argv and behaviour are unchanged except the version constant.
7. packs/KNOWN-LIMITS.md row 54's sentence that agy's settings files under ~/.gemini are readable is updated to what
   the new wall allows; any doc/comment the change makes untrue (ask-model header comment ~:28-40, review.mjs comments
   by agyConfigProblem, RUNBOOK if it names the ~/.gemini refusal) is updated in its own commit.
8. Explain in your report the 1.5.30 log line `Seeded plugin enablement for 1 plugin(s) into config.json` seen in a
   clean call dir (which plugin, whether it runs anything). If it runs a command or MCP server, STOP and report.

## READ FIRST
- Advisor verdict (Fable, 2026-12-13), the basis of this scope: /private/tmp/claude-501/-Users-cortega-Documents-Projects-personal-agent-config-studio/a08c4db1-3ce2-42b3-a3ce-78326b0d9eaa/scratchpad/pr4-advisor/advice.out
- 1.5.30 containment probe output (matched the 1.5.14 table line for line; ~/.gemini new files differ: no jetbox file,
  new conversation_summaries.db-wal/-shm and credential-user-scope): .../scratchpad/pr4-advisor/all-1.5.30.txt (same folder)
- Walled call with --gemini_dir=<callTmp>/g on 1.5.30 (orchestrator, 16:16): answered GD-OK, keyring sign-in
  (`keyringAuth: loaded token`, `silent auth succeeded`), `loaded 0 named hooks` while the real hooks.json held cmux +
  orca-status, nothing under ~/.gemini changed. Script: .../scratchpad/pr4-advisor/walled-gd.mjs; outputs gd.out/gd.err/gd.log.
  Not yet proven: a token refresh saved from the new dir, and the sandbox log showing no needed read under ~/.gemini
  once the wall denies it. Prove both (CHECKS).
- builds/harness-spread/probe.md (sections b, d) and builds/gemini-family/containment-probe.md (the wall, token refresh).
- The --build branch (tools/ask-model.mjs, `if (o.build && vendor === 'agy')`) checks only token and version; the
  config check, workspace check and wall are the read-only branch only.
- Gate: `./verify.sh` (runs `node tests/run.mjs --local`; tests/SUITE lists lanes). review.agy.test.mjs is ci:packs.

## OWNS
tools/ask-model.mjs; packs/review-gate/runtime/review.mjs; tests/ask-model-agy.mjs, tests/agy-wall.mjs,
tests/vendor-prefixes.mjs, packs/review-gate/tests/review.agy.test.mjs (only where they pin the behaviour this brief
changes); builds/gemini-family/containment-probe.md and builds/gemini-family/probe/* (wall.sh etc. if the wall change
needs them); builds/harness-spread/probe/common.sh; packs/KNOWN-LIMITS.md; RUNBOOK.md lines about agy; this build folder.

## MUST NOT TOUCH
- The --build agy path's argv, env and checks (only the AGY_VERSION constant changes).
- agyWorkspaceFiles, AGY_ENV, AGY_SETTINGS (deny list), the keychain allow-backs, the canary's intent.
- packs/review-gate/tests/review.test.mjs (frozen, pinned at 4a5807e).
- Any test assertion that the read-only path refuses a WORKSPACE customization: those stay refusals.
- Changed existing tests go in their own commit (test files only), its message naming each changed assertion and the
  behaviour it still guards. The home-config refusal cases (tests/ask-model-agy.mjs ~:353-357, ~:439-445, ~:459, ~:489
  and their review.agy.test.mjs twins) become "runs, with --gemini_dir in argv" — never deleted outright. Never weaken
  a test to pass.
- The real ~/.gemini: no file of it may be created, edited or removed by you or by any test.

## CHECKS
Run in the foreground with a timeout long enough to finish; report each command, exit status and result lines.
- `node tests/ask-model-agy.mjs`, `node tests/agy-wall.mjs`, `node tests/vendor-prefixes.mjs`,
  `node tests/ask-model-build.mjs`, `node tests/ask-model-allow-command.mjs`, `node tests/models-agy.mjs`,
  `node packs/review-gate/tests/review.agy.test.mjs`.
- New tests: read-only argv carries `--gemini_dir=` under the call temp folder and --build argv does not; the wall
  literal is identical in both runtimes and denies $HOME/.gemini; a foreign hooks.json / MCP / plugin in a temp HOME's
  ~/.gemini/config no longer refuses; workspace refusals unchanged.
- Live (outside the command sandbox; agy binds 127.0.0.1): `bash builds/gemini-family/probe/all.sh </dev/null` on the
  changed wall — every line as in the 1.5.30 results, plus no read of ~/.gemini refused that agy needed (sandbox log);
  one real `ask-model --family neon --prompt-file <tiny prompt>` from a scratch git repo with `find ~/.gemini -newer`
  before/after showing nothing changed. A token refresh save from the call dir: prove it if the token expires during
  your work (the containment doc's "Refreshing the token" steps); otherwise report it as not yet observed.
- Do NOT run ./verify.sh (the orchestrator runs the gate at close).

## STOP
- Before editing, compare these outcomes with the existing tests; if one conflicts in a way not listed above, stop
  and name the outcome, the test and the rule you recommend.
- Stop for any edit outside OWNS, and for new decision logic (a new guard, matcher or rule beyond what DONE MEANS
  lists): propose it and wait.
- Stop if agy needs something under the real ~/.gemini that the new wall refuses and cannot be moved into the call
  dir; report what and why.
- Commit at each phase end (tests-only commits separate). Never push, open a PR, run reviews or call other models.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
