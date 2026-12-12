# Brief: honest finding labels (PR 3)

## Goal
Every fixed finding carries an explicit label: `real` (a defect worth fixing) or `unimportant` (fixed, though not worth it). The gate never fills the label in.
- **Why:** today an unlabelled fix silently becomes `real` (packs/review-gate/runtime/review.mjs:3710). So `--noise-report` shows 0 "unimportant" ever, and we can't tell whether the severity cutoffs fit, which is what Cris's severity eval needs.
- **When done:**
  - a close refuses a `fixed` status that has no `response`, naming the two choices, the same way a `rejected` one already does (review.mjs:3438-3439);
  - the default at :3710 is gone;
  - the skills and docs tell the orchestrator to label every fixed finding.

**Suggestion:** reuse the existing `RESPONSE_REQUIRED` refusal path for `fixed`. Say so before building if you see a problem with that.

## Read first
- packs/review-gate/runtime/review.mjs:3413-3445 (RESPONSES, validateStatuses), :3710 (the default) and :4633 (the noise report).
- **Every place that writes or explains a status file:**
  - the code-review and pr-review SKILL.md files (claude and codex);
  - packs/review-gate/instructions/review-gate.md;
  - README.md and RUNBOOK.md;
  - packs/build/skills/*/build/SKILL.md.

  grep for `"fixed"` and `response`.
- **Tests:**
  - review.close, review.fixclose, review.defer, review.coverrule, review.findings and review.tier in packs/review-gate/tests/ build status files.
  - Many will build `{status:'fixed'}` without a response. Those fixtures need `response: 'real'` added. That is a test change: put it in its own test-only commit, naming each changed fixture and the behavior it still guards.
- **Parallel PRs, not merged yet:**
  - #141 (merge.mjs only);
  - #142, which changes review.mjs around the close's lane and full-suite code (near :3720-3760) and its summary lines. Keep your review.mjs edit to the validation code and line :3710.
- **README audit** (tests/readme.mjs): no inline code span that starts with `node <path>`.

## Off limits
- merge.mjs;
- the lane and full-suite code;
- the severity cutoffs and rubric;
- the frozen packs/review-gate/tests/review.test.mjs. If it builds a fixed status without a response and would now fail, stop and report.

## Checks to run
Run these in the foreground with a long enough timeout:
- `node <file>` for every packs/review-gate/tests/*.test.mjs and packs/pr/tests/*.test.mjs. Two cases fail on main: review.packs "no shipped file names a model" and review.skills "both cross-vendor calls use the named owner".
- `node tests/readme.mjs` and `node tests/packs-pr.mjs`.

Some files need a real terminal, sandbox-exec or global hooks. Run those outside any sandbox. Write the refusal test first. Report verbatim counts.

## When to stop and come back
- New decision logic beyond "fixed needs a label": propose it and stop.
- A conflict with the frozen test: stop.

## Commits
- Commit at each phase end, including this build folder.
- Never push, never open a PR, never run reviews or other models.

## Sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
