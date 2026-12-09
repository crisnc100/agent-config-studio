# Build brief: text-only follow-ups skip re-review (PR D)

You are the builder. Work only in this worktree (branch text-only-followups, off main f7ce65f). Commit as you go; never push, never open a PR. You run with ACS_BUILDER set: you cannot run reviews or ask other models, and you must not try.

## Goal (what must be true when done)
Read builds/text-only-followups/plan.md: its Outcome 1-4 is the goal and its Out of scope is binding. The advice it was shaped from is builds/text-only-followups/advice.md (sections "Ship: docs, JS comments and the override" and "Decision 4"). Any approach named there is a suggestion; if you see a problem with it, say so in your report before building around it.

Suggested shape (suggestion only):
- context-pass.mjs: export a two-commit form of checkCommit (base commit, tip commit, per path) that keeps every existing refusal, adds a same-regular-file-mode check on both sides, and counts every .md under packs/ as an agent file. Rewrite its header line 19 ("the review gate never trusts it") to say what the gate now trusts it for and why (JS comment-only + docs only).
- review.mjs manifestCover (~4802-4815): atTip accepts a close whose head differs from the tip only in builds/ or in paths that are text-only by that check; evidence for those paths comes from the close-head state; list them as not reviewed in --summary like exemptLine; an override record is never an anchor.
- --summary (~4891 throws on an uncovered tip): when the override log (logged ~4968-4969 with tips and repoId) has this tip, print an override line with its reason and the uncovered files instead. --tier-json stays covered:false.

## Read first (known context)
- The comment-only check already holds for JS in practice (advisor ran it, 2026-12-08); its known holes are other languages (Lua, Ruby magic comments, Python coding, cgo, sqlc, PHP annotations), which is why only JS/TS extensions qualify (context-pass.mjs ~192).
- 22 of 39 tracked .md files are agent-instruction files, and packs/ ships .md that programs read (advisor-contract.md, calibration.md read by --calibrate).
- The repo tracks symlinks.
- merge.mjs:90-95 refuses an agent merge when --tier-json says covered:false; keep that true for an overridden tip.
- review.skills.test.mjs pins some skill text word for word; rule wording changes may need those pins updated (see Tests below).
- Pre-existing failures that also fail on main, not yours: review.skills "build (claude) cross-vendor effort"; review.packs "no shipped file names a model" (KNOWN-LIMITS.md lines 53-54).
- The gate's full test command (run by the orchestrator at close, not by you): ACS_SUITE=offline node tests/run.mjs offline --jobs 3

## Off limits
- packs/review-gate/tests/review.test.mjs (frozen; never touch).
- merge.mjs, pushGate's own decision logic (it consumes manifestCover), ask-model.mjs, the builds/ folder except your own notes.
- No parser, tokenizer or new dependency. No string-literal allowance in code.
- Home files (~/.claude, ~/.codex).

## Tests
Test-first: write each new test, see it fail on the old code, then make it pass. Cover at least:
- a closed review, then a docs-only commit → covered at the tip, listed as text-only not reviewed;
- a JS comment-only commit → covered; a JS string change → not covered; a .py comment change → not covered;
- a packs/**/*.md change, a SKILL.md/CLAUDE.md change, a test-file change, a test-pinned doc line, a generated-block change, a doc turned into a symlink or mode change → each not covered;
- a merge from main bringing code after the close → not covered;
- --summary at an overridden tip prints the override line, and --tier-json says covered:false.
Changing any existing test: a separate commit touching test files only, whose message names each changed assertion and the behavior it still guards. Never loosen one.
Run in the foreground with a long enough timeout: node packs/review-gate/tests/review.manifest.test.mjs, review.coverage.test.mjs, review.coverrule.test.mjs, review.gate.test.mjs, review.context-pass.test.mjs, review.skills.test.mjs, review.packs.test.mjs, plus any test file you changed. Not the full suite.

## When to stop and come back
If a fix needs new decision logic beyond the plan (a new guard, matcher or rule, not a correction to existing logic, and not putting an existing check on a sibling path), stop and describe it in your report instead of building it. Also stop if the plan's outcome conflicts with existing tests in a way that would need loosening one.

## How to wait
Run tests and long commands in the foreground with a timeout long enough to finish; never end your turn waiting on a background job.

## Commits
Small commits, each ending with a blank line and: Claude-Session: https://claude.ai/code/session_01QQJ3FNG3WLpnptNs1uCHGW

## Report
What changed per file, every test run with pass counts, commit shas, any existing assertion changed. Then:
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
