# Brief: merge.mjs stops treating a skipped CI check as green (PR 2a)

## Goal
An agent merge through `packs/review-gate/runtime/merge.mjs` happens only when every required CI check actually passed.
- Today `GREEN = ['pass', 'skipping']` (merge.mjs:26, used at :154). A skipped check counts as green, so a PR whose test job was skipped can be merged by an agent.
- When this is done, a check in the `skipping` bucket is not green, and merge.mjs refuses or labels the PR the way it already does for other non-green checks.
- **Except:** a repo whose CI legitimately skips a job keeps working. That has to be decided per repo, not hard-coded.

**My suggestion, not a decision:** a per-repo list of check names that may skip, read from wherever merge.mjs already reads its policy. If you see a problem with that, say so before building it.

## Read first
- **packs/review-gate/runtime/merge.mjs:** the whole file. Note how it reads the policy and tier from the *installed* runtime (`~/.agent-config-studio/review-gate/review.mjs --tier-json`), never from the checkout.
- **Config trust:** packs/review-gate/runtime/review.mjs:187 (`OWN_FILE_KEYS`) and :232-252 and :368-378, which cover what a tracked repo config may and may not set.
  - A branch must never be able to widen its own "may skip" list. That would let the branch under review approve itself.
  - Any new key must follow the same trust rule as `merge`.
- **.github/workflows/ci.yml:** ACS's own CI.
  - Find which jobs or checks can end as skipped on a normal PR (look at the `if:` conditions, e.g. the `packs` step at :119-123).
  - ACS's own merges must not break.
- **Tests:** packs/review-gate/tests/review.merge.test.mjs and review.basemerge.test.mjs. tests/SUITE marks review.merge `manual`, so no gate runs it: you run it.
- **Ongoing work:** PR 1 (branch `proportionate-review`, not merged) changes review.mjs's close and lanes and several SKILL.md files. It does not touch merge.mjs.

## Off limits
- review.mjs's close, lane and tier logic;
- every SKILL.md other than the merge rule's wording, if a skill states that skipped counts as green;
- the frozen packs/review-gate/tests/review.test.mjs;
- CI workflow files (.github/**).

## Checks to run
Run these in the foreground, with a long enough timeout:
- `node packs/review-gate/tests/review.merge.test.mjs`
- `node packs/review-gate/tests/review.basemerge.test.mjs`
- `node packs/review-gate/tests/review.config-trust.test.mjs`
- `node packs/review-gate/tests/review.skills.test.mjs`. It has one known failure on main, "both cross-vendor calls use the named owner".
- `node packs/review-gate/tests/review.packs.test.mjs`. It has one known failure on main, "no shipped file names a model".

Write tests first: a skipped required check refuses, and an allowed-to-skip check from the trusted config passes. Report each command's verbatim pass/fail counts.

## When to stop and come back
- **Before building any new decision logic** (the allowlist and its trust rule count), report your proposed design in a few lines and stop. I'll run it past the advisor. If you find a simpler fix that needs no new rule, say so.
- Also stop if an existing test conflicts with the goal. Never loosen a test.
- A change to an existing test goes in its own commit, touching test files only, with a message naming each changed assertion and the behavior it still guards.

## Commits
- Commit at the end of each phase, including this build folder.
- Never push, never open a PR, never run reviews or other models.

## Sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each one: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
