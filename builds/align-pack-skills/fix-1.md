# Fix round 1: align-pack-skills

Same worktree, branch and rules as `brief.md` (read it again for OWNS, MUST NOT TOUCH, test-change rules and the sibling check). Review `2026-12-17-23-56-32-9c66bb`, report at `reviews/2026-12-17-23-56-32-9c66bb/code-review.md` (read it: every finding's text, quote and suggestion). Fix all eight items below. One fix round: make each fix complete the first time.

## DONE MEANS

- **f1 (HIGH 42) build log on the app-delegate route records the wrong worktree** (claude build ~:261, codex ~:195). The record block must say: when the builder works in its own worktree (an app delegate, or any route that does not share the orchestrator's checkout), set `BUILD_CWD` to that worktree's canonical path (`cd … && pwd -P`) and `HEAD_BEFORE` to the commit that worktree starts from, read with `git -C "$BUILD_CWD" rev-parse HEAD` once it exists and before the builder commits; the current-shell defaults stay for a builder that shares the orchestrator's worktree. Both variants.
- **f2 (MEDIUM 35) callback list vs STOP** (both build variants, ~:164). Every STOP condition is itself a callback trigger and takes precedence over "resolve anything derivable and keep moving". Keep the five existing triggers.
- **f3 (MEDIUM 25) + s1 (MEDIUM 12) dispatch routes must fail closed or be fully specified.**
  - `tools/ask-model.mjs` `--build` runs `gpt-…` and `gemini-…` only (verify at ~:2435 and say what you found). So:
  - claude variant: route 3 stays `ask-model --build` for `gpt-…`/`gemini-…`. Drop route 4 (the unspecified "headless background shell"); when no route fits, the existing "report the configuration blocker" line is the one outcome.
  - codex variant: route 3 is `ask-model --build` for a `gemini-…` model. The existing direct Claude CLI command (with `CLAUDE_BASH_RULES`, fixed commit message, resume via `session_id`) becomes route 4, stated as the headless fallback for a family `ask-model --build` cannot run (a `claude-…` model), with its exact command and restrictions kept as they are. Say it runs as a tracked background task or in the foreground, never a detached job, with stdin closed if the command does not already close it (check the command: add `</dev/null` only if it is a plain CLI invocation that reads stdin).
  - Both variants: a failed, timed-out or out-of-quota `ask-model --build` is not "cannot run"; it goes to the existing builder replacement procedure.
  - Both variants: the `ACS_BUILDER` paragraph names every route that does not set it (app delegate, native subagent, and in codex the Claude CLI route). Do NOT add `ACS_BUILDER=1` or any new enforcement to any command (the architect has reserved that decision); keep the plain statement that on those routes the brief alone enforces the rule.
  - Reconcile the "no supported builder route → report the configuration blocker" line (claude ~:302, codex ~:249) with the result, so no two lines give different outcomes for the same case.
- **f4 (MEDIUM 20) codex advisor ENOTFOUND recovery** (`packs/advisor/skills/codex/advisor/SKILL.md` ~:126) requires the architect's approval before switching methods, same wording as the selection section. Check the claude variant for any equivalent recovery text and align it too.
- **f5 (MEDIUM 20) orca worktree source** (both orca-workflow variants ~:64-67): three cases in order: Orca's own worktree when Orca runs the session; the worktree the app or harness running the session supplies, when it supplies one; `git worktree add` beside the project's trunk only when neither does.
- **f6 (MEDIUM 15, pre-existing but in this PR's scope) review-gate pack.json still orders the context pass after fixes, before the fix check** (`packs/review-gate/pack.json` ~:62 and its `explain.does`). Move the optional context step ahead of review in the workflow metadata and align `explain.does`. Update `tests/packs-workflow.mjs` (~:40-45, ~:238-239) to assert the new order (context before review) and the absence of the old one, in the test-only commit. Check `public/packs-view.js` and other packs/*.json for any copy of the old order.
- **Test-strength check (another vendor, on commit cc8943a)** found two weak assertions in `tests/packs-orca.mjs`:
  - :98-101: replacing "Otherwise run" with "Then also run", or deleting the Orca create command, still passes. Pin the full worktree rule as it reads after f5 (each case and its order) so a skill that drops a case or changes "only when neither" fails.
  - :102-103: the assertion never checks that it is /build that owns the dispatch. Pin the phrases with "/build's" attached (e.g. `/build's "app delegate shown in the thread" route` and `/build's dispatch section owns the rest`), in both harnesses.

## Commits

- Skill and metadata fixes in one or more commits (plain messages).
- All test changes (`tests/packs-orca.mjs`, `tests/packs-workflow.mjs`, any other) in ONE separate test-only commit whose message names each changed assertion and the behavior it still guards.
- Append your fix-round choices to `builds/align-pack-skills/log.md` (force-add; `builds/` is gitignored).

## CHECKS

Foreground, timeout up to 600000 ms; report command, exit status, result lines:
1. `node tests/run.mjs guards`
2. `node tests/run.mjs packs --jobs 4`
3. Directly: `tests/packs-orca.mjs`, `tests/packs-workflow.mjs`, `tests/build-builder-skill.mjs`, `tests/packs-install.mjs`, `tests/packs-update.mjs`, `tests/packs-server.mjs`, `tests/packs-ui.mjs`, `tests/packs-pages.mjs`, `tests/packs-catalog.mjs`, `tests/audit.mjs`, `tests/readme.mjs`, `tests/suite-coverage.mjs`, `tests/ui-words.mjs` (run several at once with `&` … `wait` in one call if you like).
4. `node --test packs/review-gate/tests/review.packs.test.mjs` and `node --test packs/review-gate/tests/review.skills.test.mjs`: same failure set as before (1 and 8 known failures), nothing new.

## STOP

Same as brief.md. In particular: stop for any edit outside OWNS (pack.json files under packs/ and `tests/packs-workflow.mjs` are now in OWNS), for any runtime or tools/ change, and for new enforcement.

## Report

Commits (sha + subject), each check with exit status and result lines, each finding (f1-f6, s1, the two test assertions) with what changed and where (file:line), and the sibling-check list (once).

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
