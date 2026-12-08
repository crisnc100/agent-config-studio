# Brief: review gate — fix check reads cited files first; Claude prompts on stdin

You are the builder. Work only in this worktree: /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-review-gate-fixcheck-stdin (branch review-gate-fixcheck-stdin, off main 10eb879). Commit at the end; never push, open a PR, run reviews, grades, ask-model, or any other model's CLI.

## Goal (what must be true when done)
1. A finding that is fixed at the tip can be closed `fixed` after the one fix check, even when the branch's total diff is far over the fix check's size cap, as long as the files that finding cites fit under the cap together. Today the fix check ranks tests last and a cited test file falls past the cap ("capped"), and close then refuses `fixed`, leaving only the operator's --waive (field reports 2026-12-07-review-gate-dead-end-on-a-044718, 2026-11-20-the-review-gate-refuses-to-close-ea97d4).
2. The same holds for security findings: the security manifest of the fix check reads security-cited files first too.
3. When close does refuse `fixed` because the fix check did not read a cited file, its message (and the code-review skill text in the pack) names the real exit — rule 8's fresh review at the tip, which is handed the unclosed review's open findings — and no longer suggests `--dispute`. A dispute judges the original reviewed snapshot, so on a fixed finding it confirms it and spends the one verdict.
4. Every Claude-family CLI call in the review gate and in ask-model sends the prompt on stdin, never as a command-line argument. cmux's claude shim refuses any argument over 122,880 bytes, so big disputes and security passes fail today. Codex, grok and agy paths stay as they are.

## Suggested approach (from the advisor, Fable; say so before building if you see a problem)
- Cited-first as a sort key only: add a "first" set to buildSections/sectionsFor that sorts ahead of sectionRank (review.mjs ~1712); pass the asked findings' findingPaths from fixCheck (~4231-4232). Keep the whole-section rule (~1662) untouched — no hunks, no per-file passes. Non-cited files that get pushed out become `capped`, which close already routes to a tip slice (~3607-3609).
- Apply the same to securitySections (~4251); close checks a security finding against that manifest (~3646).
- Refusal text at ~3652-3653; skill text at packs/review-gate/skills/claude/code-review/SKILL.md:104 and the codex copy packs/review-gate/skills/codex/.../code-review/SKILL.md (~84). Find any other copy of that sentence with grep and keep them in sync.
- Stdin: runClaude (review.mjs ~2808) is the only claude spawn in the gate (it also serves team lenses, disputes and the security worker). spawnAsync (~2768) must write the prompt with `c.stdin.end(prompt)` and add `c.stdin.on('error', () => {})` like review.mjs ~4089 already does — without the listener an early exit raises an unhandled EPIPE and kills the run. In tools/ask-model.mjs the claude branch is ~609 (the ~640 branch is agy: leave it); ask-model spawns with stdin ignored (~1483) — switch to a pipe for claude only, keep `ignore` for other vendors. `claude -p` with no positional prompt reads stdin (the advisor checked on CLI 2.1.339).

## Read first / known context
- Fix-check findings can already be deferred and fixed via a tip slice (~3618); original findings cannot be deferred (validateDeferral); only one fix check is allowed (~4210). Do not change any of that.
- Review log evidence: in 230 fix checks, 3 dropped a cited file, all `capped` (cited sets 68k–78k chars vs the 120k cap), 0 `oversize`. A cited set larger than the cap on its own is out of scope: it keeps exiting through the fresh tip review.
- Test hooks: REVIEW_TEST_DIFF_CAP lowers the cap in tests. Existing tests stub CLIs on PATH; follow the pattern in review.coverrule.test.mjs and review.fixclose.test.mjs.
- Three existing tests pin the old dispute wording: packs/review-gate/tests/review.skills.test.mjs:546, packs/review-gate/tests/review.coverrule.test.mjs:171 and :515.

## Off limits
- packs/review-gate/tests/review.test.mjs (frozen; do not touch).
- The codex, grok and agy spawn paths; deferral rules; the number of fix checks; slices; the push gate; merge.mjs; anything outside packs/review-gate/ and tools/ask-model.mjs plus their tests.
- Never loosen an existing assertion to make code pass.

## Build test-first
New tests (in the test files that fit, or a new test file under packs/review-gate/tests/ if you add it to tests/SUITE in the packs group like its siblings):
- Fix check under REVIEW_TEST_DIFF_CAP where a cited test file competes with a larger logic file: the cited file is read, `fixed` closes, the logic file is reported unseen/capped.
- The same for a security finding.
- The refusal message for an unread cited file names the fresh tip review and not --dispute.
- A stub claude (review.mjs path and ask-model path): no argv element contains the prompt; stdin carries the full prompt, including a prompt over 122,880 bytes.

## Commits — exactly three, in this order, with these exact commands
1. Code, skill text and new tests:
   git add -A
   git commit -m "Fix check reads finding-cited files first, Claude prompts go on stdin"
   (If you prefer, split stdin into its own commit — but then use only these exact messages: first "Fix check reads finding-cited files first", then "Claude-family prompts go to the CLI on stdin, not argv". Either way commit 2 below comes last.)
2. Only the edits to the three existing assertions that pin the old wording, test files only, nothing else in that commit:
   git add -A
   git commit -m "Tests: refusal wording names the fresh tip review instead of a dispute"
   In your report, name each changed assertion and the behavior it still guards.

## Checks to run (foreground, wait for each to finish; timeout up to 15 minutes)
node packs/review-gate/tests/review.coverrule.test.mjs
node packs/review-gate/tests/review.fixclose.test.mjs
node packs/review-gate/tests/review.skills.test.mjs
node packs/review-gate/tests/review.security.test.mjs
node packs/review-gate/tests/review.close.test.mjs
node tests/ask-model.mjs
(and any new test file you add). Never end your turn while a command is still running in the background.

## When to stop and come back
- If a fix needs new decision logic (a new guard, matcher or rule, not a correction to existing ordering/transport/wording), stop and propose it instead of building it.
- If the cited-first ordering would change which files close counts as reviewed for any path other than the asked findings' cited files, stop and report.

## Report
What changed (files), test results with pass counts, each commit sha and message, the assertion list for commit 2, anything you could not do and why.

## Sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
