# Plan: a review cycle in proportion to the change's risk

**Why:** every PR runs the same full cycle today: review plus security, a fix round, a context pass, a fix check, a full-suite close, then CI. Branches close a median 5 times when large, and docs-only changes land on Cristian because skipping tests forces HIGH. Astra 6.3 and Fable 5.2 each measured the review log blind: skills-work/builds/process-review/astra-pr-cycle.md and fable-pr-cycle.md. Cristian's decisions are in the memory note feedback-pr-cycle-proportionate.

**Three PRs, one after another.** PR 1 and PR 2 both edit the pr-review and code-review skills, so building them in parallel would conflict. Each one, merged alone, leaves main working.

## PR 1 (this branch): lanes, one round, docs written with the build

Outcomes:
1. **Lanes.** The gate places a branch in a review lane from its diff before the review runs, with no model involved. The lane reuses the path-and-kind half of the tier (`pathReasons`, `securityNeed`, risk paths, both sides of a rename):
   - **HIGH:** risk paths, the gate's own runtime, auth, money, migrations, destructive operations, CI and agent-instruction files.
   - **LOW:** docs, comments and static files only. Tests-only changes are not LOW.
   - **MEDIUM:** everything else, including anything unknown or mixed.

   Running `review.mjs --lane-json` prints the lane and its reasons. `--lane high|medium` lets the orchestrator raise the lane but never lower it. At the close, the lane is computed again on the final diff. If it rose, the steps the higher lane requires must have run, or the close refuses and names them.
2. **What each lane changes.** The code review runs in every lane. Security keeps its existing policy. The close runs targeted tests (`--test-cmd`) in LOW and MEDIUM, and the full suite in HIGH. The merge tier is unchanged and computed as today.
3. **One round, said the same way in both skills.** A fix check finding of any severity is deferred with a reason; there is no re-slice and no second review. The only exception is a HIGH that the fix itself introduced, which gets one more look, as in code-review rule 3. pr-review's "fix it, defer it, and slice its files at the tip" is removed or reworded to match.
4. **Docs are written with the build.** The builder updates the docs, comments and surrounding context its change makes untrue, in its own commit, before review, so doc findings become ordinary findings that get fixed. The context pass runs only when the orchestrator calls for it, and it runs before the review. `--fix-check --focus docs --context-commit` stays for when the pass ran after a fix. pr-review explains when to call the pass.
5. **A freer PR description.** `pr-facts --check` checks content, not layout:
   - the exact **Deferred findings** section with every score;
   - the reviewer and security lines;
   - unmet criteria;
   - a disclosure of every existing test that changed, which is new.

   Section order and style sections become guidance, not failures.

Off limits: merge.mjs and CI (PR 2); the severity cutoffs and the rubric (PR 3); the frozen `packs/review-gate/tests/review.test.mjs`; reviewer selection.

After the merge, the orchestrator edits CLAUDE.md and AGENTS.md:
- **Running the full suite:** a standing yes when there's no Docker and it takes 15 minutes or less. Ask for Docker or long runs.
- **"Review before the PR" and "Every builder brief contains":** reworded to match the lanes and the builder writing docs. The new brief contract (DONE MEANS / READ FIRST / OWNS / MUST NOT TOUCH / CHECKS / STOP) is a separate approval.

## PR 2: CI runs the suite where CI already runs it

1. merge.mjs: a skipped check no longer counts as green. Today `GREEN = ['pass', 'skipping']` (merge.mjs:26). A repo can list checks that may legitimately skip.
2. Where the repo's CI runs the full suite, the close runs targeted tests at every lane and the full suite is left to CI. ACS's ci.yml runs the offline suite. Repos without CI keep the local full suite. Live containment stays a local-only check.

## PR 3: honest finding labels (with the severity eval)

1. Every fixed finding carries an explicit `real` or `unimportant` label, and every rejected one `wrong` or `intentional`. An unlabelled fix no longer defaults to `real`.
2. The severity eval runs separately in skills-work:
   - about 60 past findings scored 11–39, from code and security reviews, kept apart;
   - a judge from another vendor rules each one practical bug, theoretical, or against intent;
   - the results go on a chart beside their scores, so we can see whether the LOW ≤10 and HIGH ≥40 cutoffs should move.

## Later (parked, Cristian's idea)

The reviewer is chosen by the builder and the lane, always from another vendor. For example, an Opus build gets Astra on HIGH or Sol on LOW, a Sol build gets Fable or Opus, and a Neon build gets Opus or Fable. It's set in ACS, never hard-coded.
