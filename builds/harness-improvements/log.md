# Harness improvements: builder log

Builder: opus (claude-opus-5-5), medium effort.

## Decisions

- Outcome 1 uses the brief's pre-approved comparison and nothing else: `sliceBaseEnv(base, ref, tip)` returns `REVIEW_BASE=<coverage base> ` when `reviewBase(ref || BASE, tip)` differs from the coverage base or throws, else ''. The close passes `recordBase(review, head)` and `review.base`; `uncoveredNote` passes `result.base` and `result.anchor.review.base` (anchor is the tip close, or the first usable close when none is at the tip). `uncoveredNote` gained a `tip` argument so the comparison uses the commit being judged (HEAD for `--summary`/`--tier-json`, the pushed tip for the gate). Coverage functions are unchanged.
- The new test also checks the push gate's refusal prints the same slice and that the push passes after the slice closes, since the gate shares `uncoveredNote`.
- Outcome 2: one clause and one tail added to the CHECKS bullet; "(a `--jobs` flag or equivalent), not one file at a time" trimmed to "(`--jobs` or equivalent)".
- Outcome 3: "Slice exactly those files" became "Slice what is outstanding": the unseen files with the printed `REVIEW_BASE`, plus files open findings cite, plus dependencies or context when there is a reason. "Only a closed review grants it" folded into the existing "Coverage is by content" sentence. Net +~50 characters per copy. Pinned phrases (review.skills.test.mjs manifests test, review.slices.test.mjs S8) unchanged and passing.
- Outcome 4: two sentences added to the Handback paragraph (D3 and its clarification); nothing else in the file changed.

## Not handled (outside OWNS)

- `packs/review-gate/skills/{claude,codex}/pr-review/SKILL.md` still say "slice exactly those files at the tip (`REVIEW_PATHS=…`) and close the slice." That exact phrase is pinned by `packs/review-gate/tests/review.skills.test.mjs` (manifests test). It does not mention a printed `REVIEW_BASE`. Recommendation: leave it; the close's own output now carries the base, and changing the phrase needs a test change the owner approves.

## Baseline failures (also on 6e6a1b3f)

- `tests/phase1.mjs` under `node tests/run.mjs offline --jobs 4`: 4 checks fail because the real claude/grok CLIs are not logged in inside the runner's decoy HOME. Same 4 failures on a clean 6e6a1b3f worktree; passes 15/15 run directly in both trees.
- `review.skills.test.mjs` and `review.packs.test.mjs` (both `manual` in tests/SUITE, "fails on main"): the same 11 failing tests on 6e6a1b3f and on this branch.

## Fix round 1

- f1: `summaryOf` takes the covering reviews; `branchRef` keeps `review.base` unless it is a full sha, then uses the one branch ref every other covering review names (several different refs, or none, keep the sha, so merge.mjs still refuses). `slicedSummary` passes its slices' reviews, `coveredBy`'s multi-close path passes `used`. `closeSummary` passes none: coveredBy reaches it only for a single unsliced close, so no other covering review exists.
- SB1 now asserts `--tier-json` reports `covered: true, baseRef: 'origin/stack'`; it failed before the fix with the slice's sha.
- Architect Handback: "Severity counts" became "Routine severity counts".

## Fix round 2 (D4: one-time follow-up for x1 and x2)

- `branchRef` borrows the one branch ref only when the source review has a full `baseSha` and every covering review has that same `baseSha` and either names that ref or has a full-sha `base`. Anything else returns the source's own sha base, so merge.mjs refuses.
- SB3 (end to end through review.mjs): a slice reviewed from a commit on the feature branch beside a main-based review closed at the same tip. At 6b5739d9's runtime `--tier-json` reported covered with `baseRef: 'main'` (x2); now it reports the sha. SB1 unchanged and still reports `origin/stack`.

## Fix round 3 (D5: no branch-name borrowing)

- `branchRef` removed; `summaryOf` and its three callers are back to main's form, with one comment at `summaryOf`: a printed-sha slice names no branch, so baseRef is the sha and merge.mjs refuses; the operator merges. The printed `REVIEW_BASE` remedy stays.
- SB1's tier assertion now expects `covered: true` and `baseRef` equal to the printed sha (failed on c62d5a02's runtime with 'origin/stack'). SB3 unchanged.
