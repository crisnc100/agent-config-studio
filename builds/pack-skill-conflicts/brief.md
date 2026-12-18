# Builder brief: pack skills agree with the working agreement; slimmer Model guide

You are the builder for this task in the worktree `/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-6f311df0-97d9038dfac1a54a` (branch `co/trim-model-guide-fix-packs`, base main at 294e41d). Work only in this checkout. Plan: `builds/pack-skill-conflicts/plan.md` (criteria C1–C11). Record deliberate choices in `builds/pack-skill-conflicts/log.md`. You never push, open a PR, merge, or run reviews, grades or other models (no `ask-model`, `review.mjs`, `claude -p`, `codex exec`).

## DONE MEANS

Six outcomes. "Both copies" means `packs/<pack>/skills/claude/...` and `packs/<pack>/skills/codex/...`; the codex copies are worded differently from the claude ones, so edit each in its own style but keep the meaning the same. Plain wording; no change history in docs or comments ("now", "previously", "per review").

1. **`/code-review` is not a PR's review.** `packs/review-gate/skills/claude/code-review/SKILL.md:128`, tier table, `/code-review` row "When" cell says "The default. Everyday PRs." Reword so `/code-review` is the default tier for spot checks and build phase checkpoints, and a branch ready for its PR is reviewed through `/pr-review`. Check the rest of both code-review copies (and `pr-review`, `security-check` copies) for any other line that presents `/code-review` alone as a PR's review, and fix those the same way. Don't change what any tier does.
2. **`/build` Lightweight.** `packs/build/skills/{claude,codex}/build/SKILL.md:17`, the Lightweight row's last cell ends "Verify the committed diff and run `/code-review`." Make it: verify the committed diff, and run `/pr-review` when the branch is ready for its PR (a checkpoint before that may use `/code-review`). Keep it one table cell. Also `packs/build/pack.json:17` workflow note ends "A lightweight build uses one builder call, then /code-review." — make it say the same thing briefly (the pack's UI note; it is the skill's summary).
3. **Wrong-seeming check.** `packs/build/skills/claude/build/SKILL.md:367` ends "If a check seems wrong, surface it to the driver instead of dodging it." ("the driver" is the operator here). Reword that one sentence so: the builder reports it to its owner (it never loosens the check); the owner decides under the working agreement's test-change rule; a question of intent or scope goes to the architect (the brief's STOP); an approved test change needs the operator's approval only when the repo's instructions or the brief protect that test. Leave the Grade FAIL bullet (~369) unchanged. The codex copy's matching bullet (`packs/build/skills/codex/build/SKILL.md:361`, "Never delete, skip, weaken, or narrow a test to make a criterion pass. A gamed check is a failed build.") has no such sentence: add the same sentence there so the copies agree. Leave its Grade FAIL bullet (362) unchanged.
4. **Briefing notes out of the generated Model guide.**
   a. `lib/roles.js` `guideText` (~973–984) renders "**Briefing each family.**" (each family's flavor text and an "Avoid for" line). Remove that section from the guide. Change the footer line (~985) so it tells the reader to run `model-id --flavor <family>` before briefing or choosing that family, and keeps `model-id --role <name>` and `model-id <family>` in it. Keep it one line. Remove helpers that become unused only if nothing else uses them (check `flavorText`'s other callers first: `bin/model-id.mjs --flavor` uses it). If `GUIDE_MAX_BYTES` or the "Shorten some notes or briefs" error text no longer fit, adjust wording only if the message is now wrong. Check `public/app.js:5004` and any UI text that describes what the guide contains; change it only if it describes the removed section.
   b. Every pack skill that briefs or launches a family must tell its reader to read `model-id --flavor <family>` first, unless it already does. At least: `/build` (builder brief contract and dispatch section), `/advisor`, `/second-opinion`, both copies each; `/code-review` and `/pr-review`/`context-pass`/`security-check` only if the skill itself has the agent write a brief for a family (if the script builds the prompt, it does not need it — say which in your report). One short sentence where the brief is written, not a new section.
   c. "Avoid for": find where it is enforced or shown at pick time outside the guide (`lib/roles.js` `roleConflicts` ~889, `lib/describe.js:188`, `lib/roles-panel.js:407`, `bin/model-id.mjs` pick paths ~256 and `--flavor` output). Report with file:line whether `model-id --pick`/`--role` exclude or warn on an avoided family, and whether `model-id --flavor` prints the avoid list. Do not add enforcement; if the guide was its only home at pick time, say so.
   d. Update the tests that assert the old section or footer (`tests/model-guide.mjs:69, 97, 117–119`, `tests/builder-settings.mjs:207`, and any other the test run shows), so they assert: no "Briefing each family" and no "Avoid for" in the guide, and the new footer text. Keep each test's other assertions. The Models page guide preview must still render: run `tests/model-guide-ui.mjs` and `tests/models-layout-ui.mjs`.
