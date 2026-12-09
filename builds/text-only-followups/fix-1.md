Fix round for review 2026-12-09-16-43-40-26f4a4. The branch now has your commits 1181033 and ec5b689 on it (I fetched your bundle); start from HEAD. Commit normally; if the sandbox blocks git again, leave a bundle as before and say so.

## Findings (and the goal each implies)
1. f1 MEDIUM 15/100 (likelihood 3/10 × impact 5/10), review.mjs:4834: "A newer partial close invalidates an otherwise qualifying text-only follow-up. After a complete close, edit an ordinary doc and re-run --close on the original review. That logs a partial close at HEAD, which usable.find(atTip) selects before the older complete close. Its follow-up list is empty, so coverage no longer substitutes the reviewed doc state and the push becomes uncovered."
   Goal: a later partial close never hides a qualifying complete close. The push that was covered before the re-close is still covered after it, and what was uncovered stays uncovered. Add a test for that sequence.
2. f2 MEDIUM 15/100 (3 × 5), packs/review-gate/tests/review.merge.test.mjs:154: "The real-runtime merge fixtures omit the newly required context-pass.mjs dependency… merge.mjs then invokes that installed copy with --tier-json, which fails during module loading with ERR_MODULE_NOT_FOUND."
   Goal: every test fixture that installs review.mjs on its own also installs context-pass.mjs, and review.merge.test.mjs passes. Grep every test (tests/ and packs/*/tests/) that copies review.mjs anywhere. Also check the real installers (pack.json and any copy step in bin/ or lib/) put context-pass.mjs beside review.mjs.
3. s1 MEDIUM 14/100 (2 × 7), context-pass.mjs:160: every .md outside packs/ counts as a doc, but lib/commands.md is program input: lib/setup-commands.js parses its table and the setup screen shows those rows as install commands. checkCommitRange passes a null brief, so the brief's untouchable refusal never applies.
   Goal: a markdown file that a program reads can't skip review as "text-only". Suggestion, which narrows the existing rule rather than adding new logic: for the gate, only Markdown at the repo root or under docs/ qualifies (plus the existing docs/*.txt rule), agent files still refused, and never a path matching the repo's riskPaths config. lib/commands.md then needs review, as it does today. If you see a simpler sound rule, say so before building it. Add a test: lib/commands.md (or any nested non-docs .md) changed after a close → not covered.

LOW s2 (JSX inside a .js file can leave the comment scanner in block-comment state) is filed. Don't fix it.

## Off limits
As in the brief. The frozen review.test.mjs. No new parser.

## Checks (foreground)
Test-first, then run: review.merge, review.gate, review.coverage, review.coverrule, review.manifest, review.context-pass, review.skills, review.packs. The real-PTY override tests in review.gate need to run outside a sandbox; if yours blocks PTYs, say so.

## Commits
- A test-only commit if you change any existing assertion, with a message naming each changed assertion.
- Then: "Text-only follow-ups: a partial close never hides a complete one; only root and docs/ Markdown qualifies"
- Each ends with a blank line and: Claude-Session: https://claude.ai/code/session_01QQJ3FNG3WLpnptNs1uCHGW

## Report
Short: what changed, tests with pass counts, commit shas. Then the sibling check: Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
