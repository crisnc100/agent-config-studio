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

## Fix round 1 (review 2026-12-18-02-30-12-ec8241)

- f1: Cursor note keeps one bullet; `gpt-…`/`gemini-…` builders Cursor does not offer go to `ask-model --build`, a `claude-…` builder no app delegate or Task tool can run is `/build`'s configuration blocker (tools/ask-model.mjs refuses claude builders). Codex-commit sentence unchanged.
- f2: `/build` both copies. Bounce: read `model-id --flavor` for the advisor family before writing the Bounce prompt (claude copy names `model-id --role advisor`; codex copy uses `$family` from its `eval "$(model-id --role advisor)"`, which prints `family=…`). Grade: after each `pick_grader` pick, replacement included, read `model-id --flavor "$family"` before that grader's `$GRADE_PROMPT` is used. Supersedes the earlier note that the Grade prompt has no family when written: the shared prompt still has none, the per-family copy does. Commands, prompt contracts and pick logic unchanged.
- f3: tests/model-guide.mjs R6 fixture gains `resolveFlavor` assertions for sonnet (likes-only) and haiku (quirks-only), placed before the next `writeRolesFile`. Proof: dropping the likes line in `flavorText` fails only the likes-only assertion among the new ones (234/4); dropping the quirks line fails the quirks-only one (235/3); `git checkout lib/roles.js` after each.
- f4/s1: lib/roles.js guideText comment and the tests/model-guide.mjs avoid comment now say only `--flavor <family> --json` (`flavor.avoid`) and the family's ACS card show the avoid list.
- Sibling, not in OWNS: docs/guide.md:645 describes `--flavor` text without claiming the avoid list: correct as is. `/advisor` already reads `--flavor` per answering family.

## Fix 2: plain `model-id --flavor` shows the avoid list

- The line is added in the plain branch of `bin/model-id.mjs` only (`f.text` plus `Avoid for: <roles>` when `f.flavor.avoid` is non-empty), no helper in `lib/roles.js`: one expression, one caller. `flavorText` and `resolveFlavor` unchanged, so `--json` (its `text` included) is byte-identical. `guideText` does not call `flavorText` (its only caller is `resolveFlavor`, lib/roles.js:872).
- `tools/ask-model.mjs:1259` reads `resolveFlavor(...).flavor.effort` only: unaffected. public/app.js shows avoid on the family card from the JSON: unaffected.
- `lib/commands.md` has no `--flavor` description: unchanged. Pack skills say "read model-id --flavor": still true. `FULL_USAGE` lists flags only: unchanged; the header usage comment at bin/model-id.mjs:17 now says the text ends with the roles to avoid.
- Added a fourth assertion beyond the brief's three: a family whose only flavor field is avoid prints just `Avoid for: judge` (a DONE MEANS outcome with no other check).
- Proof: plain branch reverted to `f.text` → "notes then avoid" and "only avoid" FAIL (208/2). Line printed unconditionally → "no avoid list" FAILs (plus two existing --flavor checks; 207/3). Avoid line put into `flavorText` → "notes then avoid", "only avoid" and "--json text has no Avoid for" FAIL (207/3). Each break restored from a copy; `git diff` showed only the intended edits after.
- Installed resolver: `~/.local/bin/model-id` → `~/.agent-config-studio/bin/model-id`, a shell wrapper that runs a copy at `~/.agent-config-studio/resolver/bin/model-id.mjs` (still `process.stdout.write(f.text)`). It needs `model-id --install` from this checkout once merged; not reinstalled.
