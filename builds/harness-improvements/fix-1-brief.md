# Fix round 1 (same builder, same scope and decisions as brief.md)

Review 2026-12-19-15-52-29-50e71f (reviewer astra, gpt-6.3-astra high; security mythos ran, 0 findings) at e0e0799b raised one finding. It must be fixed in this round (first-round MEDIUMs are fixed, not deferred).

## DONE MEANS

**f1 (MEDIUM 15/100, likelihood 3 × impact 5), packs/review-gate/runtime/review.mjs:5037**, reviewer's text: "The suggested SHA-based slice can leave a covered PR unable to pass the configured merge check. The slice records the SHA as its base. When it is the latest close at the tip, coveredBy passes that slice to summaryOf, so --tier-json reports the SHA as baseRef. merge.mjs compares this value with the PR's branch name and refuses the merge even when the PR still targets the correct stacked branch." Reviewer's suggestion: "Keep the exact SHA for reviewing the slice, but preserve the original review's branch identity for merge validation when the slice is associated with that review. Extend SB1 to check the covered --tier-json baseRef against the stacked PR's target branch."

Context: `summaryOf` (review.mjs:3727) sets `baseRef: review.base`; callers at 4582 (closeSummary), 4595 (slicedSummary, `slices[0].review`) and 5017 (coveredBy multi-close, `tipClose.review`). merge.mjs:131-133 refuses when `branchName(tier.baseRef)` is not the PR's base branch. The refusal is fail-safe today, but after a slice run exactly as the close prints it, a correctly targeted stacked PR can't pass an agent merge.

Done means: after SB1's flow (original review on the stacked base ref, slice run with the printed `REVIEW_BASE=<sha>`, both closed at the tip), `--tier-json` at the tip reports `baseRef` equal to the original review's base ref (the stacked branch), not the sha. Extend SB1 (a test file added on this branch, not an existing test) to assert this, and confirm the assertion fails before the fix. Every summary path that can take a sha-based slice as its baseRef source (the three summaryOf callers) gets the same treatment or a stated reason it can't be reached. Cases where no covering close names a branch keep today's behavior (baseRef stays whatever it is now, so merge.mjs still refuses). If the covering closes name different branch refs, do not pick one: keep today's behavior.

Suggestion (pre-approved as a correction of an existing output; say so first if you see a problem): when the review chosen as the baseRef source has a full-sha `base`, take baseRef from the other covering closes' reviews whose `base` is a ref name, only when they all name the same ref. Do not change merge.mjs, coverage, tiers or which close is selected. Anything beyond this is a STOP with a recommendation.

**Architect skill, one word (independent check by astra, PASS on all points, suggested this):** in `~/.agents/skills/architect/SKILL.md` Handback, "Severity counts, worker relays and technical mechanics stay in the work record" becomes "Routine severity counts, worker relays and technical mechanics stay in the work record" (Cristian's direction says routine severity counts). Nothing else in that file. Re-verify both symlinks.

## CHECKS
- `node --test packs/review-gate/tests/review.stackbase.test.mjs` (show the new assertion failing before the runtime fix, passing after)
- `node --test packs/review-gate/tests/review.basemerge.test.mjs packs/review-gate/tests/review.close.test.mjs packs/review-gate/tests/review.slices.test.mjs packs/review-gate/tests/review.coverage.test.mjs packs/review-gate/tests/review.merge.test.mjs packs/review-gate/tests/review.tier.test.mjs`
- `node tests/run.mjs packs --jobs 4`
- the architect diff against the backup, and `diff` through both symlinks

## Commit
One commit: `Merge check keeps the stacked branch as the review base after a printed-base slice`, plus this brief (builds/ is gitignored; force-add like before). Never push, review or run other models.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
