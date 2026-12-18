# Loop rules

## Outcome (Frame)

Owner intent survives planning, delegation, handoff, review and the PR. Both harnesses follow the same rules and load command references only when needed.

## Decisions

D1. Two PRs, stacked, one worktree. PR 1 (branch `co/agent-loop-rules`): Phase 1 intent + Phase 2 contradictions. PR 2 (branch `loop-rules-slim`, created from the Phase 2 commit): Phase 3 shorter skills. Reason for two: Phase 3 is a large text move that reviews best on its own. It edits the same files, so it stacks on PR 1.

D2. Deferred findings always appears, with one line when no review record exists.

## Acceptance

1. Every brief and handback preserves approved decisions. Reviewers get explicit intent and the plan. Missing plans warn without blocking. PR facts recognize real plan headings.
2. Both harnesses agree on roles, fixes, handoffs, builder attribution, disclosures and the single pre-review context pass.
3. Command references ship beside each skill. Keep behavior and measure the words loaded before and after.

Run packs and offline after each phase, new tests directly, and verify.sh after phases 2 and 3.

## Not in scope

Worktree wording, the frozen review test, installed files, flag and ask-model changes.
