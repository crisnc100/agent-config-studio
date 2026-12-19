# Fix round 3: the extra slice's regular fix round (same builder; brief.md still applies)

Decision (D5, architect for Cristian, option 1): "Preserve the original restrictive merge behavior. Remove branch-name borrowing entirely, keep the printed slice remedy, make the limitation clear where appropriate. No weakening coverage, no dispute, no third pass."

Slice review 2026-12-19-16-24-01-245732 (paths review.mjs and review.stackbase.test.mjs, at c62d5a02) raised f1 (MEDIUM 14/100, likelihood 2 × impact 7) at `packs/review-gate/runtime/review.mjs:3739`: "Matching recorded baseSha values still lets a moved stacked branch authorize an unreviewed change. If the new stack tip changes two files and the feature restores one of them to its original content, coverage against the old SHA omits that restoration entirely. The printed slice covers the other file, and branchRef returns origin/stack because both records share the old SHA ... Before this branch, the SHA-based summary caused the merge check to refuse." It also raised s1, pre-existing and out of scope (push gate coverage with a narrow sha base): do not touch it.

## DONE MEANS
- `summaryOf` is back to main's behavior: `baseRef: review.base ?? null`, with no `covering` argument; remove `branchRef` and restore the three callers (closeSummary, slicedSummary, coveredBy) to main's form. After this, `git diff origin/main -- packs/review-gate/runtime/review.mjs` shows only the `sliceBaseEnv` helper, its two call sites, the `uncoveredNote(result, tip)` signature and its two callers, plus at most one short comment that tells the next reader the limitation: a slice reviewed with a printed sha `REVIEW_BASE` names no branch, so `--tier-json` reports the sha as `baseRef` and merge.mjs refuses; that refusal is intentional (the operator merges by hand). Put that comment where it helps most (e.g. at `sliceBaseEnv` or `summaryOf`); no other code change.
- Keep the printed `REVIEW_BASE=<sha> REVIEW_PATHS=...` remedy and every SB1/SB2 assertion about it (the slice runs as printed, the old instruction is refused, `--summary` and the push gate pass, normal output unchanged).
- Tests (`packs/review-gate/tests/review.stackbase.test.mjs`): SB1's merge-identity assertion (line ~141-145, `assert.equal(json.baseRef, 'origin/stack')`) changes to assert the restrictive behavior: `covered: true` and `baseRef` equal to the printed sha (not a branch name), with its comment saying merge.mjs refuses and the operator merges. SB3 stays (sha `baseRef`, merge refuses). No other assertion removed or loosened. Show the changed SB1 assertion failing on c62d5a02's runtime and passing after.

## Commits (test-change policy)
1. Runtime only: `Merge check keeps refusing a printed-base slice; the operator merges` touching `packs/review-gate/runtime/review.mjs` only.
2. Test only: `Stacked-slice test expects the merge check to refuse` touching `review.stackbase.test.mjs` only. Its message names the changed assertion ("SB1: baseRef was 'origin/stack', now the printed sha; still guards that the slice covers the tip and that merge.mjs gets no borrowed branch name") and states no other assertion changed.
3. Build folder: force-add this brief and your log note.

## OWNS
`packs/review-gate/runtime/review.mjs` (the items above only), `packs/review-gate/tests/review.stackbase.test.mjs`, `builds/harness-improvements/log.md`, this brief. Nothing else; no skill files.

## CHECKS
- `node --test packs/review-gate/tests/review.stackbase.test.mjs` (with the pre-fix failure of the changed SB1 assertion)
- `node --test packs/review-gate/tests/review.basemerge.test.mjs packs/review-gate/tests/review.close.test.mjs packs/review-gate/tests/review.slices.test.mjs packs/review-gate/tests/review.coverage.test.mjs packs/review-gate/tests/review.merge.test.mjs packs/review-gate/tests/review.tier.test.mjs`
- `node tests/run.mjs packs --jobs 4`
- `git diff origin/main -- packs/review-gate/runtime/review.mjs` (paste it)

Never push, review or run other models. STOP as in brief.md.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
