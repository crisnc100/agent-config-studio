# Faster review-log lookups in review.mjs

## Outcome

`review.mjs --summary` and `--tier-json` run at least 10x faster on the same review log and tip, with identical stdout and exit codes. The push gate and every other caller of the same lookups keep their decisions, record order and fail-closed behavior.

## Path

Lightweight: one builder call, one PR. Reason: one file's lookup code plus focused tests; the parts only work together.

Dedicated Grade: no. No data is lost or rewritten (the lookups only read the log and git). The critical requirement, same decisions as before, is checked mechanically: old and new scripts on the same frozen log at several tips, plus regression tests for missing objects, shallow history and git errors. The reviewer and security pass challenge the rest.

## Builder record

{"family":"astra","id":"gpt-6.3-astra","effort":"medium","mode":"pick","reason":"picked by model-id --pick builder --json for this goal by the previous coordinator","operatorNamed":false}

Exclusions: none. NEW_VISUAL_DESIGN=false.

## Decisions

- D1 (operator): build, review and open one PR; no merge. PR body starts with the exact line `TOOL CALL WINS`.
- D2 (operator): no changes to the installed gate (`~/.agent-config-studio/review-gate/`) or to `packs/review-gate/tests/review.test.mjs` (frozen at 4a5807e).
- D3 (operator): preserve output, exit codes, record ordering, every check, and fail-closed safety; handle shallow and large histories, missing objects and git errors.
- D4 (operator): short local before/after timings on this Mac are approved.
- D5 (operator): no personal review-log content in the PR.

## Baseline (f55528c8, this Mac, real log)

- `--summary`: 55.97 s wall, 5318 git spawns (2958 `cat-file -e`, 808 `merge-base --is-ancestor`, 682 `diff-tree`, the rest `ls-tree`/`show`/`diff`).
- `--tier-json`: 57.39 s wall, same 5318 spawns.
- Unique: 927 `cat-file -e`, 580 `merge-base`, 164 `diff-tree` commits.

## Criteria

| ID | Criterion | Verification |
|---|---|---|
| C1 | `--summary` and `--tier-json` stdout and exit codes match the baseline script byte for byte on a frozen copy of the log, at this worktree's base tip and at least three other tips (covered and uncovered) | benchmark script, diff of outputs |
| C2 | Median wall time of each command is at least 10x lower than baseline on the same inputs, measured back to back | benchmark script, 3+ runs each |
| C3 | Git spawn count per command drops accordingly (reported) | git shim count |
| C4 | A close whose commit is missing from the repo is skipped as before; a git error during ancestry or existence checks throws (fails closed), never counts a close as an ancestor | new regression tests |
| C5 | Shallow clone: same answers as `merge-base --is-ancestor` for closes beyond and within the shallow boundary | new regression test |
| C6 | Push gate (`--gate`) decisions unchanged | existing gate tests pass |
| C7 | Repo gate test command passes; frozen test untouched | `./verify.sh` (or the pack groups via `node tests/run.mjs`), `git diff --stat` |
