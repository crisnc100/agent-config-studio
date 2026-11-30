# Brief: one command starts any non-Claude builder

Worktree: /Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agent-build-command (branch agent-build-command, base e002dd8 on main). Work only here.

## Goal (what must be true when done)
An orchestrator starts a Sol (codex, `gpt-…` id) builder and a Neon (agy, `gemini-…` id) builder with the same command shape:

    ask-model --family <family> --build --cwd <worktree root> --prompt-file <brief> [--effort <e>] [--allow-command '<cmd>']… --json

- Today `--build` refuses any vendor but agy (tools/ask-model.mjs:1989). After this change a codex family runs as a builder too: `codex exec --skip-git-repo-check --sandbox workspace-write -m <id> [-c model_reasoning_effort=<effort>] --json -o <result file> <brief text>` from `--cwd`, stdin closed (`</dev/null` equivalent: stdio ignore), the same timeout/kill handling the agy build path uses.
- The JSON result has the same `build` shape the agy path returns (execution, completed, a refusal/denial signal where codex gives one, and the codex `thread_id` from the `thread.started` event so a later call can resume). Suggestion, not a requirement: a `--resume <thread-id>` flag that runs `codex exec resume <id> …` for callbacks within a phase, because the build skill uses that today. If you think it is out of scope, say so and skip it.
- `--allow-command` stays agy-only; with a codex family it exits 64 with a clear message (codex's workspace-write sandbox already governs commands).
- `--role builder --build` with no family keeps working as now.
- The build skill twins (packs/build/skills/claude/build/SKILL.md and packs/build/skills/codex/build/SKILL.md) dispatch the codex builder through this one ask-model command instead of the raw `codex exec` lines, keeping every existing rule (fresh session per worker, workspace-write, record thread id, never push). Claude builders stay native subagents.
- docs/neon-builder.md and README's builder section describe the one command for both families, briefly.

## Read first (known context)
- tools/ask-model.mjs: arg parsing ~1110-1160 (--build rules), 1977-2050 and ~2140-2170 (build path, vendorOf, run() with nativeBuild), the existing codex read-only path for how codex is invoked and how its model is checked.
- tests/ask-model-build.mjs, tests/ask-model-allow-command.mjs, tests/ask-model-build-evidence.mjs: the fixture style (fake CLIs on PATH). tests/build-builder-skill.mjs pins the build skill text — update its pinned lines in a test-only commit if the skill wording changes (rules below).
- Gate command CI runs: `ACS_SUITE=offline node tests/run.mjs offline --jobs 4`; new test files must be registered in tests/SUITE (tests/suite-coverage.mjs checks it).
- Known limitation (from earlier Sol builds): under workspace-write, codex in a git worktree may be unable to commit because the worktree's git dir lives outside the writable root. Do not try to work around the sandbox; report what the fake/real behavior is and keep the build result honest (completed only when the CLI succeeded).
- No live model calls: test with fake codex/agy binaries only.

## Off limits
- The agy build path's behavior, refusal parsing and the read-only Neon wall (#111): no changes beyond shared plumbing you must touch.
- Read-only, investigate, x-search modes for every vendor.
- tests/review.test.mjs (frozen). Never loosen an existing assertion.
- No push, no PR, no reviews or other model CLIs.

## Checks to run (foreground, timeout long enough to finish)
- node tests/ask-model-build.mjs, node tests/ask-model-allow-command.mjs, node tests/ask-model-build-evidence.mjs, node tests/build-builder-skill.mjs, plus any new test file.
- ACS_SUITE=offline node tests/run.mjs offline --jobs 4 once at the end.

## Commits
- Test-first: write the failing tests for the codex build path first.
- Any change to an existing test goes in its own commit touching only test files, message naming each changed assertion and what it still guards.
- Commit the build folder (builds/agent-build-command/) with your work; builds/ is gitignored, so add it with git add -f. One-line commit messages.

## When to stop and come back
- If the codex build needs new decision logic (a new guard, matcher or rule, not plumbing), stop and propose it before building.
- If codex's JSON events don't give a reliable completed/failed signal, stop and report what they give.

## Sibling check (do this once, put the list in your report)
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

## Report
What changed, test results with commands, the sibling list, anything not done and why.