5. **`tests/packs-workflow.mjs:98–100` beside cases.** They mutate `w.steps[N].beside` by index; the indices shifted, so "a step beside one that is itself beside another" no longer builds a chain and passes for the wrong reason. Rewrite each beside case (98, 99, 100) to select steps by id (or build the shape explicitly) so each case builds exactly the shape its name says, against the review-gate workflow (`packs/review-gate/pack.json`; steps context, review, security(beside review), fix, …) — confirm which workflow `base` is first. Each `re` must match the specific error the validator raises for that shape (not just `/beside/` if a more specific message exists). Prove each: temporarily break the matching branch of the validator (find it in `lib/`), run the file, watch exactly that case fail, restore the validator (`git diff lib/` empty before commit). Put the evidence (which line you broke, the failing case's output) in your report and `log.md`. Also update line 60's `/then \/code-review\.$/` to match the new build pack note from item 2.
6. **`packs/cursor/session/cursor-note.md:5`.** It says a builder whose id Cursor does not offer "runs through its own CLI in a background shell (`codex exec` for a gpt- id). Codex can't write git metadata, so the orchestrator commits that builder's work." Reword to point at `/build`'s dispatch order (an app delegate shown in the thread first, then a native subagent of the harness's vendor — Cursor's Task tool with its slug — else `ask-model --build`), with the Cursor fallback for an id Cursor does not offer being `ask-model --build`. Read `tools/ask-model.mjs` (~87–130, ~675–700) for what `--build` does with a gpt- id before writing. Keep "the orchestrator commits that builder's work" only if the source still says codex may be unable to commit in a linked worktree (the build skill says: "Under `workspace-write`, codex may be unable to commit in a linked worktree… inspect the worktree and its commits after every call"); word it to match that. Check `tests/packs-cursor.mjs` for assertions on this text.

## READ FIRST

- Working agreement: `~/.claude/CLAUDE.md` (sections "Review before the PR", "Changing existing tests", and the builder-launch line). Source of the wording in items 1–3.
- `AGENTS.md`: `packs/review-gate/tests/review.test.mjs` is frozen at 4a5807e. Never touch it.
- Style of these edits: commit 294e41d (PR #167), `git show 294e41d --stat` and its skill diffs.
- `packs/review-gate/tests/review.skills.test.mjs` and `review.context-pass-skill.test.mjs` read skill text; check whether your skill edits hit them.
- CI runs `node tests/run.mjs offline --jobs 4` (ACS_SUITE=offline) and, for packs, `node tests/run.mjs packs --jobs 4` (see `.github/workflows/ci.yml`). Tests run under a decoy HOME; never write to the real home.
- Guide size before this change, rendered from a temp HOME with the operator's roles: 7318 bytes, 1186 words.

## OWNS

- `packs/review-gate/skills/{claude,codex}/{code-review,pr-review,security-check,context-pass}/SKILL.md` (only the lines items 1 and 4b need)
- `packs/build/skills/{claude,codex}/build/SKILL.md`, `packs/build/pack.json` (the note only)
- `packs/advisor/skills/{claude,codex}/advisor/SKILL.md`, `packs/second-opinion/skills/{claude,codex}/second-opinion/SKILL.md` (item 4b only)
- `packs/cursor/session/cursor-note.md`
- `lib/roles.js` (guideText and helpers it alone uses), `public/app.js` (only text describing the guide's contents)
- Tests: `tests/model-guide.mjs`, `tests/builder-settings.mjs`, `tests/packs-workflow.mjs`, and any other non-frozen test that asserts the exact text you changed (report each).
- `builds/pack-skill-conflicts/log.md`

## MUST NOT TOUCH

- `packs/review-gate/tests/review.test.mjs` (frozen at 4a5807e).
- `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.gemini/*`, anything under the real `~/.agent-config-studio`. Don't regenerate the guide into those files.
- Behavior of review tiers, pick logic, role validation, `model-id`. No new enforcement for "Avoid for".
- Out of scope: other skill rewrites, agent-guard deny rules, `ACS_BUILDER` on delegate routes. Spot something else: one line in your report.
- Never weaken a test to pass. Changing an existing assertion is allowed only where this brief names it (the guide section/footer assertions, the build note regex, the beside cases); keep what each still guards, swap whole-text checks for checks on the fields that matter plus explicit absence checks. No new dependencies.

## CHECKS

Run in the foreground with a long enough timeout; report each command, exit status and result lines.
- `grep -rn "Everyday PRs\|surface it to the driver instead" packs/` → no output.
- `node tests/model-guide.mjs`, `node tests/builder-settings.mjs`, `node tests/roles.mjs`, `node tests/model-guide-ui.mjs`, `node tests/models-layout-ui.mjs`, `node tests/packs-workflow.mjs`, `node tests/packs-cursor.mjs`, `node tests/skills.mjs`.
- `node tests/run.mjs packs --jobs 4` (pack tests read the skills).
- `node tests/run.mjs offline --jobs 4` once at the end (the CI gate; a few minutes).
- Guide size after: `node /private/tmp/claude-501/-Users-cortega--t3-worktrees-agent-config-studio-trunk-co-6f311df0-97d9038dfac1a54a/fbb46fc6-2944-43e2-849c-0a4130d392a6/scratchpad/guide-size.mjs .` (renders from a temp HOME; prints bytes, words, whether the section is present, and the footer).

Commit in this order, each with a plain one-line subject and a body that says why:
1. Skill and pack wording (items 1, 2 skill+pack.json, 3, 4b, 6).
2. Guide renderer (item 4a) and any UI text.
3. Test files only: the guide assertions. The message names each changed assertion and the behavior it still guards.
4. Test files only: `tests/packs-workflow.mjs` (beside cases by id + build note regex). The message names each changed assertion and what it guards.
Commit `builds/pack-skill-conflicts/` (plan.md, brief.md, log.md) with commit 1 and again with commit 2 if log.md changed (never in a test-only commit); `builds/` is gitignored but tracked, so add it with `git add -f builds/pack-skill-conflicts`. Test-only commits touch test files only.

## STOP

Before editing, compare the outcomes with the existing tests; if they conflict beyond the assertions this brief names, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS, and for new decision logic (a new guard, matcher or rule, not a correction to existing logic): propose it and I decide, preferring the simpler fix; a question of intent or scope goes to the architect through me. Putting an existing check on a sibling path of an owned file is not new decision logic. Stop if a frozen or protected test would have to change.

Callbacks only for: a STOP above; a choice the brief does not determine; a deviation from the brief; a check failing twice on the same step; a scope or architecture decision; completion. Each callback carries your recommended answer.

Report at completion: commits (sha + subject), each check's command/exit/result lines, guide size before/after and footer text, the "Avoid for" findings with file:line, which skills got the `--flavor` line and which didn't need it (why), the beside-case evidence, and the sibling check list.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
