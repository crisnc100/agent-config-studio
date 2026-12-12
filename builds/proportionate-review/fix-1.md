# Fix round (the one fix round) for PR 1, from review 2026-12-12 (see builds/proportionate-review/review.out)

Everything in builds/proportionate-review/brief-1.md still applies: the OWNS list, MUST NOT TOUCH, CHECKS reported with verbatim counts, STOP, and the sibling check. Your sandbox can't write git: leave every edit uncommitted.

## Fix these two findings (the goal each implies)

**f1 HIGH 21/100 (likelihood 3 × impact 7), packs/review-gate/runtime/review.mjs:1003**
> Recognized agent-instruction variants receive LOW instead of HIGH. AGENTS.override.md, CLAUDE.local.md, .gemini/styleguide.md and .windsurf/rules/x.md are already recognized by context-pass and its tests, but these patterns miss them. Adding AGENTS.override.md after a LOW review therefore permits a targeted close without the full-suite step that the required LOW-to-HIGH transition should enforce.

Goal: every file the gate already treats as an agent-instruction file anywhere else (context-pass's list and its tests) puts the lane at HIGH. Use one shared list, not a second copy that can drift. A test-first case covers at least AGENTS.override.md and .windsurf/rules/x.md.

**f2 MEDIUM 15/100 (likelihood 5 × impact 3), packs/review-gate/skills/claude/code-review/SKILL.md:104**
> The Claude skill initializes REVIEW_SCRIPT, but this new command uses SCRIPT. In a standalone code-review session with SCRIPT unset, it becomes node '' --lane-json ... The required lane lookup never runs.

Goal: every command in both code-review copies, and in any other skill you touched, uses the variable that skill actually defines. Check every new command you added in every skill for the same mistake.

## Leave these alone (filed as LOW by the gate; don't fix)
- f3: a rename from tests/ to docs/
- s1: a home `lanePaths` floor
- s2: a HIGH-at-first-review close not enforcing --full-suite

## Report
For each finding: what you changed (file:line), and the test that now fails without the fix and passes with it. Then the verbatim counts for review.tier, review.skills, review.context-pass, review.security and review.close. Then the sibling check.
