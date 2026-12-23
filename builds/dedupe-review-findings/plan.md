# Plan: one instruction per finding, one line per problem

## Outcome

A review never tells its reviewers that the same finding is both "already decided" and "open: check it again", and the
report to Cristian shows a problem that several reviewers or slices found once, with every source kept.

One PR: two small, related changes to the review gate (the runtime's review context and the code-review reporting rule).

## Decisions

Cristian: "yes lets do those two, use opus again and dont over engineer it ... not to do a dependency analysis".

- **D1** Resolve competing reviewer instructions. When the exact pair (record id, finding id) is both in "Already decided"
  (reviewContext, filed or pre-existing) and in the open findings handed to the review (openFindingsNow), the open request
  wins for that pair: it is left out of "Already decided". Every other decided item, rejected decisions, slice filtering,
  Grade carry evidence, the security job and legitimate open checks stay as they are. No global branch identity change,
  no historical filtering of checks, no coverage change.
- **D2** Present duplicate findings once to Cristian when they clearly describe the same underlying problem across
  reviewers or slices, keeping every source id, attribution, scores, different impacts or disagreements and required
  disclosures. Simple wording in the existing reporting guidance for both Claude and Codex; agent judgment for semantic
  duplicates. A common file and line alone is never proof. Keep distinct issues distinct; show new versus existing.
  Never delete evidence, merge statuses, change gate rules, weaken protections, or alter structured records,
  machine-consumed summaries or mandatory PR sections.

Out of scope: dependency analysis, new model calls in the product, new workflows, live configuration edits, unrelated
cleanup. `packs/review-gate/tests/review.test.mjs` is frozen.

## Evidence

`~/.claude/review-log.jsonl` lines 4182, 4183, 4190, 4191: seven overlaps, all findings with `protected: true` that were
also filed (e.g. 2026-12-22-20-23-23-9f214a f3 and s1). `blocking()` excludes filed and pre-existing findings, so the
overlap reaches openFindingsNow only through `protected === true`. Example of D2: AirFlo #588, line 4183, f7 (code
reviewer) and s1 (security) describe the same accounting issue with different scores.

## Path

Lightweight: one builder call (Opus 5.5, medium, operator named), owner verifies, `/pr-review` before the PR.
Dedicated judge: no. Nothing irreversible, no migration, D1 is provable by tests, D2 is reporting wording.

Builder record:
`{"family":"opus","id":"claude-opus-5-5","effort":"medium","mode":"explicit","reason":"operator named this builder","operatorNamed":true}`
Exclusions: none.

## Acceptance criteria

1. **Overlap resolved (D1).** A protected filed finding on an unclosed review on the branch appears in the review prompt's
   open findings and not in its "Already decided" list, for the code reviewer and for the security pass.
   Verify: new test.
2. **Same finding id, different record (D1).** A filed finding with the same finding id on another record that is not open
   stays in "Already decided". Verify: new test.
3. **Other decided items intact (D1).** Non-overlapping filed and pre-existing findings and rejected close decisions stay
   in "Already decided"; a `--code-only` run (no open findings) still lists the overlapping pair as decided.
   Verify: new test plus existing `review.close.test.mjs`.
4. **No regression (D1).** Existing review-gate tests pass: close, slices, security, security-only, records, findings,
   fixclose, coverage, and the suite-coverage guard. Verify: `node tests/run.mjs` on those files.
5. **Reporting wording (D2).** Both code-review SKILL.md copies (claude, codex) say to show a clearly duplicated problem
   once with every source id, attribution, scores and disagreements, that a shared file and line alone is not proof,
   to mark new versus existing, and that records, `--summary` and the PR's Deferred findings section stay as recorded.
   Verify: read both copies; skill tests pass.
6. **Scope.** Diff touches only review.mjs, the two code-review SKILL.md copies, one new test file, tests/SUITE and this
   build folder. Frozen test untouched. Verify: `git diff --stat main...HEAD`.
