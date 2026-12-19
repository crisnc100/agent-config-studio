# Fix round 2: one-time authorized follow-up for x1 and x2 (same builder; brief.md still applies)

Cristian's decision (D4, his words): "Yes, fix it and allow one extra review pass". One-time exception for fix-check findings x1 and x2 only; no standing policy change. Review 2026-12-19-15-52-29-50e71f is closed with f1 fixed and x1/x2 deferred to this commit; this commit is then reviewed as one targeted slice with security.

## DONE MEANS

Findings (fix check fix-1797696157990-e0f4d3 at 6b5739d9, `packs/review-gate/runtime/review.mjs:3733`, `branchRef`):
- x1 (MEDIUM 16/100, likelihood 2 × impact 8): "the fix can give a SHA-based slice the identity of an unrelated branch. `branchRef` checks the names of covering reviews without checking whether their recorded bases match the SHA ... The summary reported `baseRef: origin/main` and `merges: true` under strict policy even though the actual diff against main included an unreviewed package.json change. The previous SHA value would have caused merge.mjs to refuse." Trigger: stacked branch with a package.json change vs main; a test-file slice closed against origin/main and another against origin/stack; stack advances and is merged into the feature branch, the second slice's file changes; the gate's printed sha-based slice is run without re-closing the original stacked review; the main slice still contributes coverage, the stacked review contributes no current file; a PR targeting main passes merge.mjs.
- x2 (MEDIUM 14/100, likelihood 2 × impact 7, security pass): "branchRef gives a slice reviewed from an arbitrary full-sha REVIEW_BASE the branch name of any other covering review, without checking that review measured from the same base ... `--tier-json` can report covered:true with `base` = a commit on the feature branch itself and `baseRef` = origin/main, so merge.mjs accepts a PR whose changes between the real merge base and that sha were never read."

Done means (Cristian: "Require matching recorded base commits before borrowing a branch name, fail closed for mixed or indeterminate bases; test the unsafe case and retain the legitimate stacked case"):
- `branchRef` borrows a branch ref R for a source review whose `base` is a full sha only when ALL of these hold: the source review's `baseSha` is a full object id; at least one covering review names R (non-sha `base`) and has a full-object-id `baseSha` equal to the source review's `baseSha`; and every covering review either names R with that same `baseSha`, or has a full-sha `base` with that same `baseSha`. Anything else (different refs, a covering review on another base commit, a missing or non-full `baseSha`, no ref-named covering review) returns the source review's own `base` unchanged, so merge.mjs refuses as it did before fix round 1.
- A review whose `base` is already a ref name: unchanged.
- Tests in `packs/review-gate/tests/review.stackbase.test.mjs` (added on this branch): SB1's existing assertions stay as they are (legitimate stacked case still reports `baseRef: 'origin/stack'`). Add the unsafe case: a covering set where the sha-based slice's recorded base commit differs from the ref-named review's (x1/x2 shape, e.g. a slice reviewed with `REVIEW_BASE=<a commit on the feature branch>` beside a close on origin/main, or the mixed-base sequence above), asserting `--tier-json` reports the sha as `baseRef` (not a branch), so merge.mjs would refuse. Show the new unsafe-case assertion failing at 6b5739d9's runtime and passing after. Prefer driving it end to end through review.mjs like SB1; if a full end-to-end setup is impractical, say why and what you did instead.
- Do not change merge.mjs, coverage, tiers, close selection, the printed REVIEW_BASE output, or any other file outside OWNS. Never weaken or remove an existing assertion.

## OWNS
`packs/review-gate/runtime/review.mjs` (`branchRef` and its comment only), `packs/review-gate/tests/review.stackbase.test.mjs`, `builds/harness-improvements/log.md`, this brief.

## CHECKS
- `node --test packs/review-gate/tests/review.stackbase.test.mjs` (with the pre-fix failure demonstration)
- `node --test packs/review-gate/tests/review.basemerge.test.mjs packs/review-gate/tests/review.close.test.mjs packs/review-gate/tests/review.slices.test.mjs packs/review-gate/tests/review.coverage.test.mjs packs/review-gate/tests/review.merge.test.mjs packs/review-gate/tests/review.tier.test.mjs`
- `node tests/run.mjs packs --jobs 4`

## Commit
One commit touching only the two repo files plus the build folder: `Merge check borrows a branch name only from a review on the same base commit`. Force-add the build folder files as before. Never push, review or run other models.

## STOP
As in brief.md. Any rule beyond the one above is a STOP with a recommendation.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
