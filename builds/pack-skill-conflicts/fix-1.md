# Builder brief: fix round 1 (review 2026-12-18-02-30-12-ec8241)

You are the builder for the fix round on `/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-6f311df0-97d9038dfac1a54a`, branch `co/trim-model-guide-fix-packs`, HEAD 0876784. You built this branch (commits 6f1b1ae..59f97fc); the orchestrator added 0876784 (docs/guide.md). Plan: `builds/pack-skill-conflicts/plan.md`; first brief: `builds/pack-skill-conflicts/brief.md`; the review's findings in full: `builds/pack-skill-conflicts/findings-1.json`. Append your choices to `builds/pack-skill-conflicts/log.md`. You never push, open a PR, merge, or run reviews, grades or other models.

## DONE MEANS

Fix these five findings, each as the finding states.

- **f1 (MEDIUM 15, packs/cursor/session/cursor-note.md:5).** The note sends a builder Cursor does not offer to `ask-model --build`, but `tools/ask-model.mjs` (~2435) refuses a `claude-…` builder. Reword so: a `gpt-…` or `gemini-…` builder whose id Cursor does not offer runs through `ask-model --build`; a `claude-…` builder that neither an app delegate nor Cursor's Task tool can run is the configuration blocker `/build`'s dispatch section says to report. Keep the codex-commit sentence as it is. Keep it one bullet.
- **f2 (MEDIUM 15, packs/build/skills/{claude,codex}/build/SKILL.md).** `/build` tells the reader to read `model-id --flavor` only for the builder. Add the same for its other launches, in both copies: read the resolved advisor family's `model-id --flavor <family>` before writing the Bounce prompt, and the picked judge family's (including a replacement pick) before its Grade prompt is used. One short sentence at each place the prompt is written (near "The gate command"/Bounce prompt and the Grade/`pick_grader` text); do not change the commands, the prompt contracts or the pick logic.
- **f3 (MEDIUM 15, tests/model-guide.mjs:94).** The replaced R6 assertions dropped positive coverage that a likes-only family and a quirks-only family still yield briefing text. Keep the new guide-absence checks, and add assertions on the same fixture (sonnet likes-only, haiku quirks-only) that `resolveFlavor('sonnet', { home }).text` starts with `Good at: mechanical` and has no `Briefing sonnet` line, and `resolveFlavor('haiku', { home }).text` starts with `Watch for: shallow` and has no `Briefing haiku` line (`resolveFlavor` is exported from `lib/roles.js`; import it beside `guideText`). Read the fixture around line 80–95 to get the exact text, and make sure the roles file the assertions read is the one written for that fixture.
- **f4 (LOW 9, lib/roles.js:923) and s1 (LOW 6, same line; plus tests/model-guide.mjs:114).** Two comments claim plain `model-id --flavor <family>` prints the avoid list; only `model-id --flavor <family> --json` shows it (`flavor.avoid`), and the family's card in ACS. Correct both comments to say that. No behavior change.

## READ FIRST

- `builds/pack-skill-conflicts/findings-1.json`: each finding's full text, trigger and suggestion.
- `/build`'s dispatch section (the file you are editing): "When none of these routes can run the recorded ID, report the configuration blocker."
- `bin/model-id.mjs:406` writes only `f.text` in plain `--flavor` mode; `lib/roles.js:866–882` builds it.
- Gate tests: `node tests/model-guide.mjs`, `node tests/packs-cursor.mjs`, `node tests/packs-workflow.mjs`, `node tests/skills.mjs`, `node tests/roles.mjs`; packs group `node tests/run.mjs packs --jobs 4`.

## OWNS

`packs/cursor/session/cursor-note.md`, `packs/build/skills/{claude,codex}/build/SKILL.md`, `lib/roles.js` (the comment at ~921–923 only), `tests/model-guide.mjs`, `builds/pack-skill-conflicts/log.md`.

## MUST NOT TOUCH

`packs/review-gate/tests/review.test.mjs` (frozen). Any behavior: commands, pick logic, `model-id` output. Any assertion other than the ones f3 adds and the comment s1 corrects. Never weaken a test. No new dependencies.

## CHECKS

Foreground, long enough timeout; report command, exit, result lines:
- `node tests/model-guide.mjs`, `node tests/roles.mjs`, `node tests/packs-cursor.mjs`, `node tests/packs-workflow.mjs`, `node tests/skills.mjs`
- `node tests/run.mjs packs --jobs 4`
- For f3: temporarily make `flavorText` drop the likes line (or quirks line), run `node tests/model-guide.mjs`, confirm the new assertion fails, then `git checkout lib/roles.js` before committing (keep your f4 comment edit by redoing it, or make the comment edit after this proof). Report the output.

Commit in this order:
1. `packs/cursor/session/cursor-note.md`, both build SKILL.md copies, the `lib/roles.js` comment, and `builds/pack-skill-conflicts/log.md` (`git add -f builds/pack-skill-conflicts/log.md`; `builds/` is gitignored but tracked). Subject: `Fix round: Cursor fallback names the claude blocker, /build reads flavor for Bounce and Grade, avoid-list comment`.
2. Test files only: `tests/model-guide.mjs`. The message names each added assertion and the behavior it guards, and the corrected comment.

## STOP

Before editing, compare the outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS, and for new decision logic (a new guard, matcher or rule, not a correction to existing logic): propose it and I decide, preferring the simpler fix; a question of intent or scope goes to the architect through me. Putting an existing check on a sibling path of an owned file is not new decision logic.

Callbacks only for: a STOP above; a choice this brief does not determine; a deviation from it; a check failing twice on the same step; a scope or architecture decision; completion. Each callback carries your recommended answer. Report at completion: commits (sha + subject), each check's result, the f3 proof, and the sibling check list.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
