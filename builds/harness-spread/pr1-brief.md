# PR 1 brief: agy is a harness; GEMINI.md gets the model guide and review-gate blocks

You are the builder for PR 1 of builds/harness-spread/plan.md (read it first; PR 1 is your whole scope).
Worktree: this folder, branch harness-spread. Commit once at the end with the exact command below. Never
push, open a PR, run a review or call another model.

## DONE MEANS
1. ACS knows a built-in harness with key `agy`, label `Antigravity`, home `~/.gemini`, instruction file
   `GEMINI.md`, delivery `file`, and a size limit of 24,000 bytes. It appears everywhere the four built-in
   harnesses appear: lib/harnesses.js HARNESSES, lib/packs-routes.js HARNESSES (line 26), lib/packs.js
   homes and instruction destinations, lib/registry.js global instruction files, packs/README.md's table.
2. `~/.gemini` is an editable built-in root (lib/roots.js:64 BUILTIN_NAMES), and these stay unreadable
   and unwritable through every ACS path, the same way Codex's auth.json is (lib/paths.js DENY_EXACT,
   DENY_SEGMENTS and the stat-only credentials list at lines 61-92):
   - `~/.gemini/antigravity-cli/antigravity-oauth-token` (agy may write it where no keychain is used;
     it does not exist on this machine, so test with a fixture);
   - `~/.gemini/config/mcp_config.json` (it can hold server secrets, as Cursor's mcp.json, which is
     already denied);
   - agy's private history: `~/.gemini/antigravity-cli/{conversations,brain,history.jsonl,
     conversation_summaries.db}`. If denying these is not possible with the existing deny mechanism
     without new matching rules, STOP and report instead (see STOP).
3. The Model guide can Add, Update and Remove its block in `~/.gemini/GEMINI.md`, including when the
   file does not exist yet. agy's template holds the blocks only, never the full copy of CLAUDE.md that
   `templateFor` (lib/model-guide.js:283) gives other harnesses: the full copy is over agy's limit.
4. Any Model guide proposal that would leave GEMINI.md over 24,000 bytes is refused with 413, reason
   `too-large`, and a message giving both numbers, beside the existing 1 MB check at
   lib/model-guide.js:373. Exactly 24,000 bytes is accepted. Harnesses without a limit behave exactly
   as today.
5. Installing the review-gate pack for agy writes its acs-pack block into `~/.gemini/GEMINI.md`, and
   writes nothing under `~/.gemini/config/rules/`. Other harnesses' installs are unchanged.
6. tests/real-home.mjs also snapshots `~/.gemini`, so ./verify.sh catches a test that writes there.
7. No shipped file names Cris's personal files: tests/no-personal-paths.mjs still passes.

Suggestion, not a requirement: give each HARNESSES entry an optional `limitBytes`, and an option on the
entry for "blocks only" templates, rather than special-casing the key `agy`. Say so before building if
you see a problem with it.

## READ FIRST
- builds/harness-spread/plan.md: the plan, decisions and PR order (orchestrator, 2026-12-13).
- lib/harnesses.js: the registry and `resolveInstruction`; custom CLIs are a separate path, leave them.
- lib/paths.js:61-92: how secret files are denied today.
- lib/roots.js:64: built-in editable roots.
- lib/model-guide.js:283 (`templateFor`) and :366-374 (size refusal).
- lib/packs.js (homes, instruction destinations, `instructionsDest`); packs/review-gate/pack.json
  `harnesses` arrays (lines 117, 160, 182, 285).
- tests/SUITE: every new test file needs one line there, or tests/suite-coverage.mjs fails.
- Known traps: `node --test-skip-pattern=…` must come before the file path. ~/.gemini/config/rules/ files
  are one person's hand-made files: never name or delete them in shipped code (D3).

## OWNS
lib/harnesses.js, lib/paths.js, lib/roots.js, lib/model-guide.js, lib/registry.js, lib/packs.js,
lib/packs-routes.js, packs/review-gate/pack.json, packs/README.md, tests/ (new files and new cases in
existing files), tests/SUITE, and any doc or comment these changes make untrue. A consumer of a changed
output outside this list may be fixed only if a listed test fails without it; report it either way.

## MUST NOT TOUCH
- agent-guard.mjs, install-agent-guard.mjs, review.mjs, tools/ask-model.mjs and every agyConfigProblem
  copy: those are PRs 4 and 5.
- Skills installation for agy and ~/.gemini/config/skills.json: PR 2.
- packs/review-gate/tests/review.test.mjs (frozen file).
- Do not change or loosen any existing assertion. If one must change, STOP.
- Never write to the real home; tests use temporary homes as the existing tests do.

## CHECKS (run in the foreground; report each command, exit status and its result lines)
- `node tests/model-guide.mjs`
- `node tests/model-guide-routes.mjs`
- `node tests/harness-registry.mjs`
- `node tests/real-home-roots.mjs`
- `node tests/packs-install.mjs`
- `node tests/guards.mjs`
- `node tests/no-personal-paths.mjs`
- `node tests/suite-coverage.mjs`
- `node tests/run.mjs guards`
Add each new test file you create to this list in your report, and run it the same way
(`node tests/<name>.mjs`).

Stage and commit with exactly:
- `git add lib packs tests`
- `git commit -m "agy is a harness: GEMINI.md gets the model guide and review-gate blocks"`

## STOP and come back, without building around it
- An outcome above conflicts with an existing test.
- An edit is needed outside OWNS.
- New decision logic is needed: a new matcher or rule beyond adding entries to the existing deny lists
  and limits (for example, a pattern-based deny for agy's history folders).
- A check above fails for a reason you cannot fix inside OWNS.

## The sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name
every other path that reaches the same data or state (other entry points, early returns, feature
switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied;
not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest.
Do this once and put the list in your report.
