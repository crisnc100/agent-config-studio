# Builder brief: flexible builder briefs

You are the builder for one small text change in /Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-846bef84-9fa4b89b0b724c72 (branch `co/flexible-builder-briefs`, at origin/main 8ae4d32f). Work only in this checkout. You start no other agents.

**DONE MEANS**

In both `packs/build/skills/claude/build/SKILL.md` and `packs/build/skills/codex/build/SKILL.md`, "The builder brief" section (lines 69-95):

1. The writer chooses the brief's structure, wording and length. No six mandatory parts or headings, no fixed labels, no "word for word" sibling text, no word cap, no replacement template.
2. Every obligation the section states today is still stated: what a brief must tell the builder, all STOP conditions, the callback contract, what every builder does, and the full substance of the sibling check (each check, guard, rule or output added or changed; every other path to the same data or state, with the kinds listed today; the consuming code; the three marks; fix in scope and report the rest; done once before the last commit, list in the report).
3. A self-contained brief is required for a first brief, a new builder (fresh phase workers and handoffs included), changed scope or uncertain context. A follow-up, fix or polish message in the same builder thread with intact context and unchanged scope may send only what changed plus the relevant owner decisions, constraints and verification expectations; earlier obligations, sibling check included, still hold.
4. One short sentence makes clear that the freedom covers how a brief says things, not what it requires: a brief never relaxes, or adds an exception to, an owner decision, scope limit, check or stop condition on its own authority. (In the pilot a flexible brief exempted a known login failure from the "check failed twice" callback.)
5. Lines elsewhere in the two files that depend on the old labels or contradict 3 agree with the new text. Known: Claude 104 ("the brief's CHECKS"), Claude 119 and Codex 99 (`BRIEF_FILE` as "the complete brief"), "(the brief's STOP)" in the never-weaken-tests rule. Change only what has to change.
6. The contract text stays identical in both copies (heading level differs, as today).

Suggestion, not a requirement: edit in place. Keep the bullets as the list of what a brief must convey, with plain lowercase-style labels instead of the capitals; turn the quoted sibling paragraph into a plain instruction; rewrite the opening paragraph. The section should not get longer. Say so before building if you see a problem with this.

**READ FIRST**

- `builds/flexible-builder-briefs/plan.md`: decisions and acceptance.
- `~/.agent-config-studio/harness/builder-flex-NW6IhU/results.md`: the evidence (read only).
- No test pins the old wording (grep of `tests/` and `packs/*/tests/` for the contract's phrases, this session). `lib/harness-compare.js` `scopeOf` already checks the whole brief when a heading is missing, so it needs no change.
- CI's test list is `tests/SUITE`; the three commands below are in its `ci:offline` group.

**OWNS**

- The two SKILL.md files above.
- `launch.md`, `gates.md`, `selection.md` beside them, only for wording that contradicts the outcome.

**MUST NOT TOUCH**

- D1 (Cristian): "I would want intelligence, the AI, to be flexible in writing the briefs"; "dont over engineer it".
- D2 (Cristian's approved limits): owner decisions intact, authorized scope and protected tests, verification including affected tests skipped by a stopped suite, sibling coverage and reporting, STOP and escalation requirements all stay. No new exceptions, word cap or prescribed format.
- `packs/review-gate/tests/review.test.mjs` is frozen. No test edits at all. `docs/guide.md`, `tests/SUITE`, `packs/README.md`, `packs/advisor`, `packs/second-opinion` belong to open PR #182. Nothing under the home directory, no installs, no dependencies, no new policy, no other files in `builds/`.

**CHECKS** (foreground, with a timeout long enough to finish; report command, exit status and result lines)

Run these three at the same time in one call, each writing to its own output:
- `node tests/build-builder-skill.mjs`
- `node tests/loop-references.mjs`
- `node tests/packs-catalog.mjs`

Then:
- a diff of the contract section between the two copies, showing it is identical
- `grep -nE "six parts|word for word|DONE MEANS|READ FIRST|OWNS|MUST NOT TOUCH|CHECKS|STOP" packs/build/skills/*/build/*.md`, with each remaining hit explained
- `git diff --stat`

If a run stops early, run the affected checks it left unrun directly where practical, and report any not run.

**STOP**

Stop if this brief removes, replaces or contradicts an owner decision in plan.md without saying the owner changed it. Before editing, compare the outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS and for new decision logic: propose it, the orchestrator decides.

Besides those, come back only when the brief or plan does not determine a choice you must make, you need to deviate, a check has failed twice on the same step, you hit a scope decision, or the work is complete. Every callback carries your recommended answer.

**Builder rules.** Commit the skill files when done, one commit, one-line message such as "Build skill: brief writers choose structure and wording; required content stays". Put deliberate choices in your report, not in a log file. Never push, open a PR, merge, or run reviews, grades or other models. In the report, include a table mapping each old obligation to where the new text states it.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
