# Brief: the `orca` pack (skill `orca-workflow`)

Worktree: /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-orca-skill (branch orca-skill, base main 74ab398).
Plan: builds/orca-skill/plan.md (read it first; it is the scope).

## DONE MEANS
1. `packs/orca/pack.json` exists in the same manifest shape as `packs/handoff/pack.json` (id `orca`, title, version
   1.0.0, summary, explain what/does/changes/undo, workflow, requires, one `skill` part for harnesses claude, codex,
   agy). `requires.clis` names what the skill needs; if the manifest format can express "needs the orca CLI", use
   that; if not, say so in the skill and report it (do not add new manifest fields).
2. `packs/orca/skills/claude/orca-workflow/SKILL.md` and `packs/orca/skills/codex/orca-workflow/SKILL.md` exist, each
   with a frontmatter description that triggers on opening/moving/starting sessions in Orca, launching a builder or
   reviewer as an Orca chat, and setting Orca up; each holds the plan's four conventions as steps an agent can
   follow, and for every command it names, the exact form verified on this Mac's Orca (1.4.309) by `--help` or a
   read-only call. Anything that is done only in the Orca app (e.g. hiding non-Orca worktrees, if the CLI cannot)
   is written as "ask Cris to …" with where in the app, or as "unverified —" if you could not see it.
3. The skill starts by sending the agent to Orca's own guides (`orca skills get orca-cli` / `orchestration`, using the
   `ORCA_CLI_COMMAND` resolution rule those stubs give) and never repeats their command reference; it holds only our
   conventions and the exact commands those conventions need.
4. Convention details the skill must get right:
   - Root only: a new session is `orca agent launch --agent <claude|codex|…> --surface chat` targeting the
     project's root (the trunk checkout path), never a worktree path.
   - Builders/reviewers: worktree from `wnew <name>` (follow the `cd <path>` it prints; report its banner), then
     `orca agent launch --worktree path:<that path> --surface chat --prompt "<brief or a line pointing to the brief file>"`;
     report the Orca session id and worktree to the orchestrator/Cris. Never `orca worktree create` for our work.
     Review-gate reviews keep running through the review script (plan's scope note). Messages to a running agent go
     by `orca orchestration send` / `orca agent send` per Orca's guide, never by typing into its terminal.
   - Move a session: the old session writes a handoff (/handoff skill), the orchestrator launches the new chat at
     the project root with a prompt to read that handoff path, confirms it started (`orca agent list/show --json`),
     and only then the old one ends. Verify how a session is ended from the CLI (check `orca agent --help`,
     `orca terminal --help` and the guide); if only the app can do it, write "ask Cris to close the old tab".
     For a cmux source session, the handoff request goes by the cmux skill's message send (cmux send is fine for
     this), not by Orca.
   - Setup: add a project to Orca as its root/trunk only; non-Orca worktrees hidden. Verify the CLI commands for
     adding a project and for hiding worktrees (`orca --help` sections for repos/projects/worktrees); report which
     are CLI and which are app-only.
5. The pack shows up wherever packs are listed: packs/README.md table and any registry, catalog or test that
   enumerates packs (find them: tests/packs-catalog.mjs, lib/packs.js, server/UI lists). `acs packs status` and an
   install into a temp HOME (`acs packs install orca --harness claude|codex|agy` against a temp HOME, the way the
   existing pack tests do) put the skill at ~/.claude/skills/orca-workflow, ~/.codex/skills/orca-workflow and
   ~/.gemini/config/skills/orca-workflow, and uninstall removes them.
6. Existing pack tests pass unchanged except where they enumerate the pack list (then add `orca`, in its own
   tests-only commit naming the assertion).

## READ FIRST
- builds/orca-skill/plan.md (scope; the review-gate scope note; what is not in this PR).
- packs/README.md (layout, where each file lands), packs/handoff/ (the closest pack: skills only, three harnesses),
  packs/worktree/pack.json (the wnew toolkit the skill relies on).
- Orca's stubs: ~/.agents/skills/orca-cli/SKILL.md, ~/.agents/skills/orchestration/SKILL.md; the full guides:
  `orca skills get orca-cli`, `orca skills get orchestration` (Orca 1.4.309). Orca's own handoff recipe uses
  `orca worktree create --agent`; ours replaces that with wnew + `agent launch` (Cris's layout).
- ~/.claude/skills/cmux/SKILL.md: the shape of our thin convention skill for the previous workspace (style only).
- Orca facts already seen (handoff 2026-12-13): an existing wnew worktree opens in place with `agent launch`
  (pwd = worktree); `orca agent read orca_session_id:<id>` reads a chat; Orca's sidebar already hides non-Orca
  worktrees for every git project here (set by hand in the app).
- The pack skill for agy is the Claude variant, with `$HOME/.claude/skills/` rewritten at install (PR #147); write
  paths in the Claude variant so that rewrite is correct.
- Gate: `./verify.sh` (runs `node tests/run.mjs --local`); targeted runs are `node <test file>`.

## OWNS
packs/orca/** (new); packs/README.md (its table and layout lines); the pack registry/catalog code and UI list that
must name a new pack, only if it is a list (report the file:line before editing any non-list code);
tests/packs-*.mjs and tests/SUITE only to add the new pack where they enumerate packs, or a new
tests/packs-orca.mjs; this build folder.

## MUST NOT TOUCH
- ~/.claude, ~/.codex, ~/.gemini, ~/.agents and any installed skill on this Mac (install only into temp HOMEs).
- Orca's own skills and settings; no `orca` command that changes state (no launch, create, send, hooks on/off,
  skills install/update). Read-only calls and `--help` only.
- packs/KNOWN-LIMITS.md, RUNBOOK.md agy lines, tools/ask-model.mjs, packs/review-gate/** (another builder owns
  these right now; report a needed change instead).
- packs/review-gate/tests/review.test.mjs (frozen). Never weaken a test to pass.

## CHECKS
Run in the foreground with a timeout long enough to finish; report each command, exit status and result lines.
- `node tests/packs-catalog.mjs`, `node tests/packs-install.mjs`, `node tests/packs-update.mjs`,
  `node tests/packs-uninstall-backup.mjs`, `node tests/packs-ui.mjs`, `node tests/packs-pages.mjs`,
  `node tests/suite-coverage.mjs`, and any new tests/packs-orca.mjs (route tests need a local port: run those with
  the Bash tool's dangerouslyDisableSandbox: true).
- For every Orca command the skill names: the `--help` or read-only call you ran and the line that proves its form
  (orca needs the Orca socket: run with dangerouslyDisableSandbox: true; a `runtime_access_denied` means the sandbox).
- Do NOT run ./verify.sh (the orchestrator runs it at close).

## STOP
- Before editing, compare these outcomes with existing pack tests; if one conflicts, stop and name it.
- Stop for an edit outside OWNS, and for new decision logic in code (a new manifest field, a new install kind):
  propose it and wait. A skills-only pack should need none.
- Stop if a convention cannot be done as written on Orca 1.4.309 (e.g. `agent launch` refuses a wnew worktree path,
  or a chat cannot be launched at a root): report what Orca does instead.
- Commit at each phase end (the build folder in the first commit; tests-only commits separate). Never push, open a
  PR, run reviews or call other models.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
