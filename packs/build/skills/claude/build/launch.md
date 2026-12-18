**One build log entry per run.** Before each launch, set `BUILD_GOAL` to the same non-sensitive task label across phases, fixes and resumes (e.g. the folder slug `eval-fields`). Set `BUILD_STAGE` to `phase` for a fresh worker, `fix` for a fix round, `polish` for polish or `resume` for a saved session (callback or unfinished phase).

Every started `ask-model --build` logs itself. Never add `--record-build` for it. For app delegates and native subagents, run the block below once with `OUTCOME` set to `completed`, `failed` or `interrupted`. Set `DURATION_MS` only from that run’s tool-reported milliseconds, otherwise unset it. This block and the Claude CLI handler log as `native-subagent` in `build-log.jsonl`.

- A builder that shares the orchestrator's worktree: capture `HEAD_BEFORE=$(git rev-parse HEAD)` before launching the phase and leave `BUILD_CWD` unset; the block fills it with the current worktree.
- A builder in its own worktree (an app delegate, or any route that does not share the orchestrator's checkout): set `BUILD_CWD` to that worktree's canonical path (`BUILD_CWD=$(cd <its worktree> && pwd -P)`) and `HEAD_BEFORE` to the commit it starts from, read with `HEAD_BEFORE=$(git -C "$BUILD_CWD" rev-parse HEAD)` once the worktree exists and before the builder commits.

```bash
BUILD_CWD=${BUILD_CWD:-$(git rev-parse --show-toplevel)} || exit 2
BUILD_CWD=$(cd "$BUILD_CWD" && pwd -P) || exit 2
BUILD_FLAGS=()
[ -z "${BUILD_GOAL:-}" ] || BUILD_FLAGS+=(--goal "$BUILD_GOAL")
[ -z "${BUILD_STAGE:-}" ] || BUILD_FLAGS+=(--stage "$BUILD_STAGE")
[ -z "${DURATION_MS:-}" ] || BUILD_FLAGS+=(--duration-ms "$DURATION_MS")
ask-model --record-build --family "$BUILDER" --cwd "$BUILD_CWD" --head-before "$HEAD_BEFORE" --prompt-file "$BRIEF_FILE" --effort "$EFFORT" ${BUILD_FLAGS[@]+"${BUILD_FLAGS[@]}"} --outcome "$OUTCOME"
```

**Codex builder.** For a `gpt-…` model, ask-model runs codex with `workspace-write` and stdin closed. Start a fresh session for every fresh worker: leave `THREAD_ID` unset.

```bash
RESUME_FLAG=()
[ -z "${THREAD_ID:-}" ] || RESUME_FLAG=(--resume "$THREAD_ID")
WORKTREE=$(git rev-parse --show-toplevel) || exit 2
WORKTREE=$(cd "$WORKTREE" && pwd -P) || exit 2
BUILD_FLAGS=()
[ -z "${BUILD_GOAL:-}" ] || BUILD_FLAGS+=(--goal "$BUILD_GOAL")
[ -z "${BUILD_STAGE:-}" ] || BUILD_FLAGS+=(--stage "$BUILD_STAGE")
ask-model --family "$BUILDER" --build --cwd "$WORKTREE" --effort "$EFFORT" --prompt-file "$BRIEF_FILE" ${BUILD_FLAGS[@]+"${BUILD_FLAGS[@]}"} ${RESUME_FLAG[@]+"${RESUME_FLAG[@]}"} --json >"$PHASE_RESULT"
```

Record `threadId` from the JSON in `$PHASE_RESULT`. For a callback or resume within that phase, `THREAD_ID` is that worker's saved `threadId`; a resume that comes back on another thread fails. ask-model pins `workspace-write` on the resumed run too. Use its explicit ID so a gate session in the same worktree cannot be selected by mistake. A successful call exits 0 with `build.execution: "native"`, `build.completed: true` and `served.verified: false`; any other exit is a failed build that can leave edits. Codex's sandbox governs its commands, so `--allow-command` is for agy only. Under `workspace-write`, codex may be unable to commit in a linked worktree, whose Git folder lies outside the writable root; inspect the worktree and its commits after every call.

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
BUILD_FLAGS=()
[ -z "${BUILD_GOAL:-}" ] || BUILD_FLAGS+=(--goal "$BUILD_GOAL")
[ -z "${BUILD_STAGE:-}" ] || BUILD_FLAGS+=(--stage "$BUILD_STAGE")
ask-model --family "$BUILDER" --build --cwd "$WORKTREE" --effort "$EFFORT" --prompt-file "$BRIEF_FILE" ${BUILD_FLAGS[@]+"${BUILD_FLAGS[@]}"} ${ALLOW_FLAGS[@]+"${ALLOW_FLAGS[@]}"} --json
```

A successful call exits 0 with `build.execution: "native"`, `build.completed: true` and `served.verified: false`. It uses normal agy permissions. Inspect the actual worktree and commits after a call. A failed call can leave edits. Record the dispatched family as the builder and report the served model as unverified.

`build.git` reports headBefore, headAfter, commits (SHA and subject), files, dirty and uncommitted paths. Only exit 0 sets build.completed. Git cannot prove the builder ran tests. Each started wrapper logs one JSON line beside the review log.
