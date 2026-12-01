exit 0
- **`--allow-command` with `sol` — OK.** The new diagnostic checks that the command grant is refused specifically for Codex. Exit 64, empty stdout, and zero CLI starts are still required.
- **`--allow-command` with `fable` — OK.** The diagnostic reflects the expanded builder list. The test still requires Claude to be refused before dispatch.
- **Removed `sol` build refusal — OK.** Sol is now a supported builder. The replacement test requires a successful Codex dispatch and checks its arguments.
- **`fable` build refusal — OK.** The message changes, while exit 64, empty stdout, and zero CLI starts remain required.
- **Owner call count and refusal-path call counts — WEAKER.** The Claude-harness assertions now count only `ask-model`. A stray direct `codex` call during a nonempty-effort dispatch or before a refusal could pass. The new zero-direct-Codex assertion covers only the empty-effort runs. [Skill tests](/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agent-build-command/tests/build-builder-skill.mjs:161)
- **Owner `--effort` — WEAKER for Codex.** The stub checks the value sent to `ask-model`. The real Codex tests check `high` on fresh dispatch and `medium` on resume, leaving the owner’s `high` resume unchecked at the Codex CLI. The Claude assertion is equivalent.
- **Owner `--family` — WEAKER.** The helper returns the first argument when the flag is missing. A nonempty-effort command starting with bare `sol` passes the assertion, even though the real parser rejects it.
- **Owner `--prompt-file` — WEAKER.** The test checks the file path. The real Codex test uses a single-line brief, so losing the second line of a brief would pass where the old literal-argument check would fail.
- **Owner `--cwd` and `--build` — OK.** The new checks require the expected worktree path and build mode.
- **Owner `--resume` presence and value — OK for selecting the intended thread.** Fresh calls must omit the flag, and the resumed call must carry the saved ID. The value check can still accept a duplicate `--resume`, which the real parser rejects.
- **Claude `--model` and inline brief — OK.** The same model ID and exact brief text are still checked.
- **Codex `workspace-write` — OK for the covered dispatches.** The real Codex argv tests require it on fresh dispatch and check its absence on resume.
- **Exact empty-effort argv — WEAKER.** The fresh and resumed wrapper arguments are exact, but only the fresh path checks that Codex receives no `-c`. A resume-only regression that emits `-c model_reasoning_effort=` would pass. [Codex dispatch tests](/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agent-build-command/tests/ask-model-build-codex.mjs:127)
- **`PHASE_RESULT` JSON — WEAKER.** Both runs share one file and the test reads it only after resume. Either run can skip writing its checkpoint and pass using the other run’s output. [Checkpoint assertion](/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agent-build-command/tests/build-builder-skill.mjs:208)
- **Zero direct Codex calls in the empty-effort test — OK.** This catches a bypass on both runs exercised by that test.
- **Explicit builder effort override — WEAKER for Codex.** The check proves `medium` reaches `ask-model` on a fresh dispatch after reloading the plan. The real argv test checks `medium` only on thread resume, so dropping it on fresh dispatch would pass. The Claude assertion is equivalent.

WEAKENING FOUND

[exited with code 0]
