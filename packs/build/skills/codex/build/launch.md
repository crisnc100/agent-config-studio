**Build log on every route.** Every started `ask-model --build` appends its own line to `build-log.jsonl`. The other routes (app delegate, native subagent, the Claude CLI) record the phase with the command below, run after the phase ends with `OUTCOME` set to `completed`, `failed`, or `interrupted`. It runs no model and appends `route: "native-subagent"` to `build-log.jsonl` beside the review log; the route label reads `native-subagent` for the other routes too.

- A builder that shares the orchestrator's worktree: capture `HEAD_BEFORE=$(git rev-parse HEAD)` before launching the phase and leave `BUILD_CWD` unset; the block fills it with the current worktree.
- A builder in its own worktree (an app delegate, or any route that does not share the orchestrator's checkout): set `BUILD_CWD` to that worktree's canonical path (`BUILD_CWD=$(cd <its worktree> && pwd -P)`) and `HEAD_BEFORE` to the commit it starts from, read with `HEAD_BEFORE=$(git -C "$BUILD_CWD" rev-parse HEAD)` once the worktree exists and before the builder commits.

```bash
BUILD_CWD=${BUILD_CWD:-$(git rev-parse --show-toplevel)} || exit 2
BUILD_CWD=$(cd "$BUILD_CWD" && pwd -P) || exit 2
ask-model --record-build --family "$BUILDER" --cwd "$BUILD_CWD" --head-before "$HEAD_BEFORE" --prompt-file "$BRIEF_FILE" --effort "$EFFORT" --outcome "$OUTCOME"
```

**Claude CLI builder.** Capture HEAD_BEFORE as above. Run both blocks in the same shell and record the outcome once, even on failure. For a `claude-…` model (route 4), the orchestrator writes the exact validation, staging and commit commands in the brief. Add a `Bash(...)` rule for each command in `CLAUDE_BASH_RULES` before launching the worker. Specify the staging paths and use a fixed commit message. For example, a fixture phase that edits `outcome.txt` could use these rules.

```bash
CLAUDE_BASH_RULES=(
  'Bash(node --test phase.test.mjs)'
  'Bash(git add -- outcome.txt)'
  'Bash(git commit -m builder-permission-smoke)'
)
```

Use only the phase's commands. If a command needs variable arguments, scope its rule to the known command prefix with a trailing space and `*`. Keep the test runner, staging paths and commit command specific to the brief.

```bash
if [ "${#CLAUDE_BASH_RULES[@]}" -eq 0 ]; then
  printf '%s\n' 'Set the headless builder Bash rules from the phase brief.' >&2
  exit 2
fi
EFFORT_FLAG=()
[ -z "$EFFORT" ] || EFFORT_FLAG=(--effort "$EFFORT")
SESSION_FLAG=()
[ -z "${CLAUDE_SESSION_ID:-}" ] || SESSION_FLAG=(--resume "$CLAUDE_SESSION_ID")
# Bash 3 treats empty arrays as unset under nounset.
rc=0
(
export ACS_BUILDER=1
claude -p "$(cat "$BRIEF_FILE")" --model "$BUILDER_ID" ${EFFORT_FLAG[@]+"${EFFORT_FLAG[@]}"} ${SESSION_FLAG[@]+"${SESSION_FLAG[@]}"} --allowedTools "${CLAUDE_BASH_RULES[@]}" --permission-mode acceptEdits --strict-mcp-config --mcp-config '{"mcpServers":{}}' --output-format json </dev/null
) || rc=$?
```

Record the Claude CLI result outside the guarded subshell so the orchestrator can write the build log.

```bash
BUILD_CWD=$(git rev-parse --show-toplevel) || exit 2
BUILD_CWD=$(cd "$BUILD_CWD" && pwd -P) || exit 2
case "$rc" in
  0) OUTCOME=completed ;;
  130|143) OUTCOME=interrupted ;;
  *) OUTCOME=failed ;;
esac
ask-model --record-build --family "$BUILDER" --cwd "$BUILD_CWD" --head-before "$HEAD_BEFORE" --prompt-file "$BRIEF_FILE" --effort "$EFFORT" --outcome "$OUTCOME" || exit 2
exit "$rc"
```

**Antigravity builder.** For a `gemini-…` model, run the recorded family and effort through the native builder wrapper. Normal agy permissions can refuse a test or git command, and any refusal fails the build. Before each launch, set `ALLOWED_COMMANDS` to the commands that phase's brief tells the builder to run, written exactly as the brief has them: its checks, the staging command and the one commit line. Each string becomes an `--allow-command`, a session rule for that string. `ALLOWED_COMMANDS=()` grants none.

```bash
ALLOWED_COMMANDS=(
  'node --test tests/phase.test.mjs'
  'git add -A'
  'git commit -m "Phase 1: parse the config file"'
)
```

Write the strings yourself from the brief; never derive them from a prompt, a model's output or a project file such as package.json. Never grant a push, a publish, a review or another model's CLI. The brief dictates one fixed one-line commit message, and the commit string matches it character for character. Strings use only letters, digits, spaces and `_ - . / : = @ , + " '`, at most 16 of them, up to 512 characters each; anything else exits 64 before agy starts. The builder sees the strings verbatim; a command it changes may still be refused.

```bash
WORKTREE=$(git rev-parse --show-toplevel) || exit 2
WORKTREE=$(cd "$WORKTREE" && pwd -P) || exit 2
ALLOW_FLAGS=()
for granted in ${ALLOWED_COMMANDS[@]+"${ALLOWED_COMMANDS[@]}"}; do ALLOW_FLAGS+=(--allow-command "$granted"); done
ask-model --family "$BUILDER" --build --cwd "$WORKTREE" --effort "$EFFORT" --prompt-file "$BRIEF_FILE" ${ALLOW_FLAGS[@]+"${ALLOW_FLAGS[@]}"} --json
```

A successful call exits 0 with `build.execution: "native"`, `build.completed: true` and `served.verified: false`. It uses normal agy permissions. Inspect the actual worktree and commits after a call. A failed call can leave edits. Record the dispatched family as the builder and report the served model as unverified.

`build.git` reports headBefore, headAfter, commits (SHA and subject), files, dirty and uncommitted paths. Only exit 0 sets build.completed. Git cannot prove the builder ran tests. Each started wrapper logs one JSON line beside the review log.
