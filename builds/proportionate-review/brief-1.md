# Builder brief: PR 1, a review cycle in proportion to risk

You are the builder. Work only in the worktree /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-proportionate-review (branch proportionate-review, off main 883f0fa; plan committed at 0c47101). Commit at each meaningful step. Never push, open a PR, run a review or call another model.

## Goal (what must be true when you are done)
builds/proportionate-review/plan.md, section "PR 1", outcomes 1–5, is the goal. Read it fully. In short:
1. **Lane.** `review.mjs --lane-json` prints the review lane (`low`, `medium` or `high`) and its reasons, computed from the branch diff before any review, with no model involved, on both names of a rename. A review records its lane. `--lane <level>` raises it and never lowers it; a lower value is refused with exit 64. The close computes the lane again on the final diff, and if it rose, it refuses and names the steps the new lane requires that didn't run.
2. **What each lane changes.** In LOW and MEDIUM, a close with `--test-cmd` running targeted tests is normal. In HIGH, the skill tells the orchestrator to run the full suite. The merge tier logic is unchanged.
3. **One round.** pr-review and code-review (claude and codex copies) say the same thing: fix-check findings of any severity are deferred with a reason; there is no re-slice or second review, except one more look at a HIGH that the fix itself introduced.
4. **Docs with the build.** The skills say:
   - the builder updates the docs, comments and context its change makes untrue, in its own commit, before review;
   - the context pass runs only when the orchestrator calls it, and before review;
   - `--focus docs --context-commit` remains for a pass that ran after a fix.
5. **A freer PR description.** `pr-facts --check` (claude and codex copies) enforces content, not order:
   - the exact Deferred findings section with every score;
   - the reviewer and security lines;
   - unmet criteria;
   - a new check: every existing test file the branch changed (not new test files) is named in the body.

   It no longer fails on section order or style sections.

## Read first (what the orchestrator already knows)
- The evidence and both advisors' designs: /Users/cortega/Documents/Projects/personal/skills-work/builds/process-review/astra-pr-cycle.md and fable-pr-cycle.md. **Suggestions only.** If you see a problem with any of them, say so in your report before building around it.
- Pieces to reuse in packs/review-gate/runtime/review.mjs (line numbers approximate):
  - `RISK_PATHS` (~999);
  - `tierStats` (~3472) and the "HIGH by path" logic (~3483);
  - `pathReasons`;
  - `securityNeed` and the `security.run` handling (~3767–3783), which already exempts docs, tests and static files;
  - the change-kind classification (static, docs, tests, logic, other).

  **The lane is the path-and-kind half of the tier.** The other half, deferred findings and tests run, only exists after a close; don't use it for the lane.
- What counts as HIGH-lane paths beyond `RISK_PATHS`:
  - the gate's own runtime (packs/review-gate/runtime/**);
  - auth, money, migrations and destructive operations, matched by path globs in config, with sensible defaults (a new `lanePaths` or similar config key; keep it minimal);
  - CI files (.github/**);
  - agent-instruction files (SKILL.md, CLAUDE.md, AGENTS.md, .claude/, .codex/).

  Tests-only is never LOW.
- `--no-tests` forces tier HIGH (review.mjs ~3529). Leave it as it is: Cristian chose targeted tests for docs-only closes.
- #136 merged a "text-only follow-ups skip re-review" path: it's a precedent; keep it working.
- Pre-existing failures that aren't yours: review.skills "build (claude) cross-vendor effort"; review.packs "no shipped file names a model".
- The repo's gate test command: `ACS_SUITE=offline node tests/run.mjs offline --jobs 3`. That's the full suite, which runs at the orchestrator's close; don't run it yourself.

## OWNS (you may edit)
- packs/review-gate/runtime/review.mjs
- packs/review-gate/skills/{claude,codex}/{pr-review,code-review,context-pass}/SKILL.md
- packs/pr/skills/{claude,codex}/pr/pr-facts.mjs and their SKILL.md
- packs/review-gate/tests/** except the frozen file below, and packs/pr/tests/**: new tests and new cases
- packs/review-gate/review-config.example.json and the docs that describe these flags: RUNBOOK.md and the README's review-gate section. Update every one your change makes untrue, in your own commit.

You may fix other consumers of `--lane-json` or of the changed pr-facts output if a test or caller breaks. Name each one in your report. Report any other edit you think is needed; don't make it.

## MUST NOT TOUCH
- packs/review-gate/tests/review.test.mjs: frozen, and changes need Cristian's yes.
- merge.mjs; CI workflows; the severity rubric and cutoffs (`HIGH_AT_OR_ABOVE` and `FILE_AT_OR_BELOW`); reviewer and security role selection; `--no-tests` behavior.
- ~/.claude and ~/.codex: home files are the orchestrator's.
- **Never loosen an existing test to make code pass.** If an existing assertion must change, put it in its own test-only commit whose message names each changed assertion and the behavior it still guards.

## CHECKS (run in the foreground, with a long enough timeout)
- **Test-first:** write a failing test for each outcome, then make it pass.
- **Run** every review-gate and pr test file you touched or that covers these paths, at least review.tier, review.skills, review.close, review.fixclose, review.defer, review.slices, review.context-pass, review.context-pass-skill, review.security, review.packs, pr.test and pr.docs-table: `node packs/review-gate/tests/<file>` and `node packs/pr/tests/<file>`. They may need to run outside a sandbox because of /tmp and nested sandboxes; report any EPERM, and never weaken a test to avoid one.
- **Report** for each command: the command, its exit status and the verbatim result lines (counts, plus the failure text when something fails). Don't paraphrase.

## STOP and come back (don't build around these)
- If an outcome conflicts with an existing test, stop even if you can see a way to keep the test passing: choosing that rule is my decision. Name the test, the outcome and the rule you recommend.
- If the lane needs decision logic beyond reusing the existing path and kind rules plus the new path list (for example, model judgment or size thresholds as the main signal), stop and propose it.
- If you need to edit anything outside OWNS, stop.

## How to wait
Run tests and long commands in the foreground with a timeout long enough to finish. Never end a turn waiting on a background job.

## Commits
End each commit message with a blank line, then:
Claude-Session: https://claude.ai/code/session_01QQJ3FNG3WLpnptNs1uCHGW

## Report
- each outcome: done, partial or not done, with file paths;
- the test evidence as above;
- any suggestion you disagreed with;
- any edits outside OWNS you think are needed.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
