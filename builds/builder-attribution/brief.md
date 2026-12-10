# Build brief: every real build records which builder made it

You are the builder. Work only in this worktree (branch builder-attribution, off main 2542e56). Commit as you go; never push or open a PR. You run with ACS_BUILDER set: you cannot run reviews or ask other models, and must not try.

## Goal
builds/builder-attribution/plan.md, Outcome 1-4, is the goal; its Out of scope is binding. Approaches below are suggestions; if you see a problem with one, say so in your report before building around it.

Suggestions:
- Build log path: resolve the folder the same way review.mjs resolves the review log (packs/review-gate/runtime/review.mjs ~594-610) and write build-log.jsonl there. If sharing that resolver means importing from review.mjs into ask-model, copy the small rule instead and say so; don't add a dependency between them.
- Append after the build result is computed, in one place every build exit after the child started goes through (the same place build.git is produced, tools/ask-model.mjs buildGitReport ~1576 and its callers).
- `--record-build` reuses buildGitReport's confined git reads with a given head-before. It must work under no ACS_BUILDER only (the guard already refuses under it; keep that).
- review.mjs: the resolved author is at ~1338; add `author` to the records it writes for review, fix check and slice. Don't change any decision that uses it.

## Read first (known context)
- ask-model --build now returns build: { execution, completed, git, answerMissing? } on every exit after the child started (PR #135). Submodule handling and the { error } shape of build.git are in buildGitReport.
- review.mjs is the review gate; tests for records are in packs/review-gate/tests/. The frozen packs/review-gate/tests/review.test.mjs is never touched.
- tests/run.mjs strips ACS_BUILDER from each test's env, so the tests run fine for you.
- Pre-existing failures also failing on main, not yours: review.skills "build (claude) cross-vendor effort"; review.packs "no shipped file names a model".
- The gate's full suite (run by the orchestrator at close, not by you): ACS_SUITE=offline node tests/run.mjs offline --jobs 3

## Off limits
packs/review-gate/tests/review.test.mjs; review logic, coverage, merge.mjs; builds/ except your own notes; home files. No new dependency.

## Tests (test-first: see each new test fail, then pass)
- a codex stub build appends exactly one build-log line with the plan's fields; a failed build too; a write failure (unwritable log folder) leaves the exit code and stdout unchanged and warns;
- an agy stub build appends a line with route agy;
- --record-build appends a native-subagent line with the commits between head-before and HEAD, and refuses under ACS_BUILDER;
- review records carry author when REVIEW_AUTHOR is set, and empty when not.
Changing an existing assertion: its own test-only commit naming each one and what it still guards. Never loosen one.
Run in the foreground: node tests/ask-model-build.mjs, node tests/ask-model-build-codex.mjs, node tests/ask-model-build-evidence.mjs, node tests/ask-model.mjs, node packs/review-gate/tests/review.gate.test.mjs, node packs/review-gate/tests/review.findings.test.mjs, plus any test file you add or change.

## When to stop and come back
New decision logic beyond the plan (a new guard, matcher or rule): stop and propose it. Also stop if a test conflict would need loosening one.

## How to wait
Run tests in the foreground with a long enough timeout; never end a turn waiting on a background job.

## Commits
Small commits, each ending with a blank line and: Claude-Session: https://claude.ai/code/session_01QQJ3FNG3WLpnptNs1uCHGW

## Report
What changed per file, tests with pass counts, commit shas, any existing assertion changed. Then:
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
