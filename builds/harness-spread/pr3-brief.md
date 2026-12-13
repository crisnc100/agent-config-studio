# PR brief: agy gets the pack skills, and skills.json paths agy can read

You are the builder. Worktree: this folder, branch harness-spread-3, off main 59641a8. PRs #145 (agy is a
harness) and #146 (~/.gemini opens only GEMINI.md and config/skills.json) are merged. Read
builds/harness-spread/plan.md first (PR 2 in its PR list, decision D4, and the Decisions section). Never
push, open a PR, run a review or call another model. If your sandbox cannot write the worktree's git
metadata, leave the work uncommitted and say so; the orchestrator commits.

## DONE MEANS
1. Installing a pack for the `agy` harness copies the pack's Claude skill variant
   (packs/<pack>/skills/claude/<rel>) to `~/.gemini/config/skills/<rel>`. Update and uninstall treat those
   files exactly as they treat Claude's and Codex's skill files (records, backups, restore). Every pack that
   ships skills lists `agy` in that part's `harnesses`, so the Packs card and `acs packs` offer it.
   Installing for Claude or Codex is unchanged.
2. A test pins agy's skill destination under `~/.gemini/config/skills/` for install, update and uninstall.
   Pack writes do not go through ACS's deny check (lib/packs.js imports only readUserText from paths.js),
   so nothing else holds them there.
3. `~/.gemini/config/skills/**` is added to `GEMINI_ALLOW` in lib/paths.js so ACS can list and open the
   installed skills. Everything else in ~/.gemini stays refused; tests/gemini-allow.mjs gains rows for a
   file under config/skills/ (allowed) and `config/skills.json.bak` and `config/skillsX/a` (refused).
4. **D4, the adapt note.** agy's built-in HARNESSES entry carries a short `note` that its blocks-only
   template writes once, outside the managed blocks, when GEMINI.md is created. Copy its wording from the
   Grok precedent and make it say: where a skill names the Agent or Task tool, or another Claude-only tool,
   use your own subagents or tools and say which step you adapted. The template stays under 24,000 bytes.
5. **skills.json paths.** agy 1.5.14 rejects `~/` paths in `~/.gemini/config/skills.json`
   ("must be an absolute path"). The Model guide's status for agy says when any `entries[].path` starts with
   `~/`, and offers a proposal, through the existing propose/accept flow, that rewrites only those path
   strings to absolute ones. Every other key, entry and byte stays the same, and the result is still valid
   JSON. A file with no `~/` paths, a missing file, or invalid JSON gets no offer and is never written.

## READ FIRST
- lib/packs.js: SKILL_PATH (line 50), skillDest (341), and the install, update and uninstall loops that use
  them (around 573, 690, 1371). machine() already has `homes.agy` and `geminiHome` from #145.
- packs/*/pack.json: the skills parts and their `harnesses` arrays.
- lib/paths.js: GEMINI_ALLOW (83) and geminiAllowed (106).
- lib/harnesses.js (the grok entry's `note`) and lib/model-guide.js (the blocks-only template, about 286;
  the propose and accept flow).
- The real ~/.gemini/config/skills.json on this machine has two entries with `~/` paths. Read it as an
  example only; tests use temporary homes.
- tests/SUITE: every new test file needs a line, or tests/suite-coverage.mjs fails. Route tests listen on
  127.0.0.1.

## OWNS
lib/packs.js, lib/paths.js, lib/harnesses.js, lib/model-guide.js, packs/*/pack.json, packs/README.md,
README.md (if its ~/.gemini sentence becomes untrue), and tests: new cases in tests/packs-install.mjs,
tests/packs-update.mjs, tests/packs-uninstall-backup.mjs, tests/gemini-allow.mjs, tests/model-guide.mjs,
tests/model-guide-routes.mjs, a new tests/agy-skills.mjs if needed, and tests/SUITE.

## MUST NOT TOUCH
public/ (no new UI beyond what the existing Model guide status rendering shows for a new status field;
if showing the offer needs a new control, STOP), server.js, the review gate (packs/review-gate/runtime/),
the agent guard, tools/ask-model.mjs, any other file in ~/.gemini. Existing assertions: if one must change,
STOP.

## CHECKS (foreground; report each command, exit status and result lines)
- `node tests/packs-install.mjs`
- `node tests/packs-update.mjs`
- `node tests/packs-uninstall-backup.mjs`
- `node tests/packs-ui.mjs`
- `node tests/gemini-allow.mjs`
- `node tests/model-guide.mjs`
- `node tests/model-guide-routes.mjs`
- `node tests/harness-registry.mjs`
- `node tests/readme.mjs`
- `node tests/suite-coverage.mjs`
- `node tests/agy-skills.mjs` (if you create it)

Commit message, exactly: `agy gets the pack skills, and skills.json paths it can read`

## STOP and come back, without building around it
- An outcome conflicts with an existing test, or an existing assertion must change.
- An edit is needed outside OWNS.
- New decision logic beyond the rules above.
- Showing the skills.json offer needs a new UI control.

## The sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every
other path that reaches the same data or state (other entry points, early returns, feature switches, other
callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with
the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put
the list in your report.
