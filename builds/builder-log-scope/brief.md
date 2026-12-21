# Builder brief: scope the builder's logging rule in the build skill

You are the builder for one small change in the repo at /Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-833fb576-81d8e72156ed6060 (branch `co/fix-build-log-ownership`, base main 6ff1f479). Work in this worktree only.

**DONE MEANS**

The build skill's builder contract no longer grants log or build-folder writes on its own. In both `packs/build/skills/claude/build/SKILL.md` and `packs/build/skills/codex/build/SKILL.md`:

1. "What every builder does" (line 89 in both) says, in this wording or a tight equivalent:
   "It records deliberate choices in `log.md` only when the approved scope permits that write. Otherwise put those choices in the handback without creating or editing a log. Commit at every phase end, including only authorized build records before each review."
   The rest of that paragraph (never pushes, opens a PR, merges, or runs reviews, grades or other models) stays as it is.
2. Duplicate unconditional logging/build-folder wording is removed, not restated:
   - Build phase step 3 (Claude line 173, Codex line 124): "records decisions in `log.md`, and commits the phase and build folder" must no longer state an unconditional log or build-folder write. Shortest acceptable fix: drop the logging clause and say it commits the phase (the builder contract already governs records).
   - Codex line 120: "Builders commit the code and build folder before each review" has the same unconditional build-folder grant; it must match the scoped rule (e.g. "Builders commit before each review").
   - Any other unconditional builder log/build-folder write in these two build pack files (SKILL.md, launch.md, gates.md, selection.md) found by the sibling check gets the same treatment.
3. Nothing else changes: the six brief parts, the verbatim sibling check, the STOP list, phase commits, review gates and all other text stay byte-identical.
4. The two copies stay in step with each other where they already matched.

Hand back also:
- How each install route receives the edited text. Read the pack installer and `packs/build/pack.json`: which source copy goes to `~/.claude/skills/build`, `~/.codex/skills/build`, `~/.gemini/config/skills/build` (Antigravity), and which one Grok reads. `lib/harness-overview.js:185` suggests agy gets the Claude copy; confirm from the installer code, citing file:line.
- A focused text check (no new test framework, no new test file in the repo; a scratch command or a short reasoning table in your report is enough) of the final wording against two scenarios:
  (a) the approved scope explicitly authorizes `builds/<slug>/log.md`: the builder records choices there and commits it with the phase;
  (b) the scope restricts edits to one code file: the builder creates or edits no log or build file and puts its choices in the handback.
  State which parts are textual checks and that live model behavior was not tested.

**READ FIRST**

- Pilot results showing the conflict in 6/6 control briefs: `~/.agent-config-studio/harness/brief-scope-6I6d36/results.md` and `~/.agent-config-studio/harness/brief-pilot-63LsGT/results.md` (read only). The "Tested" sentence there is the approved wording.
- Other packs mention the build folder (`packs/review-gate/skills/*/pr-review/SKILL.md:32-33`, `code-review/SKILL.md:15-17`, `packs/orca/...`). Those are orchestrator-side instructions, out of scope; report them in the sibling check, do not edit.
- `packs/pr/.../pr-facts.mjs` and `packs/review-gate/runtime/review.mjs` read `log.md` when it exists; they don't require it. Confirm by reading, don't edit.
- Repo tests that may pin this text: `tests/build-builder-skill.mjs`, `tests/loop-references.mjs`, `tests/packs-catalog.mjs`. Read them before editing.

**OWNS**

- `packs/build/skills/claude/build/SKILL.md`
- `packs/build/skills/codex/build/SKILL.md`
- Other files under `packs/build/skills/*/build/` only for the same unconditional-write wording found by the sibling check.
- `builds/builder-log-scope/log.md` is authorized for your deliberate choices (this is scenario (a) in practice). `builds/builder-log-scope/status.md` and `brief.md` belong to the orchestrator: don't edit them.

**MUST NOT TOUCH**

- D1 (Cristian): "Fixing the underlining ownership contradiction: yes, I think we should do that, 100%." D2 (Cristian): "use opus again and dont over engineer it". Approved approach: correct ownership and remove duplication only; keep six-part format, verbatim sibling check, existing STOPs, phase commits and review gates. A request to log never expands edit authority.
- No new skill, enforcement code, broad rewrite or format change. No edits to tests. `packs/review-gate/tests/review.test.mjs` is frozen. No home-directory files (`~/.claude`, `~/.codex`, `~/.gemini`, `~/.agent-config-studio`). No pack install. No new dependencies.

**CHECKS** (foreground, report command, exit status and result lines)

- `node tests/build-builder-skill.mjs`
- `node tests/loop-references.mjs`
- `node tests/packs-catalog.mjs`
- `grep -n "log\.md\|build folder" packs/build/skills/*/build/*.md` before and after
- `git diff --stat` and `git diff` to confirm only the logging wording changed.

**STOP**

Stop if the brief removes, replaces or contradicts an owner decision without saying the owner changed it. Before editing, compare the outcomes with the existing tests; if they conflict (a test pins the old wording), stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS, and for new decision logic (a new guard, matcher or rule, not a correction to existing logic): propose it and the orchestrator decides.

**Callbacks.** Come back only on a STOP, a choice the brief doesn't determine, a deviation, a check failing twice, a scope decision, or completion; each with a recommended answer.

**Builder rules.** Commit when done, with a one-line message (e.g. "Build skill: builders write log.md only when the approved scope allows it"), including `builds/builder-log-scope/log.md` (`builds/` is gitignored; stage it with `git add -f`, as earlier build records were). Never push, open a PR, merge, or run reviews, grades or other models.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
