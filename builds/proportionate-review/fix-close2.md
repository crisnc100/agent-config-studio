# Close blocker 2 for PR 1: the full offline suite

The close's full suite stopped at tests/packs-pr.mjs:37, which failed for both claude and codex:
  FAIL <h>: nothing goes above the first section: deferred HIGHs lead Deferred findings, unmet criteria are not-done lines in the goal section

**Why it fails:** it pins the old /pr skill text. PR 1's approved outcome 5 (builds/proportionate-review/plan.md) changes the skill on purpose. pr-facts --check now checks content, not layout, and section order became guidance. So the old phrases are gone.

The runner stops at the first failing file, so more files after it may fail the same way.

## Goal
`ACS_SUITE=offline node tests/run.mjs offline --jobs 3` exits 0.

## Rules
- For a test that pins skill or doc text this branch changed on purpose, update the assertion to pin the new text, guarding the same behavior where it still holds:
  - deferred items each get a visible entry under **Deferred findings**;
  - unmet criteria are visible not-done lines with their id;
  - the reviewer and security lines are required;
  - changed existing tests are disclosed.
  Never drop a check of behavior that still holds.
- **Stop and report, without changing it,** when a failure is:
  - in code behavior rather than pinned text;
  - in packs/review-gate/tests/review.test.mjs (frozen);
  - one of the two known pre-existing failures (review.skills EFFORT_FLAG, review.packs model name);
  - a failure you can't explain.
  Note the two known ones: if they stop the runner, report that.
- Test files only; no product code. Leave edits uncommitted (your sandbox can't write git).

## Report
- each changed assertion as file:line, old → new, and the behavior it still guards;
- the suite's final verbatim summary line;
- anything you stopped on.
