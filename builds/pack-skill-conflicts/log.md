# Build log: pack-skill-conflicts

## Decisions

- `/code-review` tier table: only the claude copy has one (the codex copy has no tier table). No other line in the code-review, pr-review, security-check or context-pass copies presents `/code-review` alone as a PR's review; security-check already says it never counts as a PR's security review.
- `--flavor` line placement: `/build` (builder brief contract and dispatch, both copies), `/advisor` Step 1 (both), `/second-opinion` "What to send" (both), context-pass Step 2 before the writer prompt (both; the agent writes that prompt for a family it launches). Not added to code-review, pr-review or security-check: their review prompts are built by review.mjs, and their fix rounds go back to the builder that already holds its brief. Not added to `/build`'s Grade prompt: it is written before `pick_grader` chooses the family (the family placeholders are filled by the pick), so there is no family to read when it is written.
- Cursor note: `ask-model --build` runs a gpt- id through `codex exec --sandbox workspace-write` (tools/ask-model.mjs argvFor, codex build branch). The build skill still says codex may be unable to commit in a linked worktree under that sandbox, so the orchestrator-commits fact is kept, worded to match.
- Pre-existing, out of scope: packs/review-gate/tests/review.skills.test.mjs:206 ("build (claude): both cross-vendor calls…") fails at HEAD 294e41d too: the claude build skill has no `EFFORT_FLAG=()` block.
