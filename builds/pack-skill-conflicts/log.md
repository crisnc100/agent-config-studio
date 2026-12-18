# Build log: pack-skill-conflicts

## Decisions

- `/code-review` tier table: only the claude copy has one (the codex copy has no tier table). No other line in the code-review, pr-review, security-check or context-pass copies presents `/code-review` alone as a PR's review; security-check already says it never counts as a PR's security review.
- `--flavor` line placement: `/build` (builder brief contract and dispatch, both copies), `/advisor` Step 1 (both), `/second-opinion` "What to send" (both), context-pass Step 2 before the writer prompt (both; the agent writes that prompt for a family it launches). Not added to code-review, pr-review or security-check: their review prompts are built by review.mjs, and their fix rounds go back to the builder that already holds its brief. Not added to `/build`'s Grade prompt: it is written before `pick_grader` chooses the family (the family placeholders are filled by the pick), so there is no family to read when it is written.
- Cursor note: `ask-model --build` runs a gpt- id through `codex exec --sandbox workspace-write` (tools/ask-model.mjs argvFor, codex build branch). The build skill still says codex may be unable to commit in a linked worktree under that sandbox, so the orchestrator-commits fact is kept, worded to match.
- Pre-existing, out of scope: packs/review-gate/tests/review.skills.test.mjs:206 ("build (claude): both cross-vendor calls…") fails at HEAD 294e41d too: the claude build skill has no `EFFORT_FLAG=()` block.
- Guide renderer: the "Briefing each family" section is gone; `flavorText` stays (bin/model-id.mjs `--flavor` and lib/roles.js describe path use it). The marker-refusal message now says "change the role text" and the size message "Shorten some role notes.": flavor text no longer reaches the guide, so both old messages pointed at text that cannot cause them. `GUIDE_MAX_BYTES` unchanged. public/app.js `scriptsNote` (~5004) describes `model-id`, not the guide's contents: unchanged.
- Guide size with the operator's roles (temp HOME): 7318 bytes / 1186 words before, 2949 bytes / 473 words after.
- Outside OWNS, not edited: docs/guide.md:1059–1060 still says an agent loading the block gets "how to brief each family".
- packs-workflow beside cases, proof (lib/packs.js:134, each break restored with `git checkout lib/packs.js`; `git diff lib/` empty after):
  - removed `!prev ||` → only "refuses the first step beside anything" FAILs ("Cannot read properties of undefined (reading 'id')"), 110 passed, 1 failed.
  - removed `s.beside !== prev.id ||` → only "refuses a step beside a step that is not the one before it" FAILs, 110/1.
  - removed `|| prev.beside !== undefined` → only "refuses a step beside one that is itself beside another" FAILs, 110/1.
  - the HEAD version of the test with that last break: all three beside cases still "ok" (the chain case passed for the wrong reason).
- Commits: builds/ log updates after commit 2 go in their own builds-only commit, since test-only commits never carry the build folder.
