# Brief: CI runs the review gate's own tests (PR 4)

## Goal
Every review-gate and /pr test file that tests/SUITE marks `manual` runs in CI on any PR that changes packs/, so "Full suite: left to CI" (the `ci` mode merged in #142) is true for changes to the gate itself.
- **Today:** 20 files are `manual` and no gate runs them, among them tier, close, security, gate, slices and pr.test.
- **Cris's rule: CI speed over coverage.** The PR's wait must not grow by more than about 30 seconds. Today the longest job, `offline`, takes about 7–8 minutes, and `stranger-macos` about 4.5.
  - Measured locally, the manual files take 557 s one after another. review.manifest is 127 s of that; it is `local` on purpose and stays local.
  - So the new tests must run in a job that runs **in parallel** with `offline` and finishes before it.
  - Don't put them inside `offline`'s pack step, which would add roughly 2 minutes.

**Suggestion, not a decision:**
- **A new `gate-tests` job:** Linux, LTS node, skipped when packs/ didn't change, the same rule the pack step uses. It runs a new SUITE group with `--jobs 3`.
- **macOS-only files** go in a macOS job, because they need BSD `script` or something else the comment names. Look at review.close's reason: "its waiver checks open a terminal with BSD `script -q`".
  - Either stranger-macos, if it stays under `offline`'s time,
  - or a second small parallel macOS job.
- Say so before building if you see a problem with this.

## Read first
- **tests/SUITE:** the header explains groups; lines 250-290 hold the gate files and each `manual` file's reason. Many say "unproven on a Linux runner: the CI proof run stopped before it". So nobody knows yet whether they pass on Linux.
- **tests/run.mjs:** how groups are chosen; `ci-only`, `serial` and `local`.
- **.github/workflows/ci.yml:**
  - the `offline` job and its pack step (around :95-130, the packs/ change check);
  - the `stranger-macos` job.
- **The tests that guard SUITE and ci.yml themselves:** grep tests/ for "SUITE" and "ci.yml", e.g. a suite or guards test. Keep them passing; never loosen them.
- **The CI-only check:** merge.mjs now refuses a skipped CI check (#141). A job that is skipped by its `if:` must not leave a required check "skipping" on a PR that doesn't change packs/.
  - The pack step skips a *step* inside a job, which reports `pass`.
  - A whole job skipped by `if:` reports `skipping`.
  - Design so every job reports `pass` when packs/ is unchanged, e.g. by skipping steps rather than the job.

## Off limits
- The test files' own assertions. If a file fails on Linux for an environment reason, it stays manual with an updated reason, or goes to the macOS job. Never edit the test to make it pass.
- review.mjs, merge.mjs and the other runtime files.
- The frozen review.test.mjs's content. Moving its SUITE line is allowed.

## Checks to run
Run these in the foreground with a long timeout, and report the verbatim results:
- `node tests/run.mjs <each new or changed group> --list` and the real run of each new group locally, with timings;
- every test that checks SUITE or ci.yml;
- `ACS_SUITE=offline node tests/run.mjs offline --jobs 3`, to show nothing else moved.

You can't run GitHub CI. Say which files are still unproven on Linux. The orchestrator pushes and reads CI, and a fix round follows if Linux fails.

## Expected wait
Report your estimate of each CI job's duration after the change, and the PR's added wait in seconds, with how you computed it.

## When to stop and come back
- A design that would add more than about 30 seconds to the PR's wait.
- New decision logic in run.mjs.
- An existing test conflicts with the goal. Never loosen it. A test change goes in its own commit, with a message naming each changed assertion.

## Commits
- Commit at each phase end, including this build folder.
- Never push, never open a PR, never run reviews or other models.

## Sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
