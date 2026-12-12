# Brief: the close decides the full suite, not the agent (PR 2b)

## Goal
When a branch's final lane is HIGH, its close records honestly whether the full suite ran, from a setting the operator owns rather than a flag the agent passes. `--summary` says what ran.

Cris approved this design, which came from the advisor (builds/close-full-suite-ci/advisor.md, sections 2–6, and the three questions all answered with the recommended answer):

1. **The setting** is an operator setting, per repo: `fullSuite`, keyed by `repoIdentity()` (review.mjs, search `function repoIdentity`) in the **home** config (~/.agent-config-studio/review-gate/config.json).
   - Its only value for now is `"ci"`, meaning this repo's CI runs the full suite. Command mode is deferred: don't build it.
   - A tracked repo config or `REVIEW_CONFIG` must never set or widen it. Add it to `OWN_FILE_KEYS` (review.mjs:187) or the same trust path.
2. **At the close, with a final lane of HIGH** (whether it was HIGH at the first review or rose to it):
   - `"ci"`: the close runs the targeted `--test-cmd` and records `fullSuite: "ci"`.
   - No setting: the close records `fullSuite: "not configured"`. **It never refuses for this.**
   - LOW and MEDIUM are unchanged.
3. **Remove the agent-set `--full-suite` flag** and the `fullSuite: true` log value it sets. The rise check's full-suite refusal goes with it.
   - **Keep** the rise check's other refusal: a lane that rose while a security pass is still owed (review.security.test.mjs covers it).
4. **`--summary`** prints the test command the close ran, and a line `Full suite: left to CI | not configured` for a HIGH close. Today it prints only `No tests:` (review.mjs:4524, :4533, :4950), and the tier reason only says "tests passed".
   - With `"ci"`, it also says that local-only tests (live watchers, live containment, the slow manifest property test) are not run by CI, and that `./verify.sh` covers them before a release.
5. **The deferred findings it resolves** (the full text is in PR #140's Deferred findings):
   - **s2:** a branch that is HIGH from the first review is now handled.
   - **x1:** no agent-chosen flag satisfies the full suite any more.
   - Leave s2's security half alone, as the advisor said.

## Read first
- **packs/review-gate/runtime/review.mjs**, on main after PR #140. Search for `full-suite`, `fullSuite`, `branchLane`, `OWN_FILE_KEYS`, `repoIdentity`, `verifyCmd`, and the `--summary` printing.
- builds/close-full-suite-ci/advisor.md.
- **Skills and docs that mention `--full-suite` or "the full suite for HIGH":**
  - packs/review-gate/skills/{claude,codex}/{pr-review,code-review}/SKILL.md;
  - packs/review-gate/instructions/review-gate.md;
  - packs/build/skills/*/build/SKILL.md;
  - README.md and RUNBOOK.md.

  Update every one you make untrue, in its own commit, before you finish. grep `full-suite` and `full suite` across the repo.
- **Tests:** tests/SUITE marks most gate tests `manual`, so no suite runs them. You run them.
- **The README audit** (tests/readme.mjs) rejects inline code spans that start with `node <path>`. Name review.mjs flags as separate spans.
- **Parallel PR:** PR 2a (branch `merge-skipped-not-green`) changes merge.mjs, both code-review SKILL.md merge-rule lines, review.merge.test.mjs and review.behavior.test.mjs. Avoid editing those same lines.

## Off limits
- merge.mjs;
- the severity cutoffs and rubric;
- reviewer selection;
- the frozen packs/review-gate/tests/review.test.mjs;
- CI workflow files;
- command mode for `fullSuite`.

## Checks to run
Run these in the foreground with a long enough timeout, and report each one's verbatim pass/fail counts:
- `node <file>` for every file in packs/review-gate/tests/*.test.mjs and packs/pr/tests/*.test.mjs. Two cases fail on main: review.packs "no shipped file names a model", and review.skills "both cross-vendor calls use the named owner".
- `node tests/readme.mjs` and `node tests/packs-pr.mjs`.

Write tests first:
- a HIGH-at-first-review close with `"ci"` records ci;
- with no setting, it records "not configured" and does not refuse;
- a tracked repo config that sets `fullSuite` is ignored;
- `--summary` prints the command and the full-suite line.

## When to stop and come back
- **New decision logic** beyond the design above: propose it and stop.
- **An existing test that conflicts with the goal:**
  - never loosen it;
  - put the change in its own commit, touching test files only, with a message naming each changed assertion and the behavior it still guards;
  - if it's in review.test.mjs (frozen), stop.

## Commits
- Commit at the end of each phase, including this build folder.
- Never push, never open a PR, never run reviews or other models.

## Sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
